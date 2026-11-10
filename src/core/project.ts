import { z } from 'zod';
import { diagramSchema, validateDiagrams } from './diagram-schema';
import { layoutDiagram } from './diagram-layout';
import { sourceRefs, diagramSourceRefs, type SourceRef } from './evidence';

const id = z.string().min(1).max(240);
const text = z.string().min(1).max(12000);
const sourceSchema = z.object({
  id,
  path: z.string().min(1).max(500),
  language: z.string().max(40).default('text'),
  content: z.string().max(80000).default(''),
  hash: z.string().max(100).default(''),
  startLine: z.number().int().positive().default(1),
  endLine: z.number().int().positive().optional(),
  hashScope: z.enum(['file', 'excerpt']).optional(),
  originalPath: z.string().max(1000).optional(),
  url: z
    .string()
    .max(2000)
    .optional()
    .refine((value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
      } catch {
        return false;
      }
    }, '来源链接必须是 HTTP(S) 地址'),
});
const questionSchema = z.object({
  id,
  prompt: text,
  options: z.array(text).min(2).max(6),
  answer: z.number().int().nonnegative(),
  explanation: text,
});
export const experimentKinds = ['singleflight', 'retry', 'ttl'] as const;
const conceptSchema = z.object({
  id,
  title: z.string().min(1).max(180),
  summary: text,
  goal: text,
  prerequisites: z.array(id).max(20).default([]),
  misconception: text,
  explanation: z
    .array(z.object({ title: text, body: text }))
    .min(1)
    .max(12),
  experiment: z.enum(experimentKinds).optional(),
  sourceIds: z.array(id).default([]),
  sourceRefs,
  questions: z.array(questionSchema).max(12).default([]),
});
export const projectSchema = z.object({
  schemaVersion: z.literal(1),
  id,
  title: z.string().min(1).max(180),
  description: text,
  revision: z.string().max(200),
  createdAt: z.string().datetime(),
  sourceKind: z.enum(['sample', 'repository', 'graphify', 'understand-anything', 'authored']),
  sources: z.array(sourceSchema).max(500),
  nodes: z
    .array(
      z.object({
        id,
        originalId: z.string().max(1000).optional(),
        label: z.string().min(1).max(200),
        kind: z.string().max(60),
        layer: z.string().max(80),
        summary: z.string().max(12000),
        sourceIds: z.array(id).max(30).default([]),
        sourceRefs,
        tags: z.array(z.string().max(200)).max(100).optional(),
        languageNotes: z.string().max(12000).optional(),
        conceptIds: z.array(id).max(20).default([]),
      }),
    )
    .max(2000),
  edges: z
    .array(
      z.object({
        id,
        source: id,
        target: id,
        kind: z.string().max(80),
        evidence: z.enum(['extracted', 'inferred', 'ambiguous']),
        originalId: z.string().max(1000).optional(),
        originalEvidence: z.string().max(100).optional(),
        label: z.string().max(2000).optional(),
        rationale: z.string().max(2000).optional(),
        weight: z.number().finite().optional(),
        direction: z.enum(['forward', 'bidirectional', 'undirected']).optional(),
        sourceIds: z.array(id).max(30).default([]),
        sourceRefs,
        explanation: z.string().max(2000).default(''),
      }),
    )
    .max(8000),
  concepts: z.array(conceptSchema).max(100),
  diagrams: z.array(diagramSchema).max(30).default([]),
  tour: z
    .array(
      z.object({
        id,
        title: text,
        description: text,
        nodeIds: z.array(id).max(100),
        conceptId: id.optional(),
        languageLesson: z.string().max(12000).optional(),
        sourceRefs,
      }),
    )
    .max(100),
  warnings: z.array(z.string().max(2000)).max(500).default([]),
});
export type Project = z.infer<typeof projectSchema>;
export type Concept = Project['concepts'][number];
export type GraphNode = Project['nodes'][number];
export type Source = Project['sources'][number];
export type ExperimentKind = (typeof experimentKinds)[number];

