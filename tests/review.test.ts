import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import fixture from '../examples/learning-project.ahatrace.json';
import { validateProject } from '../src/core/project';
import { checkGuide, writeGuide } from '../src/node/guide';
import { reviewGuide, reviewTemplate } from '../src/node/review';
import { reviewCheckNames } from '../src/core/review';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
});
async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'ahatrace-review-'));
  roots.push(root);
  const original = path.join(root, 'original');
  await writeGuide(validateProject(fixture), original);
  const template = await reviewTemplate(original);
  const draft = {
    ...template,
    reviewer: { id: 'test-agent', actor: 'agent' },
    reviewedAt: new Date().toISOString(),
    limitation: '测试夹具，只验证记录链路，不代表真实复核或真人学习效果',
    diagrams: template.diagrams.map((d) => ({
      id: d.id,
      checks: Object.fromEntries(
        reviewCheckNames.map((name) => [
          name,
          { result: 'passed', evidence: `fixture ${d.id} ${name}` },
        ]),
      ),
    })),
  };
  return { root, original, draft };
}
describe('绑定成品的语义/视觉复核', () => {
  it('生成待填模板；复核输出新包，原包保持未复核与原字节', async () => {
    const { root, original, draft } = await setup();
    const before = await readFile(path.join(original, 'verification.json'), 'utf8');
    expect((await reviewTemplate(original)).reviewer.actor).toBeNull();
    const target = path.join(root, 'reviewed');
    await reviewGuide(original, draft, target);
    const checked = await checkGuide(target);
    expect(checked.visualReview).toBe('passed');
    expect(checked.reviewer).toEqual({ id: 'test-agent', actor: 'agent' });
    expect(await readFile(path.join(original, 'verification.json'), 'utf8')).toBe(before);
    expect((await checkGuide(original)).visualReview).toBe('not-requested');
    await expect(reviewGuide(original, draft, target)).rejects.toThrow();
    expect((await checkGuide(target)).ok).toBe(true);
  });
  it('拒绝失败/未填/漏图/指纹错配，不发布目录', async () => {
    const { root, original, draft } = await setup();
    for (const change of [
      (d: typeof draft) => {
        d.diagrams[0].checks.mainPath.result = 'failed';
      },
      (d: typeof draft) => {
        d.diagrams[0].checks.readability.result = 'not-applicable';
      },
      (d: typeof draft) => {
        d.diagrams.pop();
      },
      (d: typeof draft) => {
        d.artifacts[0].sha256 = '0'.repeat(64);
      },
      (d: typeof draft) => {
        d.materialHash = '0'.repeat(64);
      },
      (d: typeof draft) => {
        d.diagrams[0].checks.sources.evidence = ' ';
      },
    ]) {
      const bad = structuredClone(draft);
      change(bad);
      await expect(reviewGuide(original, bad, path.join(root, 'rejected'))).rejects.toThrow();
    }
    await expect(readFile(path.join(root, 'rejected/verification.json'))).rejects.toThrow();
  });
  it('重新计算收据文件hash也不能掩盖复核内容的错误绑定', async () => {
    const { root, original, draft } = await setup();
    const target = path.join(root, 'reviewed');
    await reviewGuide(original, draft, target);
    const review = JSON.parse(await readFile(path.join(target, 'review.json'), 'utf8'));
    review.diagrams[0].id = 'wrong-diagram';
    const content = JSON.stringify(review);
    await writeFile(path.join(target, 'review.json'), content);
    const receiptPath = path.join(target, 'verification.json');
    const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
    receipt.artifacts.find((f: { path: string }) => f.path === 'review.json').sha256 = createHash(
      'sha256',
    )
      .update(content)
      .digest('hex');
    await writeFile(receiptPath, JSON.stringify(receipt));
    await expect(checkGuide(target)).rejects.toThrow('逐图覆盖');
  });
});
