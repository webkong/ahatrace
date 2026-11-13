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
// Concrete task narration and evidence binding, kept in the reproducible example producer.
const cacheSource = p.sources.find((s) => s.path === 'cache.ts')!;
const sf = p.concepts.find((c) => c.id === 'singleflight')!;
p.concepts.forEach((c) => c.questions.forEach((q) => (q.kind = 'transfer')));
sf.questions.push({
  id: 'sf-understand',
  kind: 'recall',
  prompt: '同一进程同一 Key 的首个读取仍在进行，第二次读取通过什么复用工作？',
  options: ['等待 inFlight 中的 Promise', '只依靠尚未写入的缓存值', '自动加一把分布式锁'],
  answer: 0,
  explanation: 'cache.ts:9–10 先取 running 并直接返回；没有跨进程协调。',
});
sf.tasks = [
  {
    id: 'sf-trace-task',
    kind: 'understanding',
    prompt:
      '阅读 cache.ts，提交带真实行号的三个分支说明，并解释首次读取失败后下一次请求为何还能重试。',
    expectedOutcome:
      '区分已有值、已有 Promise、发起读取，并指出 finally 清理；不得宣称取消底层 I/O。',
    rubric: [
      { id: 'branches', criterion: '三个分支均有真实源码位置且条件正确。' },
      { id: 'cleanup', criterion: '说明失败时 finally 的清理及未保证底层取消。' },
    ],
  },
  {
    id: 'sf-transfer-task',
    kind: 'transfer',
    prompt:
      '为四个独立 worker 写出一个可复核的并发时间线，判断当前代码的回源次数边界，说明增加共享锁还须处理什么。',
    expectedOutcome:
      '每个进程内合并，最多每进程一次在途回源；共享锁需考虑超时、持有者故障和释放安全，不能仅用 Map 声称全局唯一。',
    rubric: [
      { id: 'process-boundary', criterion: '时间线区分各进程的 Map 与同 Key 请求。' },
      { id: 'failure-boundary', criterion: '说明共享协调的故障条件和当前代码未实现的部分。' },
    ],
  },
];
sf.mechanism = {
  problem: '缓存值尚未返回时，避免同进程同 Key 重复回源。',
  claims: [
    {
      id: 'sf-sharing',
      statement: '已有 running 时返回同一个 Promise；首个请求把 pending 放进 inFlight。',
      basis: 'source',
      sourceRefs: [{ sourceId: cacheSource.id, line: 9, endLine: 18 }],
      limitation: '仅进程内，同步发起读取且在途 Map 未被外部改动。',
    },
    {
      id: 'sf-cleanup',
      statement: '无论成功或失败都通过 finally 删除 inFlight 条目。',
      basis: 'source',
      sourceRefs: [{ sourceId: cacheSource.id, line: 16 }],
      limitation: '不证明底层数据库请求已取消，也不保证全局唯一。',
    },
  ],
  counterexample: {
    condition: '把同一个 Key 的请求分配到四个独立进程。',
    prediction: '每个进程可能各自回源一次。',
    reason: '模块级 Map 不能跨进程共享。',
  },
  transferQuestionIds: ['sf-transfer'],
  validation: {
    method: 'teaching-model',
    result: '固定参数下对照请求合并前后回源数，结果随 guide/finalize 复算。',
    limitation: '模型仅示范同进程同 Key 合并；并未运行真实数据库或验证生产性能。',
  },
};
for (const s of p.tour) {
  const source = p.sources.find((source) => s.nodeIds.some((id) => id === `file:${source.path}`))!;
  if (!['start', 'api', 'cache'].includes(s.id)) continue;
  s.sourceRefs = [
    { sourceId: source.id, line: 1, endLine: source.content.trimEnd().split('\n').length },
  ];
  s.learning = {
    view: s.id === 'start' ? 'structure' : s.id === 'api' ? 'business' : 'mechanism',
    audience: 'newcomer',
    question: s.title,
    diagramIds: [s.id === 'start' || s.id === 'api' ? 'cache-architecture' : 'cache-read-flow'],
    prerequisites: [],
    example:
      s.id === 'cache'
        ? '两个相隔 1ms 的同 Key 请求等待同一份读取结果。'
        : '请求商品详情：从 handleRequest 的 key 走到缓存再到读取。',
    checkpoint:
      s.id === 'cache'
        ? '指出命中值、等待在途任务、发起回源三个分支的条件。'
        : '在源码中标出 key 的输入、传递和结果返回位置。',
  };
}
p.tour.push({
  id: 'expert-cache',
  title: '共享 Promise 的失效与进程边界',
  description: '检查异常清理能否允许下一次读取，并分析多实例时为什么还会重复回源。',
  nodeIds: ['file:cache.ts'],
  conceptId: 'singleflight',
  sourceRefs: [{ sourceId: cacheSource.id, line: 9, endLine: 18 }],
  learning: {
    view: 'mechanism',
    audience: 'experienced',
    question: 'finally 何时释放在途状态？跨进程还能合并吗？',
    diagramIds: ['shared-promise-sequence'],
    prerequisites: [],
    example: '首次数据库读取拒绝后重试；再把同 Key 分散到四个 worker。',
    checkpoint: '分别解释失败后的清理和多进程 Map 隔离，不把重试或 singleflight 说成全局幂等。',
  },
});
await writeFile(
  'examples/learning-project.ahatrace.json',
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
