import { useMemo, useState } from 'react';
import type { Project } from '../core/project';
import { evidenceLabels, roleLabels } from '../core/diagram-schema';
import { layoutDiagram, renderDiagramSvg } from '../core/diagram-svg';

export function DiagramReader({
  project,
  onSource,
}: {
  project: Project;
  onSource: (id: string) => void;
}) {
  const [selected, setSelected] = useState('');
  const diagram = project.diagrams.find((d) => d.id === selected) ?? project.diagrams[0];
  const svg = useMemo(() => (diagram ? renderDiagramSvg(diagram) : ''), [diagram]);
  if (!diagram) return null;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const width = layoutDiagram(diagram).width;
  return (
    <section className="diagram-reader" aria-label="项目图解">
      <nav className="diagram-selector" aria-label="选择讲解图">
        {project.diagrams.map((d) => (
          <button key={d.id} aria-pressed={d.id === diagram.id} onClick={() => setSelected(d.id)}>
            <small>{roleLabels[d.role]}</small>
            <span>{d.title}</span>
          </button>
        ))}
      </nav>
      <div className="diagram-heading">
        <div>
          <small>{evidenceLabels[diagram.evidence]}</small>
          <h2>{diagram.question}</h2>
        </div>
        <a href={url} download={`${diagram.id}.svg`}>
          下载 SVG
        </a>
      </div>
      <div
        className="diagram-viewport"
        role="region"
        tabIndex={0}
        aria-label={`${diagram.title}，窄屏可横向滚动`}
      >
        <img
          src={url}
          alt={`${diagram.title}。${diagram.conclusion}`}
          style={{ maxWidth: width, minWidth: Math.min(width, 960) }}
        />
      </div>
      <p className="diagram-conclusion">{diagram.conclusion}</p>
      <p className="diagram-explanation">{diagram.explanation}</p>
      <details className="diagram-sources">
        <summary>查看源码依据（{diagram.sourceIds.length}）</summary>
        {diagram.sourceIds.map((id) => {
          const source = project.sources.find((s) => s.id === id)!;
          return (
            <button key={id} onClick={() => onSource(id)}>
              {source.path}:{source.startLine}
            </button>
          );
        })}
      </details>
    </section>
  );
}
