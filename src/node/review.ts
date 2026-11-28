import { readFile, writeFile, mkdir, mkdtemp, rename, rm, rmdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { validateProject, parseProjectJSON } from '../core/project';
import { createReviewTemplate, validateReview } from '../core/review';
import { checkGuide, receiptSchema } from './guide';

async function readBundle(directory: string) {
  await checkGuide(directory);
  const root = await realpath(directory);
  const receipt = receiptSchema.parse(
    parseProjectJSON(await readFile(path.join(root, 'verification.json'), 'utf8')),
  );
  const project = validateProject(
    parseProjectJSON(await readFile(path.join(root, 'project.json'), 'utf8')),
  );
  return { root, receipt, project };
}
export async function reviewTemplate(directory: string) {
  const { receipt, project } = await readBundle(directory);
  return createReviewTemplate(
    project,
    receipt.materialHash,
    receipt.artifacts.filter((f) => f.path !== 'review.json'),
  );
}
/** Review creates a new immutable delivery. Never changes the source bundle. */
export async function reviewGuide(directory: string, draft: unknown, destination: string) {
  const { root, receipt, project } = await readBundle(directory);
  const artifacts = receipt.artifacts.filter((f) => f.path !== 'review.json');
  const review = validateReview(draft, project, receipt.materialHash, artifacts);
  const outputs = await Promise.all(
    artifacts.map(async (f) => {
      const content = await readFile(path.join(root, f.path));
      if (createHash('sha256').update(content).digest('hex') !== f.sha256)
        throw new Error('复制期间成品变化，停止复核发布');
      return { path: f.path, content };
    }),
  );
  const content = JSON.stringify(review, null, 2) + '\n';
  const updated = {
    ...(parseProjectJSON(await readFile(path.join(root, 'verification.json'), 'utf8')) as object),
    ...receipt,
    createdAt: new Date().toISOString(),
    visualReview: 'passed' as const,
    stages: [
      ...receipt.stages.filter((s) => s.id !== 'review'),
      {
        id: 'review',
        status: 'passed',
        detail: `${review.reviewer.actor} ${review.reviewer.id}：逐图语义与视觉复核；身份及判断由记录者提供，不构成独立专家或学习效果证明`,
      },
    ],
    artifacts: [
      ...artifacts,
      { path: 'review.json', sha256: createHash('sha256').update(content).digest('hex') },
    ],
  };
  outputs.push(
    { path: 'review.json', content: Buffer.from(content) },
    { path: 'verification.json', content: Buffer.from(JSON.stringify(updated, null, 2) + '\n') },
  );
  const target = path.resolve(destination);
  await mkdir(path.dirname(target), { recursive: true });
  const staging = await mkdtemp(path.join(path.dirname(target), '.ahatrace-review-'));
  let reserved = false;
  try {
    await mkdir(path.join(staging, 'diagrams'));
    for (const f of outputs) await writeFile(path.join(staging, f.path), f.content, { flag: 'wx' });
    await checkGuide(staging);
    await mkdir(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'EEXIST') throw new Error('复核包目标已存在，请选择新目录以保留已有材料');
      throw error;
    });
    reserved = true;
    await rename(staging, target);
    reserved = false;
    return { directory: target, reviewer: review.reviewer, visualReview: 'passed' };
  } finally {
    await rm(staging, { recursive: true, force: true });
    if (reserved) await rmdir(target).catch(() => {});
  }
}
