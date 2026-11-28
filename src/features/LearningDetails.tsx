import type { Concept, Project } from '../core/project';
import type { SourceRef } from '../core/evidence';
import {
  basisLabels,
  validationLabels,
  materialPresentation,
  materialType,
} from '../core/presentation';

export function SourceReferences({
  project,
  refs = [],
  onSource,
}: {
  project: Project;
  refs?: SourceRef[];
  onSource: (id: string) => void;
}) {
  return (
    <div className="evidence-links">
      {refs.map((ref, i) => {
        const source = project.sources.find((s) => s.id === ref.sourceId)!;
        return (
          <button
            className="text-button"
            key={`${ref.sourceId}:${i}`}
            onClick={() => onSource(ref.sourceId)}
          >
            {source.path}:{ref.line}
            {ref.endLine ? `–${ref.endLine}` : ''}
          </button>
        );
      })}
    </div>
  );
}
export function MechanismDetails({
  concept,
  project,
  onSource,
}: {
  concept: Concept;
  project: Project;
  onSource: (id: string) => void;
}) {
  const m = concept.mechanism;
  if (!m) return null;
  return (
    <section className="mechanism-details" aria-label="机制与反例">
      <h3>{materialPresentation(materialType(project)).mechanismTitle}</h3>
      <p>{m.problem}</p>
      {m.claims.map((claim) => (
        <article className="explanation-block" key={claim.id}>
          <span className="tag">{basisLabels[claim.basis]}</span>
          <p>{claim.statement}</p>
          <SourceReferences project={project} refs={claim.sourceRefs} onSource={onSource} />
          <p className="source-note">边界：{claim.limitation}</p>
        </article>
      ))}
      <section className="misconception">
        <h4>改变条件，看反例</h4>
        <p>条件：{m.counterexample.condition}</p>
        <p>预测：{m.counterexample.prediction}</p>
        <p>原因：{m.counterexample.reason}</p>
      </section>
      <h4>验证记录</h4>
      <p>
        {validationLabels[m.validation.method]}：{m.validation.result}
      </p>
      <p className="source-note">
        限制：{m.validation.limitation}。这是材料中的验证记录，本页面不会执行目标项目。
      </p>
      <h4>关联迁移题</h4>
      <ul>
        {m.transferQuestionIds.map((id) => (
          <li key={id}>{concept.questions.find((q) => q.id === id)!.prompt}</li>
        ))}
      </ul>
    </section>
  );
}
export function PracticalTasks({ concept }: { concept: Concept }) {
  if (!concept.tasks?.length) return null;
  return (
    <section className="practical-tasks" aria-label="实际任务">
      <h3>实际任务</h3>
      <p className="source-note">
        独立完成后保存产物，通过 CLI 提交记录和文件指纹；页面不会执行产物或自动判断开放任务。
      </p>
      {concept.tasks.map((task) => (
        <article className="explanation-block" key={task.id}>
          <span className="tag">{task.kind === 'transfer' ? '迁移任务' : '理解任务'}</span>
          <h4>{task.prompt}</h4>
          <ul>
            {task.rubric.map((r) => (
              <li key={r.id}>{r.criterion}</li>
            ))}
          </ul>
          <details>
            <summary>展开复核参考（完成后查看）</summary>
            <p>{task.expectedOutcome}</p>
          </details>
        </article>
      ))}
    </section>
  );
}
