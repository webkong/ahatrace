export function jitterTTL(base: number, spread: number): number {
  // 随机 TTL 分散多个 Key 的到期时间，不合并同一个 Key 的请求。
  return base + Math.floor(Math.random() * (spread + 1));
}
