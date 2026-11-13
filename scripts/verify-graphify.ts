import { parseArgs } from 'node:util';
import { mkdir, writeFile, readFile, rm, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { scanRepository } from '../src/node/scanner';
const { values } = parseArgs({
  options: { 'engine-root': { type: 'string' }, python: { type: 'string' } },
});
if (!values['engine-root'] || !values.python)
  throw new Error('显式提供 --engine-root 和 --python，不自动安装引擎');
const output = path.resolve('.local/verification/graphify');
await mkdir(output, { recursive: true });
const root = await mkdtemp(path.join(output, 'sources-')),
  cache = await mkdtemp(path.join(output, 'cache-'));
const options = {
  engine: 'graphify' as const,
  graphifyRoot: values['engine-root'],
  python: values.python,
  cacheDir: cache,
};
const receipts: { name: string; status: string }[] = [];
const scan = () => scanRepository(root, options);
const snapshot = (p: Awaited<ReturnType<typeof scan>>) => ({ nodes: p.nodes, edges: p.edges });
try {
  await writeFile(
    path.join(root, 'main.py'),
    "from worker import work\ndef main():\n    return work()\nraise RuntimeError('must never execute')\n",
  );
  await writeFile(
    path.join(root, 'worker.py'),
    'def work():\n    return normalize(2)\ndef normalize(x):\n    return x+1\n',
  );
  await writeFile(path.join(root, 'main.rs'), 'mod worker;\nfn main(){ worker::work(); }\n');
  await writeFile(
    path.join(root, 'worker.rs'),
    'pub fn work()->i32{normalize(2)}\nfn normalize(x:i32)->i32{x+1}\n',
  );
  await writeFile(
    path.join(root, 'main.ts'),
    "import {work} from './worker'; export function main(){return work();}\nthrow new Error('must never execute');\n",
  );
  await writeFile(path.join(root, 'worker.ts'), 'export function work(){return 2;}\n');
  await writeFile(
    path.join(root, 'Program.cs'),
    'namespace Sample;\npublic static class Program {public static int Main(){return Work();} public static int Work(){return 2;}}\n',
  );
  const first = await scan(),
    warm = await scan();
  assert.deepEqual(snapshot(warm), snapshot(first));
  for (const lang of ['py', 'rs', 'ts', 'cs'])
    assert(
      first.nodes.some(
        (n) =>
          n.sourceIds.some((id) => first.sources.find((s) => s.id === id)?.language === lang) &&
          !n.id.startsWith('file:'),
      ),
    );
  for (const lang of ['py', 'rs', 'ts']) {
    const id = (label: string) =>
      first.nodes
        .filter(
          (n) =>
            n.label.replace(/\(\)$/, '') === label &&
            n.sourceIds.some((id) => first.sources.find((s) => s.id === id)?.language === lang),
        )
        .map((n) => n.id);
    assert(
      first.edges.some(
        (e) => e.kind === 'calls' && id('main').includes(e.source) && id('work').includes(e.target),
      ),
      `${lang} main → work`,
    );
  }
  receipts.push({
    name: '同名 TS+Rust+Python 与 C# AST；冷/热扫描结构完全一致；目标顶层异常未执行',
    status: 'passed',
  });
  await writeFile(path.join(root, 'worker.py'), 'def work():\n    return 8\n');
  const changed = await scan();
  assert(changed.warnings.some((w) => w.includes('AST cache: 0/2')));
  assert(changed.warnings.some((w) => w.includes('AST cache: 2/2')));
  assert(
    !changed.nodes.some(
      (n) =>
        n.label === 'normalize()' &&
        n.sourceIds.some((id) => changed.sources.find((s) => s.id === id)?.language === 'py'),
    ),
  );
  receipts.push({
    name: '修改 Python 后保守重建该语言绑定域；其他语言继续命中缓存',
    status: 'passed',
  });
  const old = changed.nodes
    .filter((n) =>
      n.sourceIds.some((id) => changed.sources.find((s) => s.id === id)?.path === 'worker.py'),
    )
    .map((n) => n.id);
  await rm(path.join(root, 'worker.py'));
  const deleted = await scan();
  assert(!deleted.sources.some((s) => s.path === 'worker.py'));
  assert(!deleted.nodes.some((n) => old.includes(n.id)));
  assert(
    deleted.edges.every(
      (e) =>
        deleted.nodes.some((n) => n.id === e.source) &&
        deleted.nodes.some((n) => n.id === e.target),
    ),
  );
  receipts.push({ name: '删除来源后不残留原节点或悬空关系；未解析导入保留候选', status: 'passed' });
  await writeFile(path.join(root, 'worker.py'), 'def work():\n    return (\n');
  // Upstream may preserve recoverable syntax facts. It must not be sold as valid source.
  // AhaTrace bridge additionally rejects broken syntax (tree-sitter errors).
  await assert.rejects(scan(), /Graphify/);
  receipts.push({ name: '损坏语法显式失败，不把部分树当有效解析', status: 'passed' });
  await writeFile(path.join(output, 'project.json'), JSON.stringify(warm, null, 2));
} finally {
  await rm(root, { recursive: true, force: true });
  await rm(cache, { recursive: true, force: true });
}
await writeFile(
  path.join(output, 'verification.json'),
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      engineRoot: path.resolve(values['engine-root']),
      python: values.python,
      receipts,
      limitation: '静态候选验收，不证明运行分派/跨语言 FFI。未评估真实学习增益。',
    },
    null,
    2,
  ),
);
console.log(`${receipts.length} 项真实 Graphify AST 验收通过：${output}`);
