import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const run = promisify(execFile);
const taskDirectory = await mkdtemp(path.join(tmpdir(), 'ahatrace-cli-'));
const steps = [];
const checks = [];
const output = (name) => path.join(taskDirectory, name);
async function cli(args, expected = 0, env = process.env) {
  let result;
  try {
    result = {
      ...(await run(process.execPath, ['--import', 'tsx', 'src/node/cli.ts', ...args], {
        timeout: 20000,
        env,
      })),
      code: 0,
    };
  } catch (error) {
    result = error;
  }
  const normalize = (text) => String(text ?? '').replaceAll(taskDirectory, '<temp>');
  steps.push({
    arguments: args.map(normalize),
    exitCode: result.code,
    stdout: normalize(result.stdout).trim(),
    stderr: normalize(result.stderr).trim(),
  });
  assert.equal(result.code, expected, JSON.stringify(steps.at(-1)));
}
function embedded(html) {
  const tag = '<script id="ahatrace-data" type="application/json">';
  const start = html.lastIndexOf(tag) + tag.length;
  return JSON.parse(html.slice(start, html.indexOf('</script>', start)));
}
try {
  await cli(['scan', 'examples/cache-service', '-o', output('scanned.json')]);
  await cli(['validate', output('scanned.json')]);
  checks.push('scan+validate');
  for (const name of ['graphify', 'understand-anything']) {
    await cli(['import', `examples/imports/${name}.json`, '-o', output(`${name}.json`)]);
    await cli(['validate', output(`${name}.json`)]);
    checks.push(`${name} import+validate`);
  }
  await cli(['export', output('scanned.json'), '-o', output('cache.html')]);
  assert.ok(
    embedded(await readFile(output('cache.html'), 'utf8')).sources.every(
      (source) => !source.content,
    ),
  );
  checks.push('default export strips source');
  await cli([
    'export',
    'examples/cache-project.ahatrace.json',
    '--concept',
    'ttl',
    '--include-source',
    '-o',
    output('ttl.html'),
  ]);
  const ttl = embedded(await readFile(output('ttl.html'), 'utf8'));
  assert.deepEqual(
    ttl.concepts.map((concept) => concept.id),
    ['singleflight', 'ttl'],
  );
  assert.ok(ttl.sources.some((source) => source.content));
  checks.push('concept includes prerequisites and explicit source');
  const guard = output('existing.json');
  const sentinel = 'KEEP-EXISTING-448';
  await writeFile(guard, sentinel);
  await writeFile(output('broken.json'), '{broken');
  for (const [args, label] of [
    [['import', output('broken.json'), '-o', guard], 'invalid JSON preserves output'],
    [
      ['export', output('scanned.json'), '--nodes', 'missing', '-o', guard],
      'invalid scope preserves output',
    ],
    [
      ['explain', output('scanned.json'), '--question', 'cache', '-o', guard],
      'explain requires explicit --ai',
    ],
  ]) {
    await cli(args, 1);
    assert.equal(await readFile(guard, 'utf8'), sentinel);
    checks.push(label);
  }
  await mkdir(output('overloaded'));
  await writeFile(
    output('overloaded/api.ts'),
    'export function read(value: string): string;\nexport function read(value: number): number;\nexport function read(value: string | number) { return value; }',
  );
  await cli(['scan', output('overloaded'), '-o', output('overloaded.json')]);
  assert.equal(
    JSON.parse(await readFile(output('overloaded.json'), 'utf8')).nodes.filter(
      (node) => node.label === 'read',
    ).length,
    1,
  );
  checks.push('overloaded TypeScript scan succeeds');
  await mkdir(output('skipped'));
  await writeFile(output('skipped/large.ts'), ' '.repeat(80001));
  await cli(['scan', output('skipped'), '-o', guard], 1);
  assert.equal(await readFile(guard, 'utf8'), sentinel);
  checks.push('all files skipped fails without overwriting output');
  const multiple = JSON.parse(await readFile('examples/cache-project.ahatrace.json', 'utf8'));
  multiple.nodes.find((node) => node.id === 'file:cache.ts').conceptIds.push('retry');
  await writeFile(output('multiple.json'), JSON.stringify(multiple));
  await cli([
    'export',
    output('multiple.json'),
    '--concept',
    'singleflight',
    '-o',
    output('multiple.html'),
  ]);
  const single = embedded(await readFile(output('multiple.html'), 'utf8'));
  assert.deepEqual(
    single.concepts.map((concept) => concept.id),
    ['singleflight'],
  );
  assert.deepEqual(single.nodes.find((node) => node.id === 'file:cache.ts').conceptIds, [
    'singleflight',
  ]);
  checks.push('multi-concept node export retains valid scoped references');
  await writeFile(output('legacy.wanxing.json'), JSON.stringify(multiple));
  await cli(['validate', output('legacy.wanxing.json')]);
  checks.push('legacy JSON filename is accepted without schema conversion');
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({
      url: req.url,
      authorization: req.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString()),
    });
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: '配置迁移本地 mock',
                summary: '验证环境变量选择，不评估真实模型。',
                goal: '验证新旧配置兼容',
                misconception: 'mock 通过不代表真实服务通过。',
                explanation: [{ title: '范围', body: '只读取摘要。' }],
                questions: [
                  {
                    prompt: '本次是否请求真实外部模型？',
                    options: ['是', '否'],
                    answer: 1,
                    explanation: '请求仅到本地回环 mock 服务。',
                  },
                ],
              }),
            },
          },
        ],
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}/v1/`;
  try {
    const env = { ...process.env };
    for (const prefix of ['AHATRACE', 'WANXING'])
      for (const suffix of ['BASE_URL', 'API_KEY', 'MODEL']) delete env[`${prefix}_${suffix}`];
    Object.assign(env, {
      WANXING_BASE_URL: endpoint,
      WANXING_MODEL: 'legacy-mock-model',
      WANXING_API_KEY: 'legacy-mock-key',
    });
    for (const name of ['legacy', 'new']) {
      if (name === 'new')
        Object.assign(env, {
          AHATRACE_BASE_URL: endpoint,
          AHATRACE_MODEL: 'new-mock-model',
          AHATRACE_API_KEY: 'new-mock-key',
          WANXING_BASE_URL: 'http://127.0.0.1:1/unused/',
        });
      await cli(
        [
          'explain',
          output('legacy.wanxing.json'),
          '--question',
          'cache',
          '--ai',
          '-o',
          output(`${name}-authored.json`),
        ],
        0,
        env,
      );
      const request = requests.at(-1);
      assert.equal(request.url, '/v1/chat/completions');
      assert.equal(request.body.model, `${name}-mock-model`);
      assert.equal(request.authorization, `Bearer ${name}-mock-key`);
      assert.ok(!JSON.stringify(request.body).includes('const inFlight'));
      const material = await readFile(output(`${name}-authored.json`), 'utf8');
      for (const key of ['legacy-mock-key', 'new-mock-key']) assert.ok(!material.includes(key));
    }
    assert.equal(requests.length, 2);
    checks.push(
      'legacy model variables work; new endpoint, model and key take precedence (local mock only)',
    );
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await mkdir('.local/verification', { recursive: true });
  await writeFile(
    '.local/verification/cli-smoke.json',
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        commands: steps.length,
        result: 'passed',
        checks,
        steps,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    `${steps.length} 条 CLI 命令与输出内容检查通过；收据：.local/verification/cli-smoke.json`,
  );
} finally {
  await rm(taskDirectory, { recursive: true, force: true });
}
