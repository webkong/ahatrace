import { z } from 'zod';
import { simulateSingleflight, simulateRetry, simulateTTL } from './experiments';

const integer = (min: number, max: number) => z.number().int().min(min).max(max);
const singleflight = z
  .object({
    concurrency: integer(1, 100).default(12),
    duration: integer(10, 1000).default(120),
    enabled: z.boolean().default(true),
  })
  .strict();
const retry = z
  .object({
    attempts: integer(1, 5).default(3),
    timeout: integer(50, 1000).default(200),
    latency: integer(20, 2000).default(450),
    idempotent: z.boolean().default(false),
  })
  .strict();
const ttl = z
  .object({
    keys: integer(10, 1000).default(200),
    jitter: integer(0, 30).default(10),
    seed: integer(1, 2147483646).default(42),
  })
  .strict();

export function runExperiment(kind: string, input: unknown = {}) {
  if (kind === 'singleflight') {
    const parameters = singleflight.parse(input);
    return { kind, parameters, ...simulateSingleflight(parameters) };
  }
  if (kind === 'retry') {
    const parameters = retry.parse(input);
    return { kind, parameters, ...simulateRetry(parameters) };
  }
  if (kind === 'ttl') {
    const parameters = ttl.parse(input);
    return { kind, parameters, ...simulateTTL(parameters) };
  }
  throw new Error('未知实验；请选择 singleflight、retry 或 ttl');
}
