import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
const exec = promisify(execFile);
const runner = path.resolve('skills/ahatrace/scripts/ahatrace.mjs');
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'ahatrace-doctor-'));
  roots.push(root);
  await writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'ahatrace', type: 'module' }),
  );
  return root;
}
async function diagnose(root: string, args: string[] = []) {
  try {
    const r = await exec(process.execPath, [runner, 'doctor', ...args], {
      env: { ...process.env, AHATRACE_ROOT: root },
    });
    return { code: 0, result: JSON.parse(r.stdout) };
  } catch (error) {
    const e = error as { code: number; stdout: string; stderr: string };
    return { code: e.code, result: e.stdout ? JSON.parse(e.stdout) : e.stderr };
  }
}
describe('doctor 分能力诊断', () => {
  it('开发依赖缺失仍返回结构化错误，而不是 ready:true', async () => {
    const r = await diagnose(await fixture());
    expect(r.code).toBe(1);
    expect(r.result.ready).toBe(false);
    expect(r.result.capabilities.core.missing).toContain('zod');
    expect(r.result.capabilities.browser.status).toBe('missing');
    expect(r.result.capabilities.graphify.status).toBe('not-checked');
  });
  it('编译运行时可独立就绪，HTML/浏览器缺失不冒充完整验收；CLI启动失败可检测', async () => {
    const root = await fixture();
    await mkdir(path.join(root, 'runtime/node'), { recursive: true });
    await writeFile(
      path.join(root, 'runtime/node/cli.mjs'),
      'console.log("fake CLI --help fixture");',
    );
    const r = await diagnose(root);
    expect(r.result.ready).toBe(true);
    expect(r.result.runtime).toBe('compiled');
    expect(r.result.capabilities.html.status).toBe('missing');
    expect(r.result.capabilities.browser.status).toBe('missing');
    await writeFile(path.join(root, 'runtime/node/cli.mjs'), 'throw new Error("broken-runtime");');
    expect((await diagnose(root)).result.capabilities.core.status).toBe('missing');
    expect(
      (await diagnose(root, ['--graphify-root', '/missing/graphify'])).result.capabilities.graphify
        .status,
    ).toBe('missing');
  });
});
