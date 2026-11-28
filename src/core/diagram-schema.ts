import { z } from 'zod';
import type { Project } from './project';
import { sourceRefs, diagramSourceRefs } from './evidence';
import { materialPresentation } from './presentation';

const reference = z.string().min(1).max(240);
const point = z.tuple([z.number().finite().min(0).max(1800), z.number().finite().min(0).max(2400)]);
const side = z.enum(['left', 'right', 'top', 'bottom']);
export const diagramSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/, '图解 ID 使用小写字母、数字和连字符'),
    title: z.string().min(1).max(160),
    question: z.string().min(1).max(240),
    conclusion: z.string().min(1).max(600),
    explanation: z.string().min(1).max(4000),
    role: z.enum(['architecture', 'flow', 'mechanism']),
    kind: z.enum(['architecture', 'flow', 'sequence', 'state', 'comparison']),
    evidence: z.enum(['extracted', 'inferred', 'observed']),
    theme: z.enum(['dark', 'light']).default('dark'),
    sourceIds: z.array(reference).max(40).default([]),
    sourceRefs,
    nodeIds: z.array(reference).max(100).default([]),
    conceptIds: z.array(reference).max(20).default([]),
    lanes: z.array(z.string().min(1).max(80)).min(1).max(4),
    mainPath: z.array(reference).max(24).default([]),
    groups: z
      .array(
        z
          .object({
            id: reference,
            label: z.string().min(1).max(80),
            nodeIds: z.array(reference).min(1).max(24),
          })
          .strict(),
      )
      .max(8)
      .default([]),
    nodes: z
      .array(
        z
          .object({
            id: reference,
            label: z.string().min(1).max(120),
            detail: z.string().max(360).default(''),
            lane: z.number().int().min(0).max(3),
            rank: z.number().int().min(0).max(11),
            tone: z.enum(['default', 'accent', 'warning', 'danger']).default('default'),
            type: z
              .enum(['frontend', 'backend', 'database', 'external', 'queue', 'gate'])
              .default('backend'),
            projectNodeId: reference.optional(),
            sourceRefs,
            stateRole: z.enum(['initial', 'normal', 'final']).optional(),
            pos: point.optional(),
            width: z.number().finite().min(160).max(420).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(24),
    edges: z
      .array(
        z
          .object({
            source: reference,
            target: reference,
            label: z.string().max(160).default(''),
            dashed: z.boolean().default(false),
            sourceSide: side.optional(),
            targetSide: side.optional(),
            via: z.array(point).max(8).optional(),
            labelAt: point.optional(),
            sourceRefs,
          })
          .strict(),
      )
      .max(48),
    steps: z
      .array(
        z
          .object({
            id: reference,
            title: z.string().min(1).max(160),
            body: z.string().min(1).max(2000),
            nodeIds: z.array(reference).max(24),
            edgeIndices: z.array(z.number().int().nonnegative()).max(48).optional(),
            sourceRefs,
          })
          .strict(),
      )
      .max(24)
      .optional(),
  })
  .strict();

export type Diagram = z.infer<typeof diagramSchema>;
export const evidenceLabels = materialPresentation('code').evidence;
export const roleLabels = materialPresentation('code').roles;

export function validateDiagrams(project: Project) {
  for (const diagram of project.diagrams) {
    const ids = new Set(diagram.nodes.map((n) => n.id));
    if (ids.size !== diagram.nodes.length) throw new Error(`图解 ${diagram.id} 节点 ID 重复`);
    const cells = new Set<string>();
    if (diagram.nodes.some((n) => n.pos) && diagram.nodes.some((n) => !n.pos))
      throw new Error(`图解 ${diagram.id} 自由构图需为所有节点提供 pos`);
    if (diagram.kind === 'sequence' && diagram.nodes.some((n) => n.pos))
      throw new Error(`图解 ${diagram.id} 时序图使用参与者栏位，不接受 pos`);
    for (const node of diagram.nodes) {
      if (node.lane >= diagram.lanes.length) throw new Error(`图解 ${diagram.id} 栏位不存在`);
      const cell = `${node.lane}:${diagram.kind === 'sequence' ? 0 : node.rank}`;
      if (!node.pos && cells.has(cell))
        throw new Error(`图解 ${diagram.id} 节点位置重叠，请调整 lane/rank`);
      cells.add(cell);
    }
    for (const edge of diagram.edges)
      if (!ids.has(edge.source) || !ids.has(edge.target))
        throw new Error(`图解 ${diagram.id} 连线引用不存在`);
    const stepIds = new Set<string>();
    for (const step of diagram.steps ?? []) {
      if (stepIds.has(step.id)) throw new Error('图解步骤 ID 重复');
      stepIds.add(step.id);
      if (
        step.nodeIds.some((id) => !ids.has(id)) ||
        step.edgeIndices?.some((i) => i >= diagram.edges.length)
      )
        throw new Error(`图解 ${diagram.id} 步骤引用不存在`);
    }
    if (new Set(diagram.groups.map((g) => g.id)).size !== diagram.groups.length)
      throw new Error(`图解 ${diagram.id} 分组 ID 重复`);
    for (const group of diagram.groups)
      if (group.nodeIds.some((id) => !ids.has(id)))
        throw new Error(`图解 ${diagram.id} 分组引用不存在`);
    for (const id of diagram.mainPath)
      if (!ids.has(id)) throw new Error(`图解 ${diagram.id} 主链路引用不存在`);
    for (let i = 1; i < diagram.mainPath.length; i++)
      if (
        !diagram.edges.some(
          (e) => e.source === diagram.mainPath[i - 1] && e.target === diagram.mainPath[i],
        )
      )
        throw new Error(`图解 ${diagram.id} 主链路缺少有向连线`);
    if (
      !diagram.sourceIds.length &&
      !diagramSourceRefs(diagram).length &&
      project.sourceKind !== 'authored'
    )
      throw new Error(`图解 ${diagram.id} 缺少来源，请关联实际依据`);
  }
}

export function requireVisualGuide(project: Project, mode: 'project' | 'focused' = 'project') {
  if (!project.diagrams.length)
    throw new Error(
      '缺少图解：请由当前 Agent 编写 diagrams 草稿并使用 diagram 合并，不能把扫描文件图当作架构图',
    );
  if (mode === 'project') {
    const missing = (['architecture', 'flow', 'mechanism'] as const).filter(
      (role) => !project.diagrams.some((d) => d.role === role),
    );
    if (missing.length)
      throw new Error(
        `完整项目指南缺少${missing.map((r) => roleLabels[r]).join('、')}；局部讲解可用 --mode focused`,
      );
  }
}

export function diagramFilename(diagram: Diagram, index: number) {
  return `${String(index + 1).padStart(2, '0')}-${diagram.id}.svg`;
}
