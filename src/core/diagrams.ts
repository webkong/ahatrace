import { z } from 'zod';
import { diagramSchema } from './diagram-schema';
import { validateProject, type Project } from './project';

export function applyDiagrams(project: Project, input: unknown, replace = false): Project {
  const draft = z
    .object({ diagrams: z.array(diagramSchema).min(1).max(30) })
    .strict()
    .parse(input);
  const next = structuredClone(project);
  for (const diagram of draft.diagrams) {
    const index = next.diagrams.findIndex((d) => d.id === diagram.id);
    if (index >= 0 && !replace) throw new Error('图解 ID 已存在；确认更新时使用 --replace');
    if (index >= 0) next.diagrams[index] = diagram;
    else next.diagrams.push(diagram);
  }
  return validateProject(next);
}
