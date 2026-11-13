import { z } from 'zod';
import type { Project } from './project';
import type { SourceDifference } from './source-diff';

export const sourceRefSchema = z
  .object({
    sourceId: z.string().min(1).max(240),
    line: z.number().int().positive(),
    endLine: z.number().int().positive().optional(),
  })
  .strict();
export type SourceRef = z.infer<typeof sourceRefSchema>;
export const sourceRefs = z.array(sourceRefSchema).max(40).optional();
export const edgeEvidenceLabels = {
  extracted: '静态提取',
  inferred: '静态推断',
  ambiguous: '存在歧义，待核实',
};

export interface SourceCheck {
  sourceId: string;
  path: string;
  status: 'current' | 'stale' | 'unverified';
  reason: string;
  affected: string[];
  diff?: SourceDifference;
}
export type EvidenceKind = 'node' | 'edge' | 'concept' | 'tour' | 'diagram';
export interface EvidenceTarget {
  key: string;
  kind: EvidenceKind;
  id: string;
  title: string;
  sourceIds: string[];
  refs: SourceRef[];
}

/** One owner for direct evidence usage in verification and change-review reports. */
export function evidenceTargets(project: Project): EvidenceTarget[] {
  const target = (
    kind: EvidenceKind,
    id: string,
    title: string,
    sourceIds: string[],
    refs: SourceRef[] = [],
  ): EvidenceTarget => ({
    key: `${kind}:${id}`,
    kind,
    id,
    title,
    sourceIds: [...new Set([...sourceIds, ...refs.map((r) => r.sourceId)])],
    refs,
  });
  return [
    ...project.nodes.map((n) => target('node', n.id, n.label, n.sourceIds, n.sourceRefs)),
    ...project.edges.map((e) =>
      target('edge', e.id, e.label || `${e.source} → ${e.target}`, e.sourceIds, e.sourceRefs),
    ),
    ...project.concepts.map((c) =>
      target('concept', c.id, c.title, c.sourceIds, conceptSourceRefs(c)),
    ),
    ...project.tour.map((t) => target('tour', t.id, t.title, [], t.sourceRefs)),
    ...project.diagrams.map((d) =>
      target('diagram', d.id, d.title, d.sourceIds, diagramSourceRefs(d)),
    ),
  ];
}

export function conceptSourceRefs(concept: Project['concepts'][number]): SourceRef[] {
  return [
    ...(concept.sourceRefs ?? []),
    ...(concept.mechanism?.claims.flatMap((c) => c.sourceRefs) ?? []),
  ];
}

export function indexSourceUsage(project: Project) {
  const index = new Map<string, { refs: SourceRef[]; affected: Set<string> }>();
  for (const target of evidenceTargets(project))
    for (const sourceId of target.sourceIds) {
      const entry = index.get(sourceId) ?? { refs: [], affected: new Set<string>() };
      entry.affected.add(target.key);
      entry.refs.push(...target.refs.filter((r) => r.sourceId === sourceId));
      index.set(sourceId, entry);
    }
  return index;
}

// Shared by scope selection, context and delivery. Object evidence must survive slicing.
export function diagramSourceRefs(diagram: {
  sourceRefs?: SourceRef[];
  nodes: { sourceRefs?: SourceRef[] }[];
  edges: { sourceRefs?: SourceRef[] }[];
  steps?: { sourceRefs?: SourceRef[] }[];
}) {
  return [
    ...(diagram.sourceRefs ?? []),
    ...diagram.nodes.flatMap((n) => n.sourceRefs ?? []),
    ...diagram.edges.flatMap((e) => e.sourceRefs ?? []),
    ...(diagram.steps ?? []).flatMap((s) => s.sourceRefs ?? []),
  ];
}
