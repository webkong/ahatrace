import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FileCode2,
  FunctionSquare,
  Route,
  Search,
  ZoomIn,
  ZoomOut,
  Focus,
} from 'lucide-react';
import { findPath, searchNodes } from '../core/graph';
import type { Project } from '../core/project';
import { Empty } from './ui';
import { edgeEvidenceLabels } from '../core/evidence';
interface Props {
  project: Project;
  selected: string;
  onSelect: (id: string) => void;
  onPath: (ids: string[]) => void;
}
export function ProjectMap({ project, selected, onSelect, onPath }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setFit(Math.min(1, Math.max(0.7, (entry.contentRect.width - 16) / 800))),
    );
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [route, setRoute] = useState<string[]>([]);
  const [routeMessage, setRouteMessage] = useState('');
  const [zoom, setZoom] = useState(1);
  const matches = useMemo(() => searchNodes(project, query), [project, query]);
  const visible = matches
    .filter(
      (n) =>
        all ||
        !project.nodes.some((parent) =>
          project.edges.some(
            (e) => e.source === parent.id && e.target === n.id && e.kind === 'contains',
          ),
        ),
    )
    .slice(0, 48);
  const positions = new Map(
    visible.map((node, i) => {
      const demo = node.id.replace('file:', '');
      const samplePositions: Record<string, [number, number]> = {
        'main.ts': [30, 155],
        'api.ts': [290, 155],
        'cache.ts': [550, 155],
        'database.ts': [550, 310],
        'retry.ts': [290, 310],
        'ttl.ts': [550, 10],
      };
      const coordinates =
        project.sourceKind === 'sample' && !all && !query ? samplePositions[demo] : undefined;
      return [node.id, coordinates ?? [30 + (i % 3) * 260, 25 + Math.floor(i / 3) * 140]] as const;
    }),
  );
  const height =
    project.sourceKind === 'sample' && !all && !query
      ? 490
      : Math.max(380, Math.ceil(visible.length / 3) * 140 + 60);
  const edges = project.edges.filter((e) => positions.has(e.source) && positions.has(e.target));
  const locate = () => {
    const result = findPath(project, from, to);
    setRoute(result ?? []);
    onPath(result ?? []);
    setRouteMessage(
      result
        ? `找到 ${result.length} 个节点的有向静态路径`
        : '没有可达的有向路径，请调整起点或终点',
    );
    if (result?.length) onSelect(result[0]);
  };
  return (
    <section className="map-panel">
      <div className="panel-heading">
        <div>
          <span className="kicker">PROJECT ATLAS</span>
          <h2>先看全貌，再沿着一条线深入</h2>
        </div>
        <div className="segmented">
          <button className={!all ? 'active' : ''} onClick={() => setAll(false)}>
            模块
          </button>
          <button className={all ? 'active' : ''} onClick={() => setAll(true)}>
            全部节点
          </button>
        </div>
      </div>
      <div className="map-toolbar">
        <label className="search-box">
          <Search size={17} />
          <input
            aria-label="搜索项目节点"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索模块、函数或职责…"
          />
          <kbd>/</kbd>
        </label>
        <span className="count-label">
          {visible.length} / {matches.length} 个节点
        </span>
      </div>
      <div className="graph-scroll" ref={viewport}>
        <div style={{ width: 800 * fit * zoom, height: height * fit * zoom }}>
          <div
            className="graph-canvas"
            style={{
              height,
              width: 800,
              transform: `scale(${fit * zoom})`,
              transformOrigin: 'top left',
            }}
          >
            <div className="graph-column-labels">
              <span>{project.sourceKind === 'sample' ? '入口与请求' : '结构与材料'}</span>
              <span>{project.sourceKind === 'sample' ? '业务协调' : '组件与声明'}</span>
              <span>{project.sourceKind === 'sample' ? '数据与状态' : '关联与依赖'}</span>
            </div>
            <svg className="graph-edges" viewBox={`0 0 800 ${height}`} aria-hidden="true">
              <defs>
                <marker
                  id="arrow"
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="4"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 8 4 L 0 8 z" fill="currentColor" />
                </marker>
              </defs>
              {edges.map((e) => {
                const [sx, sy] = positions.get(e.source)!;
                const [tx, ty] = positions.get(e.target)!;
                const highlighted = route.some(
                  (n, i) =>
                    (n === e.source && route[i + 1] === e.target) ||
                    (e.direction !== undefined &&
                      e.direction !== 'forward' &&
                      n === e.target &&
                      route[i + 1] === e.source),
                );
                const x1 = sx + 192,
                  y1 = sy + 88,
                  x2 = tx,
                  y2 = ty + 88;
                const d =
                  Math.abs(sx - tx) < 10
                    ? ty > sy
                      ? `M ${sx + 100} ${sy + 166} L ${tx + 100} ${ty + 54}`
                      : `M ${sx + 100} ${sy + 54} L ${tx + 100} ${ty + 166}`
                    : `M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`;
                return (
                  <g key={e.id} className={`${highlighted ? 'highlighted' : ''} ${e.evidence}`}>
                    <path
                      d={d}
                      markerEnd={e.direction === 'undirected' ? undefined : 'url(#arrow)'}
                      markerStart={e.direction === 'bidirectional' ? 'url(#arrow)' : undefined}
                    />
                    <title>
                      {e.kind} · {edgeEvidenceLabels[e.evidence]}
                    </title>
                  </g>
                );
              })}
            </svg>
            {visible.map((n) => {
              const [x, y] = positions.get(n.id)!;
              const active = selected === n.id;
              return (
                <button
                  key={n.id}
                  className={`graph-node ${active ? 'selected' : ''} ${route.includes(n.id) ? 'on-route' : ''}`}
                  style={{ left: x, top: y + 54 }}
                  onClick={() => onSelect(n.id)}
                  aria-pressed={active}
                >
                  <span className="node-topline">
                    <span className="node-icon">
                      {n.kind === 'file' ? <FileCode2 size={18} /> : <FunctionSquare size={18} />}
                    </span>
                    <span className="node-kind">{n.kind === 'file' ? '源文件' : n.kind}</span>
                    <span className="node-dot" />
                  </span>
                  <strong title={n.label}>{n.label}</strong>
                  <span className="node-caption">
                    {n.conceptIds.length ? `${n.conceptIds.length} 个关联知识点` : n.layer}
                  </span>
                </button>
              );
            })}
            {!visible.length && (
              <Empty title="没有匹配的节点">尝试搜索其他文件名或清空关键词。</Empty>
            )}
          </div>
        </div>
      </div>
      <div className="map-footer">
        <div className="graph-legend">
          <span>
            <i />
            静态提取
          </span>
          <span>
            <i className="dashed" />
            推断关系
          </span>
        </div>
        <div className="zoom-controls">
          <button aria-label="缩小地图" onClick={() => setZoom((z) => Math.max(0.7, z - 0.1))}>
            <ZoomOut size={17} />
          </button>
          <button aria-label="重置地图缩放" onClick={() => setZoom(1)}>
            <Focus size={17} />
          </button>
          <button aria-label="放大地图" onClick={() => setZoom((z) => Math.min(1.5, z + 0.1))}>
            <ZoomIn size={17} />
          </button>
        </div>
      </div>
      <div className="path-picker">
        <Route size={18} />
        <span>追踪一条路径</span>
        <label className="sr-only" htmlFor="path-from">
          路径起点
        </label>
        <select id="path-from" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">选择起点</option>
          {project.nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.label}
            </option>
          ))}
        </select>
        <ArrowRight size={16} />
        <label className="sr-only" htmlFor="path-to">
          路径终点
        </label>
        <select id="path-to" value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">选择终点</option>
          {project.nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.label}
            </option>
          ))}
        </select>
        <button className="text-button" onClick={locate} disabled={!from || !to}>
          追踪
        </button>
      </div>
      {routeMessage && (
        <p className="inline-note" role="status">
          {routeMessage}
        </p>
      )}
      {matches.length > 48 && (
        <p className="inline-note">
          为保持可读性显示前 48 个节点；搜索可缩小范围。路径查询仍使用完整图。
        </p>
      )}
    </section>
  );
}
