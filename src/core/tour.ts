import { z } from 'zod';
import { projectSchema, validateProject, type Project } from './project';

/** Agent-authored semantic steps, never guessed from folder names. */
export const tourDraftSchema = z
  .object({
    steps: z.array(projectSchema.shape.tour.element.strict()).min(1).max(100),
  })
  .strict();
export function applyTour(project: Project, draft: unknown, replace = false): Project {
  const { steps } = tourDraftSchema.parse(draft);
  if (steps.some((s) => !s.learning)) throw new Error('语义导览草稿每步必须提供 learning');
  if (new Set(steps.map((s) => s.id)).size !== steps.length) throw new Error('草稿导览 ID 重复');
  const existing = new Set(project.tour.map((s) => s.id));
  if (!replace && steps.some((s) => existing.has(s.id)))
    throw new Error('导览 ID 已存在，更新需 --replace');
  return validateProject({
    ...project,
    tour: [...project.tour.filter((s) => !steps.some((n) => n.id === s.id)), ...steps],
  });
}
