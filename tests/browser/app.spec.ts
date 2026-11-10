import { test, expect } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import type { Project } from '../../src/core/project';
const documentFixture = JSON.parse(
  await readFile('examples/payment-retry.ahatrace.json', 'utf8'),
) as Project;
const cacheFixture = JSON.parse(
  await readFile('examples/cache-project.ahatrace.json', 'utf8'),
) as Project;

test('多知识点节点可按当前概念或已追踪路径导出 JSON，正文遵循选择', async ({ page }, testInfo) => {
  const material = structuredClone(cacheFixture);
  material.nodes.find((node) => node.id === 'file:cache.ts')!.conceptIds.push('retry');
  await page.goto('/');
  await page.getByRole('button', { name: '导入项目', exact: true }).click();
  await page.locator('.paste-details summary').click();
  await page.getByLabel('项目 JSON').fill(JSON.stringify(material));
  await page.getByRole('button', { name: '打开材料', exact: true }).click();
  await page.getByRole('tab', { name: /知识点/ }).click();
  await page.getByRole('button', { name: '导出 / 分享' }).click();
  await page.getByLabel('分享范围').selectOption('concept');
  const conceptDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 JSON', exact: true }).click();
  const conceptFile = testInfo.outputPath('concept.json');
  await (await conceptDownload).saveAs(conceptFile);
  const conceptShare = JSON.parse(await readFile(conceptFile, 'utf8')) as Project;
  expect(conceptShare.concepts.map((concept) => concept.id)).toEqual(['singleflight']);
  expect(conceptShare.nodes.find((node) => node.id === 'file:cache.ts')?.conceptIds).toEqual([
    'singleflight',
  ]);
  expect(conceptShare.sources.every((source) => !source.content)).toBe(true);
  await page.getByRole('tab', { name: '项目地图', exact: true }).click();
  await page.getByLabel('路径起点').selectOption('file:main.ts');
  await page.getByLabel('路径终点').selectOption('file:database.ts');
  await page.getByRole('button', { name: '追踪', exact: true }).click();
  await page.getByRole('button', { name: '导出 / 分享' }).click();
  await page.getByLabel('分享范围').selectOption('path');
  await page.getByRole('checkbox', { name: /附带源文件正文/ }).check();
  const pathDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 JSON', exact: true }).click();
  const pathFile = testInfo.outputPath('path.json');
  await (await pathDownload).saveAs(pathFile);
  const pathShare = JSON.parse(await readFile(pathFile, 'utf8')) as Project;
  expect(pathShare.nodes.map((node) => node.id).sort()).toEqual(
    ['file:main.ts', 'file:api.ts', 'file:cache.ts', 'file:database.ts'].sort(),
  );
  expect(pathShare.sources.some((source) => source.content.includes('inFlight'))).toBe(true);
  expect(
    pathShare.edges.every(
      (edge) =>
        pathShare.nodes.some((node) => node.id === edge.source) &&
        pathShare.nodes.some((node) => node.id === edge.target),
    ),
  ).toBe(true);
});

test('阅读进度、深度、主题和便签刷新后保留，清除后恢复默认', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '阅读路径', exact: true }).click();
  await page.getByRole('button', { name: '理解了，继续' }).click();
  await page.getByRole('button', { name: /为你的理解调整/ }).click();
  await page.getByLabel('阅读深度').selectOption('deep');
  await page.getByLabel('已经知道什么').fill('理解 Promise');
  await page.getByRole('button', { name: '保存并继续' }).click();
  await page.getByRole('button', { name: '切换深色主题' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: /为你的理解调整/ })).toContainText('深入代码');
  await page.getByRole('tab', { name: '阅读路径', exact: true }).click();
  await expect(page.locator('.tour-index button.done')).toHaveCount(1);
  await page.getByRole('button', { name: /为你的理解调整/ }).click();
  await expect(page.getByLabel('已经知道什么')).toHaveValue('理解 Promise');
  await page.getByRole('button', { name: '清除学习记录' }).click();
  await page.getByRole('button', { name: '保存并继续' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: /为你的理解调整/ })).toContainText('循序学习');
  await page.getByRole('tab', { name: '阅读路径', exact: true }).click();
  await expect(page.locator('.tour-index button.done')).toHaveCount(0);
});

