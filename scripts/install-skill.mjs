import { lstat, mkdir, realpath, symlink, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    agent: { type: 'string', default: 'codex' },
    target: { type: 'string' },
    uninstall: { type: 'boolean' },
    help: { type: 'boolean' },
  },
});
if (values.help) {
  console.log(
    '安装：node scripts/install-skill.mjs [--agent codex|claude-code|agents] [--target 技能父目录]\n卸载：同一命令加 --uninstall；仅移除本项目创建的链接，不删除其他技能。',
  );
} else {
  const roots = {
    codex: path.join(process.env.CODEX_HOME || path.join(homedir(), '.codex'), 'skills'),
    'claude-code': path.join(homedir(), '.claude', 'skills'),
    agents: path.join(homedir(), '.agents', 'skills'),
  };
  if (!Object.hasOwn(roots, values.agent))
    throw new Error('agent 必须为 codex、claude-code 或 agents');
  const source = await realpath(fileURLToPath(new URL('../skills/ahatrace', import.meta.url)));
  const parent = path.resolve(values.target || roots[values.agent]);
  const destination = path.join(parent, 'ahatrace');
  let existing;
  try {
    existing = await lstat(destination);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (existing) {
    let same = false;
    try {
      same = (await realpath(destination)) === source;
    } catch {
      /* 已存在但失效的链接也保留。 */
    }
    if (!same) throw new Error(`目标已存在且不属于当前项目，未修改：${destination}`);
    if (values.uninstall) {
      if (!existing.isSymbolicLink()) throw new Error('目标是源目录，不能作为安装链接删除');
      await unlink(destination);
      console.log(`已移除 Skill 链接：${destination}`);
    } else console.log(`Skill 已可用：${destination}`);
  } else if (values.uninstall) console.log(`没有安装链接：${destination}`);
  else {
    await mkdir(parent, { recursive: true });
    await symlink(source, destination, process.platform === 'win32' ? 'junction' : 'dir');
    console.log(
      `已安装 AhaTrace（知因）Skill：${destination}\n保留运行时安装目录；在新的 Agent 会话中调用 $ahatrace。`,
    );
  }
}
