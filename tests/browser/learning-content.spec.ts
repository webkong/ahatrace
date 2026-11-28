import { test, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { validateProject } from '../../src/core/project';
import { embedProject } from '../../src/core/delivery';

const fixture = validateProject(
  JSON.parse(await readFile('examples/learning-project.ahatrace.json', 'utf8')),
);

async function openLearning(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '导入项目', exact: true }).click();
  await page.locator('.paste-details summary').click();
  await page.getByLabel('项目 JSON').fill(JSON.stringify(fixture));
  await page.getByRole('button', { name: '打开材料', exact: true }).click();
}
test('HTML 展示完整机制、独立断言来源和实际任务，理解题单独标注', async ({ page }, info) => {
  await openLearning(page);
  await page.getByRole('tab', { name: /^知识点/ }).click();
  const mechanism = page.getByRole('region', { name: '机制与反例' });
  await expect(mechanism).toContainText(fixture.concepts[0].mechanism!.claims[0].statement);
  await expect(mechanism).toContainText(fixture.concepts[0].mechanism!.counterexample.prediction);
  await expect(mechanism).toContainText(fixture.concepts[0].mechanism!.validation.limitation);
  const tasks = page.getByRole('region', { name: '实际任务' });
  await expect(tasks).toContainText(fixture.concepts[0].tasks![0].prompt);
  await tasks.locator('summary').first().click();
  await expect(tasks).toContainText(fixture.concepts[0].tasks![0].expectedOutcome);
  await page.screenshot({ path: info.outputPath('mechanism-and-tasks.png'), fullPage: true });
  await mechanism
    .getByRole('button', { name: /cache.ts:/ })
    .first()
    .click();
  await expect(page.locator('.code-view')).toContainText('inFlight');
  await page.getByRole('tab', { name: '实验室', exact: true }).click();
  await expect(page.locator('.quiz-card legend').first()).toContainText('迁移题：');
  await expect(page.locator('.quiz-card legend').nth(1)).toContainText('理解题：');
});

test('受众导览使用真实问题/例子/检查点与图解跳转，窄屏键盘可用', async ({ page }, info) => {
  await openLearning(page);
  await page.setViewportSize({ width: 375, height: 900 });
  await page.getByRole('tab', { name: '阅读路径', exact: true }).click();
  const audience = page.getByLabel('阅读受众');
  await audience.focus();
  await audience.selectOption('newcomer');
  await expect(page.locator('.tour-index > button')).toHaveCount(3);
  await audience.selectOption('experienced');
  await expect(page.locator('.tour-index > button')).toHaveCount(1);
  const step = fixture.tour.find((s) => s.id === 'expert-cache')!;
  await expect(page.getByRole('region', { name: '语义导览' })).toContainText(
    step.learning!.checkpoint,
  );
  await expect(page.getByRole('region', { name: '语义导览' })).toContainText(
    step.learning!.example,
  );
  await expect(page.getByRole('button', { name: '下一步', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('semantic-tour-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: /^看图：/ }).click();
  await expect(page.locator('.diagram-selector button[aria-pressed="true"]')).toContainText(
    fixture.diagrams.find((d) => d.id === step.learning!.diagramIds[0])!.title,
  );
});

test('知识主题完整 HTML 断网冷启动，教学归纳与新字段保留', async ({ browser }, info) => {
  const project = validateProject({
    ...fixture,
    sourceKind: 'authored',
    materialType: 'knowledge',
  });
  const html = embedProject(await readFile('dist-portable/index.html', 'utf8'), project);
  const file = info.outputPath('learning-offline.html');
  await writeFile(file, html);
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  const page = await context.newPage();
  const external: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await context.route(/^(https?|wss?):/, (r) => {
    external.push(r.request().url());
    return r.abort();
  });
  await page.goto(pathToFileURL(file).href);
  await expect(page.locator('.diagram-heading')).toContainText('教学归纳');
  await expect(page.locator('.diagram-selector')).toContainText('主题全景');
  await page.getByRole('tab', { name: /^知识点/ }).click();
  await expect(page.getByRole('region', { name: '机制与反例' })).toContainText('关键机制与反例');
  await expect(page.getByRole('region', { name: '实际任务' })).toBeVisible();
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
  await context.close();
});
