import { z } from 'zod';
import { requireVisualGuide } from './diagram-schema';
import type { Project } from './project';

const id = z.string().min(1).max(240);
const limits = { nodes: 2000, edges: 8000, concepts: 100, diagrams: 30, sources: 500 } as const;
const coverage = (limit: number) =>
  z.object({ includedIds: z.array(id).max(limit), omittedIds: z.array(id).max(limit) }).strict();
const fields = {
  schemaVersion: z.literal(1),
  mode: z.enum(['project', 'focused']),
  nodes: coverage(limits.nodes),
  edges: coverage(limits.edges),
  concepts: coverage(limits.concepts),
  diagrams: coverage(limits.diagrams),
  sources: coverage(limits.sources),
  note: z.string().max(2000),
};
const schema = z.discriminatedUnion('kind', [
  z.object({ ...fields, kind: z.literal('concept'), conceptId: id }).strict(),
  z
    .object({ ...fields, kind: z.literal('path'), requestedNodeIds: z.array(id).min(1).max(2000) })
    .strict(),
]);

/** Validate what is present in the bundle; omitted IDs cannot prove their original membership. */
export function validateScopeReport(input: unknown, project: Project) {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new Error(
      `范围清单格式错误：${result.error.issues
        .slice(0, 4)
        .map((i) => `${i.path.join('.')} ${i.message}`)
        .join('；')}`,
    );
  const report = result.data;
  const sameIds = (actual: string[], expected: string[]) => {
    const ids = new Set(actual);
    return (
      ids.size === actual.length &&
      actual.length === expected.length &&
      expected.every((id) => ids.has(id))
    );
  };
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    const entry = report[key];
    const all = [...entry.includedIds, ...entry.omittedIds];
    if (new Set(all).size !== all.length)
      throw new Error(`范围清单 ${key} ID 重复或保留与省略相交`);
    if (all.length > limits[key]) throw new Error(`范围清单 ${key} 超过材料上限`);
    if (
      !sameIds(
        entry.includedIds,
        project[key].map((item) => item.id),
      )
    )
      throw new Error(`范围清单 ${key} 保留 ID 与材料不一致`);
  }
  if (report.kind === 'concept') {
    if (!project.concepts.some((c) => c.id === report.conceptId))
      throw new Error('范围清单请求的知识点不存在');
    if (project.nodes.some((n) => !n.conceptIds.includes(report.conceptId)))
      throw new Error('范围清单知识点与保留节点不一致');
  } else if (!sameIds(report.requestedNodeIds, report.nodes.includedIds)) {
    throw new Error('范围清单请求的节点与保留节点不一致');
  }
  requireVisualGuide(project, report.mode);
  return report;
}
