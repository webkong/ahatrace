import { z } from 'zod';
import type { Project } from './project';
import { conceptSourceRefs } from './evidence';

const phaseSchema = z.enum(['pre', 'post', 'transfer']);
export type AssessmentPhase = z.infer<typeof phaseSchema>;
export const attemptSchema = z
  .object({
    id: z.string().min(1).max(100),
    participant: z.string().min(1).max(100),
    actor: z.enum(['human', 'agent', 'fixture']),
    materialFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    phase: phaseSchema,
    startedAt: z.string().datetime(),
    finishedAt: z.string().datetime(),
    answers: z
      .array(
        z
          .object({ questionId: z.string().min(1), choice: z.number().int().nonnegative() })
          .strict(),
      )
      .max(1200),
    taskResponses: z
      .array(
        z
          .object({
            taskId: z.string().min(1),
            response: z.string().min(1).max(12000),
            reviewer: z.string().min(1).max(100),
            evidence: z
              .array(
                z
                  .object({
                    path: z
                      .string()
                      .min(1)
                      .max(500)
                      .refine(
                        (s) =>
                          !s.includes('\\') && !/^(?:\/|[A-Za-z]:)|(?:^|\/)\.\.(?:\/|$)/.test(s),
                        '证据路径须在根目录内',
                      ),
                    sha256: z.string().regex(/^[a-f0-9]{64}$/),
                  })
                  .strict(),
              )
              .min(1)
              .max(10),
            judgments: z
              .array(
                z
                  .object({
                    criterionId: z.string().min(1),
                    passed: z.boolean(),
                    reason: z.string().min(1).max(2000),
                  })
                  .strict(),
              )
              .min(1)
              .max(8),
          })
          .strict(),
      )
      .max(1200)
      .optional(),
  })
  .strict();

function tasks(project: Project, phase: AssessmentPhase) {
  phaseSchema.parse(phase);
  const selected = project.concepts.flatMap((concept) =>
    concept.questions
      .filter((q) => (phase === 'transfer' ? q.kind === 'transfer' : q.kind !== 'transfer'))
      .map((question) => ({ concept, question })),
  );
  if (!selected.length && !practicalTasks(project, phase).length)
    throw new Error(
      `当前材料没有 ${phase === 'transfer' ? '显式迁移' : '理解'}题目，请先编写并核验题目`,
    );
  return selected;
}
function practicalTasks(project: Project, phase: AssessmentPhase) {
  return project.concepts.flatMap((concept) =>
    (concept.tasks ?? [])
      .filter((t) => (phase === 'transfer' ? t.kind === 'transfer' : t.kind === 'understanding'))
      .map((task) => ({ concept, task })),
  );
}

/** Learner packet excludes answer keys and explanation text. */
export function createAssessment(project: Project, fingerprint: string, phase: AssessmentPhase) {
  return {
    schemaVersion: 1,
    projectId: project.id,
    revision: project.revision,
    materialFingerprint: fingerprint,
    phase,
    tasks: tasks(project, phase).map(({ concept, question: { id, prompt, options } }) => ({
      id,
      prompt,
      options,
      conceptId: concept.id,
      sourceRefs: conceptSourceRefs(concept),
      diagramIds: project.diagrams
        .filter((d) => d.conceptIds.includes(concept.id))
        .map((d) => d.id),
      claimIds: concept.mechanism?.claims.map((c) => c.id) ?? [],
    })),
    practicalTasks: practicalTasks(project, phase).map(
      ({ concept, task: { id, prompt, rubric } }) => ({
        id,
        prompt,
        rubric,
        conceptId: concept.id,
        sourceRefs: conceptSourceRefs(concept),
      }),
    ),
    instructions:
      '独立作答后记录真实开始/结束时间和匿名参与者标识；choice 为从 0 开始的选项下标。pre/post 使用同组理解题，transfer 使用独立迁移题。不要将答案键交给参与者。自报耗时与选择题分数不证明因果学习增益。',
    responseTemplate: {
      id: '填写唯一记录ID',
      participant: '填写匿名标识',
      actor: 'human',
      materialFingerprint: fingerprint,
      phase,
      startedAt: null,
      finishedAt: null,
      answers: tasks(project, phase).map(({ question }) => ({
        questionId: question.id,
        choice: null,
      })),
      taskResponses: practicalTasks(project, phase).map(({ task }) => ({
        taskId: task.id,
        response: null,
        reviewer: null,
        evidence: [{ path: null, sha256: null }],
        judgments: task.rubric.map((r) => ({ criterionId: r.id, passed: null, reason: null })),
      })),
    },
  };
}

