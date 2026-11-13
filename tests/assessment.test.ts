import { describe, expect, it } from 'vitest';
import fixture from '../examples/learning-project.ahatrace.json';
import { validateProject } from '../src/core/project';
import { createAssessment, scoreAssessment, evaluateAssessments } from '../src/core/assessment';
const p = validateProject(fixture),
  fingerprint = 'a'.repeat(64);
const attempt = (phase: 'pre' | 'post' | 'transfer', offset = 0) => ({
  id: phase,
  participant: 'fixture-user',
  actor: 'fixture',
  materialFingerprint: fingerprint,
  phase,
  startedAt: new Date(Date.UTC(2026, 10, 13, 0, offset)).toISOString(),
  finishedAt: new Date(Date.UTC(2026, 10, 13, 0, offset, 10)).toISOString(),
  answers: createAssessment(p, fingerprint, phase).tasks.map((q) => ({
    questionId: q.id,
    choice: 0,
  })),
  taskResponses: createAssessment(p, fingerprint, phase).practicalTasks.map((t) => ({
    taskId: t.id,
    response: 'fixture only',
    reviewer: 'fixture',
    evidence: [{ path: 'answer.md', sha256: 'b'.repeat(64) }],
    judgments: t.rubric.map((r) => ({ criterionId: r.id, passed: true, reason: 'fixture only' })),
  })),
});
describe('学习评估记录', () => {
  it('发题不包含答案和解析，理解与迁移阶段隔离', () => {
    const a = createAssessment(p, fingerprint, 'pre'),
      b = createAssessment(p, fingerprint, 'transfer');
    expect(a.tasks.length).toBeGreaterThan(0);
    expect(JSON.stringify(a.tasks)).not.toContain('"answer"');
    expect(JSON.stringify(a.tasks)).not.toContain('"explanation"');
    expect(b.tasks.every((q) => !a.tasks.some((t) => t.id === q.id))).toBe(true);
    expect(a.tasks[0].claimIds).toContain('sf-sharing');
  });
  it('按实际记录复算正确率和耗时，未完阶段明确，机器记录不算真人', () => {
    const scored = scoreAssessment(p, fingerprint, attempt('pre'));
    expect(scored.elapsedSeconds).toBe(10);
    expect(scored.accuracy).toBe(1);
    const r = evaluateAssessments(p, fingerprint, [
      attempt('pre'),
      attempt('post', 1),
      attempt('transfer', 2),
    ]);
    expect(r.participants[0].status).toBe('complete');
    expect(r.completeHumanParticipants).toBe(0);
    expect(r.learningEffect).toBe('unverified');
    expect(
      evaluateAssessments(p, fingerprint, [attempt('pre')]).participants[0].missingPhases,
    ).toEqual(['post', 'transfer']);
    expect(evaluateAssessments(p, fingerprint, []).participants).toEqual([]);
  });
  it('拒绝指纹错配、漏题、重复、选项越界与倒置时间', () => {
    for (const a of [
      { ...attempt('pre'), materialFingerprint: 'b'.repeat(64) },
      { ...attempt('pre'), answers: [] },
      { ...attempt('pre'), answers: [...attempt('pre').answers, ...attempt('pre').answers] },
      { ...attempt('pre'), answers: [{ questionId: 'sf-understand', choice: 99 }] },
      { ...attempt('pre'), finishedAt: '2026-01-01T00:00:00Z' },
    ])
      expect(() => scoreAssessment(p, fingerprint, a)).toThrow();
    expect(() =>
      evaluateAssessments(p, fingerprint, [attempt('pre', 3), attempt('post', 1)]),
    ).toThrow('顺序');
    expect(() =>
      evaluateAssessments(p, fingerprint, [attempt('pre'), { ...attempt('pre'), id: 'again' }]),
    ).toThrow('阶段');
  });
});