test('旧品牌的主题和学习记录迁移，清除后的新记录优先于旧记录', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '阅读路径', exact: true }).click();
  await page.getByRole('button', { name: '理解了，继续' }).click();
  await page.getByRole('button', { name: /为你的理解调整/ }).click();
  await page.getByLabel('已经知道什么').fill('旧版保存的 Promise 笔记');
  await page.getByRole('button', { name: '保存并继续' }).click();
  await page.getByRole('button', { name: '切换深色主题' }).click();
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage).filter((key) => key.startsWith('ahatrace:'))) {
      localStorage.setItem(key.replace(/^ahatrace:/, 'wanxing:'), localStorage.getItem(key)!);
      localStorage.removeItem(key);
    }
  });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('tab', { name: '阅读路径', exact: true }).click();
  await expect(page.locator('.tour-index button.done')).toHaveCount(1);
  await page.getByRole('button', { name: /为你的理解调整/ }).click();
  await expect(page.getByLabel('已经知道什么')).toHaveValue('旧版保存的 Promise 笔记');
  await page.getByRole('button', { name: '清除学习记录' }).click();
  await page.getByRole('button', { name: '保存并继续' }).click();
  await page.getByRole('button', { name: '切换浅色主题' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('tab', { name: '阅读路径', exact: true }).click();
  await expect(page.locator('.tour-index button.done')).toHaveCount(0);
  await page.getByRole('button', { name: /为你的理解调整/ }).click();
  await expect(page.getByLabel('已经知道什么')).not.toHaveValue('旧版保存的 Promise 笔记');
  expect(await page.evaluate(() => localStorage.getItem('wanxing:theme'))).toBe('dark');
});

test('禁止本地存储时阅读、参数操作与重置仍可用', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    for (const method of ['getItem', 'setItem'])
      Object.defineProperty(Storage.prototype, method, {
        value() {
          throw new DOMException('Storage disabled', 'SecurityError');
        },
      });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: '实验室', exact: true }).click();
  await page.getByRole('checkbox', { name: /合并同一个 Key/ }).uncheck();
  await expect(page.locator('.lab-metrics')).toContainText('12次');
  await page.getByRole('button', { name: '播放实验' }).click();
  await expect(page.getByRole('slider', { name: '实验进度', exact: true })).not.toHaveValue('0');
  await page.getByRole('button', { name: '重置时间线' }).click();
  await expect(page.getByRole('slider', { name: '实验进度', exact: true })).toHaveValue('0');
  await page.getByRole('button', { name: '恢复默认条件' }).click();
  await expect(page.getByRole('checkbox', { name: /合并同一个 Key/ })).toBeChecked();
  await expect(page.locator('.lab-metrics')).toContainText('1次');
  expect(errors).toEqual([]);
});

test('375 窄屏下所有内容页和实验参数可用，减少动态效果生效', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const motion = await page
    .locator('.graph-node')
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return { animation: style.animationName, transition: style.transitionDuration };
    });
  expect(motion).toEqual({ animation: 'none', transition: '0s' });
  for (const label of ['阅读路径', '知识点 3', '实验室', '材料来源']) {
    await page.getByRole('tab', { name: label, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    if (label === '实验室') {
      for (const title of [/一次重建/, /超时之后/, /让过期时间/]) {
        await page.locator('.concept-selector').getByRole('button', { name: title }).click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          375,
        );
      }
    }
  }
  await page.getByRole('tab', { name: '项目地图', exact: true }).click();
  await page.getByRole('tab', { name: '项目地图', exact: true }).press('End');
  await expect(page.getByRole('tab', { name: '材料来源', exact: true })).toBeFocused();
});

test('地图 → 知识点 → 实验 → 迁移题 → 源码', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '看见知识，如何运转。' })).toBeVisible();
  await page.getByLabel('路径起点').selectOption('file:main.ts');
  await page.getByLabel('路径终点').selectOption('file:database.ts');
  await page.getByRole('button', { name: '追踪', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('4 个节点');
  await page.locator('.graph-node').filter({ hasText: 'cache.ts' }).click();
  await page.getByRole('button', { name: /一次重建，服务所有等待者 进入讲解/ }).click();
  await expect(page.getByRole('heading', { name: '一次重建，服务所有等待者' })).toBeVisible();
  await page.getByRole('button', { name: '动手改变条件' }).click();
  await expect(page.locator('.lab-metrics')).toContainText('1次');
  await page.getByRole('checkbox', { name: /合并同一个 Key/ }).uncheck();
  await expect(page.locator('.lab-metrics')).toContainText('12次');
  await page.getByRole('button', { name: '单步实验' }).click();
  await expect(page.locator('.frame-description')).toContainText('各自读取');
  await page.getByRole('radio', { name: /可能每个进程各 1 次/ }).check();
  await page.getByRole('button', { name: '检查理解' }).click();
  await expect(page.locator('.quiz-feedback')).toContainText('判断正确');
  await page.getByRole('tab', { name: '材料来源' }).click();
  await page
    .locator('.source-index')
    .getByRole('button', { name: 'cache.ts', exact: true })
    .click();
  await expect(page.locator('.code-view')).toContainText('inFlight');
  expect(errors).toEqual([]);
});

