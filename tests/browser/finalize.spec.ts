import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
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
    expect((await checkGuide(out)).files).toBe(8);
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
