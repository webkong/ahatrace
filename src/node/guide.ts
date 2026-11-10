import {
  lstat,
  mkdir,
  mkdtemp,
  rename,
  rm,
  rmdir,
  writeFile,
  readFile,
  realpath,
} from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { diagramFilename, requireVisualGuide } from '../core/diagram-schema';
import { renderDiagramSvg } from '../core/diagram-svg';
import { renderMarkdown } from '../core/markdown';
import { scopeProject } from '../core/delivery';
import { validateProject, type Project } from '../core/project';
import { verifySources, type SourceCheck } from './evidence';
import { inspectSvgFiles } from './svg-check';
import { renderWithArchify } from './archify';

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const stageSchema = z.object({
  id: z.string(),
  status: z.enum(['passed', 'skipped', 'unverified']),
  detail: z.string(),
});
const receiptSchema = z.object({
  schemaVersion: z.literal(1),
  producer: z.literal('ahatrace'),
  projectId: z.string(),
  materialHash: z.string(),
  createdAt: z.string(),
  stages: z.array(stageSchema),
  visualReview: z.literal('not-requested'),
  artifacts: z.array(z.object({ path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) })),
});
export type GuideReceipt = z.infer<typeof receiptSchema>;
export class FinalizeError extends Error {
  constructor(
    public stage: string,
    message: string,
  ) {
    super(`[${stage}] ${message}`);
  }
}
export interface GuideOptions {
  mode?: 'project' | 'focused';
  includeSource?: boolean;
  png?: boolean;
  repoRoot?: string;
  renderCheck?: boolean;
  archifyRoot?: string;
}