test('重试与 TTL 模型会随参数变化，材料导入有错误反馈', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: '实验室', exact: true }).click();
  await page
    .locator('.concept-selector')
    .getByRole('button', { name: /超时之后/ })
    .click();
  await expect(page.locator('.lab-metrics')).toContainText('3次');
  await page.getByRole('checkbox', { name: /服务端持久化幂等/ }).check();
  await expect(page.locator('.lab-metrics')).toContainText('1次');
  await page
    .locator('.concept-selector')
    .getByRole('button', { name: /让过期时间/ })
    .click();
  await page.getByRole('slider', { name: 'TTL 抖动上限', exact: true }).press('Home');
  await expect(
    page.locator('.lab-metrics').getByText('200', { exact: false }).first(),
  ).toBeVisible();
  await expect(page.locator('.experiment-conclusion')).toContainText('峰值为 200');
  await page.getByRole('button', { name: '导入项目', exact: true }).click();
  await page.locator('.paste-details summary').click();
  await page.getByLabel('项目 JSON').fill('{broken');
  await page.getByRole('button', { name: '打开材料', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('有效的 JSON');
});

test('外部图谱可以从 UI 导入，错误边不会静默接受', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '导入项目', exact: true }).click();
  await page.locator('.paste-details summary').click();
  await page
    .getByLabel('项目 JSON')
    .fill(JSON.stringify({ nodes: [{ id: 'a', label: '独立模块' }], links: [] }));
  await page.getByRole('button', { name: '打开材料', exact: true }).click();
  await expect(page.locator('.graph-node')).toHaveCount(1);
  await expect(page.locator('.graph-node')).toContainText('独立模块');
  await page.getByRole('tab', { name: /知识点/ }).click();
  await expect(page.getByRole('heading', { name: '还没有知识点讲解' })).toBeVisible();
});

test('纯文档材料沿用实验模板，无源码也能讲解、自测和查看来源', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '导入项目', exact: true }).click();
  await page.locator('.paste-details summary').click();
  await page.getByLabel('项目 JSON').fill(JSON.stringify(documentFixture));
  await page.getByRole('button', { name: '打开材料', exact: true }).click();
  await page.getByRole('tab', { name: /知识点/ }).click();
  await expect(
    page.getByRole('heading', { name: '支付响应丢失，怎样避免重复扣款？' }),
  ).toBeVisible();
  await page.getByRole('button', { name: '动手改变条件' }).click();
  await page.getByRole('checkbox', { name: /服务端持久化幂等/ }).check();
  await expect(page.locator('.lab-metrics')).toContainText('1次');
  await page.getByRole('tab', { name: '材料来源' }).click();
  await expect(page.locator('.code-view')).toContainText('原子去重');
});

