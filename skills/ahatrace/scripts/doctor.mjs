import { access } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseArgs } from 'node:util';
import path from 'node:path';
const exec = promisify(execFile);
const exists = async (file) => {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
};

/** Readiness inspection of our runtime only. Never installs packages or analyzes target code. */
export async function diagnose(root, args = []) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      'graphify-root': { type: 'string' },
      python: { type: 'string' },
    },
  });
  if (positionals.length || Object.values(values).some((v) => !v.trim()))
    throw new Error('doctor 参数无效或路径为空');
  if (values.python && !values['graphify-root'])
    throw new Error('--python 需与 --graphify-root 一起提供');
  const require = createRequire(path.join(root, 'package.json'));
  const compiled = await exists(path.join(root, 'runtime/node/cli.mjs'));
  const missing = [];
  if (!compiled)
    for (const name of ['tsx/cli', 'typescript', 'zod']) {
      try {
        require.resolve(name);
      } catch {
        missing.push(name);
      }
    }
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) missing.push('Node.js >=22.12');
  const capabilities = {};
  const repair = `在运行时目录执行 npm ci：${root}`;
  if (missing.length) capabilities.core = { status: 'missing', missing, repair };
  else {
    try {
      await exec(
        process.execPath,
        compiled
          ? [path.join(root, 'runtime/node/cli.mjs'), '--help']
          : [require.resolve('tsx/cli'), path.join(root, 'src/node/cli.ts'), '--help'],
        { cwd: root, timeout: 15000, maxBuffer: 1024 * 1024 },
      );
      capabilities.core = {
        status: 'available',
        detail: 'CLI --help 启动探测通过；不代表功能与成品验收',
      };
    } catch (error) {
      capabilities.core = {
        status: 'missing',
        detail: String(error.stderr ?? error.message).slice(0, 1000),
        repair,
      };
    }
  }
  capabilities.html = (await exists(path.join(root, 'dist-portable/index.html')))
    ? { status: 'available', detail: '模板存在；未验证导出成品' }
    : {
        status: 'missing',
        repair: compiled
          ? '重新安装完整发行包'
          : '在运行时目录执行 npm run build；核心图文流程无需此模板',
      };
  try {
    const { chromium } = require('@playwright/test');
    const executable = chromium.executablePath();
    capabilities.browser = (await exists(executable))
      ? { status: 'available', detail: 'Chromium 可执行文件存在；未启动或验收字形', executable }
      : {
          status: 'missing',
          repair: '显式执行 npx playwright install chromium；也可用 guide，browser=skipped',
        };
  } catch {
    capabilities.browser = {
      status: 'missing',
      repair: '在运行时目录显式安装 @playwright/test 和 Chromium；无浏览器可使用 guide',
    };
  }
  capabilities.graphify = {
    status: 'not-checked',
    detail: '可选；用 doctor --graphify-root 受信目录 --python 已有解释器进行检查',
  };
  if (values['graphify-root']) {
    const engine = path.resolve(values['graphify-root']);
    if (!(await exists(path.join(engine, 'graphify/extract.py'))))
      capabilities.graphify = {
        status: 'missing',
        detail: '未找到 graphify/extract.py',
        repair: '提供受信 Graphify 源码安装目录',
      };
    else
      try {
        const { stdout } = await exec(
          values.python ?? 'python3',
          [
            '-I',
            '-c',
            'import importlib.util,json; print(json.dumps({n:importlib.util.find_spec(n) is not None for n in ["tree_sitter","tree_sitter_python","tree_sitter_rust","tree_sitter_c_sharp","tree_sitter_go","tree_sitter_java"]}))',
          ],
          { timeout: 10000, maxBuffer: 65536 },
        );
        const modules = JSON.parse(stdout);
        capabilities.graphify = {
          status: Object.values(modules).every(Boolean) ? 'available' : 'partial',
          modules,
          detail:
            '仅检查目录、Python 和语法模块可发现性；未运行引擎解析；缺少的语言需显式准备语法依赖',
        };
      } catch (error) {
        capabilities.graphify = {
          status: 'missing',
          detail: String(error.message).slice(0, 500),
          repair: '提供可用 Python 环境及解析器依赖',
        };
      }
  }
  return {
    ready: capabilities.core.status === 'available',
    root,
    node: process.version,
    htmlRequired: false,
    separateModelKeyRequired: false,
    runtime: compiled ? 'compiled' : 'development',
    capabilities,
    limitation: '不安装组件、不运行目标项目；可用性不代表质量或测试通过',
  };
}
