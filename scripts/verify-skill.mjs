import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  mkdtemp,
  mkdir,
  cp,
  symlink,
  readFile,
  writeFile,
  access,
  rm,
  lstat,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const directory = await mkdtemp(path.join(tmpdir(), 'ahatrace-skill-'));
const runtime = path.join(directory, 'runtime with spaces');
const target = path.join(directory, '目标 项目');
const skillHome = path.join(directory, 'skill home');
const runner = path.join(skillHome, 'ahatrace/scripts/ahatrace.mjs');
const installer = path.join(runtime, 'scripts/install-skill.mjs');
const steps = [];
const checks = [];
const env = { ...process.env };
for (const prefix of ['AHATRACE', 'WANXING'])
  for (const suffix of ['ROOT', 'API_KEY', 'BASE_URL', 'MODEL']) delete env[`${prefix}_${suffix}`];
const normalize = (value) => String(value).replaceAll(directory, '<temp>');
async function run(file, args = [], expected = 0) {
  let result;
  try {
    result = {
      ...(await exec(process.execPath, [file, ...args], {
        cwd: target,
        env,
        timeout: 20000,
        maxBuffer: 4 * 1024 * 1024,
      })),
      code: 0,
    };
  } catch (error) {
    result = error;
  }
  steps.push({ entry: normalize(file), arguments: args.map(normalize), exitCode: result.code });
  assert.equal(
    result.code,
    expected,
    `${JSON.stringify(steps.at(-1))}\n${normalize(result.stdout ?? '').slice(-5000)}\n${normalize(result.stderr ?? '')}`,
  );
  return String(result.stdout ?? '');
}
const cli = (args, expected) => run(runner, args, expected);
const output = (file) => path.join(target, '.ahatrace', file);
const json = async (file) => JSON.parse(await readFile(output(file), 'utf8'));
try {
  await mkdir(runtime, { recursive: true });
  await mkdir(target, { recursive: true });
  for (const dir of ['src/core', 'src/node', 'skills/ahatrace'])
    await cp(path.join(root, dir), path.join(runtime, dir), { recursive: true });
  await mkdir(path.join(runtime, 'scripts'), { recursive: true });
  for (const file of ['package.json', 'scripts/install-skill.mjs'])
    await cp(path.join(root, file), path.join(runtime, file));
  await symlink(
    path.join(root, 'node_modules'),
    path.join(runtime, 'node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  await cp(path.join(root, 'examples/cache-service'), path.join(target, 'src'), {
    recursive: true,
  });
  // 没有构建目录，且所有子进程禁止 TCP/fetch；tsx 的本地 IPC 仍允许。
  const networkLog = path.join(directory, 'network-attempts.log');
  const preload = path.join(directory, 'block-network.mjs');
  await writeFile(
    preload,
    `import fs from 'node:fs';\nimport net from 'node:net';\nconst fail=()=>{fs.appendFileSync(${JSON.stringify(networkLog)},'attempt\\n');throw new Error('Network forbidden in Skill regression');};\nglobalThis.fetch=fail;\nconst connect=net.Socket.prototype.connect;\nnet.Socket.prototype.connect=function(...args){const value=Array.isArray(args[0])?args[0][0]:args[0];if(typeof value==='number'||(value&&typeof value==='object'&&value.port!==undefined))return fail();return connect.apply(this,args);};\n`,
  );
  env.NODE_OPTIONS = `${env.NODE_OPTIONS || ''} --import=${pathToFileURL(preload).href}`.trim();
  await run(installer, ['--target', skillHome]);
  await run(installer, ['--target', skillHome]);
  assert.equal(JSON.parse(await cli(['doctor'])).htmlRequired, false);
  checks.push(
    'complete skill installation is idempotent and runnable from a different directory with spaces',
  );
  await cp(path.join(root, 'examples/function-entry'), path.join(target, 'function-entry'), {
    recursive: true,
  });
  await cli(['scan', './function-entry', '-o', '.ahatrace/function-entry.json']);
  const functionEntry = await json('function-entry.json');
  assert.ok(
    !functionEntry.edges.some(
      (e) => e.kind === 'calls' && e.source === 'symbol:main.ts:withLocalLoader',
    ),
  );
  const defaultSearch = JSON.parse(
    await cli(['search', '.ahatrace/function-entry.json', '--query', 'default service.ts']),
  );
  assert.equal(defaultSearch.matches[0].nodeId, 'symbol:service.ts:default');
  const entryContext = JSON.parse(
    await cli([
      'context',
      '.ahatrace/function-entry.json',
      '--from',
      'symbol:main.ts:main',
      '--to',
      'symbol:storage/store.ts:getRecord',
    ]),
  );
  assert.deepEqual(entryContext.path, [
    'symbol:main.ts:main',
    'symbol:service.ts:default',
    'symbol:storage/store.ts:getRecord',
  ]);
  const entryPlan = JSON.parse(
    await cli([
      'plan',
      '.ahatrace/function-entry.json',
      '--nodes',
      'symbol:storage/store.ts:getRecord',
    ]),
  );
  assert.ok(entryPlan.scope.relatedNodeIds.includes('symbol:service.ts:default'));
  assert.ok(entryPlan.scope.relatedNodeIds.includes('symbol:main.ts:main'));
  const entrySources = JSON.parse(
    await cli(['verify-sources', '.ahatrace/function-entry.json', '--repo-root', 'function-entry']),
  );
  assert.ok(entrySources.checks.every((c) => c.status === 'current'));
  checks.push(
    'installed Skill scans arrows, default exports and re-export aliases, excludes shadowed calls and follows the sourced chain through search/context/plan offline',
  );
  await cli(['scan', './src', '-o', '.ahatrace/project.json']);
  const project = await json('project.json');
  await cli([
    'plan',
    '.ahatrace/project.json',
    '--nodes',
    'symbol:cache.ts:loadSingleflight',
    '--question',
    '理解同 Key 共享条件',
    '--limit',
    '50',
    '-o',
    '.ahatrace/focused-plan.json',
  ]);
  const focusedPlan = await json('focused-plan.json');
  assert.deepEqual(focusedPlan.scope.anchorNodeIds, ['symbol:cache.ts:loadSingleflight']);
  assert.ok(focusedPlan.steps[0].sourceRefs.length > 0);
  assert.ok(!focusedPlan.scope.relatedNodeIds.includes('file:retry.ts'));
  assert.ok(!focusedPlan.scope.relatedNodeIds.includes('file:ttl.ts'));
  const planGuard = await readFile(output('focused-plan.json'), 'utf8');
  await cli(
    [
      'plan',
      '.ahatrace/project.json',
      '--query',
      'not-a-real-topic',
      '-o',
      '.ahatrace/focused-plan.json',
    ],
    1,
  );
  assert.equal(await readFile(output('focused-plan.json'), 'utf8'), planGuard);
  checks.push(
    'focused plan follows relevant calls with exact evidence and rejects missing scope without overwriting',
  );
  await mkdir(path.join(target, 'server'), { recursive: true });
  await writeFile(
    path.join(target, 'server/service.ts'),
    Array.from({ length: 1600 }, (_, i) => `// line ${i + 1} ${'x'.repeat(60)}`).join('\n'),
  );
  await cli([
    'scan',
    '.',
    '--source',
    'src/cache.ts',
    '--source',
    'src/database.ts',
    '--source',
    'server/service.ts:2-3',
    '--source',
    'server/service.ts:7-7',
    '--max-files',
    '3',
    '-o',
    '.ahatrace/selected.json',
  ]);
  const selected = await json('selected.json');
  assert.equal(selected.sources.length, 4);
  assert.equal(selected.nodes.filter((n) => n.id === 'file:server/service.ts').length, 1);
  assert.deepEqual(
    selected.sources.filter((s) => s.hashScope === 'excerpt').map((s) => [s.startLine, s.endLine]),
    [
      [2, 3],
      [7, 7],
    ],
  );
  const selectedSourceChecks = JSON.parse(
    await cli(['verify-sources', '.ahatrace/selected.json', '--repo-root', '.']),
  );
  assert.equal(selectedSourceChecks.checks.length, 4);
  assert.ok(selectedSourceChecks.checks.every((c) => c.status === 'current'));
  const selectedPlan = JSON.parse(
    await cli([
      'plan',
      '.ahatrace/selected.json',
      '--nodes',
      'file:server/service.ts',
      '--limit',
      '1',
    ]),
  );
  assert.equal(selectedPlan.steps[0].sourceRefs.length, 2);
  const selectedGuard = await readFile(output('selected.json'), 'utf8');
  await cli(
    ['scan', '.', '--source', 'server/service.ts:9000-9001', '-o', '.ahatrace/selected.json'],
    1,
  );
  assert.equal(await readFile(output('selected.json'), 'utf8'), selectedGuard);
  checks.push(
    'installed Skill selects multiple modules and large-file excerpts under one root, verifies exact sources and preserves output on invalid ranges',
  );
  const foundSymbol = JSON.parse(
    await cli(['search', '.ahatrace/project.json', '--query', 'loadSingleflight']),
  );
  assert.equal(foundSymbol.matches[0].nodeId, 'symbol:cache.ts:loadSingleflight');
  assert.equal(foundSymbol.bodySearch.enabled, false);
  const excerptSearch = JSON.parse(
    await cli([
      'search',
      '.ahatrace/selected.json',
      '--query',
      'server/service.ts line 7',
      '--include-source',
    ]),
  );
  assert.equal(excerptSearch.matches[0].nodeId, 'file:server/service.ts');
  assert.ok(
    excerptSearch.matches[0].sources.some((s) =>
      s.snippets.some((snippet) => snippet.line === 7 && snippet.text.includes('line 7')),
    ),
  );
  await writeFile(path.join(target, 'server/first.ts'), 'export function load() { return 1; }\n');
  await writeFile(path.join(target, 'server/second.ts'), 'export function load() { return 2; }\n');
  await cli([
    'scan',
    '.',
    '--source',
    'server/first.ts',
    '--source',
    'server/second.ts',
    '-o',
    '.ahatrace/ambiguous.json',
  ]);
  const ambiguousSearch = JSON.parse(
    await cli(['search', '.ahatrace/ambiguous.json', '--query', 'load', '--limit', '1']),
  );
  assert.equal(ambiguousSearch.totalMatches, 2);
  assert.equal(ambiguousSearch.ambiguities[0].nodeIds.length, 2);
  const clippedContext = JSON.parse(
    await cli(['context', '.ahatrace/ambiguous.json', '--query', 'load', '--limit', '1']),
  );
  assert.equal(clippedContext.nodes.length, 1);
  assert.equal(clippedContext.scope.ambiguities[0].nodeIds.length, 2);
  assert.ok(clippedContext.scope.omittedNodeIds.includes('symbol:server/second.ts:load'));
  const duplicateContext = JSON.parse(
    await cli([
      'context',
      '.ahatrace/ambiguous.json',
      '--nodes',
      'symbol:server/second.ts:load,symbol:server/second.ts:load',
      '--limit',
      '1',
    ]),
  );
  assert.equal(duplicateContext.matchedNodes, 1);
  assert.equal(duplicateContext.truncated, false);
  const disambiguated = JSON.parse(
    await cli(['search', '.ahatrace/ambiguous.json', '--query', 'load server/second.ts']),
  );
  assert.equal(disambiguated.matches.length, 1);
  const pickedId = disambiguated.matches[0].nodeId;
  const pickedPlan = JSON.parse(
    await cli(['plan', '.ahatrace/ambiguous.json', '--nodes', pickedId]),
  );
  assert.deepEqual(pickedPlan.scope.anchorNodeIds, ['symbol:server/second.ts:load']);
  const pickedContext = JSON.parse(
    await cli(['context', '.ahatrace/ambiguous.json', '--nodes', pickedId]),
  );
  assert.equal(pickedContext.sources[0].path, 'server/second.ts');
  await cli(
    [
      'search',
      '.ahatrace/ambiguous.json',
      '--query',
      'not-a-real-name',
      '-o',
      '.ahatrace/selected.json',
    ],
    1,
  );
  assert.equal(await readFile(output('selected.json'), 'utf8'), selectedGuard);
  for (const options of [
    ['--query', ''],
    ['--query', ' \t'],
    ['--query', 'not-a-real-name'],
    ['--query', '', '--nodes', pickedId],
  ]) {
    await cli(
      ['context', '.ahatrace/ambiguous.json', ...options, '-o', '.ahatrace/selected.json'],
      1,
    );
    assert.equal(await readFile(output('selected.json'), 'utf8'), selectedGuard);
  }
  checks.push(
    'installed Skill reports context ambiguity before clipping, deduplicates explicit nodes and rejects invalid scopes without overwriting',
  );
  checks.push(
    'installed Skill searches metadata and excerpt bodies, reports same-name candidates before clipping and passes an explicitly disambiguated node to context/plan without network',
  );
  const overview = JSON.parse(await cli(['context', '.ahatrace/project.json']));
  assert.ok(overview.nodes.length > 0);
  assert.ok(overview.sources.every((source) => !('content' in source) && !('excerpt' in source)));
  await mkdir(path.join(target, 'late-entry'));
  await writeFile(
    path.join(target, 'late-entry/main.ts'),
    `${'// unrelated file header padding padding\n'.repeat(180)}export function lateEntry() {\n  return 'SAVED-LATE-IMPLEMENTATION';\n}\n`,
  );
  await cli(['scan', 'late-entry', '-o', '.ahatrace/late-entry.json']);
  await writeFile(path.join(target, 'late-entry/main.ts'), '// MUTATED-CURRENT-FILE\n');
  const lateContext = JSON.parse(
    await cli([
      'context',
      '.ahatrace/late-entry.json',
      '--nodes',
      'symbol:main.ts:lateEntry',
      '--include-source',
    ]),
  );
  assert.equal(lateContext.sources[0].snippets[0].line, 181);
  assert.equal(lateContext.sources[0].snippets[0].endLine, 183);
  assert.ok(lateContext.sources[0].excerpt.includes('SAVED-LATE-IMPLEMENTATION'));
  assert.ok(!lateContext.sources[0].excerpt.includes('unrelated file header'));
  assert.ok(!lateContext.sources[0].excerpt.includes('MUTATED-CURRENT-FILE'));
  const selectedContext = JSON.parse(
    await cli([
      'context',
      '.ahatrace/selected.json',
      '--nodes',
      'file:server/service.ts',
      '--include-source',
    ]),
  );
  assert.deepEqual(
    selectedContext.sources.map((s) => s.snippets.map((r) => [r.line, r.endLine])),
    [[[2, 3]], [[7, 7]]],
  );
  checks.push(
    'installed Skill returns late function evidence and selected excerpt coordinates from saved bodies without network or live source reads',
  );
  const context = JSON.parse(
    await cli(['context', '.ahatrace/project.json', '--query', 'cache', '--include-source']),
  );
  assert.ok(context.sources.some((source) => source.excerpt?.includes('inFlight')));
  const route = JSON.parse(
    await cli([
      'context',
      '.ahatrace/project.json',
      '--from',
      'file:main.ts',
      '--to',
      'file:database.ts',
    ]),
  );
  assert.deepEqual(route.path, [
    'file:main.ts',
    'file:api.ts',
    'file:cache.ts',
    'file:database.ts',
  ]);
  const source = project.sources.find((item) => item.path === 'cache.ts');
  const draft = {
    id: 'lesson:shared-task',
    title: '共享任务怎样合并回源',
    summary: '同一进程内同 Key 共享在途 Promise。',
    goal: '理解合并条件与失败清理。',
    prerequisites: [],
    misconception: '多个进程的独立 Map 不共享在途状态。',
    explanation: [
      {
        title: '检查与登记',
        body: 'cache.ts 先检查缓存和 inFlight，创建读库 Promise 后登记，并通过 finally 清理在途任务。',
      },
    ],
    experiment: 'singleflight',
    nodeIds: ['file:cache.ts'],
    sourceIds: [source.id],
    questions: [
      {
        id: 'lesson:shared-task:q1',
        prompt: '四个独立进程能靠各自 Map 保证全局只回源一次吗？',
        options: ['能', '不能'],
        answer: 1,
        explanation: '内存状态不跨进程共享。',
      },
    ],
  };
  await writeFile(output('lesson.json'), JSON.stringify(draft));
  await cli([
    'lesson',
    '.ahatrace/project.json',
    '--draft',
    '.ahatrace/lesson.json',
    '-o',
    '.ahatrace/learned.json',
  ]);
  await cli(['validate', '.ahatrace/learned.json']);
  await cli(['markdown', '.ahatrace/learned.json', '-o', '.ahatrace/guide.md']);
  const guide = await readFile(output('guide.md'), 'utf8');
  assert.ok(guide.includes(draft.title) && guide.includes('cache.ts'));
  assert.ok(!guide.includes('const inFlight'));
  await cli([
    'markdown',
    '.ahatrace/learned.json',
    '--concept',
    draft.id,
    '--include-source',
    '-o',
    '.ahatrace/with-source.md',
  ]);
  assert.ok((await readFile(output('with-source.md'), 'utf8')).includes('const inFlight'));
  const diagramDraft = JSON.parse(
    await readFile(path.join(root, 'examples/cache-diagrams.json'), 'utf8'),
  );
  const referenceProject = JSON.parse(
    await readFile(path.join(root, 'examples/cache-project.ahatrace.json'), 'utf8'),
  );
  const remapRef = (ref) => ({
    ...ref,
    sourceId: project.sources.find(
      (s) => s.path === referenceProject.sources.find((s) => s.id === ref.sourceId).path,
    ).id,
  });
  for (const diagram of diagramDraft.diagrams) {
    if (diagram.sourceRefs) diagram.sourceRefs = diagram.sourceRefs.map(remapRef);
    for (const item of [...diagram.nodes, ...diagram.edges, ...(diagram.steps ?? [])])
      if (item.sourceRefs) item.sourceRefs = item.sourceRefs.map(remapRef);
    diagram.sourceIds = diagram.sourceIds.map((id) => {
      const sourcePath = referenceProject.sources.find((source) => source.id === id).path;
      return project.sources.find((source) => source.path === sourcePath).id;
    });
    diagram.conceptIds = diagram.conceptIds?.length ? [draft.id] : [];
  }
  await writeFile(output('diagrams.json'), JSON.stringify(diagramDraft));
  await cli([
    'diagram',
    '.ahatrace/learned.json',
    '--draft',
    '.ahatrace/diagrams.json',
    '-o',
    '.ahatrace/visual.json',
  ]);
  const currentImpact = JSON.parse(
    await cli(['impact', '.ahatrace/visual.json', '--repo-root', 'src']),
  );
  assert.equal(currentImpact.state, 'current-sources');
  assert.equal(currentImpact.summary.totalItems, 0);
  const visualGuard = await readFile(output('visual.json'), 'utf8');
  const linkedProject = JSON.parse(visualGuard);
  const linkedDiagram = linkedProject.diagrams[0];
  linkedDiagram.nodeIds = [];
  linkedDiagram.conceptIds = [];
  linkedDiagram.nodes.forEach((n, i) => {
    n.projectNodeId = i === 0 ? 'file:cache.ts' : undefined;
  });
  linkedProject.diagrams = [linkedDiagram];
  await writeFile(output('object-linked.json'), JSON.stringify(linkedProject));
  const linkedContext = JSON.parse(
    await cli(['context', '.ahatrace/object-linked.json', '--nodes', 'file:cache.ts']),
  );
  assert.equal(linkedContext.diagrams.length, 1);
  assert.deepEqual(linkedContext.diagrams[0].steps, linkedDiagram.steps);
  for (const sourceId of linkedDiagram.sourceIds)
    assert.ok(linkedContext.sources.some((s) => s.id === sourceId));
  checks.push(
    'installed Skill includes a whole diagram and its evidence when only a diagram object links the selected project node',
  );
  const cacheFile = path.join(target, 'src/cache.ts');
  const savedCache = await readFile(cacheFile, 'utf8');
  try {
    await writeFile(cacheFile, savedCache + '\n// controlled source drift for review\n');
    await cli([
      'impact',
      '.ahatrace/visual.json',
      '--repo-root',
      'src',
      '--include-callers',
      '-o',
      '.ahatrace/impact.json',
    ]);
    const impact = await json('impact.json');
    assert.equal(impact.state, 'needs-review');
    assert.equal(impact.summary.sourceStatus.stale, 1);
    assert.ok(impact.items.some((i) => i.kind === 'diagram'));
    assert.ok(impact.items.some((i) => i.key === `concept:${draft.id}` && i.basis === 'source'));
    assert.ok(impact.items.some((i) => i.key === 'node:file:main.ts' && i.basis === 'structure'));
    assert.ok(!impact.items.some((i) => i.key === 'node:file:retry.ts'));
    assert.ok(impact.sources.every((s) => !('diff' in s)));
    await cli([
      'impact',
      '.ahatrace/visual.json',
      '--repo-root',
      'src',
      '--include-callers',
      '--include-diff',
      '-o',
      '.ahatrace/impact-diff.json',
    ]);
    const diffReport = await json('impact-diff.json');
    assert.deepEqual(diffReport.items, impact.items);
    assert.deepEqual(diffReport.summary, impact.summary);
    const difference = diffReport.sources.find((s) => s.path === 'cache.ts').diff;
    assert.equal(difference.status, 'compared');
    assert.equal(difference.scope, 'file');
    assert.equal(difference.precision, 'line');
    assert.ok(difference.hunks.some((h) => h.after.text.includes('controlled source drift')));
    const appended = difference.hunks[0];
    const originalLineCount = savedCache.split('\n').length - (savedCache.endsWith('\n') ? 1 : 0);
    assert.equal(appended.before.startLine, originalLineCount + 1);
    assert.equal(appended.before.lineCount, 0);
    assert.equal(appended.after.startLine, originalLineCount + 1);
    assert.equal(await readFile(output('visual.json'), 'utf8'), visualGuard);
    const impactGuard = await readFile(output('impact.json'), 'utf8');
    await cli(
      [
        'impact',
        '.ahatrace/visual.json',
        '--repo-root',
        'src',
        '--limit',
        '0',
        '-o',
        '.ahatrace/impact.json',
      ],
      1,
    );
    assert.equal(await readFile(output('impact.json'), 'utf8'), impactGuard);
  } finally {
    await writeFile(cacheFile, savedCache);
  }
  const restoredImpact = JSON.parse(
    await cli(['impact', '.ahatrace/visual.json', '--repo-root', 'src']),
  );
  assert.equal(restoredImpact.state, 'current-sources');
  checks.push(
    'installed Skill traces controlled source drift to lessons, diagrams and optional caller entries, preserves material/output and returns to current after byte restoration',
    'installed Skill returns opt-in source diffs with actual append coordinates and identical review scope, without network or target execution',
  );
  await cli(['guide', '.ahatrace/visual.json', '-o', '.ahatrace/package']);
  const visualGuide = await readFile(output('package/guide.md'), 'utf8');
  const imagePaths = [...visualGuide.matchAll(/!\[.*?\]\((diagrams\/[^)]+\.svg)\)/g)].map(
    (match) => match[1],
  );
  assert.equal(imagePaths.length, 3);
  for (const image of imagePaths) {
    const svg = await readFile(output(`package/${image}`), 'utf8');
    assert.ok(svg.includes('<svg') && svg.includes('<polyline') && svg.includes('<tspan'));
    assert.ok(!/<script|<foreignObject|onload=/.test(svg));
  }
  assert.ok(visualGuide.indexOf('![') < visualGuide.indexOf('## 阅读路径'));
  const packageData = await json('package/project.json');
  assert.equal(packageData.diagrams.length, 3);
  assert.ok(packageData.sources.every((source) => !source.content));
  await cli(['guide', '.ahatrace/visual.json', '-o', '.ahatrace/package'], 1);
  assert.equal(await readFile(output('package/guide.md'), 'utf8'), visualGuide);
  checks.push(
    'scan, scoped context, host-authored lesson and diagrams produce a visual Markdown package with three actual SVG illustrations, without HTML, browser or model configuration; existing package is preserved',
  );
  await cli([
    'guide',
    '.ahatrace/visual.json',
    '--concept',
    draft.id,
    '-o',
    '.ahatrace/focused-package',
  ]);
  const focusedPackage = await json('focused-package/project.json');
  const focusedScope = await json('focused-package/scope.json');
  assert.equal(focusedPackage.diagrams.length, 2);
  assert.equal(focusedScope.mode, 'focused');
  assert.ok(focusedPackage.sources.every((s) => !s.content));
  assert.equal(JSON.parse(await cli(['check', '.ahatrace/focused-package'])).ok, true);
  const focusedReceiptText = await readFile(output('focused-package/verification.json'), 'utf8');
  const focusedScopeText = await readFile(output('focused-package/scope.json'), 'utf8');
  const focusedGuideText = await readFile(output('focused-package/guide.md'), 'utf8');
  for (const [file, content] of [
    [
      'scope.json',
      JSON.stringify({ ...focusedScope, diagrams: { ...focusedScope.diagrams, includedIds: [] } }),
    ],
    ['guide.md', focusedGuideText.replace(/^!\[.*\]\(.*\)$/gm, '')],
  ]) {
    const receipt = JSON.parse(focusedReceiptText);
    receipt.artifacts.find((a) => a.path === file).sha256 = createHash('sha256')
      .update(content)
      .digest('hex');
    await writeFile(output(`focused-package/${file}`), content);
    await writeFile(output('focused-package/verification.json'), JSON.stringify(receipt));
    await cli(['check', '.ahatrace/focused-package'], 1);
    await writeFile(
      output(`focused-package/${file}`),
      file === 'guide.md' ? focusedGuideText : focusedScopeText,
    );
    await writeFile(output('focused-package/verification.json'), focusedReceiptText);
  }
  checks.push(
    'installed Skill rejects rehashed coverage contradictions and missing Markdown illustrations',
  );
  const experimentText = await readFile(output('focused-package/experiments.json'), 'utf8');
  const experiments = JSON.parse(experimentText);
  assert.equal(experiments.comparisons.length, 1);
  const comparison = experiments.comparisons[0];
  assert.deepEqual(comparison.conceptIds, [draft.id]);
  for (const result of [comparison.baseline, comparison.comparison]) {
    assert.deepEqual(
      JSON.parse(
        await cli(['simulate', comparison.kind, '--params', JSON.stringify(result.parameters)]),
      ),
      result,
    );
    for (const assumption of result.assumptions) assert.ok(focusedGuideText.includes(assumption));
  }
  const corruptedExperiment = experimentText.replace('"value": "12"', '"value": "999"');
  const experimentReceipt = JSON.parse(focusedReceiptText);
  experimentReceipt.artifacts.find((a) => a.path === 'experiments.json').sha256 = createHash(
    'sha256',
  )
    .update(corruptedExperiment)
    .digest('hex');
  await writeFile(output('focused-package/experiments.json'), corruptedExperiment);
  await writeFile(output('focused-package/verification.json'), JSON.stringify(experimentReceipt));
  await cli(['check', '.ahatrace/focused-package'], 1);
  await writeFile(output('focused-package/experiments.json'), experimentText);
  await writeFile(output('focused-package/verification.json'), focusedReceiptText);
  checks.push(
    'installed Skill delivers scoped A/B experiments with assumptions, reproduces both runs offline and rejects rehashed false metrics',
  );
  await cli([
    'guide',
    '.ahatrace/object-linked.json',
    '--nodes',
    'file:cache.ts',
    '-o',
    '.ahatrace/object-package',
  ]);
  const objectPackage = await json('object-package/project.json');
  assert.equal(objectPackage.diagrams.length, 1);
  assert.deepEqual(objectPackage.diagrams[0].steps, linkedDiagram.steps);
  assert.ok(
    objectPackage.diagrams[0].nodes.every(
      (n) => !n.projectNodeId || n.projectNodeId === 'file:cache.ts',
    ),
  );
  assert.equal(JSON.parse(await cli(['check', '.ahatrace/object-package'])).ok, true);
  checks.push(
    'installed Skill exports scoped concept guides and whole object-linked figures with hashed scope lists, without HTML or a browser',
  );
  const sourceChecks = JSON.parse(
    await cli(['verify-sources', '.ahatrace/visual.json', '--repo-root', 'src']),
  );
  assert.ok(sourceChecks.checks.every((s) => s.status === 'current'));
  const readingPlan = JSON.parse(
    await cli([
      'plan',
      '.ahatrace/visual.json',
      '--audience',
      'experienced',
      '--question',
      '核实缓存边界',
    ]),
  );
  assert.ok(readingPlan.steps.some((s) => s.description.includes('核实缓存边界')));
  let browserAvailable = true;
  try {
    await access(chromium.executablePath());
  } catch {
    browserAvailable = false;
  }
  if (process.argv.includes('--require-browser'))
    assert.ok(browserAvailable, 'Strict Skill regression requires installed Chromium');
  if (browserAvailable) {
    await cli([
      'finalize',
      '.ahatrace/visual.json',
      '--repo-root',
      'src',
      '-o',
      '.ahatrace/finalized',
    ]);
    const receipt = await json('finalized/verification.json');
    assert.ok(receipt.stages.every((s) => s.status === 'passed'));
    assert.equal(JSON.parse(await cli(['check', '.ahatrace/finalized'])).ok, true);
    const ttlFile = path.join(target, 'src/ttl.ts');
    const savedTtl = await readFile(ttlFile, 'utf8');
    try {
      await writeFile(ttlFile, '// unrelated controlled drift\n');
      await cli([
        'finalize',
        '.ahatrace/visual.json',
        '--concept',
        draft.id,
        '--repo-root',
        'src',
        '-o',
        '.ahatrace/scoped-finalized',
      ]);
      const scopedReceipt = await json('scoped-finalized/verification.json');
      assert.ok(scopedReceipt.stages.every((s) => s.status === 'passed'));
      assert.ok(scopedReceipt.sources.every((s) => s.path !== 'ttl.ts' && s.status === 'current'));
      assert.equal(JSON.parse(await cli(['check', '.ahatrace/scoped-finalized'])).ok, true);
      await cli(
        ['finalize', '.ahatrace/visual.json', '--repo-root', 'src', '-o', '.ahatrace/full-drift'],
        1,
      );
      await assert.rejects(access(output('full-drift')));
    } finally {
      await writeFile(ttlFile, savedTtl);
    }
    await writeFile(path.join(target, 'src/cache.ts'), '// changed after analysis\n');
    await cli(
      ['finalize', '.ahatrace/visual.json', '--repo-root', 'src', '-o', '.ahatrace/stale'],
      1,
    );
    await assert.rejects(access(output('stale')));
    await cli(
      [
        'finalize',
        '.ahatrace/visual.json',
        '--concept',
        draft.id,
        '--repo-root',
        'src',
        '-o',
        '.ahatrace/scoped-stale',
      ],
      1,
    );
    await assert.rejects(access(output('scoped-stale')));
    await cp(path.join(root, 'examples/cache-service/cache.ts'), path.join(target, 'src/cache.ts'));
    checks.push(
      'strict finalize runs installed Chromium offline, binds all files to a receipt, and rejects source drift',
    );
  } else
    checks.push(
      'strict finalize skipped: Chromium is not installed; compatibility guide records browser=skipped',
    );
  const a = JSON.parse(
    await cli(['simulate', 'singleflight', '--params', '{"concurrency":60,"enabled":true}']),
  );
  const b = JSON.parse(
    await cli(['simulate', 'singleflight', '--params', '{"concurrency":60,"enabled":false}']),
  );
  assert.equal(a.metrics[0].value, '1');
  assert.equal(b.metrics[0].value, '60');
  const retry = JSON.parse(await cli(['simulate', 'retry', '--params', '{"idempotent":true}']));
  assert.equal(retry.metrics[1].value, '1');
  const ttl = JSON.parse(await cli(['simulate', 'ttl', '--params', '{"jitter":0}']));
  assert.equal(ttl.metrics[0].value, '200');
  assert.deepEqual(ttl, JSON.parse(await cli(['simulate', 'ttl', '--params', '{"jitter":0}'])));
  assert.ok(ttl.assumptions.length > 0);
  await assert.rejects(access(path.join(runtime, 'dist-portable')));
  await assert.rejects(access(path.join(runtime, 'dist')));
  await assert.rejects(access(path.join(runtime, 'public')));
  checks.push(
    'three deterministic experiments run with no Vite, build or HTML template; fixed parameters reproduce results',
  );
  const guard = output('guard.txt');
  await writeFile(guard, 'KEEP-OUTPUT-390');
  await writeFile(output('bad-draft.json'), JSON.stringify({ ...draft, sourceIds: ['missing'] }));
  const rejected = [
    ['guide', '.ahatrace/learned.json', '-o', '.ahatrace/guard.txt'],
    ['guide', '.ahatrace/visual.json', '--mode', 'unknown', '-o', '.ahatrace/guard.txt'],
    [
      'lesson',
      '.ahatrace/project.json',
      '--draft',
      '.ahatrace/bad-draft.json',
      '-o',
      '.ahatrace/guard.txt',
    ],
    [
      'lesson',
      '.ahatrace/learned.json',
      '--draft',
      '.ahatrace/lesson.json',
      '-o',
      '.ahatrace/guard.txt',
    ],
    ['simulate', 'ttl', '--params', '{"jiter":5}', '-o', '.ahatrace/guard.txt'],
    [
      'context',
      '.ahatrace/project.json',
      '--query',
      'cache',
      '--nodes',
      'file:cache.ts',
      '-o',
      '.ahatrace/guard.txt',
    ],
    ['export', '.ahatrace/learned.json', '-o', '.ahatrace/guard.txt'],
  ];
  for (const args of rejected) {
    await cli(args, 1);
    assert.equal(await readFile(guard, 'utf8'), 'KEEP-OUTPUT-390');
  }
  await writeFile(
    output('lesson.json'),
    JSON.stringify({ ...draft, title: '修订讲解', nodeIds: ['file:database.ts'] }),
  );
  await cli([
    'lesson',
    '.ahatrace/learned.json',
    '--draft',
    '.ahatrace/lesson.json',
    '--replace',
    '-o',
    '.ahatrace/revised.json',
  ]);
  const revised = await json('revised.json');
  assert.equal(revised.concepts.length, 1);
  assert.ok(
    !revised.nodes.find((node) => node.id === 'file:cache.ts').conceptIds.includes(draft.id),
  );
  assert.ok(
    revised.nodes.find((node) => node.id === 'file:database.ts').conceptIds.includes(draft.id),
  );
  checks.push(
    'invalid references, duplicate concepts, parameter typos, conflicting scopes and absent HTML templates preserve existing output; replacement is explicit',
  );
  // 完成默认闭环后才加入阅读器源码，通过真实 Skill 入口构建并按需导出。
  await cp(path.join(root, 'src'), path.join(runtime, 'src'), { recursive: true });
  await mkdir(path.join(runtime, 'examples'));
  await cp(
    path.join(root, 'examples/cache-project.ahatrace.json'),
    path.join(runtime, 'examples/cache-project.ahatrace.json'),
  );
  for (const file of [
    'tsconfig.json',
    'vite.config.ts',
    'vite.portable.config.ts',
    'index.html',
    'scripts/prepare-portable.mjs',
  ])
    await cp(path.join(root, file), path.join(runtime, file));
  await cli(['build-html']);
  await access(path.join(runtime, 'dist-portable/index.html'));
  await assert.rejects(access(path.join(target, 'dist')));
  await cli(['export', '.ahatrace/visual.json', '-o', '.ahatrace/guide.html']);
  const html = await readFile(output('guide.html'), 'utf8');
  assert.ok(html.includes(draft.title));
  assert.ok(html.includes('cache-architecture'));
  assert.ok(!html.includes('"content":"import { readProduct }'));
  checks.push(
    'explicit build-html builds inside runtime; optional export writes into the target project',
  );
  const copied = path.join(directory, 'copied skill');
  await cp(path.join(runtime, 'skills/ahatrace'), copied, { recursive: true });
  env.AHATRACE_ROOT = runtime;
  const copiedRunner = path.join(copied, 'scripts/ahatrace.mjs');
  assert.equal(JSON.parse(await run(copiedRunner, ['doctor'])).root, runtime);
  assert.equal(
    JSON.parse(await run(copiedRunner, ['simulate', 'singleflight'])).metrics[0].value,
    '1',
  );
  delete env.AHATRACE_ROOT;
  env.WANXING_ROOT = runtime;
  assert.equal(JSON.parse(await run(copiedRunner, ['doctor'])).root, runtime);
  env.AHATRACE_ROOT = path.join(directory, 'missing runtime');
  await run(copiedRunner, ['doctor'], 1);
  delete env.AHATRACE_ROOT;
  delete env.WANXING_ROOT;
  checks.push('copied skill can use an explicitly configured runtime without hardcoded paths');
  checks.push('legacy runtime variable is accepted; the new variable takes precedence');
  await run(installer, ['--target', skillHome, '--uninstall']);
  await assert.rejects(lstat(path.join(skillHome, 'ahatrace')));
  await access(path.join(runtime, 'skills/ahatrace/SKILL.md'));
  const occupied = path.join(directory, 'occupied skills');
  await mkdir(path.join(occupied, 'ahatrace'), { recursive: true });
  await writeFile(path.join(occupied, 'ahatrace/keep.txt'), 'KEEP-SKILL-382');
  await run(installer, ['--target', occupied], 1);
  assert.equal(await readFile(path.join(occupied, 'ahatrace/keep.txt'), 'utf8'), 'KEEP-SKILL-382');
  checks.push(
    'uninstall removes only the managed link; existing unrelated skill directories are preserved',
  );
  let networkAttempts = '';
  try {
    networkAttempts = await readFile(networkLog, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  assert.equal(networkAttempts, '');
  await mkdir(path.join(root, '.local/verification'), { recursive: true });
  await writeFile(
    path.join(root, '.local/verification/skill-smoke.json'),
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        result: 'passed',
        commands: steps.length,
        separateModelKeys: false,
        initialRuntimeHasBuild: false,
        network: { tcpAndFetchBlocked: true, attempts: 0 },
        checks,
        steps,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    `${steps.length} 条跨目录 Skill 安装/调用命令与产物检查通过；收据：.local/verification/skill-smoke.json`,
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
