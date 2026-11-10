import type { Concept } from '../core/project';
export function conceptCatalog(sourceIds: Record<string, string[]> = {}): Concept[] {
  return [
    {
      id: 'singleflight',
      title: '一次重建，服务所有等待者',
      summary: '同一个热点 Key 过期时，合并重复的回源请求，避免把并发直接传给数据库。',
      goal: '能解释并发缓存未命中为何放大回源，以及 single-flight 的作用和进程边界。',
      prerequisites: [],
      misconception:
        '“缓存存在就能保护数据库”并不总成立。热点 Key 过期的瞬间，每个请求都可能看到相同的未命中。',
      explanation: [
        {
          title: '问题发生在结果回来之前',
          body: '第一个请求开始查数据库时，缓存里仍没有值。其余请求在这段时间到达，也会各自发起查询。问题是重复工作，不是普通的缓存命中率。',
        },
        {
          title: '共享的不是缓存，而是在途任务',
          body: '在请求开始前保存一个以 Key 索引的 Promise。后来的请求等待它。成功后写缓存；无论成功失败都清理在途记录，避免后续永远等待错误结果。',
        },
        {
          title: '它有清晰的边界',
          body: '进程内 Map 不能跨实例协调，也不能解决不存在 Key 的恶意查询。分布式互斥、空值缓存和过期时间抖动分别针对不同问题。',
        },
      ],
      experiment: 'singleflight',
      sourceIds: sourceIds.singleflight ?? [],
      questions: [
        {
          id: 'sf-transfer',
          prompt:
            '四个进程各有请求同时遇到同一个热点 Key 未命中。每个进程仅在自己的 inFlight Map 内合并请求，此时可能发生几次回源？',
          options: ['一定只有 1 次', '可能每个进程各 1 次，共 4 次', '一定等于请求数'],
          answer: 1,
          explanation:
            '进程内的在途 Map 彼此隔离。单进程的合并不等于全局合并，需要另外设计跨实例协调。',
        },
      ],
    },
    {
      id: 'retry',
      title: '超时之后，真的失败了吗？',
      summary:
        '响应没有按时回来，不代表操作没有完成。通过重试与幂等，理解客户端状态和服务端状态的差别。',
      goal: '能区分响应超时与操作失败，并说明持久化幂等记录为何能避免重复副作用。',
      prerequisites: [],
      misconception: '“超时了就放心重试”会让扣款、下单等非幂等操作被执行多次。',
      explanation: [
        {
          title: '两边的时钟不共享结论',
          body: '客户端计时结束，只能说明没有及时获得确认。服务端可能尚未处理、正在处理，也可能已经提交结果，只是响应仍在路上。',
        },
        {
          title: '退避减少压力，不保证去重',
          body: '指数退避延长连续重试间隔，降低重试带来的压力。即使等待很久，重复提交同一个非幂等操作仍可能产生重复副作用。',
        },
        {
          title: '幂等需要服务端共同参与',
          body: '同一个逻辑操作复用同一个幂等键，服务端原子地保存处理结果并返回它。键的作用域、过期策略、错误恢复和并发去重都需要明确。',
        },
      ],
      experiment: 'retry',
      sourceIds: sourceIds.retry ?? [],
      questions: [
        {
          id: 'retry-transfer',
          prompt: '一次付款超时后，客户端每次重试都生成一个全新幂等键，可以防止重复扣款吗？',
          options: [
            '可以，只要带了键',
            '不可以，同一逻辑操作必须复用同一个键',
            '可以，指数退避会自动去重',
          ],
          answer: 1,
          explanation:
            '不同键会被服务端视为不同操作。幂等需要同一操作复用同一键，并在服务端可靠地保存和查询结果。',
        },
      ],
    },
    {
      id: 'ttl',
      title: '让过期时间，不再挤在同一秒',
      summary: '给多个 Key 的 TTL 加入随机抖动，观察回源峰值如何被分散，以及哪些问题仍然存在。',
      goal: '能解释 TTL 抖动改变的是到期分布，而不是总工作量，也不能独自解决单个热点 Key 的击穿。',
      prerequisites: ['singleflight'],
      misconception: '“随机 TTL 会减少数据库总查询次数”是误解。这个实验只分散工作发生的时间。',
      explanation: [
        {
          title: '相同到期时间会聚集工作',
          body: '批量写入的一组缓存如果使用相同 TTL，可能同时到期。到期后集中访问会形成回源峰值，而平均请求量会掩盖这个瞬间。',
        },
        {
          title: '抖动把到期点拉开',
          body: '在基础 TTL 上叠加有界随机量，让不同 Key 分布到不同时间桶。保持随机种子不变，可以公平比较不同抖动范围。',
        },
        {
          title: '分散多个 Key，保护不了单个热点',
          body: '一个热点 Key 无论何时到期，都可能有大量并发请求。它需要合并重建等单 Key 保护；抖动与 single-flight 可以结合使用。',
        },
      ],
      experiment: 'ttl',
      sourceIds: sourceIds.ttl ?? [],
      questions: [
        {
          id: 'ttl-transfer',
          prompt: '1000 个 Key 加入随机 TTL 后，为什么仍然需要 single-flight？',
          options: [
            '抖动会让所有 Key 一起过期',
            '单个热点 Key 到期时仍可能有大量并发回源',
            '随机数会让缓存失去内容',
          ],
          answer: 1,
          explanation:
            '抖动降低多个 Key 同时过期的概率，但一个 Key 内部的并发没有被合并。两种机制解决不同维度的问题。',
        },
      ],
    },
  ];
}
