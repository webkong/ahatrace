import { chromium } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

// 验证真正交付的文件，而非仅检查构建模板是否包含内联资源。
const browser = await chromium.launch();
const receipts = [];
try {
  for (const name of ['ahatrace-demo', 'singleflight', 'retry', 'ttl', 'payment-retry']) {
    const file = path.resolve('dist-examples', `${name}.html`);
    const content = await readFile(file);
    const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
    const outbound = [],
      errors = [];
    await context.route(/^https?:/, async (route) => {
      outbound.push(route.request().url());
      await route.abort();
    });
    await context.routeWebSocket(/.*/, (socket) => socket.close());
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await page.goto(pathToFileURL(file).href);
    await page.getByRole('heading', { name: '看见知识，如何运转。' }).waitFor();
    await page.getByRole('tab', { name: '实验室', exact: true }).click();
    if (name === 'ttl') {
      await page
        .locator('.concept-selector')
        .getByRole('button', { name: /让过期时间/ })
        .click();
      await page.getByRole('slider', { name: 'TTL 抖动上限', exact: true }).press('Home');
      assert.match(await page.locator('.experiment-conclusion').innerText(), /峰值为 200/);
    } else if (['retry', 'payment-retry'].includes(name)) {
      await page.getByRole('checkbox', { name: /服务端持久化幂等/ }).check();
      assert.match(await page.locator('.lab-metrics').innerText(), /业务副作用\s*1/);
    } else {
      await page.getByRole('checkbox', { name: /合并同一个 Key/ }).uncheck();
      assert.match(await page.locator('.lab-metrics').innerText(), /数据库查询\s*12/);
    }
    assert.deepEqual(outbound, []);
    assert.deepEqual(errors, []);
    receipts.push({
      file: `dist-examples/${name}.html`,
      bytes: content.length,
      sha256: createHash('sha256').update(content).digest('hex'),
      coldStart: true,
      storage: 'new browser context',
      cacheDisabled: true,
      offline: true,
      externalRequests: outbound,
      pageErrors: errors,
      parameterOperation: 'passed',
    });
    await context.close();
  }
  await mkdir('.local/verification', { recursive: true });
  await writeFile(
    '.local/verification/deliverables.json',
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        browser: await browser.version(),
        artifacts: receipts,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`五份离线材料冷启动与参数操作通过；收据：.local/verification/deliverables.json`);
} finally {
  await browser.close();
}
