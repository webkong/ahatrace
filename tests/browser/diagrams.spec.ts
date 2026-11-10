import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { validateProject } from '../../src/core/project';
import { renderDiagramSvg } from '../../src/core/diagram-svg';
const fixture = JSON.parse(await readFile('examples/cache-project.ahatrace.json', 'utf8'));

test('实际 SVG 中中文标签留在卡片内，所有文字留在画布内', async ({ page }, testInfo) => {
  for (const diagram of validateProject(fixture).diagrams) {
    await page.setContent(renderDiagramSvg(diagram));
    const violations = await page.locator('svg').evaluate((svg) => {
      const problems: string[] = [];
      const canvas = (svg as unknown as SVGSVGElement).viewBox.baseVal;
      for (const text of svg.querySelectorAll('text')) {
        const box = text.getBBox();
        if (
          box.x < -1 ||
          box.y < -1 ||
          box.x + box.width > canvas.width + 1 ||
          box.y + box.height > canvas.height + 1
        )
          problems.push(`画布文字越界: ${text.textContent}`);
        const node = text.closest('[data-node]');
        if (node) {
          const rect = node.querySelector('rect')!.getBBox();
          if (
            box.x < rect.x ||
            box.x + box.width > rect.x + rect.width ||
            box.y < rect.y ||
            box.y + box.height > rect.y + rect.height
          )
            problems.push(`卡片文字越界: ${text.textContent}`);
        }
      }
      return problems;
    });
    expect(violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`${diagram.id}.png`), fullPage: true });
  }
});

test('图解可切换、下载、定位来源，窄屏横向滚动在图框内', async ({ page }) => {
  await page.goto('/');
  const section = page.getByRole('region', { name: '项目图解', exact: true });
  await expect(section.getByRole('img')).toBeVisible();
  await section.getByRole('button', { name: /共享在途 Promise/ }).click();
  await expect(section.getByRole('img')).toHaveAttribute('alt', /独立进程/);
  const download = page.waitForEvent('download');
  await section.getByRole('link', { name: '下载 SVG' }).click();
  expect((await download).suggestedFilename()).toBe('shared-promise-sequence.svg');
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const viewport = section.locator('.diagram-viewport');
  expect(await viewport.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await section.locator('summary').click();
  await section.getByRole('button', { name: 'cache.ts:1', exact: true }).click();
  await expect(page.getByRole('tab', { name: '材料来源', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});
