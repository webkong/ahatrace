import { describe, it, expect } from 'vitest';
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { verifyAssessmentArtifacts } from '../src/node/assessment';
import { validateProject } from '../src/core/project';
import fixture from '../examples/learning-project.ahatrace.json';
import { createAssessment, scoreAssessment } from '../src/core/assessment';

it('实际任务逐项评分并核验产物，不执行产物中的指令；修改与越界被拒绝', async () => {
  const p = validateProject(fixture),
    root = await mkdtemp(path.join(tmpdir(), 'ahatrace-task-'));
  const text = 'throw new Error("never execute participant code")\n';
  try {
    await writeFile(path.join(root, 'answer.js'), text);
    const packet = createAssessment(p, 'a'.repeat(64), 'pre');
    const attempt = {
      id: 'artifact-test',
      participant: 'fixture',
      actor: 'fixture',
      phase: 'pre',
      materialFingerprint: 'a'.repeat(64),
      startedAt: '2026-11-13T00:00:00Z',
      finishedAt: '2026-11-13T00:01:00Z',
      answers: packet.tasks.map((q) => ({ questionId: q.id, choice: 0 })),
      taskResponses: packet.practicalTasks.map((t) => ({
        taskId: t.id,
        response: 'fixture',
        reviewer: 'fixture',
        evidence: [{ path: 'answer.js', sha256: createHash('sha256').update(text).digest('hex') }],
        judgments: t.rubric.map((r) => ({
          criterionId: r.id,
          passed: true,
          reason: 'fixture only',
        })),
      })),
    };
    expect(scoreAssessment(p, 'a'.repeat(64), attempt).accuracy).toBe(1);
    expect(
      (await verifyAssessmentArtifacts(p, attempt, root)).every((c) => c.status === 'current'),
    ).toBe(true);
    await expect(verifyAssessmentArtifacts(p, attempt)).rejects.toThrow('evidence-root');
    const missing = structuredClone(attempt);
    missing.taskResponses[0].judgments.pop();
    expect(() => scoreAssessment(p, 'a'.repeat(64), missing)).toThrow('评分项');
    await writeFile(path.join(root, 'answer.js'), 'changed');
    await expect(verifyAssessmentArtifacts(p, attempt, root)).rejects.toThrow('未通过');
    attempt.taskResponses[0].evidence[0].path = '../outside';
    await expect(verifyAssessmentArtifacts(p, attempt, root)).rejects.toThrow('根目录');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
