import { readdir, readFile, lstat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { validateProject, type Project } from '../core/project';
import { buildReadingPlan } from '../core/reading-plan';
import type { SourceRef } from '../core/evidence';

const ignored = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-portable',
  '.next',
  'coverage',
  'build',
  '.venv',
  'vendor',
  '.local',
  'test-results',
]);
const supported = /\.(?:[cm]?[jt]sx?|md|py|go|cs|rs|java|vue|svelte)$/;
export async function scanRepository(
  directory: string,
  options: { maxFiles?: number } = {},
): Promise<Project> {
  const root = path.resolve(directory);
  const maxFiles = options.maxFiles ?? 150;
  if (!(await lstat(root)).isDirectory()) throw new Error('扫描目标必须是目录');
  const files: string[] = [];
  const warnings: string[] = [];
  async function walk(dir: string, depth = 0) {
    if (depth > 12) {
      warnings.push('跳过超过 12 层的目录');
      return;
    }
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.') || ignored.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else if (entry.isFile() && supported.test(entry.name)) {
        if (files.length >= maxFiles)
          throw new Error(`扫描超过 ${maxFiles} 个文件，请指定更小的子目录`);
        files.push(full);
      }
    }
  }
  await walk(root);
  if (!files.length) throw new Error('没有找到支持的源文件或 Markdown 文档');
  const sources: Project['sources'] = [];
  let totalBytes = 0;
  for (const [index, full] of files.entries()) {
    const buffer = await readFile(full);
    if (buffer.length > 80000) {
      warnings.push(`跳过大文件：${path.relative(root, full)}`);
      continue;
    }
    totalBytes += buffer.length;
    if (totalBytes > 6 * 1024 * 1024) throw new Error('源码总量超过 6 MB，请指定更小的子目录');
    const content = buffer.toString('utf8');
    if (content.includes('\0')) {
      warnings.push(`跳过二进制文件：${path.relative(root, full)}`);
      continue;
    }
    sources.push({
      id: `s:${index}`,
      path: path.relative(root, full).split(path.sep).join('/'),
      content,
      hash: createHash('sha256').update(buffer).digest('hex'),
      language: path.extname(full).slice(1),
      startLine: 1,
      hashScope: 'file',
    });
  }
  if (!sources.length)
    throw new Error('没有可读取的文本源文件或文档；文件均因大小或二进制内容被跳过');
  const nodes: Project['nodes'] = sources.map((s) => ({
    id: `file:${s.path}`,
    label: s.path.split('/').at(-1)!,
    kind: s.language === 'md' ? 'document' : 'file',
    layer: s.path.includes('/') ? s.path.split('/')[0] : '项目入口',
    summary: `源文件 ${s.path}。展开查看实际代码与静态依赖。`,
    sourceIds: [s.id],
    conceptIds: [],
  }));
  const edges: Project['edges'] = [];
  const symbols = new Map<string, string>();
  const asts = new Map<string, ts.SourceFile>();
  const moduleTargets = new Map<string, Map<string, { targetPath: string; imported: string }>>();
  const addEdge = (
    source: string,
    target: string,
    kind: string,
    sourceId: string,
    evidence: 'extracted' | 'inferred' = 'extracted',
    ref?: SourceRef,
  ) => {
    if (!nodes.some((n) => n.id === target)) return;
    const existing = edges.find(
      (e) => e.source === source && e.target === target && e.kind === kind,
    );
    if (existing) {
      if (
        ref &&
        !existing.sourceRefs?.some((r) => r.line === ref.line && r.endLine === ref.endLine)
      )
        existing.sourceRefs = [...(existing.sourceRefs ?? []), ref].slice(0, 40);
      return;
    }
    edges.push({
      id: `e:${edges.length}`,
      source,
      target,
      kind,
      evidence,
      sourceIds: [sourceId],
      ...(ref ? { sourceRefs: [ref] } : {}),
      explanation:
        evidence === 'extracted'
          ? '从语法或显式导入提取的静态关系，未经运行验证。'
          : '按导入名称解析的候选调用，可能受运行时绑定影响。',
    });
  };
  function resolveImport(owner: string, specifier: string) {
    if (!specifier.startsWith('.')) return undefined;
    const base = path.posix
      .normalize(path.posix.join(path.posix.dirname(owner), specifier))
      .replace(/\.(mjs|cjs|js)$/, '');
    return [
      base,
      ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '/index.ts', '/index.js'].map(
        (ext) => base + ext,
      ),
    ].find((p) => sources.some((s) => s.path === p));
  }
  for (const s of sources) {
    if (!/^[cm]?[jt]sx?$/.test(s.language)) {
      if (s.language !== 'md') warnings.push(`${s.path} 仅建立文件节点；当前语法解析覆盖 JS/TS。`);
      continue;
    }
    const ast = ts.createSourceFile(s.path, s.content, ts.ScriptTarget.Latest, true);
    asts.set(s.id, ast);
    const imports = new Map<string, { targetPath: string; imported: string }>();
    moduleTargets.set(s.id, imports);
    for (const statement of ast.statements) {
      const ref = {
        sourceId: s.id,
        line: ast.getLineAndCharacterOfPosition(statement.getStart()).line + 1,
        endLine: ast.getLineAndCharacterOfPosition(statement.getEnd()).line + 1,
      };
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
        const target = resolveImport(s.path, statement.moduleSpecifier.text);
        if (target) {
          addEdge(`file:${s.path}`, `file:${target}`, 'imports', s.id, 'extracted', ref);
          const clause = statement.importClause;
          if (clause?.name)
            imports.set(clause.name.text, { targetPath: target, imported: 'default' });
          if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings))
            for (const e of clause.namedBindings.elements)
              imports.set(e.name.text, {
                targetPath: target,
                imported: e.propertyName?.text ?? e.name.text,
              });
        }
      }
      if (
        (ts.isFunctionDeclaration(statement) ||
          ts.isClassDeclaration(statement) ||
          ts.isInterfaceDeclaration(statement)) &&
        statement.name
      ) {
        const name = statement.name.text;
        const nodeId = `symbol:${s.path}:${name}`;
        const firstLine = ts.getLineAndCharacterOfPosition(ast, statement.getStart()).line + 1;
        const comment = ts
          .getLeadingCommentRanges(s.content, statement.getFullStart())
          ?.map((c) =>
            s.content
              .slice(c.pos, c.end)
              .replace(/^\/\/?\*?|\*\/$/g, '')
              .trim(),
          )
          .join(' ');
        const declaration: Project['nodes'][number] = {
          id: nodeId,
          label: name,
          kind: ts.isFunctionDeclaration(statement)
            ? 'function'
            : ts.isClassDeclaration(statement)
              ? 'class'
              : 'interface',
          layer: '符号',
          summary: `${comment || '静态声明'} · ${s.path}:${firstLine}`,
          sourceIds: [s.id],
          sourceRefs: [ref],
          conceptIds: [],
        };
        const existing = nodes.find((node) => node.id === nodeId);
        if (!existing) nodes.push(declaration);
        else if (
          (ts.isFunctionDeclaration(statement) && statement.body) ||
          ts.isClassDeclaration(statement)
        )
          Object.assign(existing, declaration);
        symbols.set(`${s.path}:${name}`, nodeId);
        addEdge(`file:${s.path}`, nodeId, 'contains', s.id, 'extracted', ref);
      }
    }
  }
  for (const s of sources) {
    const ast = asts.get(s.id);
    if (!ast) continue;
    const walkCalls = (node: ts.Node, owner: string) => {
      let active = owner;
      if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name)
        active = symbols.get(`${s.path}:${node.name.text}`) ?? owner;
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const name = node.expression.text;
        const imported = moduleTargets.get(s.id)?.get(name);
        const target = imported
          ? symbols.get(`${imported.targetPath}:${imported.imported}`)
          : symbols.get(`${s.path}:${name}`);
        if (target)
          addEdge(active, target, 'calls', s.id, 'inferred', {
            sourceId: s.id,
            line: ast.getLineAndCharacterOfPosition(node.getStart()).line + 1,
            endLine: ast.getLineAndCharacterOfPosition(node.getEnd()).line + 1,
          });
      }
      ts.forEachChild(node, (child) => walkCalls(child, active));
    };
    walkCalls(ast, `file:${s.path}`);
  }
  let revision = 'unversioned';
  try {
    revision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    })
      .toString()
      .trim();
    const status = execFileSync('git', ['-C', root, 'status', '--porcelain', '--', '.'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    })
      .toString()
      .trim();
    if (status) {
      revision += '+working-tree';
      warnings.push('包含未提交修改；文件 hash 对应本次扫描内容，不能仅用 commit 复现。');
    }
  } catch {
    warnings.push('扫描目录未取得 Git revision；请使用每个源文件 hash 对照材料。');
  }
  warnings.push(
    '关系来自静态语法和名称解析；不执行项目代码，不保证覆盖动态调用、框架注入和全部语言。',
  );
  const project = validateProject({
    schemaVersion: 1,
    id: createHash('sha256')
      .update(sources.map((s) => s.hash).join(''))
      .digest('hex')
      .slice(0, 16),
    title: path.basename(root),
    description: '本地源文件的结构地图。选择节点查看代码，沿静态依赖探索项目。',
    revision,
    createdAt: new Date().toISOString(),
    sourceKind: 'repository',
    nodes,
    edges,
    sources,
    concepts: [],
    tour: [],
    warnings,
  });
  project.tour = buildReadingPlan(project).steps;
  return project;
}
