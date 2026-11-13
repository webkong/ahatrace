import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, cp, readFile, writeFile, access, stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const exec = promisify(execFile),
  root = fileURLToPath(new URL('..', import.meta.url));
const verification = path.join(root, '.local/verification');
await mkdir(verification, { recursive: true });
const work = await mkdtemp(path.join(verification, 'release-'));
const installed = path.join(work, '独立 安装'),
  target = path.join(work, '目标 项目'),
  skills = path.join(work, 'skill home');
await mkdir(target, { recursive: true });
const env = { ...process.env };
for (const key of Object.keys(env)) if (/^(AHATRACE|WANXING)_/.test(key)) delete env[key];
const steps = [];
async function run(file, args, cwd = target, expected = 0) {
  let r;
  try {
    r = {
      ...(await exec(file, args, { cwd, env, timeout: 60000, maxBuffer: 4 * 1024 * 1024 })),
      code: 0,
    };
  } catch (e) {
    r = e;
  }
  steps.push({
    file: path.basename(file),
    args: args.map((a) => String(a).replaceAll(root, '<checkout>').replaceAll(work, '<isolated>')),
    code: r.code,
  });
  assert.equal(
    r.code,
    expected,
    `${JSON.stringify(steps.at(-1))}\n${r.stdout ?? ''}\n${r.stderr ?? ''}`,
  );
  return String(r.stdout ?? '');
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const packed = JSON.parse(
  await run(npm, [
    'pack',
    path.join(root, 'dist-release/package'),
    '--offline',
    '--ignore-scripts',
    '--json',
    '--pack-destination',
    work,
  ]),
);
const archive = path.join(work, packed[0].filename);
await run(npm, [
  'install',
  '--prefix',
  installed,
  '--offline',
  '--ignore-scripts',
  '--no-audit',
  '--no-fund',
  archive,
]);
const pkg = path.join(installed, 'node_modules/ahatrace'),
  bin = path.join(pkg, 'bin/ahatrace.mjs');
for (const absent of ['src', 'node_modules', 'vite.config.ts'])
  await assert.rejects(access(path.join(pkg, absent)));
const networkLog = path.join(work, 'network-attempts.log'),
  preload = path.join(work, 'block-network.mjs');
await writeFile(
  preload,
  `import fs from 'node:fs'; import net from 'node:net'; const fail=()=>{fs.appendFileSync(${JSON.stringify(networkLog)},'attempt\\n');throw new Error('network forbidden');}; globalThis.fetch=fail; const original=net.Socket.prototype.connect;net.Socket.prototype.connect=function(...args){const v=Array.isArray(args[0])?args[0][0]:args[0];if(typeof v==='number'||v?.port!==undefined)return fail();return original.apply(this,args);};`,
);
env.NODE_OPTIONS = `--import=${pathToFileURL(preload).href}`;
const cli = (args, expected) => run(process.execPath, [bin, ...args], target, expected);
await cli(['install-skill', '--target', skills]);
await cli(['install-skill', '--target', skills]);
const runner = path.join(skills, 'ahatrace/scripts/ahatrace.mjs');
const doctor = JSON.parse(await run(process.execPath, [runner, 'doctor']));
assert.equal(doctor.runtime, 'compiled');
await cp(path.join(root, 'examples/cache-service'), path.join(target, 'src'), { recursive: true });
await cp(
  path.join(root, 'examples/learning-project.ahatrace.json'),
  path.join(target, 'visual.json'),
);
await cli(['scan', 'src', '--cache', 'cache', '-o', 'scan.json']);
await cli(['search', 'scan.json', '--query', 'loadSingleflight', '-o', 'search.json']);
await cli([
  'context',
  'scan.json',
  '--nodes',
  'file:cache.ts',
  '--include-source',
  '-o',
  'context.json',
]);
await cli(['plan', 'visual.json', '--audience', 'experienced', '-o', 'plan.json']);
assert.deepEqual(
  JSON.parse(await readFile(path.join(target, 'plan.json'))).steps.map((s) => s.id),
  ['expert-cache'],
);
await cli(['guide', 'visual.json', '--repo-root', 'src', '-o', 'guide']);
await cli(['check', 'guide']);
assert.equal(
  JSON.parse(await readFile(path.join(target, 'guide/verification.json'))).stages.find(
    (s) => s.id === 'browser',
  ).status,
  'skipped',
);
await cli(['guide', 'visual.json', '-o', 'guide'], 1);
await cli(['simulate', 'singleflight']);
await cli(['build-html']);
await cli(['export', 'visual.json', '-o', 'reader.html']);
// Synthetic response fixtures exercise the evaluator; never counted as human observations.
await writeFile(
  path.join(target, 'fixture-answer.md'),
  'Synthetic pipeline fixture; not a learner response.\n',
);
const evidenceHash = createHash('sha256')
  .update(await readFile(path.join(target, 'fixture-answer.md')))
  .digest('hex');
const attempts = [];
for (const phase of ['pre', 'post', 'transfer']) {
  const packet = JSON.parse(await cli(['assess', 'visual.json', '--phase', phase]));
  const start = new Date().toISOString();
  const draft = {
    id: `fixture-${phase}`,
    participant: 'pipeline-fixture',
    actor: 'fixture',
    materialFingerprint: packet.materialFingerprint,
    phase,
    startedAt: start,
    finishedAt: new Date().toISOString(),
    answers: packet.tasks.map((q) => ({ questionId: q.id, choice: 0 })),
    taskResponses: packet.practicalTasks.map((t) => ({
      taskId: t.id,
      response: 'Synthetic fixture',
      reviewer: 'pipeline-fixture',
      evidence: [{ path: 'fixture-answer.md', sha256: evidenceHash }],
      judgments: t.rubric.map((r) => ({
        criterionId: r.id,
        passed: true,
        reason: 'Synthetic fixture for contract tests only',
      })),
    })),
  };
  attempts.push(draft);
  await writeFile(path.join(target, `${phase}.json`), JSON.stringify(draft));
  await cli(['score', 'visual.json', '--draft', `${phase}.json`, '--evidence-root', '.']);
}
await writeFile(path.join(target, 'attempts.json'), JSON.stringify(attempts));
const evaluated = JSON.parse(
  await cli(['evaluate', 'visual.json', '--draft', 'attempts.json', '--evidence-root', '.']),
);
assert.equal(evaluated.humanParticipants, 0);
await writeFile(path.join(target, 'fixture-answer.md'), 'changed\n');
await cli(['score', 'visual.json', '--draft', 'pre.json', '--evidence-root', '.'], 1);
let browser = 'skipped';
if (process.argv.includes('--require-browser')) {
  // Pack the already installed add-on and its exact dependencies. This exercises
  // real separate installation without relying on registry metadata in npm's cache.
  const addons = [];
  for (const name of ['playwright-core', 'playwright', '@playwright/test']) {
    const packedAddon = JSON.parse(
      await run(npm, [
        'pack',
        path.join(root, 'node_modules', name),
        '--offline',
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        work,
      ]),
    );
    addons.push(path.join(work, packedAddon[0].filename));
  }
  await run(npm, [
    'install',
    '--prefix',
    installed,
    '--offline',
    '--ignore-scripts',
    '--no-save',
    '--no-audit',
    '--no-fund',
    ...addons,
  ]);
  await cli(['finalize', 'visual.json', '--repo-root', 'src', '--png', '-o', 'finalized']);
  await cli(['check', 'finalized']);
  browser = 'passed';
}
let networkAttempts = '';
try {
  networkAttempts = await readFile(networkLog, 'utf8');
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
assert.equal(networkAttempts, '');
await writeFile(
  path.join(work, 'verification.json'),
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      archive,
      sha256: createHash('sha256')
        .update(await readFile(archive))
        .digest('hex'),
      bytes: (await stat(archive)).size,
      doctor,
      browser,
      networkAttempts: 0,
      humanParticipants: 0,
      steps,
      guide: path.join(target, browser === 'passed' ? 'finalized/guide.md' : 'guide/guide.md'),
    },
    null,
    2,
  ),
);
console.log(
  `${steps.length} 项轻量发行安装/Skill/图文/评估验收通过；收据：${work}/verification.json`,
);
