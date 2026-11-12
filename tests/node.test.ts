import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile, readFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { scanRepository } from '../src/node/scanner';
import { writeAtomic } from '../src/node/files';
import { authorExplanation } from '../src/node/author';
import { parseProjectJSON, validateProject } from '../src/core/project';
import fixture from '../examples/cache-project.ahatrace.json';
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function folder() {
  const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-test-'));
  dirs.push(dir);
  return dir;
}
describe('本地扫描与交付', () => {
  it('合法函数重载和接口合并共用符号节点，同时保留实现中的候选调用', async () => {
    const root = await folder();
    await writeFile(
      path.join(root, 'overload.ts'),
      [
        'export interface Item { id: string }',
        'export interface Item { name: string }',
        'export function read(value: string): string;',
        'export function read(value: number): number;',
        'export function read(value: string | number) { return normalize(value); }',
        'function normalize(value: string | number) { return value; }',
      ].join('\n'),
    );
    const p = await scanRepository(root);
    expect(p.nodes.filter((n) => n.label === 'read')).toHaveLength(1);
    expect(p.nodes.filter((n) => n.label === 'Item')).toHaveLength(1);
    expect(
      p.edges.some(
        (e) =>
          e.source === 'symbol:overload.ts:read' && e.target === 'symbol:overload.ts:normalize',
      ),
    ).toBe(true);
  });
  it('所有文件均因大小或二进制被跳过时明确失败', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'large.ts'), ' '.repeat(80001));
    await writeFile(path.join(root, 'binary.ts'), '\0binary');
    await expect(scanRepository(root)).rejects.toThrow('没有可读取');
  });
  it('读取真实文件、解析别名导入、忽略软链接且不执行被分析代码', async () => {
    const root = await folder();
    await writeFile(
      path.join(root, 'a.ts'),
      "import { work as run } from './b'; export function main() { return run(); }\nthrow new Error('must not execute');",
    );
    await writeFile(path.join(root, 'b.ts'), 'export function work() { return 1; }');
    await symlink(path.join(root, 'b.ts'), path.join(root, 'secret.ts'));
    const p = await scanRepository(root);
    expect(p.sources).toHaveLength(2);
    expect(
      p.edges.some(
        (e) =>
          e.source === 'symbol:a.ts:main' &&
          e.target === 'symbol:b.ts:work' &&
          e.evidence === 'inferred',
      ),
    ).toBe(true);
    expect(p.sources.every((s) => s.hash.length === 64)).toBe(true);
  });
  it('没有目标文件或超出文件预算时给出明确错误', async () => {
    const root = await folder();
    await expect(scanRepository(root)).rejects.toThrow('没有');
    await writeFile(path.join(root, 'a.ts'), 'export const a = 1;');
    await writeFile(path.join(root, 'b.ts'), 'export const b = 2;');
    await expect(scanRepository(root, { maxFiles: 1 })).rejects.toThrow('超过');
  });
  it('可提高或取消默认候选预算，输出仍能通过同一输入边界读取', async () => {
    const root = await folder();
    await Promise.all(
      Array.from({ length: 151 }, (_, i) =>
        writeFile(path.join(root, `file-${i}.ts`), `export const value = ${i};`),
      ),
    );
    await expect(scanRepository(root)).rejects.toThrow('150');
    for (const maxFiles of [151, 0]) {
      const project = await scanRepository(root, { maxFiles });
      expect(project.sources).toHaveLength(151);
      expect(
        validateProject(parseProjectJSON(JSON.stringify(project, null, 2))).sources,
      ).toHaveLength(151);
      expect(project.warnings.some((w) => w.includes('151 个候选文件'))).toBe(true);
    }
  });
  it('正文预算独立配置并拒绝无效预算', async () => {
    const root = await folder();
    await writeFile(path.join(root, 'readme.md'), '中文内容');
    await expect(scanRepository(root, { maxBytes: 1 })).rejects.toThrow('--max-bytes');
    expect((await scanRepository(root, { maxBytes: 0 })).sources).toHaveLength(1);
    expect((await scanRepository(root, { maxBytes: 12 })).sources).toHaveLength(1);
    for (const value of [-1, 1.5, Infinity, NaN]) {
      await expect(scanRepository(root, { maxFiles: value })).rejects.toThrow('非负安全整数');
      await expect(scanRepository(root, { maxBytes: value })).rejects.toThrow('非负安全整数');
    }
  });
  it('取消候选预算仍拒绝超过契约的来源数量，不静默截断', async () => {
    const root = await folder();
    await Promise.all(
      Array.from({ length: 501 }, (_, i) => writeFile(path.join(root, `file-${i}.md`), 'text')),
    );
    await expect(scanRepository(root, { maxFiles: 0 })).rejects.toThrow('契约上限 500');
  });
  it('取消正文预算仍拒绝 JSON 转义膨胀后不可读的材料', async () => {
    const root = await folder();
    await Promise.all(
      Array.from({ length: 60 }, (_, i) =>
        writeFile(path.join(root, `file-${i}.md`), '\n'.repeat(79000)),
      ),
    );
    await expect(scanRepository(root, { maxBytes: 0 })).rejects.toThrow('JSON 超过 8 MiB');
  });
  it('原子写入会得到完整文件', async () => {
    const root = await folder();
    const target = path.join(root, 'nested', 'page.html');
    await writeAtomic(target, 'old');
    await writeAtomic(target, 'new');
    expect(await readFile(target, 'utf8')).toBe('new');
  });
});
describe('可选模型边界', () => {
  it('请求默认不包含源码和密钥到生成产物；错误答案不会进入材料', async () => {
    const original = validateProject(fixture);
    const bodies: string[] = [];
    let invalid = false;
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      bodies.push(body);
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: '测试讲解',
                  summary: '来自选定材料',
                  goal: '能判断边界',
                  misconception: '静态不等于运行',
                  explanation: [{ title: '机制', body: '只依据所给摘要。' }],
                  questions: [
                    {
                      prompt: '选一个',
                      options: ['A', 'B'],
                      answer: invalid ? 9 : 0,
                      explanation: '依据来自材料。',
                    },
                  ],
                }),
              },
            },
          ],
        }),
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('no port');
    const config = {
      endpoint: `http://127.0.0.1:${address.port}/v1/`,
      apiKey: 'TEST-KEY-NOT-FOR-HTML',
      model: 'test-model',
      question: 'cache',
    };
    try {
      const next = await authorExplanation(original, config);
      expect(next.concepts).toHaveLength(original.concepts.length + 1);
      expect(bodies[0]).not.toContain('const inFlight');
      expect(JSON.stringify(next)).not.toContain(config.apiKey);
      invalid = true;
      await expect(authorExplanation(original, config)).rejects.toThrow('越界');
      expect(original.concepts).toHaveLength(3);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      );
    }
  });
});
