import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { validateProject } from '../../src/core/project';
import { writeGuide, checkGuide } from '../../src/node/guide';
import { inspectSvgFiles } from '../../src/node/svg-check';

test('finalize 在无网络无脚本环境检查真实字形，并输出可核对的收据与 PNG', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-browser-finalize-'));
  try {
    const p = validateProject(
      JSON.parse(await readFile('examples/cache-project.ahatrace.json', 'utf8')),
    );
    const out = path.join(dir, 'package');
    const result = await writeGuide(p, out, {
      repoRoot: path.resolve('examples/cache-service'),
      renderCheck: true,
      png: true,
    });
    expect(result.receipt.stages.every((s) => s.status === 'passed')).toBe(true);
    expect((await checkGuide(out)).files).toBe(9);
    expect(await readFile(path.join(out, 'guide.md'), 'utf8')).toContain('.png)');
    await expect(
      inspectSvgFiles([
        {
          name: 'outside.svg',
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><g transform="translate(500)"><text x="0" y="20">越界</text></g></svg>',
        },
      ]),
    ).rejects.toThrow('画布文字越界');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('finalize 按知识点交付真实配图，范围清单进入收据并移除源码', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-focused-finalize-'));
  try {
    const p = validateProject(
      JSON.parse(await readFile('examples/cache-project.ahatrace.json', 'utf8')),
    );
    const out = path.join(dir, 'package');
    const result = await writeGuide(p, out, {
      scope: { kind: 'concept', id: 'singleflight' },
      repoRoot: path.resolve('examples/cache-service'),
      renderCheck: true,
      png: true,
    });
    expect(result.diagrams).toBe(2);
    expect(result.receipt.stages.every((s) => s.status === 'passed')).toBe(true);
    expect((await checkGuide(out)).files).toBe(8);
    const selected = validateProject(
      JSON.parse(await readFile(path.join(out, 'project.json'), 'utf8')),
    );
    expect(selected.sources.every((s) => !s.content)).toBe(true);
    const scope = JSON.parse(await readFile(path.join(out, 'scope.json'), 'utf8'));
    expect(scope.diagrams.omittedIds).toContain(p.diagrams[0].id);
    expect(scope.mode).toBe('focused');
    const md = await readFile(path.join(out, 'guide.md'), 'utf8');
    expect(md).toContain('## 机制验证：可重复模型对照');
    expect(md).toContain('未执行目标项目');
    const experiments = JSON.parse(await readFile(path.join(out, 'experiments.json'), 'utf8'));
    expect(experiments.comparisons).toHaveLength(1);
    expect(experiments.comparisons[0].kind).toBe('singleflight');
    const images = [...md.matchAll(/!\[.*?\]\((diagrams\/[^)]+\.png)\)/g)].map((m) => m[1]);
    expect(images).toHaveLength(2);
    for (const image of images)
      expect((await readFile(path.join(out, image))).length).toBeGreaterThan(1000);
    // Keep the Markdown reference, but delete both a real PNG and its receipt entry.
    await rm(path.join(out, images[0]));
    const receiptPath = path.join(out, 'verification.json');
    const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
    receipt.artifacts = receipt.artifacts.filter((a: { path: string }) => a.path !== images[0]);
    await writeFile(receiptPath, JSON.stringify(receipt));
    await expect(checkGuide(out)).rejects.toThrow('未纳入交付收据');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
