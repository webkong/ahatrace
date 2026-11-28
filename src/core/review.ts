import { z } from 'zod';
import type { Project } from './project';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const reviewCheckNames = ['mainPath', 'exceptions', 'sources', 'readability'] as const;
export const reviewCheckLabels = {
  mainPath: '主链路与结论',
  exceptions: '异常分支与边界',
  sources: '来源与断言对应',
  readability: '构图、文字与阅读顺序',
};
const judgment = z
  .object({
    result: z.enum(['passed', 'not-applicable', 'failed']),
    evidence: z.string().trim().min(1).max(3000),
  })
  .strict();
export const reviewSchema = z
  .object({
    schemaVersion: z.literal(1),
    materialHash: hash,
    artifacts: z
      .array(z.object({ path: z.string().min(1).max(500), sha256: hash }).strict())
      .min(1)
      .max(100),
    reviewer: z
      .object({ id: z.string().trim().min(1).max(200), actor: z.enum(['human', 'agent']) })
      .strict(),
    reviewedAt: z.string().datetime(),
    limitation: z.string().trim().min(1).max(3000),
    diagrams: z
      .array(
        z
          .object({
            id: z.string().min(1),
            checks: z
              .object({
                mainPath: judgment,
                exceptions: judgment,
                sources: judgment,
                readability: judgment,
              })
              .strict(),
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();
export type ReviewArtifact = { path: string; sha256: string };

/** Unsigned supplied judgments; an Agent review never becomes an independent human review. */
export function validateReview(
  input: unknown,
  project: Project,
  materialHash: string,
  artifacts: ReviewArtifact[],
) {
  const review = reviewSchema.parse(input);
  if (review.materialHash !== materialHash) throw new Error('复核材料指纹不一致');
  const expected = new Map(artifacts.map((f) => [f.path, f.sha256]));
  if (
    review.artifacts.length !== expected.size ||
    new Set(review.artifacts.map((f) => f.path)).size !== expected.size ||
    review.artifacts.some((f) => expected.get(f.path) !== f.sha256)
  )
    throw new Error('复核成品指纹不一致，必须覆盖本次指南与全部配图');
  const ids = new Set(project.diagrams.map((d) => d.id));
  if (
    review.diagrams.length !== ids.size ||
    new Set(review.diagrams.map((d) => d.id)).size !== ids.size ||
    review.diagrams.some((d) => !ids.has(d.id))
  )
    throw new Error('复核必须逐图覆盖，不能重复、遗漏或混入其他图解');
  for (const d of review.diagrams) {
    for (const name of reviewCheckNames) {
      const check = d.checks[name];
      if (check.result === 'failed')
        throw new Error(`复核未通过：${d.id} ${reviewCheckLabels[name]}：${check.evidence}`);
      if (['mainPath', 'readability'].includes(name) && check.result !== 'passed')
        throw new Error('主链路与可读性不能免检');
    }
  }
  return review;
}

export function createReviewTemplate(
  project: Project,
  materialHash: string,
  artifacts: ReviewArtifact[],
) {
  return {
    schemaVersion: 1,
    materialHash,
    artifacts,
    reviewer: { id: null, actor: null },
    reviewedAt: null,
    limitation: null,
    diagrams: project.diagrams.map((d) => ({
      id: d.id,
      checks: Object.fromEntries(
        reviewCheckNames.map((name) => [name, { result: null, evidence: null }]),
      ),
    })),
  };
}
