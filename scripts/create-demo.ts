import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { scanRepository } from '../src/node/scanner';
import { conceptCatalog } from '../src/content/concepts';
import { validateProject } from '../src/core/project';
import { applyDiagrams } from '../src/core/diagrams';
let p = await scanRepository('examples/cache-service');
p.title = '一条请求的缓存之旅';
p.description =
  '从 API 到缓存、从在途任务到数据库，用真实代码和三个交互实验，理解并发、重试与过期。';
p.sourceKind = 'sample';
p.concepts = conceptCatalog(
  Object.fromEntries(
    [
      ['singleflight', 'cache.ts'],
      ['retry', 'retry.ts'],
      ['ttl', 'ttl.ts'],
    ].map(([key, file]) => [key, p.sources.filter((s) => s.path === file).map((s) => s.id)]),
  ),
);
for (const node of p.nodes)
  for (const c of p.concepts)
    if (node.sourceIds.some((s) => c.sourceIds.includes(s))) node.conceptIds.push(c.id);
const step = (
  id: string,
  title: string,
  description: string,
  file: string,
  conceptId?: string,
) => ({ id, title, description, nodeIds: [`file:${file}`], ...(conceptId ? { conceptId } : {}) });
p.tour = [
  step(
    'start',
    '先找到请求的入口',
    'handleRequest 接收商品 ID，把工作交给 API 层。先看职责，再深入细节。',
    'main.ts',
  ),
  step(
    'api',
    '请求怎样走向缓存？',
    'getProduct 在读取失败时进行退避重试。这里重试读取，不能无条件用于写操作。',
    'api.ts',
    'retry',
  ),
  step(
    'cache',
    '最容易忽略的并发窗口',
    '缓存未命中时，inFlight 保存同一个 Key 的 Promise，让重复请求等待同一次回源。',
    'cache.ts',
    'singleflight',
  ),
  step(
    'db',
    '真正昂贵的工作发生在哪里',
    'readProduct 模拟一次 120 ms 的数据库读取。单步实验关注回源次数，不把示意延迟当生产测量。',
    'database.ts',
  ),
  step(
    'ttl',
    '从一个 Key，看向一组 Key',
    '随机 TTL 分散不同 Key 的到期时刻。它与 single-flight 互补，而不是互相替代。',
    'ttl.ts',
    'ttl',
  ),
];
p.warnings = [
  '这是可核查的教学样例，源码在 examples/cache-service；数据库和实验时间均为示意，不代表生产实测。',
];
p = applyDiagrams(p, JSON.parse(await readFile('examples/cache-diagrams.json', 'utf8')));
await writeFile(
  'examples/cache-project.ahatrace.json',
  JSON.stringify(validateProject(p), null, 2) + '\n',
);
console.log(
  `已生成样例：${p.nodes.length} 节点 / ${p.edges.length} 关系 / ${p.concepts.length} 实验`,
);
const note = await readFile('examples/payment-retry.md', 'utf8');
const payment = validateProject({
  schemaVersion: 1,
  id: 'document-payment-retry',
  title: '一次支付请求的重试边界',
  description: '直接从一份机制说明制作讲解，复用响应超时与幂等实验，无需项目源码。',
  revision: 'document-v1',
  createdAt: p.createdAt,
  sourceKind: 'authored',
  sources: [
    {
      id: 'payment-note',
      path: 'payment-retry.md',
      language: 'md',
      content: note,
      hash: createHash('sha256').update(note).digest('hex'),
      startLine: 1,
    },
  ],
  nodes: [],
  edges: [],
  concepts: [
    {
      id: 'payment-retry',
      title: '支付响应丢失，怎样避免重复扣款？',
      summary:
        '客户端没有收到结果，不能据此推断服务端没有扣款。用同一业务幂等键，让重试读取同一次操作的结果。',
      goal: '能区分“客户端超时”与“服务端未执行”，并说明原子去重和结果保存为何必要。',
      prerequisites: [],
      misconception:
        '生成一个请求 ID 本身不会自动防重复；服务端必须把唯一约束、业务提交与结果记录作为一致的处理流程。',
      explanation: [
        {
          title: '不确定的只是响应',
          body: '本案例假设扣款已立即提交，延迟的是返回结果。客户端超时后重试，服务端可能再次收到相同业务操作。',
        },
        {
          title: '让重试保持同一身份',
          body: '对同一业务操作复用同一个幂等键。服务端原子去重，已有结果时返回原结果；不要每次重试都生成新键。',
        },
        {
          title: '明确一致性边界',
          body: '示意实验假定幂等记录持久且业务提交原子化。跨系统扣款、记录过期、处理中请求和对账需要另外设计，不能由本实验直接推导。',
        },
      ],
      experiment: 'retry',
      sourceIds: ['payment-note'],
      questions: [
        {
          id: 'payment-transfer',
          prompt: '同一笔业务每次重试都生成新幂等键，即使服务端按键去重，还能保证只扣款一次吗？',
          options: ['能，只要请求都带键', '不能，新键可能被当作新的业务操作'],
          answer: 1,
          explanation:
            '原子去重只能识别相同身份。必须为同一笔业务复用同一键，并在服务端保证去重记录和业务效果的一致性。',
        },
      ],
    },
  ],
  tour: [
    {
      id: 'read-note',
      title: '先分清业务提交与响应返回',
      description: '从文档机制进入实验，调整响应延迟、超时和持久幂等。',
      nodeIds: [],
      conceptId: 'payment-retry',
    },
  ],
  warnings: ['这是仅从自有说明文档制作的教学材料；不连接支付系统，也不验证真实扣款。'],
});
await writeFile('examples/payment-retry.ahatrace.json', JSON.stringify(payment, null, 2) + '\n');
console.log('已生成纯文档样例：支付重试 / 复用 retry 模板');