export function validateProject(input: unknown): Project {
  const result = projectSchema.safeParse(input);
  if (!result.success)
    throw new Error(
      `材料格式错误：${result.error.issues
        .slice(0, 4)
        .map((i) => `${i.path.join('.')} ${i.message}`)
        .join('；')}`,
    );
  const p = result.data;
  for (const source of p.sources)
    if (source.endLine !== undefined && source.endLine < source.startLine)
      throw new Error(`来源结束行小于起始行：${source.id}`);
  const unique = (values: string[], kind: string) => {
    if (new Set(values).size !== values.length) throw new Error(`${kind}存在重复 ID`);
  };
  for (const [kind, items] of [
    ['节点', p.nodes],
    ['关系', p.edges],
    ['来源', p.sources],
    ['概念', p.concepts],
    ['导览', p.tour],
    ['图解', p.diagrams],
  ] as const)
    unique(
      items.map((x) => x.id),
      kind,
    );
  unique(
    p.concepts.flatMap((c) => c.questions.map((q) => q.id)),
    '题目',
  );
  const nodes = new Set(p.nodes.map((n) => n.id));
  const sources = new Set(p.sources.map((s) => s.id));
  const concepts = new Set(p.concepts.map((c) => c.id));
  const check = (ids: string[], allowed: Set<string>, kind: string) => {
    for (const value of ids)
      if (!allowed.has(value)) throw new Error(`${kind}引用不存在：${value}`);
  };
  const checkRefs = (refs: SourceRef[] | undefined) => {
    for (const ref of refs ?? []) {
      check([ref.sourceId], sources, '精确来源');
      if (ref.endLine !== undefined && ref.endLine < ref.line)
        throw new Error('来源范围的结束行不能早于起始行');
    }
  };
  for (const s of p.sources)
    if (/^(?:[\\/]|[A-Za-z]:)|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(s.path))
      throw new Error('来源路径必须相对于项目，且不能包含上级目录');
  for (const n of p.nodes) {
    checkRefs(n.sourceRefs);
    check(n.sourceIds, sources, '来源');
    check(n.conceptIds, concepts, '知识点');
  }
  for (const e of p.edges) {
    checkRefs(e.sourceRefs);
    check([e.source, e.target], nodes, '关系');
    check(e.sourceIds, sources, '关系来源');
  }
  for (const c of p.concepts) {
    checkRefs(c.sourceRefs);
    check(c.sourceIds, sources, '概念来源');
    check(c.prerequisites, concepts, '前置概念');
    unique(
      c.questions.map((q) => q.id),
      '题目',
    );
    for (const q of c.questions)
      if (q.answer >= q.options.length) throw new Error(`题目答案越界：${q.id}`);
  }
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (key: string) => {
    if (visiting.has(key)) throw new Error('前置概念关系存在循环');
    if (done.has(key)) return;
    visiting.add(key);
    p.concepts.find((c) => c.id === key)!.prerequisites.forEach(visit);
    visiting.delete(key);
    done.add(key);
  };
  p.concepts.forEach((c) => visit(c.id));
  for (const t of p.tour) {
    checkRefs(t.sourceRefs);
    check(t.nodeIds, nodes, '导览节点');
    if (t.conceptId) check([t.conceptId], concepts, '导览知识点');
  }
  for (const diagram of p.diagrams) {
    checkRefs(diagramSourceRefs(diagram));
    for (const n of diagram.nodes) if (n.projectNodeId) check([n.projectNodeId], nodes, '图内对象');
    check(diagram.sourceIds, sources, '图解来源');
    check(diagram.nodeIds, nodes, '图解节点');
    check(diagram.conceptIds, concepts, '图解知识点');
  }
  validateDiagrams(p);
  // Reject invalid geometry at every input boundary, before the reader renders it.
  for (const diagram of p.diagrams) layoutDiagram(diagram);
  return p;
}

export function parseProjectJSON(raw: string): unknown {
  if (new TextEncoder().encode(raw).length > 8 * 1024 * 1024)
    throw new Error('文件超过 8 MB，请缩小项目范围');
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('文件不是有效的 JSON');
  }
}
