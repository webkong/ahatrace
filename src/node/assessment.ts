import { attemptSchema } from '../core/assessment';
import { validateProject, type Project } from '../core/project';
import { verifySources } from './evidence';

/** Read submitted artifacts, never run a participant's code or test command. */
export async function verifyAssessmentArtifacts(project: Project, input: unknown, root?: string) {
  const attempt = attemptSchema.parse(input);
  const artifacts = (attempt.taskResponses ?? []).flatMap((r) => r.evidence);
  if (!artifacts.length) return [];
  if (!root) throw new Error('实际任务作答需要 --evidence-root 核验证据文件；不执行文件中的内容');
  const sources = artifacts.map((a, i) => ({
    id: `assessment:${i}`,
    path: a.path,
    hash: a.sha256,
    content: '',
    language: 'text',
    startLine: 1,
    hashScope: 'file' as const,
  }));
  const checks = await verifySources(
    validateProject({
      ...project,
      nodes: [],
      edges: [],
      concepts: [],
      diagrams: [],
      tour: [],
      sources,
    }),
    root,
  );
  if (checks.some((c) => c.status !== 'current'))
    throw new Error(
      `任务证据未通过核验：${checks
        .filter((c) => c.status !== 'current')
        .map((c) => `${c.path} ${c.reason}`)
        .join('；')}`,
    );
  return checks;
}
