import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseProjectJSON, validateProject, type Project } from '../core/project';
import { buildReadingPlan } from '../core/reading-plan';
import { analyzeJsTs } from './js-ts-analysis';
import { analyzeCachedJsTs } from './analysis-cache';
import { analyzeGraphify } from './graphify';
import { readScanSources, scanSplitHint, type ScanOptions } from './scan-sources';

export type { ScanOptions } from './scan-sources';
export async function scanRepository(
  directory: string,
  options: ScanOptions = {},
): Promise<Project> {
  const root = path.resolve(directory);
  if (options.engine && !['builtin', 'graphify'].includes(options.engine))
    throw new Error('engine 仅支持 builtin / graphify');
  if (options.engine === 'graphify' && !options.graphifyRoot)
    throw new Error('Graphify 需要显式 graphifyRoot');
  if (options.engine !== 'graphify' && (options.graphifyRoot || options.python))
    throw new Error('graphifyRoot/python 仅用于显式 Graphify 引擎');
  const { sources, warnings, coverage } = await readScanSources(root, options);
  const nodes: Project['nodes'] = [];
  for (const s of sources) {
    let node = nodes.find((n) => n.id === `file:${s.path}`);
    if (!node) {
      node = {
        id: `file:${s.path}`,
        label: s.path.split('/').at(-1)!,
        kind: s.language === 'md' ? 'document' : 'file',
        layer: s.path.includes('/') ? s.path.split('/')[0] : '项目入口',
        summary:
          s.hashScope === 'excerpt'
            ? `源文件 ${s.path} 的选定片段；未解析符号或调用。`
            : `源文件 ${s.path}。展开查看实际代码与静态依赖。`,
        sourceIds: [],
        conceptIds: [],
      };
      nodes.push(node);
    }
    node.sourceIds.push(s.id);
    if (s.hashScope === 'excerpt')
      node.sourceRefs = [
        ...(node.sourceRefs ?? []),
        { sourceId: s.id, line: s.startLine, endLine: s.endLine },
      ];
  }
  const analysis = options.cacheDir
    ? await analyzeCachedJsTs(sources, options.cacheDir)
    : analyzeJsTs(sources);
  if (options.engine === 'graphify') {
    analysis.warnings = analysis.warnings.filter(
      (s) =>
        !sources.some(
          (source) =>
            /^(py|rs|cs|go|java)$/.test(source.language) &&
            s.startsWith(`${source.path} 仅建立文件节点`),
        ),
    );
    const external = await analyzeGraphify(sources, {
      root: options.graphifyRoot!,
      python: options.python,
      cache: options.cacheDir,
      identity: root,
    });
    analysis.nodes.push(...external.nodes);
    analysis.edges.push(...external.edges);
    analysis.warnings.push(...external.warnings);
  }
  nodes.push(...analysis.nodes);
  const edges = analysis.edges;
  warnings.push(...analysis.warnings);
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
  if (nodes.length > 2000 || edges.length > 8000)
    throw new Error(`扫描结果超过 Project 契约上限 2000 节点 / 8000 关系；${scanSplitHint}`);
  // Keep diagnostics within the material contract without hiding skipped-file counts.
  if (warnings.length > 495) {
    const omitted = warnings.length - 494;
    warnings.splice(494, omitted, `另有 ${omitted} 条扫描诊断未逐条列出；请缩小范围复查。`);
  }
  warnings.push(
    coverage,
    '关系来自静态语法和名称解析；不执行项目代码，不保证覆盖动态调用、框架注入和全部语言。',
  );
  for (let i = 0; i < warnings.length; i++)
    if (warnings[i].length > 2000)
      warnings[i] = warnings[i].slice(0, 1900) + '…（诊断过长，已省略）';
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
  // The exact persisted representation must be readable by every subsequent CLI command.
  try {
    parseProjectJSON(JSON.stringify(project, null, 2) + '\n');
  } catch {
    throw new Error(`扫描 JSON 超过 8 MiB 契约上限（包含正文转义与图数据）；${scanSplitHint}`);
  }
  return project;
}
