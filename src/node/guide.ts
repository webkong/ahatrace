import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { diagramFilename, requireVisualGuide } from '../core/diagram-schema';
import { renderDiagramSvg } from '../core/diagram-svg';
import { renderMarkdown } from '../core/markdown';
import { scopeProject } from '../core/delivery';
import { validateProject, type Project } from '../core/project';
import { renderDiagramPngs } from './diagram-png';

// Publish one complete package by directory rename. Existing packages are never merged or deleted.
export async function writeGuide(
  project: Project,
  destination: string,
  options: { mode?: 'project' | 'focused'; includeSource?: boolean; png?: boolean } = {},
) {
  const checked = validateProject(project);
  requireVisualGuide(checked, options.mode);
  const target = path.resolve(destination);
  try {
    await lstat(target);
    throw new Error('图解包目标已存在，请选择新目录以保留已有材料');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // Render everything before the first filesystem mutation; invalid routes preserve existing files.
  const selected = scopeProject(checked, { kind: 'project' }, options.includeSource);
  const files = selected.diagrams.map((diagram, index) => ({
    diagram,
    name: diagramFilename(diagram, index),
    svg: renderDiagramSvg(diagram),
  }));
  const pngs = options.png ? await renderDiagramPngs(files) : undefined;
  const diagramFiles = Object.fromEntries(
    files.map((f) => [
      f.diagram.id,
      `diagrams/${options.png ? f.name.replace('.svg', '.png') : f.name}`,
    ]),
  );
  const markdown = renderMarkdown(selected, diagramFiles);
  await mkdir(path.dirname(target), { recursive: true });
  const staging = await mkdtemp(path.join(path.dirname(target), '.ahatrace-guide-'));
  try {
    await mkdir(path.join(staging, 'diagrams'));
    for (const [index, file] of files.entries()) {
      await writeFile(path.join(staging, 'diagrams', file.name), file.svg, { flag: 'wx' });
      if (pngs)
        await writeFile(
          path.join(staging, 'diagrams', file.name.replace('.svg', '.png')),
          pngs[index],
          { flag: 'wx' },
        );
    }
    await writeFile(path.join(staging, 'project.json'), JSON.stringify(selected, null, 2) + '\n');
    await writeFile(path.join(staging, 'guide.md'), markdown);
    // Recheck after staging as another invocation may have published the same destination.
    try {
      await lstat(target);
      throw new Error('图解包目标已存在，请选择新目录');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await rename(staging, target);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
  return { directory: target, guide: path.join(target, 'guide.md'), diagrams: files.length };
}
