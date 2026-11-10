import { loadSingleflight } from './cache';
import { withRetry } from './retry';

export async function getProduct(id: string): Promise<string> {
  // 此处重试的是读取操作；不能把同一策略无条件套在付款等写入操作上。
  return withRetry(() => loadSingleflight(id));
}
