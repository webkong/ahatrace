import { readFile, writeFile, mkdir } from 'node:fs/promises';
const html = await readFile('dist-portable/index.html', 'utf8');
if (!html.includes('id="ahatrace-data"')) throw new Error('离线模板缺少数据入口');
for (const target of ['public', 'dist']) {
  await mkdir(target, { recursive: true });
  await writeFile(`${target}/portable.html`, html);
}
console.log('离线模板已供开发和生产预览使用。');
