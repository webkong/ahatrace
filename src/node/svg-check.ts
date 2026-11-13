/** Actual font bounds inspection. Uses an installed browser, never downloads one or requests remote assets. */
export async function inspectSvgFiles(files: { svg: string; name: string }[], png = false) {
  const { chromium } = await import('@playwright/test').catch(() => {
    throw new Error(
      '实际字形/PNG 验收需要可选 @playwright/test 与已有 Chromium；发行安装目录可显式 npm install --no-save @playwright/test，再按其文档准备浏览器。无浏览器可用 guide，收据明确 skipped；不会自动安装。',
    );
  });
  let browser;
  try {
    browser = await chromium.launch();
  } catch {
    throw new Error(
      '实际渲染验收需要本机已有 Playwright Chromium；未自动安装。guide 可作无浏览器兼容导出，收据会明确跳过此项。',
    );
  }
  try {
    const context = await browser.newContext({
      offline: true,
      javaScriptEnabled: false,
      serviceWorkers: 'block',
    });
    await context.route('**/*', (r) => r.abort());
    const page = await context.newPage();
    const output: Buffer[] = [];
    const checks: { file: string; texts: number; status: 'passed' }[] = [];
    for (const file of files) {
      await page.setContent(
        `<html><head><meta charset="utf-8"></head><body style="margin:0">${file.svg}</body></html>`,
      );
      await page.evaluate(() => document.fonts.ready);
      const inspected = await page.locator('svg').evaluate((svg) => {
        const issues: string[] = [];
        const canvas = svg.getBoundingClientRect();
        for (const text of svg.querySelectorAll('text')) {
          const b = text.getBoundingClientRect();
          if (
            b.x < canvas.x - 1 ||
            b.y < canvas.y - 1 ||
            b.x + b.width > canvas.x + canvas.width + 1 ||
            b.y + b.height > canvas.y + canvas.height + 1
          )
            issues.push(`画布文字越界：${text.textContent}`);
          const node = text.closest('[data-node], [data-node-id]');
          const rect = node?.querySelector('rect');
          if (rect) {
            const n = rect.getBoundingClientRect();
            if (
              b.x < n.x - 1 ||
              b.y < n.y - 1 ||
              b.x + b.width > n.x + n.width + 1 ||
              b.y + b.height > n.y + n.height + 1
            )
              issues.push(`节点文字越界：${text.textContent}`);
          }
          const label =
            svg.getAttribute('data-renderer') === 'archify'
              ? text.closest('[data-edge-key]')
                ? text.parentElement?.querySelector<SVGRectElement>(':scope > rect')
                : null
              : text.closest('[data-edge-label]')?.querySelector('rect');
          if (label) {
            const n = label.getBoundingClientRect();
            if (
              b.x < n.x - 1 ||
              b.y < n.y - 1 ||
              b.x + b.width > n.x + n.width + 1 ||
              b.y + b.height > n.y + n.height + 1
            )
              issues.push(`连线标签文字越界：${text.textContent}`);
          }
        }
        if (!svg.querySelector('text')) issues.push('图中没有可检查的文字');
        return { issues, texts: svg.querySelectorAll('text').length };
      });
      if (inspected.issues.length) throw new Error(`${file.name}：${inspected.issues.join('；')}`);
      checks.push({ file: file.name, texts: inspected.texts, status: 'passed' });
      if (png) output.push(await page.locator('svg').screenshot({ animations: 'disabled' }));
    }
    return { checks, pngs: png ? output : undefined };
  } finally {
    await browser.close();
  }
}
