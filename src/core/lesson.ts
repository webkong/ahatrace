import { z } from 'zod';
import { projectSchema, validateProject, type Project } from './project';
import { materialType } from './presentation';

export const lessonDraftSchema = projectSchema.shape.concepts.element
  .extend({ nodeIds: z.array(z.string().min(1)).max(100).default([]) })
  .strict();

export function applyLesson(project: Project, input: unknown, replace = false): Project {
  const { nodeIds, ...concept } = lessonDraftSchema.parse(input);
  if (nodeIds.some((id) => !project.nodes.some((node) => node.id === id)))
    throw new Error('讲解关联了不存在的节点');
  const index = project.concepts.findIndex((item) => item.id === concept.id);
  if (index >= 0 && !replace) throw new Error('知识点 ID 已存在；确认更新时使用 --replace');
  const next = structuredClone(project);
  if (index >= 0) next.concepts[index] = concept;
  else next.concepts.push(concept);
  for (const node of next.nodes) {
    node.conceptIds = node.conceptIds.filter((id) => id !== concept.id);
    if (nodeIds.includes(node.id)) node.conceptIds.push(concept.id);
  }
  next.materialType = materialType(project);
  next.sourceKind = 'authored';
  next.warnings.push(
    `Agent 编写的讲解「${concept.title}」：结构已校验，事实、题目与学习效果仍需审阅。`,
  );
  if (!concept.sourceIds.length)
    next.warnings.push(`讲解「${concept.title}」没有关联来源，不应当作已核实的项目事实。`);
  return validateProject(next);
}
