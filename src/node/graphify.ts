import { mkdtemp, mkdir, writeFile, readFile, rm, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { importProject } from '../core/importers';
import { parseProjectJSON, type Source } from '../core/project';
import { digest, type Analysis } from './analysis-cache';

const exec = promisify(execFile);
// Use only the upstream AST library on an isolated copy of selected code. No CLI/LLM/build.
const bridge = String.raw`
import sys, json, socket, contextlib, io
from pathlib import Path
engine, snapshot, cache, output = map(Path, sys.argv[1:])
sys.path.insert(0, str(engine))
def offline(*args, **kwargs):
    raise RuntimeError("AhaTrace Graphify AST adapter forbids network access")
socket.socket.connect = offline
socket.create_connection = offline
from graphify.extract import extract
from tree_sitter import Parser, Language
import importlib, importlib.metadata, hashlib
files = sorted(p for p in snapshot.rglob("*") if p.is_file())
result = {"nodes": [], "edges": []}
# Separate language domains: upstream same-stem cross-language names can collide.
# Cross-language FFI is deliberately not inferred by a same-name match.
for suffix in sorted({p.suffix for p in files}):
    domain_files = [p for p in files if p.suffix == suffix]
    grammar = {".py":"tree_sitter_python", ".rs":"tree_sitter_rust", ".cs":"tree_sitter_c_sharp", ".go":"tree_sitter_go", ".java":"tree_sitter_java"}[suffix]
    parser = Parser(Language(importlib.import_module(grammar).language()))
    grammar_version = importlib.metadata.version(grammar.replace("_", "-"))
    for p in (p for p in files if p.suffix == suffix):
        content = p.read_bytes()
        key = hashlib.sha256((grammar + grammar_version).encode() + content).hexdigest()
        gate = cache / "syntax-v1" / key
        if gate.is_file() and gate.read_text() == key:
            continue
        if parser.parse(content).root_node.has_error:
            raise RuntimeError("Graphify 输入存在语法错误：" + str(p.relative_to(snapshot)))
        gate.parent.mkdir(parents=True, exist_ok=True)
        gate.write_text(key)
    # Upstream cached import facts can retain a deleted/renamed target. Invalidate
    # the binding domain whenever any selected input changes, including membership.
    signature = hashlib.sha256(b"".join(str(p.relative_to(snapshot)).encode() + b"\0" + hashlib.sha256(p.read_bytes()).digest() for p in domain_files)).hexdigest()
    with contextlib.redirect_stdout(sys.stderr):
        group = extract(domain_files, root=snapshot, cache_root=cache / suffix[1:] / signature, parallel=False)
    if group.get("failed_sources"):
        raise RuntimeError("Graphify AST failed_sources: " + str(group["failed_sources"]))
    for node in group["nodes"]:
        node["id"] = suffix + ":" + node["id"]
    for edge in group["edges"]:
        edge["source"] = suffix + ":" + edge["source"]
        edge["target"] = suffix + ":" + edge["target"]
    result["nodes"].extend(group["nodes"])
    result["edges"].extend(group["edges"])
output.write_text(json.dumps(result, ensure_ascii=False), encoding="utf8")
`;

export async function analyzeGraphify(
  sources: Source[],
  options: { root: string; python?: string; cache?: string; identity?: string },
): Promise<Analysis> {
  const root = path.resolve(options.root);
  await readFile(path.join(root, 'graphify/extract.py'), 'utf8');
  // Upstream AST cache contains root-relative identity hints. A stable isolated path
  // is required across runs; exclusive mkdir also prevents concurrent workspace races.
  let work: string;
  if (options.cache) {
    const parent = path.resolve(options.cache, 'graphify-workspaces');
    await mkdir(parent, { recursive: true });
    work = path.join(parent, digest(options.identity ?? root).slice(0, 32));
    try {
      await mkdir(work);
    } catch {
      throw new Error(`Graphify 缓存工作目录占用或遗留，请确认无扫描进程后移除：${work}`);
    }
  } else work = await mkdtemp(path.join(tmpdir(), 'ahatrace-ast-'));
  try {
    const snapshot = path.join(work, 'snapshot');
    await mkdir(snapshot);
    const selected = sources.filter(
      (s) => s.hashScope !== 'excerpt' && /^(py|rs|cs|go|java)$/.test(s.language),
    );
    if (!selected.length)
      return {
        nodes: [],
        edges: [],
        warnings: [
          'Graphify：所选范围没有完整的 Python/Rust/C#/Go/Java 快照。JS/TS 继续使用内置绑定器。',
        ],
      };
    for (const s of selected) {
      const target = path.join(snapshot, s.path);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, s.content);
    }
    // Parser code/grammar changes get a separate upstream cache namespace.
    const fingerprint = async (dir: string): Promise<string> => {
      const parts: string[] = [];
      for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
        a.name.localeCompare(b.name),
      )) {
        if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== '__pycache__')
          parts.push(await fingerprint(path.join(dir, entry.name)));
        else if (entry.isFile() && entry.name.endsWith('.py'))
          parts.push(entry.name + digest(await readFile(path.join(dir, entry.name), 'utf8')));
      }
      return digest(parts.join('|'));
    };
    const engineHash = await fingerprint(path.join(root, 'graphify'));
    const cache = options.cache
      ? path.resolve(
          options.cache,
          `graphify-v2-${digest((options.identity ?? root) + engineHash).slice(0, 24)}`,
        )
      : path.join(work, 'cache');
    await mkdir(cache, { recursive: true });
    const output = path.join(work, 'graph.json');
    const { stderr } = await exec(
      options.python ?? 'python3',
      ['-I', '-c', bridge, root, snapshot, cache, output],
      {
        cwd: work,
        timeout: 60000,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          PATH: process.env.PATH,
          SYSTEMROOT: process.env.SYSTEMROOT,
          PYTHONIOENCODING: 'utf-8',
        },
      },
    );
    if ((await stat(output)).size > 8 * 1024 * 1024)
      throw new Error('Graphify 输出超过 8 MiB，请缩小范围');
    const raw = z
      .object({
        nodes: z
          .array(z.object({ id: z.string(), source_file: z.string().optional() }).passthrough())
          .max(2000),
        edges: z
          .array(
            z
              .object({
                source: z.string(),
                target: z.string(),
                source_file: z.string().optional(),
              })
              .passthrough(),
          )
          .max(8000),
      })
      .parse(parseProjectJSON(await readFile(output, 'utf8')));
    const sourceMap = new Map(selected.map((s) => [s.path, s]));
    for (const item of [...raw.nodes, ...raw.edges])
      if (item.source_file && !sourceMap.has(item.source_file))
        throw new Error(`Graphify 返回未选或越界来源：${item.source_file}`);
    // The upstream extractor emits endpoint-only import hints when a selected
    // dependency disappears. They are diagnostics, not valid graph relationships.
    const nodeIds = new Set(raw.nodes.map((n) => n.id));
    const unresolved = raw.edges.filter((e) => !nodeIds.has(e.source) || !nodeIds.has(e.target));
    raw.edges = raw.edges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target));
    const imported = importProject(raw);
    imported.warnings.push(
      ...unresolved
        .slice(0, 30)
        .map((e) =>
          `Graphify 未解析端点，未纳入关系：${e.source} → ${e.target}；来源 ${e.source_file ?? '未知'}:${e.source_location ?? '?'}。未选/已删除声明须补读，不能推断功能不存在。`.slice(
            0,
            1900,
          ),
        ),
    );
    if (unresolved.length > 30)
      imported.warnings.push(
        `另有 ${unresolved.length - 30} 条 Graphify 未解析端点诊断未展开；请缩小范围。`,
      );
    const sourceIds = new Map(imported.sources.map((s) => [s.id, sourceMap.get(s.path)!.id]));
    const ids = new Map(
      imported.nodes.map((n) => [n.id, `graphify:${digest(n.originalId!).slice(0, 32)}`]),
    );
    const nodes = imported.nodes.map((n) => ({
      ...n,
      id: ids.get(n.id)!,
      sourceIds: n.sourceIds.map((s) => sourceIds.get(s)!),
      sourceRefs: n.sourceRefs?.map((r) => ({ ...r, sourceId: sourceIds.get(r.sourceId)! })),
    }));
    const edges = imported.edges.map((e, i) => ({
      ...e,
      id: `graphify-edge:${i}`,
      source: ids.get(e.source)!,
      target: ids.get(e.target)!,
      sourceIds: e.sourceIds.map((s) => sourceIds.get(s)!),
      sourceRefs: e.sourceRefs?.map((r) => ({ ...r, sourceId: sourceIds.get(r.sourceId)! })),
    }));
    for (const n of nodes)
      for (const s of n.sourceIds)
        edges.push({
          id: `graphify-contains:${edges.length}`,
          source: `file:${sources.find((source) => source.id === s)!.path}`,
          target: n.id,
          kind: 'contains',
          evidence: 'extracted',
          sourceIds: [s],
          sourceRefs: n.sourceRefs,
          explanation: 'Graphify AST 对象来自该选定快照',
        });
    return {
      nodes,
      edges,
      warnings: [
        ...imported.warnings,
        `Graphify AST ${engineHash.slice(0, 16)}：仅选定完整快照；跨语言 FFI、宏展开、反射和运行分派不保证覆盖。`,
        ...stderr
          .split('\n')
          .filter((s) => /AST cache:/.test(s))
          .map((s) => s.trim()),
      ],
    };
  } catch (error) {
    throw new Error(
      `Graphify 本地 AST 引擎失败（未回退伪造结果）：${error instanceof Error ? error.message.slice(0, 1800) : String(error)}`,
      { cause: error },
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
