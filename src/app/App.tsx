import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  CircleHelp,
  Code2,
  Compass,
  FileCode2,
  FlaskConical,
  FolderOpen,
  GitBranch,
  Layers3,
  Menu,
  Moon,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { Project } from '../core/project';
import { parseProjectJSON } from '../core/project';
import { materialType } from '../core/presentation';
import { importProject } from '../core/importers';
import { embedProject, scopeProject, type ShareScope } from '../core/delivery';
import { ProjectMap } from '../features/ProjectMap';
import { DiagramReader } from '../features/DiagramReader';
import { ConceptReader, GuidedTour, NodeReader, Sources } from '../features/Reading';
import { ExperimentLab } from '../features/ExperimentLab';
import { Empty, Modal } from '../features/ui';
import { downloadFile, emptyProgress, loadProgress, readStored, saveProgress } from './storage';

type Tab = 'map' | 'tour' | 'concepts' | 'lab' | 'sources';
const tabs = [
  { id: 'map', label: '项目地图', icon: Compass },
  { id: 'tour', label: '阅读路径', icon: GitBranch },
  { id: 'concepts', label: '知识点', icon: BookOpen },
  { id: 'lab', label: '实验室', icon: FlaskConical },
  { id: 'sources', label: '材料来源', icon: FileCode2 },
] as const;
export function App({
  initialProject,
  demoProject,
  portable,
}: {
  initialProject: Project;
  demoProject: Project;
  portable: boolean;
}) {
  const [project, setProject] = useState(initialProject);
  const [tab, setTab] = useState<Tab>('map');
  const [node, setNode] = useState(
    initialProject.nodes.find((n) => n.id.endsWith('cache.ts'))?.id ??
      initialProject.nodes[0]?.id ??
      '',
  );
  const [conceptId, setConceptId] = useState(initialProject.concepts[0]?.id ?? '');
  const [sourceId, setSourceId] = useState(initialProject.sources[0]?.id ?? '');
  const [tourIndex, setTourIndex] = useState(0);
  const [diagramRequest, setDiagramRequest] = useState({ id: '', sequence: 0 });
  const [path, setPath] = useState<string[]>([]);
  const [progress, setProgress] = useState(() => loadProgress(initialProject));
  const [modal, setModal] = useState<'import' | 'export' | 'settings' | 'help' | null>(null);
  const [json, setJson] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [shareScope, setShareScope] = useState('project');
  const [includeSource, setIncludeSource] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dark, setDark] = useState(() => readStored('ahatrace:theme') === 'dark');
  const fileInput = useRef<HTMLInputElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const concept = project.concepts.find((c) => c.id === conceptId) ?? project.concepts[0];
  useEffect(() => {
    saveProgress(project, progress);
  }, [project, progress]);
  useEffect(() => {
    if (!menuOpen) return;
    sidebar.current?.querySelector('button')?.focus();
    return () => {
      if (
        sidebar.current?.contains(document.activeElement) ||
        document.activeElement === document.body
      )
        menuButton.current?.focus();
    };
  }, [menuOpen]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try {
      localStorage.setItem('ahatrace:theme', dark ? 'dark' : 'light');
    } catch {
      /* 可选存储 */
    }
  }, [dark]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName) &&
        !modal
      ) {
        const input = document.querySelector<HTMLInputElement>('[aria-label="搜索项目节点"]');
        if (input) {
          event.preventDefault();
          input.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [modal]);
  const openModal = (value: typeof modal) => {
    previousFocus.current = document.activeElement as HTMLElement;
    setMenuOpen(false);
    setError('');
    setModal(value);
  };
  const closeModal = () => {
    setModal(null);
    setError('');
    if (previousFocus.current?.closest('.sidebar') && matchMedia('(max-width:760px)').matches)
      menuButton.current?.focus();
    else previousFocus.current?.focus();
  };
  const go = (value: Tab) => {
    setTab(value);
    setMenuOpen(false);
  };
  const selectConcept = (id: string, destination: Tab = 'concepts') => {
    setConceptId(id);
    go(destination);
  };
  const selectSource = (id: string) => {
    setSourceId(id);
    go('sources');
  };
  const useProject = (next: Project) => {
    setProject(next);
    setProgress(loadProgress(next));
    setNode(next.nodes[0]?.id ?? '');
    setSourceId(next.sources[0]?.id ?? '');
    setConceptId(next.concepts[0]?.id ?? '');
    setTourIndex(0);
    setPath([]);
    go('map');
    closeModal();
    setToast(`已打开「${next.title}」`);
  };
  const importText = (raw: string) => {
    try {
      useProject(importProject(parseProjectJSON(raw)));
      setJson('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const readFile = async (file?: File) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError('文件超过 8 MB，请缩小范围');
      return;
    }
    importText(await file.text());
  };
  const exportMaterial = async (kind: 'html' | 'json') => {
    setBusy(true);
    setError('');
    try {
      const scope: ShareScope =
        shareScope === 'concept'
          ? { kind: 'concept', id: concept?.id ?? '' }
          : shareScope === 'path'
            ? { kind: 'path', nodeIds: path }
            : { kind: 'project' };
      const selected = scopeProject(project, scope, includeSource);
      if (kind === 'json') downloadFile('ahatrace-project.json', JSON.stringify(selected, null, 2));
      else {
        const cleanDocument = portable
          ? (document.documentElement.cloneNode(true) as HTMLElement)
          : null;
        cleanDocument?.querySelector('#root')?.replaceChildren();
        const template = cleanDocument
          ? '<!doctype html>\n' + cleanDocument.outerHTML
          : await fetch('./portable.html').then((r) => {
              if (!r.ok)
                throw new Error(
                  '离线模板未生成，请先运行 npm run build，再启动 npm run dev 或 npm run preview',
                );
              return r.text();
            });
        downloadFile(
          'ahatrace-explainer.html',
          embedProject(template, selected),
          'text/html;charset=utf-8',
        );
      }
      closeModal();
      setToast(kind === 'html' ? '已导出 HTML，可断网打开并操作实验' : '已导出项目材料');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        跳转到主要内容
      </a>
      {menuOpen && (
        <button
          className="sidebar-scrim"
          aria-label="关闭导航"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside
        id="project-navigation"
        ref={sidebar}
        className={`sidebar ${menuOpen ? 'open' : ''}`}
        onKeyDown={(event) => {
          if (!menuOpen) return;
          if (event.key === 'Escape') setMenuOpen(false);
          if (event.key === 'Tab') {
            const buttons = [...event.currentTarget.querySelectorAll('button')];
            const first = buttons[0],
              last = buttons.at(-1);
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <button className="brand" onClick={() => go('map')} aria-label="知因首页">
          <span className="brand-mark">
            <Layers3 size={23} />
          </span>
          <span>
            知因<small>AhaTrace</small>
          </span>
          <span className="brand-version">1.0</span>
        </button>
        <div className="sidebar-line" />
        <span className="nav-caption">你的理解工作台</span>
        <nav aria-label="主导航">
          {tabs.map((t) => (
            <button
              key={t.id}
              className={`nav-item ${tab === t.id ? 'active' : ''}`}
              onClick={() => go(t.id)}
            >
              <t.icon size={18} />
              <span>{t.label}</span>
              {t.id === 'lab' && (
                <span className="nav-badge">
                  {project.concepts.filter((c) => c.experiment).length}
                </span>
              )}
              {tab === t.id && <span className="nav-active-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-section-title">
          <span>当前项目</span>
          <button aria-label="导入新项目" onClick={() => openModal('import')}>
            <Plus size={16} />
          </button>
        </div>
        <button className="project-item" onClick={() => go('map')}>
          <span className="project-avatar">
            <Code2 size={17} />
          </span>
          <span>
            {project.title}
            <small>
              {project.sourceKind === 'sample' ? '内置教学样例' : '本地材料'} ·{' '}
              {project.nodes.length} 个节点
            </small>
          </span>
        </button>
        <div className="sidebar-section-title">
          <span>知识实验</span>
          <FlaskConical size={14} />
        </div>
        <div className="lab-nav">
          {project.concepts
            .filter((c) => c.experiment)
            .map((c, i) => (
              <button
                key={c.id}
                className={tab === 'lab' && concept?.id === c.id ? 'active' : ''}
                onClick={() => selectConcept(c.id, 'lab')}
              >
                <span>0{i + 1}</span>
                {c.experiment === 'singleflight'
                  ? '并发与共享任务'
                  : c.experiment === 'retry'
                    ? '超时、重试与幂等'
                    : 'TTL 与到期峰值'}
                <ArrowUpRight size={13} />
              </button>
            ))}
        </div>
        <div className="sidebar-bottom">
          <div className="local-first">
            <ShieldCheck size={19} />
            <div>
              理解，留在本地<small>无需登录 · 没有遥测</small>
            </div>
          </div>
          <button className="sidebar-help" onClick={() => openModal('help')}>
            <CircleHelp size={17} />
            使用指南
            <ArrowUpRight size={15} />
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              ref={menuButton}
              className="mobile-menu icon-button"
              aria-label="打开导航"
              aria-controls="project-navigation"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              <Menu size={21} />
            </button>
            <FolderOpen size={16} />
            <span>工作空间</span>
            <span className="slash">/</span>
            <strong>{project.title}</strong>
            <ChevronDown size={13} />
          </div>
          <div className="top-actions">
            <span className="local-indicator">
              <i />
              {portable ? '离线材料' : '本地优先'}
            </span>
            <button
              className="icon-button"
              aria-label={dark ? '切换浅色主题' : '切换深色主题'}
              onClick={() => setDark((d) => !d)}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button className="subtle-button import-top" onClick={() => openModal('import')}>
              <Upload size={16} />
              导入项目
            </button>
            <button
              className="primary-button"
              onClick={() => {
                setShareScope('project');
                openModal('export');
              }}
            >
              <ArrowDownToLine size={16} />
              <span>导出 / 分享</span>
            </button>
          </div>
        </header>
        <main id="main" className="main-content" tabIndex={-1}>
          <div className="page-intro">
            <div>
              <div className="intro-eyebrow">
                <span className="eyebrow-line" />
                从「看过了」到「弄懂了」
              </div>
              <h1>
                {tab === 'map'
                  ? '看见知识，如何运转。'
                  : tab === 'tour'
                    ? '沿着线索，建立你的理解。'
                    : tab === 'concepts'
                      ? '不止知道是什么，更理解为什么。'
                      : tab === 'lab'
                        ? '亲手改变条件，让理解发生。'
                        : '每一个解释，都有来处。'}
              </h1>
              <p>
                {tab === 'map'
                  ? `一张${materialType(project) === 'code' ? '项目' : '主题'}地图，一条阅读路径，再加一次亲手验证。把零散的${materialType(project) === 'code' ? '代码' : '材料'}，连接成清晰的认知。`
                  : project.description}
              </p>
            </div>
            <button className="audience-button" onClick={() => openModal('settings')}>
              <Settings2 size={16} />
              <div>
                <small>为你的理解调整</small>
                {progress.audience === 'overview'
                  ? '快速概览'
                  : progress.audience === 'deep'
                    ? materialType(project) === 'code'
                      ? '深入代码'
                      : '深入材料'
                    : '循序学习'}
              </div>
              <ChevronDown size={14} />
            </button>
          </div>
          <div className="project-summary">
            <div className="summary-main">
              <span className="summary-icon">
                <GitBranch size={21} />
              </span>
              <div>
                <strong>{project.title}</strong>
                <span>
                  {project.sourceKind === 'sample'
                    ? '从一条商品请求出发，理解缓存系统的三个关键问题'
                    : project.description}
                </span>
              </div>
            </div>
            <div className="summary-stats">
              <div>
                <strong>{project.nodes.length}</strong>
                <span>结构节点</span>
              </div>
              <div>
                <strong>{project.edges.length}</strong>
                <span>{materialType(project) === 'code' ? '静态关系' : '材料关系'}</span>
              </div>
              <div>
                <strong>{project.concepts.length}</strong>
                <span>关联知识点</span>
              </div>
            </div>
          </div>
          <div className="content-tabs" role="tablist" aria-label="项目内容">
            {tabs.map((t) => (
              <button
                id={`tab-${t.id}`}
                key={t.id}
                role="tab"
                tabIndex={tab === t.id ? 0 : -1}
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                onKeyDown={(event) => {
                  if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) {
                    event.preventDefault();
                    const current = tabs.findIndex((item) => item.id === tab);
                    const index =
                      event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? tabs.length - 1
                          : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) %
                            tabs.length;
                    go(tabs[index].id);
                    document.getElementById(`tab-${tabs[index].id}`)?.focus();
                  }
                }}
                className={tab === t.id ? 'active' : ''}
                onClick={() => go(t.id)}
              >
                <t.icon size={16} />
                {t.label}
                {t.id === 'concepts' && <span>{project.concepts.length}</span>}
              </button>
            ))}
          </div>
          <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'map' && (
              <>
                <DiagramReader
                  key={project.id + project.createdAt + ':' + diagramRequest.sequence}
                  initialDiagramId={diagramRequest.id}
                  project={project}
                  onSource={selectSource}
                />
                <div className="map-layout">
                  <ProjectMap
                    key={project.id + project.createdAt}
                    project={project}
                    selected={node}
                    onSelect={setNode}
                    onPath={setPath}
                  />
                  <NodeReader
                    project={project}
                    nodeId={node}
                    level={progress.audience}
                    onConcept={selectConcept}
                    onSource={selectSource}
                  />
                </div>
                <div className="next-step-banner">
                  <span className="next-icon">
                    <BookOpen size={24} />
                  </span>
                  <div>
                    <strong>不知道从哪开始？让阅读有一条路径。</strong>
                    <p>
                      {project.tour.length}{' '}
                      个步骤，从项目入口到核心机制。你可以随时深入，也可以随时回到全貌。
                    </p>
                  </div>
                  <button className="text-button" onClick={() => go('tour')}>
                    开始阅读
                    <ArrowRight size={17} />
                  </button>
                </div>
              </>
            )}
            {tab === 'tour' && (
              <GuidedTour
                key={project.id + project.createdAt}
                project={project}
                index={tourIndex}
                onIndex={setTourIndex}
                onNode={(id) => {
                  setNode(id);
                  go('map');
                }}
                onConcept={selectConcept}
                onSource={selectSource}
                onDiagram={(id) => {
                  setDiagramRequest((r) => ({ id, sequence: r.sequence + 1 }));
                  go('map');
                }}
                completed={progress.completed}
                onComplete={(id) =>
                  setProgress((p) => ({ ...p, completed: [...new Set([...p.completed, id])] }))
                }
              />
            )}
            {(tab === 'concepts' || tab === 'lab') && (
              <>
                {project.concepts.length ? (
                  <>
                    <div className="concept-selector">
                      {project.concepts.map((c, i) => (
                        <button
                          key={c.id}
                          className={concept?.id === c.id ? 'active' : ''}
                          onClick={() => setConceptId(c.id)}
                        >
                          <span>0{i + 1}</span>
                          {c.title}
                          {Object.keys(progress.answers).some(
                            (id) => c.questions.some((q) => q.id === id) && progress.answers[id],
                          ) && <Check size={14} />}
                        </button>
                      ))}
                    </div>
                    {concept &&
                      (tab === 'concepts' ? (
                        <ConceptReader
                          concept={concept}
                          project={project}
                          onExperiment={() => go('lab')}
                          onConcept={selectConcept}
                          onSource={selectSource}
                        />
                      ) : (
                        <ExperimentLab
                          key={`${project.id}:${concept.id}`}
                          concept={concept}
                          onQuiz={(id, correct) =>
                            setProgress((p) => ({ ...p, answers: { ...p.answers, [id]: correct } }))
                          }
                        />
                      ))}
                  </>
                ) : (
                  <Empty title="还没有知识点讲解">
                    可导入包含 concepts 的知因材料，或使用 CLI explain 命令生成待审核的讲解。
                  </Empty>
                )}
              </>
            )}
            {tab === 'sources' && (
              <Sources project={project} selected={sourceId} onSelect={setSourceId} />
            )}
          </div>
          <details className="project-disclosure">
            <summary>
              <ShieldCheck size={14} />
              材料边界与核验说明 <span>{project.warnings.length}</span>
            </summary>
            <ul>
              {project.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
            <p>自动检查不等于专家审校，阅读进度也不代表学习效果。项目版本：{project.revision}</p>
          </details>
          <footer className="workspace-footer">
            <span>
              AhaTrace · 知因 <i />
              读懂项目，知其所以然。
            </span>
            <span>探索 → 讲解 → 实验 → 验证</span>
          </footer>
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
          <button aria-label="关闭通知" onClick={() => setToast('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {modal === 'import' && (
        <Modal title="把你的项目带进来" onClose={closeModal}>
          <p className="modal-description">
            支持知因材料、Graphify graph.json 和 Understand-Anything
            knowledge-graph.json。文件只在当前浏览器处理。
          </p>
          <input
            type="file"
            accept=".json,application/json"
            ref={fileInput}
            hidden
            onChange={(e) => {
              void readFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button className="upload-zone" onClick={() => fileInput.current?.click()}>
            <Upload size={30} />
            <strong>选择 JSON 材料</strong>
            <span>最大 8 MB · 无需上传服务器</span>
          </button>
          <details className="paste-details">
            <summary>或者粘贴 JSON</summary>
            <textarea
              aria-label="项目 JSON"
              value={json}
              onChange={(e) => setJson(e.target.value)}
              placeholder='{"schemaVersion":1,...}'
            />
            <button
              className="primary-button"
              disabled={!json.trim()}
              onClick={() => importText(json)}
            >
              打开材料
              <ArrowRight size={16} />
            </button>
          </details>
          <div className="cli-tip">
            <Code2 size={18} />
            <div>
              <strong>想直接分析本地代码？</strong>
              <code>npm run cli -- scan ./你的项目 -o project.json</code>
              <span>扫描在本地执行，不运行被分析项目的代码。</span>
            </div>
          </div>
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <button className="text-button" onClick={() => useProject(demoProject)}>
            重新打开内置样例
            <ArrowRight size={15} />
          </button>
        </Modal>
      )}
      {modal === 'export' && (
        <Modal title="把理解，分享出去" onClose={closeModal}>
          <p className="modal-description">
            HTML 保留地图、讲解、实验和自测。接收者无需安装、无需登录，断网也能继续探索。
          </p>
          <label className="form-label">
            分享范围
            <select
              aria-label="分享范围"
              value={shareScope}
              onChange={(e) => setShareScope(e.target.value)}
            >
              <option value="project">完整项目材料</option>
              <option value="concept" disabled={!concept}>
                当前知识点与必要前置
              </option>
              <option value="path" disabled={!path.length}>
                已追踪的路径（{path.length} 个节点）
              </option>
            </select>
          </label>
          <label className="export-source">
            <input
              type="checkbox"
              checked={includeSource}
              onChange={(e) => setIncludeSource(e.target.checked)}
            />
            <span>
              附带源文件正文
              <small>
                默认仅分享结构、来源路径和讲解。勾选后会包含选定范围关联的完整源文件，请先检查材料。
              </small>
            </span>
          </label>
          <div className="export-preview">
            <ShieldCheck size={19} />
            <div>
              你的 API Key、其他项目和本地学习记录不会随文件导出。
              <small>
                当前材料：{project.nodes.length} 节点 · {project.concepts.length} 知识点 ·{' '}
                {project.sources.length} 来源
              </small>
            </div>
          </div>
          <div className="modal-actions">
            <button
              className="subtle-button"
              disabled={busy}
              onClick={() => void exportMaterial('json')}
            >
              导出 JSON
            </button>
            <button
              className="primary-button"
              disabled={busy}
              onClick={() => void exportMaterial('html')}
            >
              <ArrowDownToLine size={16} />
              {busy ? '正在打包…' : '下载离线 HTML'}
            </button>
          </div>
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
      {modal === 'settings' && (
        <Modal title="从你的起点，开始理解" onClose={closeModal}>
          <p className="modal-description">
            不必给自己贴“新手”或“专家”标签。说明你已经知道什么，以及这次想弄懂什么。
          </p>
          <label className="form-label">
            阅读深度
            <select
              value={progress.audience}
              onChange={(e) =>
                setProgress((p) => ({ ...p, audience: e.target.value as typeof p.audience }))
              }
            >
              <option value="overview">快速概览：先看职责和关系</option>
              <option value="learn">循序学习：连接机制与知识点</option>
              <option value="deep">
                深入{materialType(project) === 'code' ? '代码' : '材料'}：检查关系类型与证据
              </option>
            </select>
          </label>
          {(
            [
              ['background', '已经知道什么'],
              ['question', '当前卡在哪里'],
              ['goal', '这次想完成什么'],
            ] as const
          ).map(([key, label]) => (
            <label className="form-label" key={key}>
              {label}
              <input
                value={progress[key]}
                maxLength={500}
                onChange={(e) => setProgress((p) => ({ ...p, [key]: e.target.value }))}
              />
            </label>
          ))}
          <p className="inline-note">
            背景与目标记录在当前浏览器，作为你的学习便签；当前阅读深度调整节点说明，不会自动重写全部内容。
          </p>
          <div className="modal-actions">
            <button
              className="subtle-button"
              onClick={() => {
                setProgress(emptyProgress());
                setToast('已清除当前项目的学习记录');
              }}
            >
              清除学习记录
            </button>
            <button className="primary-button" onClick={closeModal}>
              保存并继续
              <Check size={16} />
            </button>
          </div>
        </Modal>
      )}
      {modal === 'help' && (
        <Modal title="四步，把项目读明白" onClose={closeModal}>
          <ol className="help-steps">
            <li>
              <Compass />
              <div>
                <strong>从地图找到位置</strong>
                <p>搜索文件，点击节点，或用起点和终点追踪静态路径。</p>
              </div>
            </li>
            <li>
              <BookOpen />
              <div>
                <strong>沿着阅读路径深入</strong>
                <p>
                  用短导览连接{materialType(project) === 'code' ? '代码职责' : '主题脉络'}
                  ，再进入关联的知识点。
                </p>
              </div>
            </li>
            <li>
              <FlaskConical />
              <div>
                <strong>改变条件，亲手验证</strong>
                <p>调整参数、播放和单步实验，用迁移题检查判断。</p>
              </div>
            </li>
            <li>
              <ArrowDownToLine />
              <div>
                <strong>带走一份可用材料</strong>
                <p>导出离线 HTML，发给同事即可打开。JSON 可以再次编辑导入。</p>
              </div>
            </li>
          </ol>
          <p className="inline-note">
            本地目录扫描、可选 AI 讲解与自定义内容格式，见项目 README 和 docs/USAGE.md。
          </p>
          <button className="primary-button" onClick={closeModal}>
            开始探索
            <ArrowRight size={16} />
          </button>
        </Modal>
      )}
    </div>
  );
}
