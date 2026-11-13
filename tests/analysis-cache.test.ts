import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { scanRepository } from '../src/node/scanner';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'ahatrace-cache-'));
  roots.push(root);
  return root;
}
describe('内容缓存与重建', () => {
  it('修改只重建相关依赖组件，缓存重绑与全新扫描一致', async () => {
    const root = await fixture(),
      cache = await fixture();
    await writeFile(
      path.join(root, 'main.ts'),
      "import {work} from './worker'; export function main(){return work();}",
    );
    await writeFile(path.join(root, 'worker.ts'), 'export function work(){return 1;}');
    await writeFile(path.join(root, 'other.ts'), 'export function other(){return 2;}');
    const first = await scanRepository(root, { cacheDir: cache });
    expect(first.warnings.join(' ')).toContain('重建 2 个');
    expect((await scanRepository(root, { cacheDir: cache })).warnings.join(' ')).toContain(
      '复用 2 个',
    );
    await writeFile(
      path.join(root, 'worker.ts'),
      'export function work(){return normalize();} function normalize(){return 3;}',
    );
    const changed = await scanRepository(root, { cacheDir: cache }),
      fresh = await scanRepository(root);
    expect(changed.warnings.join(' ')).toContain('复用 1 个依赖组件，重建 1 个');
    expect([...changed.nodes].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [...fresh.nodes].sort((a, b) => a.id.localeCompare(b.id)),
    );
    const keys = (p: typeof changed) =>
      p.edges.map((e) => [e.source, e.target, e.kind, e.sourceRefs]).sort();
    expect(keys(changed)).toEqual(keys(fresh));
  });
  it('删除/重命名和新增前排序文件不污染缓存来源 ID，不留下旧实体', async () => {
    const root = await fixture(),
      cache = await fixture();
    await writeFile(path.join(root, 'b.ts'), 'export function before(){return 1;}');
    await scanRepository(root, { cacheDir: cache });
    await writeFile(path.join(root, 'a.ts'), 'export function added(){return 0;}');
    const added = await scanRepository(root, { cacheDir: cache });
    const node = added.nodes.find((n) => n.label === 'before')!;
    expect(node.sourceIds).toEqual([added.sources.find((s) => s.path === 'b.ts')!.id]);
    await rm(path.join(root, 'b.ts'));
    await writeFile(path.join(root, 'renamed.ts'), 'export function after(){return 2;}');
    const p = await scanRepository(root, { cacheDir: cache });
    expect(p.nodes.some((n) => n.id.includes('b.ts'))).toBe(false);
    expect(
      p.edges.every(
        (e) => p.nodes.some((n) => n.id === e.source) && p.nodes.some((n) => n.id === e.target),
      ),
    ).toBe(true);
  });
  it('缓存损坏明确拒绝，不能把损坏缓存当作证据', async () => {
    const root = await fixture(),
      cache = await fixture();
    await writeFile(path.join(root, 'a.ts'), 'export function a(){}');
    await scanRepository(root, { cacheDir: cache });
    await writeFile(path.join(cache, (await readdir(cache))[0]), '{}');
    await expect(scanRepository(root, { cacheDir: cache })).rejects.toThrow('缓存损坏');
  });
  it('片段不解析，外部引擎选项不能隐式启用', async () => {
    const root = await fixture(),
      cache = await fixture();
    await writeFile(path.join(root, 'a.ts'), 'export function a(){}\n');
    const p = await scanRepository(root, { cacheDir: cache, sources: ['a.ts:1-1'] });
    expect(p.nodes).toHaveLength(1);
    expect(p.edges).toHaveLength(0);
    await expect(scanRepository(root, { graphifyRoot: root })).rejects.toThrow('显式');
    await expect(scanRepository(root, { engine: 'graphify' })).rejects.toThrow('显式');
  });
  it('缓存扫描保留整文件到选定片段文件的依赖，不把片段当符号声明', async () => {
    const root = await fixture(),
      cache = await fixture();
    await writeFile(
      path.join(root, 'a.ts'),
      "import {work} from './b'; export function main(){return work();}\n",
    );
    await writeFile(path.join(root, 'b.ts'), 'export function work(){}\n');
    const options = { sources: ['a.ts', 'b.ts:1-1'] };
    const cold = await scanRepository(root, options),
      warm = await scanRepository(root, { ...options, cacheDir: cache });
    expect(warm.edges.some((e) => e.kind === 'imports' && e.target === 'file:b.ts')).toBe(true);
    expect(warm.nodes.some((n) => n.id === 'symbol:b.ts:work')).toBe(false);
    const keys = (p: typeof cold) => p.edges.map((e) => [e.source, e.target, e.kind]);
    expect(keys(warm)).toEqual(keys(cold));
  });
});
