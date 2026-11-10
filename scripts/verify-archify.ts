import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { validateProject } from '../src/core/project';
import { applyDiagrams } from '../src/core/diagrams';
import { writeGuide, checkGuide } from '../src/node/guide';
import { toArchify } from '../src/node/archify';

const { values } = parseArgs({
  options: { 'engine-root': { type: 'string' }, output: { type: 'string', short: 'o' } },
});
if (!values['engine-root']) throw new Error('请显式提供 --engine-root，测试不会下载或安装 Archify');
const engineRoot = path.resolve(values['engine-root']);
const output = path.resolve(values.output ?? `.local/verification/archify-${Date.now()}`);
const project = applyDiagrams(
  validateProject(JSON.parse(await readFile('examples/cache-project.ahatrace.json', 'utf8'))),
  JSON.parse(await readFile('examples/cache-task-state.json', 'utf8')),
);
const options = { repoRoot: path.resolve('examples/cache-service'), renderCheck: true, png: true };
// Exact same semantic input, separate directories; an existing result is never replaced.
await mkdir(output, { recursive: false });
const builtin = await writeGuide(project, path.join(output, 'builtin'), options);
const native = await writeGuide(project, path.join(output, 'archify'), {
  ...options,
  archifyRoot: engineRoot,
});
await mkdir(path.join(output, 'native-inputs'));
for (const diagram of project.diagrams)
  await writeFile(
    path.join(output, 'native-inputs', diagram.id + '.json'),
    JSON.stringify(toArchify(diagram), null, 2) + '\n',
  );
const checks = {
  checkedAt: new Date().toISOString(),
  inputProjectId: project.id,
  adapterReference: '7e45f36c66de1254d5ad6ba1d878f6499ea269fd',
  engineRoot,
  kinds: project.diagrams.map((d) => d.kind),
  builtin: await checkGuide(builtin.directory),
  archify: await checkGuide(native.directory),
  note: '实际几何、字形及文件指纹检查；构图与源码语义仍需目视核对。外部引擎版本由安装者管理。',
};
await writeFile(path.join(output, 'check.json'), JSON.stringify(checks, null, 2) + '\n');
console.log(`四种图型同语义输入的内置/Archify 对照验收通过：${output}`);
