import { access, readFile, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

try {
  const entry = await realpath(fileURLToPath(import.meta.url));
  const configuredRoot = process.env.AHATRACE_ROOT ?? process.env.WANXING_ROOT;
  const root = configuredRoot
    ? path.resolve(configuredRoot)
    : path.resolve(path.dirname(entry), '../../..');
  const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  if (manifest.name !== 'ahatrace')
    throw new Error(
      '未找到知因运行时；请按项目 README 安装完整项目，或用 AHATRACE_ROOT 指向其目录',
    );
  const args = process.argv.slice(2);
  if (args[0] === 'doctor') {
    const { diagnose } = await import('./doctor.mjs');
    const result = await diagnose(root, args.slice(1));
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ready ? 0 : 1);
  }
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('需要 Node.js 22.12 或更新版本');
  const require = createRequire(path.join(root, 'package.json'));
  let runtime;
  let compiled = false;
  try {
    await access(path.join(root, 'runtime/node/cli.mjs'));
    runtime = path.join(root, 'runtime/node/cli.mjs');
    compiled = true;
  } catch {
    try {
      runtime = require.resolve('tsx/cli');
    } catch {
      throw new Error(`运行时依赖尚未安装，请在知因目录执行 npm ci：${root}`);
    }
  }
  {
    const build = args[0] === 'build-html';
    if (build && args.length !== 1) throw new Error('build-html 不接受其他参数');
    if (build && compiled) {
      await access(path.join(root, 'dist-portable/index.html'));
      console.log('离线 HTML 模板已包含在发行包，可直接 export；无需构建。');
      process.exit(0);
    }
    const child = build
      ? spawn(
          process.env.npm_execpath
            ? process.execPath
            : process.platform === 'win32'
              ? 'cmd.exe'
              : 'npm',
          process.env.npm_execpath
            ? [process.env.npm_execpath, 'run', 'build']
            : process.platform === 'win32'
              ? ['/d', '/s', '/c', 'npm run build']
              : ['run', 'build'],
          {
            cwd: root,
            stdio: 'inherit',
          },
        )
      : spawn(
          process.execPath,
          compiled ? [runtime, ...args] : [runtime, path.join(root, 'src/node/cli.ts'), ...args],
          {
            cwd: process.cwd(),
            stdio: 'inherit',
          },
        );
    process.exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => resolve(code ?? 1));
    });
  }
} catch (error) {
  console.error(`知因 Skill：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
