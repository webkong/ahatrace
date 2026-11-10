// Optional adapter. SVG delivery has no browser dependency and never downloads a browser.
export async function renderDiagramPngs(files: { svg: string }[]): Promise<Buffer[]> {
  let browser;
  try {
    const { chromium } = await import('@playwright/test');
    browser = await chromium.launch();
  } catch {
    throw new Error(
      'PNG 预览需要本机已有 Playwright Chromium；可安装浏览器后重试，或省略 --png 交付 SVG',
    );
  }
  try {
    const context = await browser.newContext({
      offline: true,
      javaScriptEnabled: false,
      serviceWorkers: 'block',
    });
    await context.route(/^https?:/, (route) => route.abort());
    const page = await context.newPage();
    const output: Buffer[] = [];
    for (const file of files) {
      await page.setContent(
        `<html><head><meta charset="utf-8"></head><body style="margin:0">${file.svg}</body></html>`,
      );
      output.push(await page.locator('svg').screenshot());
    }
    return output;
  } finally {
    await browser.close();
  }
}
