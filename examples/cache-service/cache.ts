import { readProduct } from './database';
import { jitterTTL } from './ttl';
const values = new Map<string, { value: string; expires: number }>();
const inFlight = new Map<string, Promise<string>>();

export async function loadSingleflight(key: string): Promise<string> {
  const cached = values.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  const running = inFlight.get(key);
  if (running) return running;
  const pending = readProduct(key)
    .then((value) => {
      values.set(key, { value, expires: Date.now() + jitterTTL(60000, 30000) });
      return value;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}