test('导出 HTML 在全新离线上下文、禁用缓存、拦截外网后仍能冷启动和实验', async ({
  page,
  browser,
}, testInfo) => {
  await page.goto('/');
  await page.getByRole('button', { name: '导出 / 分享' }).click();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载离线 HTML' }).click();
  const download = await downloadEvent;
  const file = testInfo.outputPath('offline.html');
  await download.saveAs(file);
  const html = await readFile(file, 'utf8');
  expect(html).not.toMatch(/<script[^>]+src=/);
  expect(html).not.toContain('"content":"import { readProduct }');
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  const outbound: string[] = [];
  await context.route(/^https?:/, async (route) => {
    outbound.push(route.request().url());
    await route.abort();
  });
  await context.routeWebSocket(/.*/, (socket) => socket.close());
  const offline = await context.newPage();
  const cdp = await context.newCDPSession(offline);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const errors: string[] = [];
  offline.on('pageerror', (e) => errors.push(e.message));
  try {
    await offline.goto(pathToFileURL(file).href);
    await expect(offline.getByRole('heading', { name: '看见知识，如何运转。' })).toBeVisible();
    await offline.getByRole('tab', { name: '实验室', exact: true }).click();
    await offline.getByRole('checkbox', { name: /合并同一个 Key/ }).uncheck();
    await expect(offline.locator('.lab-metrics')).toContainText('12次');
    await offline.getByRole('button', { name: '单步实验' }).click();
    await expect(offline.locator('.frame-description')).toContainText('各自读取');
    await offline
      .locator('.concept-selector')
      .getByRole('button', { name: /超时之后/ })
      .click();
    await offline.getByRole('checkbox', { name: /服务端持久化幂等/ }).check();
    await expect(offline.locator('.lab-metrics')).toContainText('1次');
    await offline
      .locator('.concept-selector')
      .getByRole('button', { name: /让过期时间/ })
      .click();
    await offline.getByRole('slider', { name: 'TTL 抖动上限', exact: true }).press('Home');
    await expect(offline.locator('.experiment-conclusion')).toContainText('峰值为 200');
    await offline.getByRole('radio', { name: /单个热点 Key 到期/ }).check();
    await offline.getByRole('button', { name: '检查理解' }).click();
    await expect(offline.locator('.quiz-feedback')).toContainText('判断正确');
    expect(outbound).toEqual([]);
    expect(errors).toEqual([]);
    await mkdir('docs/screenshots', { recursive: true });
    await offline.screenshot({ path: 'docs/screenshots/offline-lab.png', fullPage: true });
    // 二次导出必须清空已渲染的 DOM，避免把刚查看的源文件或个人便签一起序列化。
    const privateProject = structuredClone(documentFixture);
    privateProject.sources[0].content += '\nPRIVATE-SOURCE-CONTENT-518';
    await offline.getByRole('button', { name: '导入项目', exact: true }).click();
    await offline.locator('.paste-details summary').click();
    await offline.getByLabel('项目 JSON').fill(JSON.stringify(privateProject));
    await offline.getByRole('button', { name: '打开材料', exact: true }).click();
    await offline.getByRole('button', { name: /为你的理解调整/ }).click();
    await offline.getByLabel('已经知道什么').fill('PRIVATE-LEARNING-NOTE-297');
    await offline.getByRole('button', { name: '保存并继续' }).click();
    await offline.getByRole('tab', { name: '材料来源' }).click();
    await expect(offline.locator('.code-view')).toContainText('PRIVATE-SOURCE-CONTENT-518');
    await offline.getByRole('button', { name: '导出 / 分享' }).click();
    const nextDownload = offline.waitForEvent('download');
    await offline.getByRole('button', { name: '下载离线 HTML' }).click();
    const nextFile = testInfo.outputPath('reexport.html');
    await (await nextDownload).saveAs(nextFile);
    const nextHtml = await readFile(nextFile, 'utf8');
    expect(nextHtml).not.toContain('PRIVATE-SOURCE-CONTENT-518');
    expect(nextHtml).not.toContain('PRIVATE-LEARNING-NOTE-297');
    const reopened = await context.newPage();
    await reopened.goto(pathToFileURL(nextFile).href);
    await expect(reopened.getByRole('heading', { name: '看见知识，如何运转。' })).toBeVisible();
    await reopened.getByRole('tab', { name: '材料来源' }).click();
    await expect(reopened.getByRole('heading', { name: '没有嵌入源文件正文' })).toBeVisible();
    expect(outbound).toEqual([]);
    expect(errors).toEqual([]);
    await writeFile(
      testInfo.outputPath('offline-receipt.json'),
      JSON.stringify(
        {
          coldStart: true,
          storage: 'new browser context',
          cacheDisabled: true,
          offline: true,
          externalRequests: outbound,
          consoleErrors: errors,
          operations: ['singleflight', 'step', 'retry-idempotency', 'ttl-jitter', 'quiz'],
        },
        null,
        2,
      ),
    );
  } finally {
    await context.close();
  }
});

for (const width of [375, 768, 1440])
  test(`宽度 ${width} 下页面不向外溢出，键盘可操作`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1050 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '看见知识，如何运转。' })).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      viewport: innerWidth,
    }));
    expect(dimensions.page).toBeLessThanOrEqual(dimensions.viewport);
    if (width === 1440) {
      await mkdir('docs/screenshots', { recursive: true });
      await page.screenshot({ path: 'docs/screenshots/project-map.png', fullPage: true });
    }
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: '跳转到主要内容' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    if (width === 375) {
      await page.getByRole('button', { name: '打开导航' }).click();
      await expect(page.getByRole('button', { name: '知因首页' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: '打开导航' })).toBeFocused();
      await page.getByRole('button', { name: '打开导航' }).press('Enter');
      await page
        .getByRole('navigation', { name: '主导航' })
        .getByRole('button', { name: '阅读路径', exact: true })
        .click();
      await expect(page.getByRole('heading', { name: '先找到请求的入口' })).toBeVisible();
    }
  });
