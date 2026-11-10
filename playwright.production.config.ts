import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// 单独启动生产预览，避免把复用的开发服务当作生产构建验收。
export default defineConfig({
  ...base,
  outputDir: 'test-results-production',
  use: { ...base.use, baseURL: 'http://127.0.0.1:4187' },
  webServer: {
    command: 'npm run preview -- --port 4187 --strictPort',
    url: 'http://127.0.0.1:4187',
    reuseExistingServer: false,
  },
});
