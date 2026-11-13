export interface Frame {
  time: number;
  label: string;
  database: number;
  waiting: number;
  completed: number;
  state: string;
}
export interface Simulation {
  frames: Frame[];
  metrics: { label: string; value: string; unit: string }[];
  summary: string;
  assumptions: string[];
}
const bounded = (value: number, min: number, max: number) => {
  if (!Number.isFinite(value)) throw new Error('参数必须是有限数字');
  return Math.max(min, Math.min(max, Math.round(value)));
};
export function simulateSingleflight(input: {
  concurrency: number;
  duration: number;
  enabled: boolean;
}): Simulation {
  const n = bounded(input.concurrency, 1, 100);
  const duration = bounded(input.duration, 10, 1000);
  const reads = input.enabled ? 1 : n;
  return {
    frames: [
      {
        time: 0,
        label: `${n} 个请求同时遇到缓存未命中`,
        database: 0,
        waiting: n,
        completed: 0,
        state: 'miss',
      },
      {
        time: 1,
        label: input.enabled
          ? '一个请求成为重建者，其余等待同一个 Promise'
          : '每个请求各自读取数据库',
        database: reads,
        waiting: input.enabled ? n - 1 : 0,
        completed: 0,
        state: 'loading',
      },
      {
        time: duration,
        label: '查询完成，结果写入缓存',
        database: reads,
        waiting: 0,
        completed: n,
        state: 'filled',
      },
      {
        time: duration + 1,
        label: input.enabled
          ? '这一批请求共享结果；后续请求命中缓存'
          : '这一批请求分别完成回源；后续请求命中缓存',
        database: reads,
        waiting: 0,
        completed: n,
        state: 'done',
      },
    ],
    metrics: [
      { label: '数据库查询', value: String(reads), unit: '次' },
      { label: '这一批请求', value: String(n), unit: '个' },
      { label: '重建耗时', value: String(duration), unit: 'ms' },
    ],
    summary: input.enabled
      ? `同一进程、同一个 Key 的 ${n} 个并发请求，合并为 1 次回源。`
      : `${n} 个并发请求各回源一次；请求增多会增加数据库压力。`,
    assumptions: [
      '只模拟同一进程、同一个 Key 的并发未命中；不提供分布式互斥。',
      '所有请求同时到达，数据库查询固定耗时且不计排队；实际系统不保证相同延迟。',
      '重建错误应清理在途状态；这里的时间线只展示成功重建。',
    ],
  };
}
export function simulateRetry(input: {
  attempts: number;
  timeout: number;
  latency: number;
  idempotent: boolean;
}): Simulation {
  const attempts = bounded(input.attempts, 1, 5);
  const timeout = bounded(input.timeout, 50, 1000);
  const latency = bounded(input.latency, 20, 2000);
  const frames: Frame[] = [];
  let clock = 0;
  let effects = 0;
  const actualAttempts = latency <= timeout ? 1 : attempts;
  for (let i = 0; i < actualAttempts; i++) {
    const start = clock;
    frames.push({
      time: start,
      label: `第 ${i + 1} 次发送${input.idempotent ? '（复用同一个幂等键）' : ''}`,
      database: effects,
      waiting: 1,
      completed: 0,
      state: 'request',
    });
    effects = input.idempotent ? 1 : i + 1;
    const waited = Math.min(timeout, latency);
    frames.push({
      time: start + waited,
      label: latency > timeout ? '客户端超时，但服务端仍可能已提交副作用' : '客户端收到成功响应',
      database: effects,
      waiting: 0,
      completed: latency <= timeout ? 1 : 0,
      state: latency > timeout ? 'timeout' : 'success',
    });
    clock += waited + (latency > timeout ? 100 * 2 ** i : 0);
  }
  return {
    frames,
    metrics: [
      { label: '发送尝试', value: String(actualAttempts), unit: '次' },
      { label: '业务副作用', value: String(effects), unit: '次' },
      { label: '客户端确认成功', value: latency <= timeout ? '是' : '否', unit: '' },
    ],
    summary:
      latency > timeout
        ? `超时不等于服务端失败。${input.idempotent ? '持久化幂等记录使重复请求共享同一次操作。' : `重试可能造成 ${effects} 次重复副作用。`}`
        : '响应在超时前返回，因此不发生重试。',
    assumptions: [
      '示意模型：每次请求立即到达服务端并提交，只有响应延迟；延迟不表示业务计算时间。',
      '假定幂等键对应的结果持久保存、重复请求原子去重；仅在客户端生成键不够。',
      '采用 100 ms 起始指数退避；不模拟网络随机丢包、抖动和幂等记录过期。',
    ],
  };
}
export function simulateTTL(input: { keys: number; jitter: number; seed: number }): Simulation {
  const keys = bounded(input.keys, 10, 1000);
  const jitter = bounded(input.jitter, 0, 30);
  let seed = bounded(input.seed, 1, 2147483646);
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const buckets = Array<number>(31).fill(0);
  for (let i = 0; i < keys; i++) buckets[jitter === 0 ? 0 : Math.floor(random() * (jitter + 1))]++;
  const peak = Math.max(...buckets);
  return {
    frames: buckets.map((count, i) => ({
      time: 60 + i,
      label: `${60 + i} 秒：${count} 个 Key 到期并触发首次读取`,
      database: count,
      waiting: 0,
      completed: buckets.slice(0, i + 1).reduce((a, b) => a + b, 0),
      state: 'expiration',
    })),
    metrics: [
      { label: '峰值回源', value: String(peak), unit: '次 / 秒' },
      { label: '总回源', value: String(keys), unit: '次' },
      { label: '分散窗口', value: String(jitter + 1), unit: '秒' },
    ],
    summary: `抖动把 ${keys} 个 Key 的到期时间分散到 ${jitter + 1} 个秒桶，峰值为 ${peak}。总回源次数不变。`,
    assumptions: [
      '假定所有 Key 初始 TTL 为 60 秒，每个 Key 到期当秒恰好有一次访问并重建。',
      '均匀整数抖动范围为 0 到所选上限，使用固定种子，可重复计算。',
      '这不是生产请求预测；随机 TTL 不消除单个热点 Key 的击穿，也不减少此模型的总回源。',
    ],
  };
}
