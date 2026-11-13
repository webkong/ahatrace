import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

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
  await cli([
    'guide',
    'examples/cache-project.ahatrace.json',
    '--concept',
    'singleflight',
    '-o',
    output('focused-guide'),
  ]);
  await cli(['check', output('focused-guide')]);
  const focused = JSON.parse(await readFile(output('focused-guide/project.json'), 'utf8'));
  assert.equal(focused.diagrams.length, 2);
  assert.ok(focused.sources.every((s) => !s.content));
  const focusedScope = JSON.parse(await readFile(output('focused-guide/scope.json'), 'utf8'));
  assert.equal(focusedScope.mode, 'focused');
  assert.equal(focusedScope.diagrams.omittedIds.length, 1);
  const guideGuard = await readFile(output('focused-guide/guide.md'), 'utf8');
  const receiptGuard = await readFile(output('focused-guide/verification.json'), 'utf8');
  const scopeGuardText = await readFile(output('focused-guide/scope.json'), 'utf8');
  for (const [file, content, error] of [
    [
      'scope.json',
      JSON.stringify({ ...focusedScope, nodes: { ...focusedScope.nodes, includedIds: [] } }),
      '保留 ID 与材料不一致',
    ],
    ['guide.md', `\`\`\`markdown\n${guideGuard}\n\`\`\``, '缺少独立图片引用'],
  ]) {
    const receipt = JSON.parse(receiptGuard);
    receipt.artifacts.find((a) => a.path === file).sha256 = createHash('sha256')
      .update(content)
      .digest('hex');
    await writeFile(output(`focused-guide/${file}`), content);
    await writeFile(output('focused-guide/verification.json'), JSON.stringify(receipt));
    await cli(['check', output('focused-guide')], 1);
    assert.ok(steps.at(-1).stderr.includes(error));
    await writeFile(
      output(`focused-guide/${file}`),
      file === 'guide.md' ? guideGuard : scopeGuardText,
    );
    await writeFile(output('focused-guide/verification.json'), receiptGuard);
  }
  checks.push(
    'check rejects inconsistent coverage and code-only images even when artifact hashes are recomputed',
  );
  const experimentText = await readFile(output('focused-guide/experiments.json'), 'utf8');
  const experiments = JSON.parse(experimentText);
  assert.equal(experiments.comparisons.length, 1);
  const comparison = experiments.comparisons[0];
  assert.deepEqual(comparison.conceptIds, ['singleflight']);
  for (const result of [comparison.baseline, comparison.comparison]) {
    await cli(['simulate', comparison.kind, '--params', JSON.stringify(result.parameters)]);
    assert.deepEqual(JSON.parse(steps.at(-1).stdout), result);
    for (const assumption of result.assumptions) assert.ok(guideGuard.includes(assumption));
  }
  const corruptedExperiment = experimentText.replace('"value": "12"', '"value": "999"');
  const experimentReceipt = JSON.parse(receiptGuard);
  experimentReceipt.artifacts.find((a) => a.path === 'experiments.json').sha256 = createHash(
    'sha256',
  )
    .update(corruptedExperiment)
    .digest('hex');
  await writeFile(output('focused-guide/experiments.json'), corruptedExperiment);
  await writeFile(output('focused-guide/verification.json'), JSON.stringify(experimentReceipt));
  await cli(['check', output('focused-guide')], 1);
  assert.ok(steps.at(-1).stderr.includes('复算不一致'));
  await writeFile(output('focused-guide/experiments.json'), experimentText);
  await writeFile(output('focused-guide/verification.json'), receiptGuard);
  checks.push(
    'scoped experiment comparisons match simulate exactly, preserve assumptions and reject rehashed false metrics',
  );
  for (const options of [
    ['--concept', ''],
    ['--nodes', ''],
    ['--concept', '', '--nodes', 'file:cache.ts'],
    ['--concept', 'retry'],
    ['--concept', 'singleflight', '--mode', 'project'],
    ['--mode', ''],
  ]) {
    await cli(
      ['guide', 'examples/cache-project.ahatrace.json', ...options, '-o', output('focused-guide')],
      1,
    );
    assert.equal(await readFile(output('focused-guide/guide.md'), 'utf8'), guideGuard);
  }
  await cli([
    'guide',
    'examples/cache-project.ahatrace.json',
    '--nodes',
    'file:cache.ts',
    '--include-source',
    '-o',
    output('nodes-guide'),
  ]);
  const nodeGuide = JSON.parse(await readFile(output('nodes-guide/project.json'), 'utf8'));
  assert.equal(nodeGuide.diagrams.length, 2);
  assert.ok(nodeGuide.sources.some((s) => s.content));
  await writeFile(output('scope-guard.txt'), 'KEEP-SCOPE-GUARD');
  for (const command of ['markdown', 'export']) {
    await cli(
      [
        command,
        'examples/cache-project.ahatrace.json',
        '--nodes',
        '',
        '-o',
        output('scope-guard.txt'),
      ],
      1,
    );
    assert.equal(await readFile(output('scope-guard.txt'), 'utf8'), 'KEEP-SCOPE-GUARD');
  }
  checks.push(
    'concept/node guides contain whole diagrams and hashed coverage, default to focused, reject blank/conflicting/no-diagram scopes and preserve existing output across exports',
  );
  await cli([
    'context',
    output('scanned.json'),
    '--query',
    'cache',
    '--limit',
    '1',
    '-o',
    output('scope.json'),
  ]);
  const scopeReport = JSON.parse(await readFile(output('scope.json'), 'utf8'));
  assert.equal(scopeReport.scope.mode, 'query');
  assert.equal(scopeReport.scope.selectedNodeIds.length, 1);
  assert.equal(scopeReport.scope.omittedNodeIds.length, scopeReport.matchedNodes - 1);
  assert.ok(scopeReport.scope.omittedNodeIds.length > 0);
  const scopeGuard = await readFile(output('scope.json'), 'utf8');
  for (const options of [
    ['--query', ''],
    ['--query', ' \t'],
    ['--query', 'UNMATCHED-985'],
    ['--query', '', '--nodes', 'file:cache.ts'],
    ['--nodes', ''],
    ['--from', '', '--to', 'file:database.ts'],
  ]) {
    await cli(['context', output('scanned.json'), ...options, '-o', output('scope.json')], 1);
    assert.equal(await readFile(output('scope.json'), 'utf8'), scopeGuard);
  }
  checks.push(
    'context reports omitted scope, rejects blank/missing/conflicting ranges and preserves existing output',
  );
  await mkdir(output('late-entry'));
  await writeFile(
    output('late-entry/main.ts'),
    `${'// unrelated file header padding padding\n'.repeat(180)}export function lateEntry() {\n  return 'SAVED-LATE-IMPLEMENTATION';\n}\n`,
  );
  await cli(['scan', output('late-entry'), '-o', output('late-entry.json')]);
  await writeFile(output('late-entry/main.ts'), '// MUTATED-CURRENT-FILE\n');
  await cli([
    'context',
    output('late-entry.json'),
    '--nodes',
    'symbol:main.ts:lateEntry',
    '--include-source',
    '-o',
    output('late-context.json'),
  ]);
  const lateContext = JSON.parse(await readFile(output('late-context.json'), 'utf8'));
  assert.equal(lateContext.sources[0].selection, 'references');
  assert.equal(lateContext.sources[0].snippets[0].line, 181);
  assert.equal(lateContext.sources[0].snippets[0].endLine, 183);
  assert.ok(lateContext.sources[0].excerpt.includes('SAVED-LATE-IMPLEMENTATION'));
  assert.ok(!lateContext.sources[0].excerpt.includes('unrelated file header'));
  assert.ok(!lateContext.sources[0].excerpt.includes('MUTATED-CURRENT-FILE'));
  checks.push(
    'context selects late-function evidence at real lines from the saved snapshot, without reading current files',
  );
  await cli(['scan', 'examples/function-entry', '-o', output('function-entry.json')]);
  await cli(['validate', output('function-entry.json')]);
  const functionEntry = JSON.parse(await readFile(output('function-entry.json'), 'utf8'));
  assert.ok(functionEntry.nodes.some((n) => n.id === 'symbol:service.ts:default'));
  assert.ok(
    !functionEntry.edges.some(
      (e) => e.kind === 'calls' && e.source === 'symbol:main.ts:withLocalLoader',
    ),
  );
  await cli([
    'context',
    output('function-entry.json'),
    '--from',
    'symbol:main.ts:main',
    '--to',
    'symbol:storage/store.ts:getRecord',
    '-o',
    output('function-context.json'),
  ]);
  const functionContext = JSON.parse(await readFile(output('function-context.json'), 'utf8'));
  assert.deepEqual(functionContext.path, [
    'symbol:main.ts:main',
    'symbol:service.ts:default',
    'symbol:storage/store.ts:getRecord',
  ]);
  assert.ok(functionContext.edges.every((e) => e.evidence === 'inferred' && e.sourceRefs.length));
  await cli([
    'verify-sources',
    output('function-entry.json'),
    '--repo-root',
    'examples/function-entry',
    '-o',
    output('function-sources.json'),
  ]);
  assert.ok(
    JSON.parse(await readFile(output('function-sources.json'), 'utf8')).checks.every(
      (c) => c.status === 'current',
    ),
  );
  checks.push(
    'arrow entry, default import and re-export alias form a sourced candidate path; shadowed local parameter is excluded',
  );
  await cli([
    'search',
    output('scanned.json'),
    '--query',
    'loadSingleflight',
    '-o',
    output('search.json'),
  ]);
  const rankedSearch = JSON.parse(await readFile(output('search.json'), 'utf8'));
  assert.equal(rankedSearch.matches[0].nodeId, 'symbol:cache.ts:loadSingleflight');
  assert.equal(rankedSearch.matches[0].signals[0].field, 'label');
  assert.equal(rankedSearch.bodySearch.enabled, false);
  assert.ok(
    rankedSearch.matches.every((m) =>
      m.sources.every((s) => !('content' in s) && !('snippets' in s)),
    ),
  );
  const searchGuard = await readFile(output('search.json'), 'utf8');
  for (const options of [
    [],
    ['--query', ' '],
    ['--query', 'not-a-real-name'],
    ['--query', 'loadSingleflight', '--limit', '0'],
    ['--query', 'loadSingleflight', '--limit', 'NaN'],
    ['--query', 'loadSingleflight', '--nodes', 'file:cache.ts'],
  ]) {
    await cli(['search', output('scanned.json'), ...options, '-o', output('search.json')], 1);
    assert.equal(await readFile(output('search.json'), 'utf8'), searchGuard);
  }
  checks.push(
    'ranked metadata search exposes literal match reasons; missing/invalid queries preserve existing output',
  );
  await cli([
    'plan',
    output('scanned.json'),
    '--nodes',
    'symbol:cache.ts:loadSingleflight',
    '--limit',
    '1',
    '-o',
    output('focused-plan.json'),
  ]);
  const focusedPlan = JSON.parse(await readFile(output('focused-plan.json'), 'utf8'));
  assert.deepEqual(focusedPlan.scope.anchorNodeIds, ['symbol:cache.ts:loadSingleflight']);
  assert.equal(focusedPlan.scope.truncated, true);
  assert.ok(focusedPlan.steps[0].sourceRefs.length > 0);
  const planGuard = await readFile(output('focused-plan.json'), 'utf8');
  for (const options of [
    ['--query', 'does-not-exist'],
    ['--query', ' '],
    ['--nodes', 'missing'],
    ['--nodes', 'file:cache.ts', '--query', 'cache'],
    ['--limit', '0'],
    ['--limit', 'NaN'],
  ]) {
    await cli(['plan', output('scanned.json'), ...options, '-o', output('focused-plan.json')], 1);
    assert.equal(await readFile(output('focused-plan.json'), 'utf8'), planGuard);
  }
  checks.push('focused reading plan exposes evidence/omissions and invalid scope preserves output');
  await cli([
    'scan',
    'examples/cache-service',
    '--max-files',
    '0',
    '--max-bytes',
    '0',
    '-o',
    output('unbudgeted.json'),
  ]);
  await cli(['validate', output('unbudgeted.json')]);
  const budgetGuard = output('budget-guard.json');
  await writeFile(budgetGuard, 'KEEP-BUDGET-GUARD');
  for (const options of [
    ['--max-files', '1'],
    ['--max-bytes', '1'],
    ['--max-files', '-1'],
    ['--max-files', '1.5'],
    ['--max-bytes', 'NaN'],
    ['--max-files', ''],
  ]) {
    await cli(['scan', 'examples/cache-service', ...options, '-o', budgetGuard], 1);
    assert.equal(await readFile(budgetGuard, 'utf8'), 'KEEP-BUDGET-GUARD');
  }
  checks.push('scan budgets configurable; invalid/over-budget scans preserve existing output');

  await mkdir(output('scope/web'), { recursive: true });
  await mkdir(output('scope/server'), { recursive: true });
  await writeFile(
    output('scope/web/main.ts'),
    "import { work } from '../server/service';\nexport function main() { return work(); }\n",
  );
  await writeFile(
    output('scope/server/service.ts'),
    '// header\nexport function work() {}\n// selected\n// outside\n',
  );
  await cli([
    'scan',
    output('scope'),
    '--source',
    'web',
    '--source',
    'server/service.ts:2-3',
    '--source',
    './server/service.ts:2-2',
    '--max-files',
    '2',
    '-o',
    output('selected.json'),
  ]);
  await cli(['validate', output('selected.json')]);
  await cli([
    'verify-sources',
    output('selected.json'),
    '--repo-root',
    output('scope'),
    '-o',
    output('selected-checks.json'),
  ]);
  const selected = JSON.parse(await readFile(output('selected.json'), 'utf8'));
  assert.equal(selected.sources.length, 2);
  assert.equal(selected.sources[1].startLine, 2);
  assert.equal(selected.sources[1].endLine, 3);
  assert.ok(selected.edges.some((e) => e.kind === 'imports'));
  assert.ok(!selected.nodes.some((n) => n.id === 'symbol:server/service.ts:work'));
  assert.ok(
    JSON.parse(await readFile(output('selected-checks.json'), 'utf8')).checks.every(
      (c) => c.status === 'current',
    ),
  );
  const selectedGuard = await readFile(output('selected.json'), 'utf8');
  await cli([
    'search',
    output('selected.json'),
    '--query',
    'work',
    '--include-source',
    '-o',
    output('body-search.json'),
  ]);
  const bodySearch = JSON.parse(await readFile(output('body-search.json'), 'utf8'));
  assert.ok(
    bodySearch.matches.some((m) =>
      m.sources.some(
        (s) =>
          s.path === 'server/service.ts' &&
          s.snippets.some((snippet) => snippet.line === 2 && snippet.text.includes('work')),
      ),
    ),
  );
  checks.push(
    'explicit body search returns actual excerpt hit lines without parsing the excerpt as a symbol',
  );
  await cli([
    'impact',
    output('selected.json'),
    '--repo-root',
    output('scope'),
    '-o',
    output('impact.json'),
  ]);
  assert.equal(JSON.parse(await readFile(output('impact.json'), 'utf8')).state, 'current-sources');
  const originalService = await readFile(output('scope/server/service.ts'), 'utf8');
  try {
    await writeFile(
      output('scope/server/service.ts'),
      originalService + '// outside selected lines\n',
    );
    await cli([
      'impact',
      output('selected.json'),
      '--repo-root',
      output('scope'),
      '-o',
      output('impact.json'),
    ]);
    assert.equal(
      JSON.parse(await readFile(output('impact.json'), 'utf8')).state,
      'current-sources',
    );
    await writeFile(
      output('scope/server/service.ts'),
      originalService.replace('work() {}', 'work() { return 2; }'),
    );
    await cli([
      'impact',
      output('selected.json'),
      '--repo-root',
      output('scope'),
      '--include-callers',
      '--limit',
      '1',
      '-o',
      output('impact.json'),
    ]);
    const impact = JSON.parse(await readFile(output('impact.json'), 'utf8'));
    assert.equal(impact.state, 'needs-review');
    assert.equal(impact.summary.sourceStatus.stale, 1);
    assert.ok(impact.summary.totalItems > impact.items.length && impact.truncated);
    assert.equal(impact.items[0].key, 'node:file:server/service.ts');
    assert.equal(impact.items[0].basis, 'source');
    assert.equal(impact.includeDiff, false);
    assert.ok(impact.sources.every((s) => !('diff' in s)));
    await cli([
      'impact',
      output('selected.json'),
      '--repo-root',
      output('scope'),
      '--include-callers',
      '--include-diff',
      '--limit',
      '1',
      '-o',
      output('impact.json'),
    ]);
    const detailedImpact = JSON.parse(await readFile(output('impact.json'), 'utf8'));
    assert.equal(detailedImpact.includeDiff, true);
    assert.deepEqual(detailedImpact.items, impact.items);
    assert.deepEqual(detailedImpact.summary, impact.summary);
    const difference = detailedImpact.sources.find((s) => s.path === 'server/service.ts').diff;
    assert.equal(difference.status, 'compared');
    assert.equal(difference.scope, 'excerpt');
    assert.equal(difference.hunks[0].before.startLine, 2);
    assert.equal(difference.hunks[0].after.startLine, 2);
    assert.equal(difference.hunks[0].before.text, 'export function work() {}\n');
    assert.equal(difference.hunks[0].after.text, 'export function work() { return 2; }\n');
    const stripped = structuredClone(selected);
    stripped.sources.forEach((s) => {
      s.content = '';
    });
    await writeFile(output('stripped.json'), JSON.stringify(stripped));
    await cli([
      'impact',
      output('stripped.json'),
      '--repo-root',
      output('scope'),
      '--include-diff',
      '-o',
      output('stripped-impact.json'),
    ]);
    const unavailable = JSON.parse(
      await readFile(output('stripped-impact.json'), 'utf8'),
    ).sources.find((s) => s.path === 'server/service.ts').diff;
    assert.equal(unavailable.status, 'unavailable');
    assert.ok(unavailable.reason.includes('移除'));
    assert.equal(await readFile(output('selected.json'), 'utf8'), selectedGuard);
    const impactGuard = await readFile(output('impact.json'), 'utf8');
    for (const options of [
      [],
      ['--repo-root', output('missing-root')],
      ['--repo-root', output('scope'), '--limit', '0'],
      ['--repo-root', output('scope'), '--limit', 'NaN'],
    ]) {
      await cli(['impact', output('selected.json'), ...options, '-o', output('impact.json')], 1);
      assert.equal(await readFile(output('impact.json'), 'utf8'), impactGuard);
    }
  } finally {
    await writeFile(output('scope/server/service.ts'), originalService);
  }
  checks.push(
    'impact verifies real excerpt drift, excludes outside-range edits, expands callers before display limits and preserves material/output on failure',
    'explicit source diffs retain real before/after lines, expose removed baselines and leave review candidates unchanged; default reports omit source text',
  );
  for (const source of ['../outside.ts', 'server/service.ts:8-9', 'missing.ts', 'web:1-2']) {
    await cli(['scan', output('scope'), '--source', source, '-o', output('selected.json')], 1);
    assert.equal(await readFile(output('selected.json'), 'utf8'), selectedGuard);
  }
  checks.push(
    'repeatable source selections merge real line ranges, preserve root/import direction and reject invalid selections without overwriting',
  );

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
