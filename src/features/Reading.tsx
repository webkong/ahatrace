import {
  ArrowRight,
  ArrowLeft,
  Check,
  BookOpen,
  FileCode2,
  ExternalLink,
  ArrowUpRight,
  GitBranch,
} from 'lucide-react';
import type { Concept, Project } from '../core/project';
import { explainNode } from '../core/graph';
import { Empty } from './ui';
import { edgeEvidenceLabels } from '../core/evidence';
export function NodeReader({
  project,
  nodeId,
  level,
  onConcept,
  onSource,
}: {
  project: Project;
  nodeId: string;
  level: 'overview' | 'learn' | 'deep';
  onConcept: (id: string) => void;
  onSource: (id: string) => void;
}) {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node)
    return (
      <aside className="node-reader">
        <Empty title="选择一个节点">点击地图中的模块，查看它的职责和知识点。</Empty>
      </aside>
    );
  const context = explainNode(project, nodeId, level);
  return (
    <aside className="node-reader">
      <div className="reader-title">
        <span className="kicker">FOCUS / 节点详解</span>
        <span className="tag">{node.kind}</span>
      </div>
      <div className="reader-icon">
        <FileCode2 size={25} />
      </div>
      <h2>{node.label}</h2>
      <p className="reader-summary">{context.conclusion}</p>
      <div className="reader-divider" />
      <h3>它在系统中的位置</h3>
      <p>{context.role}</p>
      {context.callers.length > 0 && (
        <div className="relation-list">
          <span>上游</span>
          <p>{context.callers.join('、')}</p>
        </div>
      )}
      {context.dependencies.length > 0 && (
        <div className="relation-list">
          <span>下游</span>
          {context.dependencies.map((d, i) => (
            <p key={i}>
              <GitBranch size={12} />
              {d.label}
              <small>
                {level === 'deep' ? `${d.relation} · ` : ''}
                {edgeEvidenceLabels[d.evidence]}
              </small>
            </p>
          ))}
        </div>
      )}
      <div className="reader-divider" />
      <h3>从代码，深入一个知识点</h3>
      {context.concepts.length ? (
        context.concepts.map((c) => (
          <button className="concept-link" key={c.id} onClick={() => onConcept(c.id)}>
            <BookOpen size={17} />
            <span>
              {c.title}
              <small>{c.experiment ? '进入讲解与交互实验' : '阅读知识点讲解'}</small>
            </span>
            <ArrowUpRight size={17} />
          </button>
        ))
      ) : (
        <p className="muted">
          此节点尚未关联知识点。可导入包含讲解的材料，或用 CLI 生成待审核讲解。
        </p>
      )}
      <div className="reader-divider" />
      <h3>
        原始材料 <span className="tiny-label">{context.sources.length}</span>
      </h3>
      {context.sources.map((s) => (
        <button key={s.id} className="source-link" onClick={() => onSource(s.id)}>
          <FileCode2 size={15} />
          <span>{s.path}</span>
          <ArrowUpRight size={14} />
        </button>
      ))}
      {!context.sources.length && <p className="muted">上游未提供此节点的来源位置。</p>}
      <div className="source-note">静态依赖展示代码中的连接，不表示生产请求一定经过这条路径。</div>
    </aside>
  );
}
export function ConceptReader({
  concept,
  project,
  onExperiment,
  onConcept,
  onSource,
}: {
  concept: Concept;
  project: Project;
  onExperiment: () => void;
  onConcept: (id: string) => void;
  onSource: (id: string) => void;
}) {
  return (
    <article className="concept-reader">
      <div className="concept-hero">
        <span className="kicker">UNDERSTAND THE WHY</span>
        <h2>{concept.title}</h2>
        <p>{concept.summary}</p>
        <div className="learning-goal">
          <span>这次要弄懂</span>
          {concept.goal}
        </div>
        {concept.experiment && (
          <button className="primary-button" onClick={onExperiment}>
            动手改变条件
            <ArrowRight size={17} />
          </button>
        )}
      </div>
      <div className="explanation-grid">
        {concept.explanation.map((section, i) => (
          <section className="explanation-block" key={i}>
            <span className="section-number">0{i + 1}</span>
            <h3>{section.title}</h3>
            <p>{section.body}</p>
          </section>
        ))}
      </div>
      <div className="misconception">
        <span>容易混淆的地方</span>
        <p>{concept.misconception}</p>
      </div>
      {concept.prerequisites.length > 0 && (
        <section className="prerequisites">
          <h3>先理解这些，会更容易</h3>
          {concept.prerequisites.map((id) => (
            <button className="subtle-button" key={id} onClick={() => onConcept(id)}>
              <BookOpen size={16} />
              {project.concepts.find((c) => c.id === id)?.title}
              <ArrowRight size={14} />
            </button>
          ))}
        </section>
      )}
      <div className="concept-sources">
        <span>关联材料</span>
        {concept.sourceIds.map((id) => (
          <button className="text-button" onClick={() => onSource(id)} key={id}>
            {project.sources.find((s) => s.id === id)?.path}
            <ArrowUpRight size={13} />
          </button>
        ))}
      </div>
    </article>
  );
}
export function GuidedTour({
  project,
  index,
  onIndex,
  onNode,
  onConcept,
  completed,
  onComplete,
}: {
  project: Project;
  index: number;
  onIndex: (n: number) => void;
  onNode: (id: string) => void;
  onConcept: (id: string) => void;
  completed: string[];
  onComplete: (id: string) => void;
}) {
  const step = project.tour[index];
  if (!step)
    return (
      <Empty title="还没有阅读路径">
        导入包含 tour 的材料，或使用 CLI 为本地项目建立结构导览。
      </Empty>
    );
  return (
    <section className="tour-panel">
      <div className="tour-index">
        {project.tour.map((t, i) => (
          <button
            className={`${i === index ? 'active' : ''} ${completed.includes(t.id) ? 'done' : ''}`}
            key={t.id}
            onClick={() => onIndex(i)}
          >
            <span>
              {completed.includes(t.id) ? <Check size={15} /> : String(i + 1).padStart(2, '0')}
            </span>
            <div>
              {t.title}
              <small>{t.conceptId ? '包含知识点拓展' : '理解项目结构'}</small>
            </div>
            <ArrowUpRight size={15} />
          </button>
        ))}
      </div>
      <div className="tour-content">
        <span className="kicker">
          GUIDED PATH / {String(index + 1).padStart(2, '0')} OF{' '}
          {String(project.tour.length).padStart(2, '0')}
        </span>
        <h2>{step.title}</h2>
        <p>{step.description}</p>
        {step.languageLesson && <p className="source-note">关联知识：{step.languageLesson}</p>}
        <div className="tour-node-list">
          {step.nodeIds.map((id) => (
            <button className="content-card" key={id} onClick={() => onNode(id)}>
              <FileCode2 size={25} />
              <strong>{project.nodes.find((n) => n.id === id)?.label}</strong>
              <span>
                查看节点与原始代码
                <ArrowRight size={16} />
              </span>
            </button>
          ))}
        </div>
        {step.conceptId && (
          <button className="concept-link" onClick={() => onConcept(step.conceptId!)}>
            <BookOpen size={19} />
            <span>
              {project.concepts.find((c) => c.id === step.conceptId)?.title}
              <small>从这里进入知识点讲解</small>
            </span>
            <ArrowRight size={19} />
          </button>
        )}
        <div className="tour-navigation">
          <button
            className="subtle-button"
            disabled={index === 0}
            onClick={() => onIndex(index - 1)}
          >
            <ArrowLeft size={16} />
            上一步
          </button>
          <button
            className="primary-button"
            onClick={() => {
              onComplete(step.id);
              if (index < project.tour.length - 1) onIndex(index + 1);
            }}
          >
            {completed.includes(step.id) ? '已读，继续' : '理解了，继续'}
            <Check size={16} />
          </button>
          <button
            className="subtle-button"
            disabled={index === project.tour.length - 1}
            onClick={() => onIndex(index + 1)}
          >
            下一步
            <ArrowRight size={16} />
          </button>
        </div>
        <p className="inline-note">阅读进度仅表示你标记为已读，不等同于知识掌握程度。</p>
      </div>
    </section>
  );
}
export function Sources({
  project,
  selected,
  onSelect,
}: {
  project: Project;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const source = project.sources.find((s) => s.id === selected) ?? project.sources[0];
  return (
    <section className="sources-panel">
      <div className="source-index">
        <h3>材料与证据</h3>
        {project.sources.map((s) => (
          <button
            key={s.id}
            className={source?.id === s.id ? 'active' : ''}
            onClick={() => onSelect(s.id)}
          >
            <FileCode2 size={16} />
            <span>{s.path}</span>
          </button>
        ))}
      </div>
      <div className="source-content">
        {source ? (
          <>
            <div className="source-header">
              <div>
                <span className="kicker">SOURCE SNAPSHOT</span>
                <h2>{source.path}</h2>
              </div>
              {source.url && (
                <a
                  className="subtle-button"
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  打开来源
                  <ExternalLink size={14} />
                </a>
              )}
            </div>
            <div className="source-meta">
              <span>版本 {project.revision.slice(0, 18)}</span>
              <span title={source.hash}>SHA256 {source.hash.slice(0, 16) || '未提供'}</span>
            </div>
            {source.content ? (
              <pre className="code-view">
                <code>
                  {source.content.split('\n').map((line, i) => (
                    <span className="code-line" key={i}>
                      <span className="line-number">{source.startLine + i}</span>
                      <span>{line || ' '}</span>
                    </span>
                  ))}
                </code>
              </pre>
            ) : (
              <Empty title="没有嵌入源文件正文">
                材料只保留来源路径。你可以回到原项目对照，或由分享者选择附带必要片段。
              </Empty>
            )}
          </>
        ) : (
          <Empty title="尚无来源材料">这个项目没有提供源文件信息。</Empty>
        )}
      </div>
    </section>
  );
}