/** One pipeline for legacy guide and strict finalize. No publication before all requested gates pass. */
export async function writeGuide(
  project: Project,
  destination: string,
  options: GuideOptions = {},
) {
  const target = path.resolve(destination),
    stages: GuideReceipt['stages'] = [];
  let stage = 'contract';
  let staging: string | undefined;
  let reserved = false;
  try {
    const checked = validateProject(project);
    requireVisualGuide(checked, options.mode);
    stages.push({ id: stage, status: 'passed', detail: '数据、来源引用、图型角色与几何契约通过' });
    try {
      await lstat(target);
      throw new Error('图解包目标已存在，请选择新目录以保留已有材料');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    stage = 'evidence';
    const sources: SourceCheck[] = options.repoRoot
      ? await verifySources(checked, options.repoRoot)
      : [];
    const stale = sources.filter((s) => s.status === 'stale');
    if (stale.length)
      throw new Error(
        stale.map((s) => `${s.path}：${s.reason}；关联 ${s.affected.join('、')}`).join('\n'),
      );
    stages.push({
      id: stage,
      status: options.repoRoot
        ? sources.some((s) => s.status === 'unverified')
          ? 'unverified'
          : 'passed'
        : 'skipped',
      detail: options.repoRoot
        ? `${sources.filter((s) => s.status === 'current').length} 份来源一致，${sources.filter((s) => s.status === 'unverified').length} 份尚未核验；只核对字节与位置，不证明断言语义`
        : '未提供 --repo-root，未检查当前文件；不能宣称材料新鲜',
    });
    stage = 'render';
    const selected = scopeProject(checked, { kind: 'project' }, options.includeSource);
    const files = [];
    for (const [index, diagram] of selected.diagrams.entries())
      files.push({
        diagram,
        name: diagramFilename(diagram, index),
        svg: options.archifyRoot
          ? await renderWithArchify(diagram, options.archifyRoot)
          : renderDiagramSvg(diagram),
      });
    stages.push({
      id: stage,
      status: 'passed',
      detail: `${files.length} 张 SVG，${options.archifyRoot ? 'Archify 原生编译器' : '内置受控渲染器'}布局、连线与标签几何通过`,
    });
    stage = 'browser';
    const inspected =
      options.renderCheck || options.png ? await inspectSvgFiles(files, options.png) : undefined;
    stages.push({
      id: stage,
      status: inspected ? 'passed' : 'skipped',
      detail: inspected
        ? `${inspected.checks.reduce((n, c) => n + c.texts, 0)} 处实际文字检查画布/节点/连线标签边界通过；不等于人工视觉评审`
        : '兼容导出未运行实际字形检查；正式交付使用 finalize',
    });
    stage = 'references';
    const diagramFiles = Object.fromEntries(
      files.map((f) => [
        f.diagram.id,
        `diagrams/${options.png ? f.name.replace('.svg', '.png') : f.name}`,
      ]),
    );
    const markdown = renderMarkdown(selected, diagramFiles);
    for (const filename of Object.values(diagramFiles))
      if (!markdown.includes(`](${filename})`)) throw new Error(`指南缺少图片引用：${filename}`);
    stages.push({
      id: stage,
      status: 'passed',
      detail: '每张图在指南中有配图、问题、结论和讲解；来源细节随材料保留',
    });
    const material = JSON.stringify(selected, null, 2) + '\n';
    const outputs: { path: string; content: string | Buffer }[] = [
      { path: 'guide.md', content: markdown },
      { path: 'project.json', content: material },
      ...files.flatMap((f, i) => [
        { path: `diagrams/${f.name}`, content: f.svg },
        ...(inspected?.pngs
          ? [{ path: `diagrams/${f.name.replace('.svg', '.png')}`, content: inspected.pngs[i] }]
          : []),
      ]),
    ];
    const receipt: GuideReceipt = {
      schemaVersion: 1,
      producer: 'ahatrace',
      projectId: selected.id,
      materialHash: sha256(material),
      createdAt: new Date().toISOString(),
      stages,
      visualReview: 'not-requested',
      artifacts: outputs.map((f) => ({ path: f.path, sha256: sha256(f.content) })),
    };
    outputs.push({
      path: 'verification.json',
      content: JSON.stringify({ ...receipt, sources }, null, 2) + '\n',
    });
    stage = 'publish';
    await mkdir(path.dirname(target), { recursive: true });
    staging = await mkdtemp(path.join(path.dirname(target), '.ahatrace-guide-'));
    await mkdir(path.join(staging, 'diagrams'));
    for (const file of outputs)
      await writeFile(path.join(staging, file.path), file.content, { flag: 'wx' });
    // Check source drift again after the browser gate and staging, immediately before publication.
    if (options.repoRoot) {
      const latest = await verifySources(checked, options.repoRoot);
      if (latest.some((s) => s.status === 'stale'))
        throw new Error('验收期间来源发生变化，已停止发布，请重新分析');
    }
    // Exclusively reserve the final name, so a directory created during rendering is preserved.
    try {
      await mkdir(target);
      reserved = true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST')
        throw new Error('图解包目标已存在，请选择新目录');
      throw e;
    }
    await rename(staging, target);
    reserved = false;
    staging = undefined;
    return {
      directory: target,
      guide: path.join(target, 'guide.md'),
      diagrams: files.length,
      receipt,
    };
  } catch (error) {
    if (staging) await rm(staging, { recursive: true, force: true });
    if (reserved) await rmdir(target).catch(() => {}); // Never remove files another writer may have added.
    throw new FinalizeError(stage, error instanceof Error ? error.message : String(error));
  }
}

/** Detect later edits or missing files using the receipt bound to this exact material. */
export async function checkGuide(directory: string) {
  const root = await realpath(directory);
  const receipt = receiptSchema.parse(
    JSON.parse(await readFile(path.join(root, 'verification.json'), 'utf8')),
  );
  const unique = new Set<string>();
  for (const file of receipt.artifacts) {
    if (unique.has(file.path)) throw new Error('交付收据包含重复路径');
    unique.add(file.path);
    if (!/^(?:guide\.md|project\.json|diagrams\/[a-z0-9-]+\.(?:svg|png))$/.test(file.path))
      throw new Error('交付收据包含非法路径');
    const resolved = await realpath(path.join(root, file.path));
    const relative = path.relative(root, resolved);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
      throw new Error('交付文件软链接越界');
    if (sha256(await readFile(resolved)) !== file.sha256)
      throw new Error(`交付文件与收据不一致：${file.path}`);
  }
  const material = await readFile(path.join(root, 'project.json'), 'utf8');
  if (sha256(material) !== receipt.materialHash) throw new Error('材料指纹与交付收据不一致');
  const project = validateProject(JSON.parse(material));
  if (project.id !== receipt.projectId) throw new Error('材料 ID 与交付收据不一致');
  const required = [
    'guide.md',
    'project.json',
    ...project.diagrams.map((d, i) => `diagrams/${diagramFilename(d, i)}`),
  ];
  if (required.some((f) => !unique.has(f))) throw new Error('交付收据缺少必要文件');
  return {
    ok: true,
    files: receipt.artifacts.length,
    stages: receipt.stages,
    visualReview: receipt.visualReview,
  };
}
