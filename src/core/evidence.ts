import { z } from 'zod';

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
