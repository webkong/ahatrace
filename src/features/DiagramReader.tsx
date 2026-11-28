import { useMemo, useState } from 'react';
import type { Project } from '../core/project';
import { materialType, materialPresentation } from '../core/presentation';
import { layoutDiagram, renderDiagramSvg } from '../core/diagram-svg';
import { diagramSourceRefs } from '../core/evidence';

export function DiagramReader({
  project,
  onSource,
  initialDiagramId,
}: {
  project: Project;
  onSource: (id: string) => void;
  initialDiagramId?: string;
}) {
  const [selected, setSelected] = useState(initialDiagramId ?? '');
  const type = materialType(project);
  const presentation = materialPresentation(type);
  const diagram = project.diagrams.find((d) => d.id === selected) ?? project.diagrams[0];
  const [stepSelection, setStepSelection] = useState({ diagramId: '', id: '' });
  const activeStep =
    stepSelection.diagramId === diagram?.id
      ? diagram.steps?.find((s) => s.id === stepSelection.id)
      : undefined;
  const focusedSvg = useMemo(
    () => (diagram ? renderDiagramSvg(diagram, activeStep, type) : ''),
    [diagram, activeStep, type],
  );
  const svg = useMemo(
    () => (diagram ? renderDiagramSvg(diagram, undefined, type) : ''),
    [diagram, type],
  );
  if (!diagram) return null;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const width = layoutDiagram(diagram).width;
  const refs = [...(activeStep?.sourceRefs ?? []), ...diagramSourceRefs(diagram)];
  const sourceIds = [...new Set([...diagram.sourceIds, ...refs.map((r) => r.sourceId)])];
  return (
    <section className="diagram-reader" aria-label="项目图解">
      <nav className="diagram-selector" aria-label="选择讲解图">
        {project.diagrams.map((d) => (
          <button key={d.id} aria-pressed={d.id === diagram.id} onClick={() => setSelected(d.id)}>
            <small>{presentation.roles[d.role]}</small>
            <span>{d.title}</span>
          </button>
        ))}
      </nav>
      <div className="diagram-heading">
        <div>
          <small>{presentation.evidence[diagram.evidence]}</small>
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
        {diagram.steps?.length ? (
          <div
            className="diagram-inline"
            style={{ width, minWidth: Math.min(width, 960) }}
            onClick={(event) => {
              const id = (event.target as Element)
                .closest('[data-node]')
                ?.getAttribute('data-node');
              const step = diagram.steps?.find((s) => s.nodeIds.includes(id ?? ''));
              if (step) setStepSelection({ diagramId: diagram.id, id: step.id });
            }}
            dangerouslySetInnerHTML={{ __html: focusedSvg }}
          />
        ) : (
          <img
            src={url}
            alt={`${diagram.title}。${diagram.conclusion}`}
            style={{ maxWidth: width, minWidth: Math.min(width, 960) }}
          />
        )}
      </div>
      {!!diagram.steps?.length && (
        <div className="diagram-steps" aria-label="图文步骤">
          <button
            aria-pressed={!activeStep}
            onClick={() => setStepSelection({ diagramId: '', id: '' })}
          >
            查看全图
          </button>
          {diagram.steps.map((step, i) => (
            <button
              key={step.id}
              aria-pressed={activeStep?.id === step.id}
              onClick={() => setStepSelection({ diagramId: diagram.id, id: step.id })}
            >
              {i + 1}. {step.title}
            </button>
          ))}
          {activeStep && <p role="status">{activeStep.body}</p>}
        </div>
      )}
      <p className="diagram-conclusion">{diagram.conclusion}</p>
      <p className="diagram-explanation">{diagram.explanation}</p>
      <details className="diagram-sources">
        <summary>
          {presentation.diagramSources}（{sourceIds.length}）
        </summary>
        {sourceIds.map((id) => {
          const source = project.sources.find((s) => s.id === id)!;
          const ranges = refs.filter((r) => r.sourceId === id);
          return (
            <button key={id} onClick={() => onSource(id)}>
              {source.path}:
              {ranges.length
                ? [
                    ...new Set(ranges.map((r) => `${r.line}${r.endLine ? `–${r.endLine}` : ''}`)),
                  ].join('、')
                : source.startLine}
            </button>
          );
        })}
      </details>
    </section>
  );
}
