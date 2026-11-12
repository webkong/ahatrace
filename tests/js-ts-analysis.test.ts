import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { analyzeJsTs } from '../src/node/js-ts-analysis';
import { scanRepository } from '../src/node/scanner';
import { verifySources } from '../src/node/evidence';
import { validateProject, type Source } from '../src/core/project';
import { projectContext } from '../src/core/context';
import { buildReadingPlan } from '../src/core/reading-plan';

function analyze(files: Record<string, string>) {
  return analyzeJsTs(
    Object.entries(files).map(([file, content], i): Source => ({
      id: `s:${i}`,
      path: file,
      content,
      language: path.extname(file).slice(1),
      hash: createHash('sha256').update(content).digest('hex'),
      startLine: 1,
      hashScope: 'file',
    })),
  );
}
const calls = (result: ReturnType<typeof analyzeJsTs>) =>
  result.edges.filter((e) => e.kind === 'calls');
const pairs = (result: ReturnType<typeof analyzeJsTs>) =>
  calls(result).map((e) => [e.source, e.target]);
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('选定快照内的 JS/TS 函数与绑定', () => {
  it('顶层箭头与函数表达式归属各自实现，多声明/async/类型包装保留真实行号', () => {
    const result = analyze({
      'entry.ts': [
        'function worker() { return 1; }',
        '/** 读取业务 */',
        'export const main = async () => worker(),',
        '  other = function inner() { return worker(); };',
        'export const typed = ((() => worker()) satisfies () => number);',
        'export const notFunction = decorate(() => worker());',
      ].join('\n'),
    });
    expect(result.nodes.filter((n) => n.kind === 'function').map((n) => n.label)).toEqual([
      'worker',
      'main',
      'other',
      'typed',
    ]);
    expect(result.nodes.find((n) => n.label === 'main')?.summary).toContain('读取业务');
    expect(pairs(result)).toEqual(
      expect.arrayContaining([
        ['symbol:entry.ts:main', 'symbol:entry.ts:worker'],
        ['symbol:entry.ts:other', 'symbol:entry.ts:worker'],
        ['symbol:entry.ts:typed', 'symbol:entry.ts:worker'],
      ]),
    );
    expect(result.nodes.find((n) => n.label === 'main')?.sourceRefs).toEqual([
      { sourceId: 's:0', line: 3, endLine: 3 },
    ]);
    expect(calls(result).find((e) => e.source === 'symbol:entry.ts:other')).toMatchObject({
      evidence: 'inferred',
      sourceRefs: [{ sourceId: 's:0', line: 4, endLine: 4 }],
    });
    expect(result.nodes.some((n) => ['inner', 'notFunction'].includes(n.label))).toBe(false);
  });

  it.each([
    ['named declaration', 'export default function work() { return helper(); }', 'work'],
    ['anonymous declaration', 'export default function () { return helper(); }', 'default'],
    ['arrow expression', 'export default () => helper();', 'default'],
    ['named expression', 'export default (function work() { return helper(); });', 'default'],
    ['identifier', 'const work = () => helper(); export default work;', 'work'],
    ['export alias', 'const work = () => helper(); export { work as default };', 'work'],
  ])('默认入口 %s 连通默认导入与内部调用', (_case, content, target) => {
    const result = analyze({
      'worker.ts': 'function helper() { return 1; }\n' + content,
      'main.ts': "import execute from './worker'; export const main = () => execute();",
    });
    expect(pairs(result)).toContainEqual(['symbol:main.ts:main', `symbol:worker.ts:${target}`]);
    expect(pairs(result)).toContainEqual([`symbol:worker.ts:${target}`, 'symbol:worker.ts:helper']);
  });

  it('本地和跨文件显式导出别名、重导出及 export * 使用真实导出，不猜同名私有函数', () => {
    const result = analyze({
      'worker.ts': 'const work = () => 1; const privateFn = () => 2; export { work as publicFn };',
      'barrel.ts': "export { publicFn as execute } from './worker';",
      'star.ts': "export * from './barrel';",
      'main.ts':
        "import { execute as run } from './star'; import { privateFn } from './worker'; export const main = () => { run(); privateFn(); };",
    });
    expect(pairs(result)).toEqual([['symbol:main.ts:main', 'symbol:worker.ts:work']]);
    expect(
      result.edges.filter((e) => e.kind === 'imports').map((e) => [e.source, e.target]),
    ).toContainEqual(['file:barrel.ts', 'file:worker.ts']);
    expect(result.warnings.some((w) => w.includes('privateFn') && w.includes('未绑定'))).toBe(true);
  });

  it('参数、局部/块级/catch/嵌套变量遮蔽导入时不误连，块外调用仍解析到导入', () => {
    const result = analyze({
      'worker.ts': 'export function run() {}',
      'main.ts': [
        "import { run } from './worker';",
        'export const parameter = (run: () => void) => run();',
        'export function local() { run(); var run = () => 0; }',
        'export function block() { { const run = () => 1; run(); } run(); }',
        'export function catcher() { try {} catch (run) { run(); } }',
        'export function nested() { function run() {} return run(); }',
        'export function callback() { return [1].map((run) => run()); }',
        'export function closure() { return () => run(); }',
      ].join('\n'),
    });
    expect(pairs(result)).toEqual([
      ['symbol:main.ts:block', 'symbol:worker.ts:run'],
      ['symbol:main.ts:closure', 'symbol:worker.ts:run'],
    ]);
    expect(calls(result)[0].sourceRefs).toEqual([{ sourceId: 's:1', line: 4, endLine: 4 }]);
    expect(calls(result)[1].explanation).toContain('含嵌套回调');
  });

  it('具名函数表达式的递归绑定归属外部变量，成员、包装器和动态调用不猜测', () => {
    const result = analyze({
      'main.ts': [
        'function helper() {}',
        'export const recur = function inner() { return inner(); };',
        'const wrapped = memo(() => helper());',
        'export const main = () => { const alias = helper; alias(); object.helper(); wrapped(); import("./main"); };',
      ].join('\n'),
    });
    expect(pairs(result)).toContainEqual(['symbol:main.ts:recur', 'symbol:main.ts:recur']);
    expect(calls(result).filter((e) => e.source === 'symbol:main.ts:main')).toEqual([]);
  });

  it('type-only 导入和接口不可成为值调用，普通同名导入仍解析', () => {
    const result = analyze({
      'worker.ts': 'export function run() {} export interface Item {}',
      'type.ts': "import type { run } from './worker'; export const main = () => run();",
      'specifier.ts':
        "import { type run, Item } from './worker'; export const main = () => { run(); Item(); };",
      'value.ts': "import { run } from './worker'; export const main = () => run();",
    });
    expect(pairs(result)).toEqual([['symbol:value.ts:main', 'symbol:worker.ts:run']]);
  });

  it('循环重导出不会越界或捏造唯一绑定', () => {
    const result = analyze({
      'a.ts': "export { missing } from './b';",
      'b.ts': "export { missing } from './a';",
      'entry.ts': "import { missing } from './a'; export const main = () => missing();",
    });
    expect(calls(result)).toEqual([]);
    expect(result.warnings.some((w) => w.includes('missing') && w.includes('未绑定'))).toBe(true);
  });

  it('export * 同名冲突不采用编译器首个候选，显式导出消歧后可解析', () => {
    const files = {
      'a.ts': 'export const run = () => 1;',
      'b.ts': 'export const run = () => 2;',
      'barrel.ts': "export * from './a'; export * from './b';",
      'middle.ts': "export { run as execute } from './barrel';",
      'main.ts': "import { execute } from './middle'; export const main = () => execute();",
    };
    const ambiguous = analyze(files);
    expect(calls(ambiguous)).toEqual([]);
    expect(
      ambiguous.warnings.some((w) => w.includes('barrel.ts:1') && w.includes('导出冲突')),
    ).toBe(true);
    const resolved = analyze({
      ...files,
      'barrel.ts': "export * from './a'; export * from './b'; export { run } from './b';",
    });
    expect(pairs(resolved)).toEqual([['symbol:main.ts:main', 'symbol:b.ts:run']]);
  });

  it('类型专用重导出不能被下游当成函数值调用', () => {
    const result = analyze({
      'worker.ts': 'export const run = () => 1;',
      'barrel.ts': "export type { run } from './worker';",
      'main.ts': "import { run } from './barrel'; export const main = () => run();",
    });
    expect(calls(result)).toEqual([]);
  });

  it('按 .js/.mjs/.cjs 对应扩展和目录 index 解析；不读包映射或目标 tsconfig', () => {
    const result = analyze({
      'worker.ts': 'export const work = () => 1;',
      'module.mts': 'export default () => 2;',
      'common.cts': 'export const common = () => 3;',
      'dir/index.tsx': 'export const component = () => <span />;',
      'entry.ts':
        "import { work } from './worker.js'; import module from './module.mjs'; import { common } from './common.cjs'; import { component } from './dir'; import { work as alias } from '@/worker'; export const main = () => { work(); module(); common(); component(); alias(); };",
    });
    expect(pairs(result).filter(([from]) => from === 'symbol:entry.ts:main')).toEqual([
      ['symbol:entry.ts:main', 'symbol:worker.ts:work'],
      ['symbol:entry.ts:main', 'symbol:module.mts:default'],
      ['symbol:entry.ts:main', 'symbol:common.cts:common'],
      ['symbol:entry.ts:main', 'symbol:dir/index.tsx:component'],
    ]);
    expect(result.warnings.some((w) => w.includes('@/worker') && w.includes('未解析'))).toBe(true);
  });

  it('匿名默认类保留符号；函数重载和接口合并保持兼容及实现来源', () => {
    const result = analyze({
      'worker.ts': [
        'interface Item { id: string }',
        'interface Item { label: string }',
        'function work(x: number): number;',
        'function work(x: string): string;',
        'function work(x: unknown) { return helper(x); }',
        'function helper(x: unknown) { return x; }',
        'export default class { method() { return helper(1); } }',
      ].join('\n'),
    });
    expect(result.nodes.filter((n) => n.label === 'Item')).toHaveLength(1);
    expect(result.nodes.find((n) => n.label === 'work')?.sourceRefs?.[0].line).toBe(5);
    expect(result.nodes.find((n) => n.label === 'default')?.kind).toBe('class');
    expect(pairs(result)).toContainEqual(['symbol:worker.ts:default', 'symbol:worker.ts:helper']);
  });

  it('语法损坏文件不发布部分符号/出站关系，调用方不会绑定到其残留声明', () => {
    const result = analyze({
      'broken.ts': 'export const work = () => 1;\nconst invalid = ;',
      'main.ts': "import { work } from './broken'; export const main = () => work();",
    });
    expect(result.nodes.some((n) => n.id === 'symbol:broken.ts:work')).toBe(false);
    expect(calls(result)).toEqual([]);
    expect(result.warnings.some((w) => w.includes('broken.ts:2') && w.includes('语法错误'))).toBe(
      true,
    );
    expect(
      result.edges.some((e) => e.source === 'file:main.ts' && e.target === 'file:broken.ts'),
    ).toBe(true);
  });

  it('未指定脚本运行环境时不跨文件猜测全局函数', () => {
    const result = analyze({
      'worker.ts': 'function globalWork() {}',
      'main.ts': 'globalWork(); function localWork() {} localWork();',
    });
    expect(pairs(result)).toEqual([['file:main.ts', 'symbol:main.ts:localWork']]);
  });

  it('重复候选调用保留各自位置，引用超限给出诊断且不突破契约', () => {
    const result = analyze({
      'main.ts':
        'function worker() {}\nexport const main = () => {\n' + 'worker();\n'.repeat(45) + '};',
    });
    expect(calls(result)).toHaveLength(1);
    expect(calls(result)[0].sourceRefs).toHaveLength(40);
    expect(calls(result)[0].sourceRefs?.[0].line).toBe(3);
    expect(result.warnings.filter((w) => w.includes('40 处'))).toHaveLength(1);
  });

  it('新增箭头符号仍受节点硬上限约束', () => {
    const content = Array.from({ length: 2000 }, (_, i) => `export const f${i} = () => ${i};`).join(
      '\n',
    );
    expect(() => analyze({ 'entry.ts': content })).toThrow('2000 节点');
  });

  it('过长的未解析模块诊断可裁剪且仍生成合法可读材料', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-diagnostic-'));
    dirs.push(dir);
    await writeFile(
      path.join(dir, 'main.ts'),
      `import '${'unresolved'.repeat(300)}'; export const main = () => 1;`,
    );
    const project = await scanRepository(dir);
    expect(project.warnings.some((w) => w.includes('诊断过长'))).toBe(true);
    expect(project.nodes.some((n) => n.id === 'symbol:main.ts:main')).toBe(true);
    expect(validateProject(project).warnings.every((w) => w.length <= 2000)).toBe(true);
  });

  it('真实选定目录可检索和追踪新函数，未选依赖/片段/外部路径不加载且不执行', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-binding-'));
    dirs.push(dir);
    await mkdir(path.join(dir, 'outside'));
    const files = {
      'main.ts':
        "import run from './worker'; import { secret } from './outside/secret'; export const main = () => run(); secret(); throw new Error('must not execute');",
      'worker.ts': 'const work = () => 1; export default work;\n',
      'tsconfig.json': '{"compilerOptions":{"paths":{"*": ["outside/*"]},"types":["evil"]}}',
      'outside/secret.ts': 'export function secret() { throw new Error("must not execute"); }',
    };
    for (const [name, content] of Object.entries(files))
      await writeFile(path.join(dir, name), content);
    const project = await scanRepository(dir, { sources: ['main.ts', 'worker.ts'] });
    expect(project.sources).toHaveLength(2);
    expect(project.nodes.some((n) => n.id.includes('outside'))).toBe(false);
    const context = projectContext(project, {
      from: 'symbol:main.ts:main',
      to: 'symbol:worker.ts:work',
    });
    expect(context.path).toEqual(['symbol:main.ts:main', 'symbol:worker.ts:work']);
    const plan = buildReadingPlan(project, { nodeIds: ['symbol:worker.ts:work'] });
    expect(plan.scope.relatedNodeIds).toContain('symbol:main.ts:main');
    expect((await verifySources(project, dir)).every((s) => s.status === 'current')).toBe(true);
    expect(validateProject(project).nodes).toEqual(project.nodes);
    const excerpt = await scanRepository(dir, { sources: ['main.ts', 'worker.ts:1-1'] });
    expect(
      excerpt.edges.some((e) => e.source === 'file:main.ts' && e.target === 'file:worker.ts'),
    ).toBe(true);
    expect(excerpt.edges.filter((e) => e.kind === 'calls')).toEqual([]);
    expect(await readFile(path.join(dir, 'outside/secret.ts'), 'utf8')).toBe(
      files['outside/secret.ts'],
    );
  });
});
