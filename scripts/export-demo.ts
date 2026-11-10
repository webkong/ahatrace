import { readFile } from 'node:fs/promises';
import { importProject } from '../src/core/importers';
import { parseProjectJSON } from '../src/core/project';
import { embedProject, scopeProject } from '../src/core/delivery';
import { writeAtomic } from '../src/node/files';

const template = await readFile('dist-portable/index.html', 'utf8');
const cache = importProject(
  parseProjectJSON(await readFile('examples/cache-project.ahatrace.json', 'utf8')),
);
for (const [file, scope] of [
  ['ahatrace-demo', { kind: 'project' }],
  ['singleflight', { kind: 'concept', id: 'singleflight' }],
  ['retry', { kind: 'concept', id: 'retry' }],
  ['ttl', { kind: 'concept', id: 'ttl' }],
] as const) {
  await writeAtomic(
    `dist-examples/${file}.html`,
    embedProject(template, scopeProject(cache, scope, true)),
  );
}
const payment = importProject(
  parseProjectJSON(await readFile('examples/payment-retry.ahatrace.json', 'utf8')),
);
await writeAtomic('dist-examples/payment-retry.html', embedProject(template, payment));
console.log('已导出完整案例、三个知识点及纯文档案例，共 5 份离线 HTML，位于 dist-examples/。');