/** Score actual supplied observations; never synthesize participant answers or timings. */
export function scoreAssessment(project: Project, fingerprint: string, input: unknown) {
  const attempt = attemptSchema.parse(input);
  if (attempt.materialFingerprint !== fingerprint)
    throw new Error('评估材料指纹不一致，请使用同一材料快照重新建任务');
  const selected = tasks(project, attempt.phase);
  const byId = new Map(selected.map((t) => [t.question.id, t]));
  if (
    new Set(attempt.answers.map((a) => a.questionId)).size !== attempt.answers.length ||
    attempt.answers.length !== byId.size ||
    attempt.answers.some((a) => !byId.has(a.questionId))
  )
    throw new Error('作答必须逐题覆盖当前阶段，不能重复、遗漏或混入其他阶段题目');
  const elapsedSeconds = (Date.parse(attempt.finishedAt) - Date.parse(attempt.startedAt)) / 1000;
  if (elapsedSeconds < 0 || elapsedSeconds > 7 * 86400)
    throw new Error('评估时间必须递增且不超过 7 天');
  const results = attempt.answers.map((a) => {
    const { concept, question } = byId.get(a.questionId)!;
    if (a.choice >= question.options.length) throw new Error(`作答选项越界：${a.questionId}`);
    return { ...a, conceptId: concept.id, correct: a.choice === question.answer };
  });
  const correct = results.filter((r) => r.correct).length;
  const practical = practicalTasks(project, attempt.phase),
    responses = attempt.taskResponses ?? [];
  if (
    responses.length !== practical.length ||
    new Set(responses.map((r) => r.taskId)).size !== responses.length
  )
    throw new Error('实际任务必须逐项覆盖，不能重复或遗漏');
  const taskResults = responses.map((response) => {
    const matched = practical.find((t) => t.task.id === response.taskId);
    if (!matched) throw new Error('实际任务不属于当前阶段');
    const criteria = new Set(matched.task.rubric.map((r) => r.id));
    if (
      response.judgments.length !== criteria.size ||
      new Set(response.judgments.map((j) => j.criterionId)).size !== criteria.size ||
      response.judgments.some((j) => !criteria.has(j.criterionId))
    )
      throw new Error('实际任务评分项重复、遗漏或无效');
    return {
      ...response,
      conceptId: matched.concept.id,
      correct: response.judgments.every((j) => j.passed),
    };
  });
  const total = selected.length + practical.length,
    passed = correct + taskResults.filter((t) => t.correct).length;
  return {
    ...attempt,
    elapsedSeconds,
    correct: passed,
    total,
    accuracy: passed / total,
    results,
    taskResults,
    basis: 'supplied-observations',
    limitation:
      '时间、身份和开放任务评分由记录者提供，未防作弊；CLI 只核验证据文件指纹，不自动判定答案语义。',
  };
}

/** Paired raw outcomes by actor; machine/fixture observations never count as human learning. */
export function evaluateAssessments(project: Project, fingerprint: string, input: unknown) {
  const attempts = z.array(attemptSchema).max(300).parse(input);
  if (new Set(attempts.map((a) => a.id)).size !== attempts.length)
    throw new Error('评估记录 ID 重复');
  const scored = attempts.map((a) => scoreAssessment(project, fingerprint, a));
  const groups = new Map<string, typeof scored>();
  for (const s of scored) {
    const key = `${s.actor}:${s.participant}`;
    const group = groups.get(key) ?? [];
    if (group.some((a) => a.phase === s.phase))
      throw new Error('同一参与者/阶段只能有一条记录，不能自动挑选较高成绩');
    groups.set(key, [...group, s]);
  }
  const participants = [...groups.values()].map((group) => {
    const pre = group.find((s) => s.phase === 'pre'),
      post = group.find((s) => s.phase === 'post'),
      transfer = group.find((s) => s.phase === 'transfer');
    const ordered = [pre, post, transfer].filter((s) => s !== undefined);
    for (let i = 1; i < ordered.length; i++)
      if (Date.parse(ordered[i].startedAt) < Date.parse(ordered[i - 1].finishedAt))
        throw new Error('前测/后测/迁移时间顺序冲突');
    return {
      participant: group[0].participant,
      actor: group[0].actor,
      status: pre && post && transfer ? 'complete' : 'incomplete',
      missingPhases: ['pre', 'post', 'transfer'].filter((p) => !group.some((a) => a.phase === p)),
      ...(pre && post
        ? {
            accuracyDelta: post.accuracy - pre.accuracy,
            secondsDelta: post.elapsedSeconds - pre.elapsedSeconds,
          }
        : {}),
      ...(transfer
        ? { transferAccuracy: transfer.accuracy, transferSeconds: transfer.elapsedSeconds }
        : {}),
      attempts: group,
    };
  });
  return {
    schemaVersion: 1,
    projectId: project.id,
    materialFingerprint: fingerprint,
    participants,
    humanParticipants: participants.filter((p) => p.actor === 'human').length,
    completeHumanParticipants: participants.filter(
      (p) => p.actor === 'human' && p.status === 'complete',
    ).length,
    learningEffect: 'unverified',
    limitation:
      '逐人配对报告原始正确率、迁移题和耗时；非随机实验，没有对照组，不能从分数差推断工具造成学习增益。agent/fixture 只用于工具验收。无参与者数据时保持未验证。',
  };
}
