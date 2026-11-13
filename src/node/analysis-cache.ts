import { createHash } from 'node:crypto';
import { readFile, mkdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { z } from 'zod';
import { projectSchema, type Source } from '../core/project';
import { writeAtomic } from './files';
import { analyzeJsTs } from './js-ts-analysis';

const resultSchema = z.object({
  nodes: projectSchema.shape.nodes,
  edges: projectSchema.shape.edges,
  warnings: projectSchema.shape.warnings,
});
export type Analysis = z.infer<typeof resultSchema>;
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');

/** Content-addressed facts only. Corruption fails closed; no cached code is executed. */
export async function cachedFacts<T>(
  directory: string | undefined,
  key: string,
  schema: z.ZodType<T>,
  compute: () => Promise<T>,
  stats: { reused: number; rebuilt: number },
): Promise<T> {
  const file = directory && path.join(directory, `${digest(key)}.json`);
  if (file) {
    try {
      const info = await lstat(file);
      if (!info.isFile() || info.size > 8 * 1024 * 1024) throw new Error('缓存不是有界普通文件');
      const stored = JSON.parse(await readFile(file, 'utf8'));
      if (stored.key !== key || stored.hash !== digest(JSON.stringify(stored.facts)))
        throw new Error('缓存指纹不一致');
      const facts = schema.parse(stored.facts);
      stats.reused++;
      return facts;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        throw new Error(`解析缓存损坏，请移除该缓存后重扫：${file}`, { cause: e });
    }
  }
  const facts = schema.parse(await compute());
  stats.rebuilt++;
  if (file) {
    await mkdir(directory!, { recursive: true });
    await writeAtomic(file, JSON.stringify({ key, hash: digest(JSON.stringify(facts)), facts }));
  }
  return facts;
}

/** Rebind a whole selected dependency component; unrelated components keep their facts. */
export async function analyzeCachedJsTs(sources: Source[], cache?: string) {
  const selected = sources;
  const canonical = selected.map((s) => ({
    ...s,
    id: `cache:${digest(`${s.path}:${s.hashScope ?? 'file'}:${s.startLine}:${s.endLine ?? ''}`).slice(0, 24)}`,
  }));
  const byPath = new Map(canonical.map((s) => [s.path, s]));
  const adjacency = new Map(canonical.map((s) => [s.path, new Set<string>()]));
  const stats = { reused: 0, rebuilt: 0 };
  for (const s of canonical) {
    if (s.hashScope === 'excerpt' || !/^[cm]?[jt]sx?$/.test(s.language)) continue;
    for (const imp of ts.preProcessFile(s.content, true, true).importedFiles) {
      if (!imp.fileName.startsWith('.')) continue;
      const base = path.posix.normalize(path.posix.join(path.posix.dirname(s.path), imp.fileName));
      const stem = base.replace(/\.[cm]?jsx?$/, '');
      // Conservative superset of the binder resolution; extra connectivity only costs reuse.
      for (const target of byPath.keys())
        if (
          target === base ||
          target.startsWith(stem + '.') ||
          target.startsWith(base + '/index.')
        ) {
          adjacency.get(s.path)!.add(target);
          adjacency.get(target)!.add(s.path);
        }
    }
  }
  const visited = new Set<string>();
  const result: Analysis = { nodes: [], edges: [], warnings: [] };
  for (const source of canonical) {
    if (visited.has(source.path)) continue;
    const queue = [source.path];
    visited.add(source.path);
    for (let i = 0; i < queue.length; i++)
      for (const next of adjacency.get(queue[i])!)
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
    const group = queue.sort().map((p) => byPath.get(p)!);
    const key =
      `js-binding-v2:ts-${ts.version}:` +
      JSON.stringify(
        group.map((s) => [s.path, s.hash, s.language, s.hashScope, s.startLine, s.endLine]),
      );
    const facts = await cachedFacts(
      cache,
      key,
      resultSchema,
      async () => analyzeJsTs(group),
      stats,
    );
    result.nodes.push(...facts.nodes);
    result.edges.push(...facts.edges);
    result.warnings.push(...facts.warnings);
  }
  const ids = new Map(canonical.map((s, i) => [s.id, selected[i].id]));
  for (const item of [...result.nodes, ...result.edges]) {
    item.sourceIds = item.sourceIds.map((id) => ids.get(id)!);
    for (const ref of item.sourceRefs ?? []) ref.sourceId = ids.get(ref.sourceId)!;
  }
  // Individual component binders start edge numbering at zero.
  result.edges = result.edges.map((e, i) => ({ ...e, id: `scan-edge:${i}` }));
  if (cache)
    result.warnings.push(
      `增量解析：复用 ${stats.reused} 个依赖组件，重建 ${stats.rebuilt} 个；从当前快照重组，删除来源不保留旧节点；未更新已有讲解。`,
    );
  return result;
}
