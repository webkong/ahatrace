import { mkdtemp, readFile, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Diagram } from '../core/diagram-schema';
import { layoutDiagram } from '../core/diagram-layout';

const exec = promisify(execFile);
const typeFor = (type: Diagram['nodes'][number]['type']) =>
  type === 'queue' ? 'messagebus' : type === 'gate' ? 'security' : type;

/** Explicit native compiler adapter; an unsupported diagram never silently changes kind. */
export function toArchify(diagram: Diagram) {
  if (diagram.kind === 'comparison')
    throw new Error(
      'Archify 当前支持 architecture/flow/sequence/state；对比图请使用 builtin，不能静默换图型',
    );
  if (diagram.kind !== 'architecture' && diagram.groups.length)
    throw new Error(
      '当前 Archify 适配仅能保真转换 architecture 的分组边界；请使用内置渲染器，不能丢弃边界',
    );
  const type = {
    architecture: 'architecture',
    flow: 'workflow',
    sequence: 'sequence',
    state: 'lifecycle',
  }[diagram.kind];
  const legend = {
    mode: 'auto',
    entries: {
      frontend: { label: '入口 / 界面' },
      backend: { label: '处理逻辑' },
      database: { label: '数据存储' },
      security: { label: '条件判断' },
      messagebus: { label: '排队 / 等待' },
      external: { label: '外部系统' },
    },
  };
  const meta = {
    title: diagram.title,
    output: 'diagram.html',
    locale: 'zh-CN',
    visual_preset: 'signal-flow',
    animation: 'none',
    ...(['architecture', 'workflow'].includes(type) ? { legend } : {}),
  };
  const base = {
    schema_version: type === 'workflow' ? 2 : type === 'lifecycle' ? 3 : 1,
    diagram_type: type,
    meta,
    cards: [],
  };
  const layout = layoutDiagram(diagram);
  const edge = (e: Diagram['edges'][number], i: number) => ({
    id: `edge-${i}`,
    from: e.source,
    to: e.target,
    label: e.label,
    variant: e.dashed ? 'dashed' : 'default',
  });
  if (type === 'architecture')
    return {
      ...base,
      components: diagram.nodes.map((n) => {
        const b = layout.boxes.find((b) => b.id === n.id)!;
        return {
          id: n.id,
          type: typeFor(n.type),
          label: n.label,
          ...(n.detail ? { sublabel: n.detail } : {}),
          pos: [b.x, b.y],
          size: [b.width, Math.max(120, b.height)],
        };
      }),
      boundaries: diagram.groups.map((g) => ({ kind: 'region', label: g.label, wraps: g.nodeIds })),
      connections: diagram.edges.map((e, i) => {
        const from = layout.boxes.find((b) => b.id === e.source)!,
          to = layout.boxes.find((b) => b.id === e.target)!;
        const vertical = from.x === to.x && from.y !== to.y;
        const upper = from.y < to.y ? from : to,
          lower = from.y < to.y ? to : from;
        return {
          ...edge(e, i),
          ...(e.sourceSide ? { fromSide: e.sourceSide } : {}),
          ...(e.targetSide ? { toSide: e.targetSide } : {}),
          ...(vertical && e.label
            ? {
                labelAt: [
                  from.x + from.width / 2,
                  (upper.y + Math.max(120, upper.height) + lower.y) / 2,
                ],
              }
            : {}),
        };
      }),
    };
  if (type === 'sequence') {
    const messages: (ReturnType<typeof edge> & { y: number; note?: string })[] = [];
    for (const [i, e] of diagram.edges.entries()) {
      if (e.source === e.target) {
        const previous = messages.at(-1);
        if (!previous || previous.to !== e.source)
          throw new Error('Archify 无法保真表示这处自调用，请使用内置时序渲染器');
        previous.note = [previous.note, `随后内部操作：${e.label}`].filter(Boolean).join('；');
      } else
        messages.push({
          ...edge(e, i),
          y: 180 + i * 100,
          variant: e.dashed ? 'return' : 'default',
        });
    }
    return {
      ...base,
      meta: {
        ...meta,
        viewBox: [Math.max(900, diagram.nodes.length * 360), 300 + diagram.edges.length * 100],
        column_fit: 'spread',
      },
      participants: [...diagram.nodes]
        .sort((a, b) => a.lane - b.lane)
        .map((n) => ({
          id: n.id,
          type: typeFor(n.type),
          label: n.label,
          ...(n.detail ? { sublabel: n.detail } : {}),
        })),
      messages,
    };
  }
  if (type === 'lifecycle') {
    if (diagram.mainPath.length < 2)
      throw new Error('Archify 状态图需明确至少两个 mainPath 状态，不能推测状态顺序');
    return {
      ...base,
      mainPath: diagram.mainPath,
      states: diagram.nodes.map((n) => ({
        id: n.id,
        label: n.label,
        ...(n.detail ? { sublabel: n.detail } : {}),
        type:
          n.stateRole === 'initial'
            ? 'start'
            : n.stateRole === 'final'
              ? n.tone === 'danger'
                ? 'failure'
                : n.tone === 'accent'
                  ? 'success'
                  : 'neutral'
              : n.tone === 'danger'
                ? 'failure'
                : n.type === 'gate'
                  ? 'decision'
                  : n.tone === 'warning'
                    ? 'waiting'
                    : 'active',
      })),
      transitions: diagram.edges.map(edge),
    };
  }
  const ys = [...new Set(layout.boxes.map((b) => b.y))].sort((a, b) => a - b);
  const xs = [...new Set(layout.boxes.map((b) => b.x))].sort((a, b) => a - b);
  return {
    ...base,
    lanes: ys.map((_, i) => ({ id: `lane-${i}`, label: `路径 ${i + 1}` })),
    mainPath: diagram.mainPath,
    nodes: diagram.nodes.map((n) => {
      const b = layout.boxes.find((b) => b.id === n.id)!;
      return {
        id: n.id,
        lane: `lane-${ys.indexOf(b.y)}`,
        col: xs.indexOf(b.x),
        type: typeFor(n.type),
        label: n.label,
        ...(n.detail ? { sublabel: n.detail } : {}),
        width: b.width,
      };
    }),
    edges: diagram.edges.map(edge),
  };
}

/** Parse the native HTML with scripts disabled; serialize a standalone XML SVG with native styles. */
async function extractSvg(html: string, theme: Diagram['theme']) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      offline: true,
      javaScriptEnabled: false,
      serviceWorkers: 'block',
    });
    await context.route('**/*', (r) => r.abort());
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    return await page.evaluate((theme) => {
      const svg = document.querySelector<SVGSVGElement>('.diagram-container > svg');
      if (!svg) throw new Error('Archify 输出缺少主 SVG');
      const clone = svg.cloneNode(true) as SVGSVGElement;
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('data-theme', theme);
      clone.setAttribute('data-preset', 'signal-flow');
      clone.setAttribute('data-renderer', 'archify');
      clone.setAttribute('role', 'img');
      clone.setAttribute('aria-label', document.title);
      for (const element of clone.querySelectorAll('[tabindex], [role="button"]')) {
        element.removeAttribute('tabindex');
        element.removeAttribute('role');
        element.removeAttribute('aria-pressed');
      }
      clone.setAttribute('width', String(svg.viewBox.baseVal.width));
      clone.setAttribute('height', String(svg.viewBox.baseVal.height));
      clone.style.cssText = 'background:var(--bg);font-family:system-ui,sans-serif;max-width:none';
      const styles: string[] = [];
      for (const sheet of document.styleSheets)
        for (const rule of sheet.cssRules) {
          // Native semantic paints and theme variables; exclude viewer UI, print and animation rules.
          if (rule.type !== CSSRule.STYLE_RULE) continue;
          const selector = (rule as CSSStyleRule).selectorText;
          if (/(^|,)\s*(svg|:root|\[data-theme|\[data-preset|\.c-|\.t-|\.a-|\.m-)/.test(selector))
            styles.push(rule.cssText);
        }
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      style.textContent =
        styles.join('\n') + '\n*{animation:none!important;transition:none!important}';
      clone.prepend(style);
      const notices = document.getElementById('archify-software-notices');
      if (notices) {
        const metadata = document.createElementNS('http://www.w3.org/2000/svg', 'metadata');
        metadata.textContent = JSON.parse(notices.textContent || '""');
        clone.prepend(metadata);
      }
      return new XMLSerializer().serializeToString(clone);
    }, theme);
  } finally {
    await browser.close();
  }
}

export async function renderWithArchify(diagram: Diagram, engineRoot: string) {
  const spec = toArchify(diagram),
    type = spec.diagram_type;
  const renderer = path.resolve(engineRoot, 'renderers', type, `render-${type}.mjs`);
  await access(renderer);
  const directory = await mkdtemp(path.join(tmpdir(), 'ahatrace-archify-'));
  try {
    const input = path.join(directory, 'diagram.json'),
      output = path.join(directory, 'diagram.html');
    await writeFile(input, JSON.stringify(spec));
    // Execute only the explicitly selected renderer, without a shell or target project code.
    await exec(process.execPath, [renderer, input, output], {
      cwd: directory,
      timeout: 30000,
      maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, ARCHIFY_QUALITY_PROFILE: 'showcase', ARCHIFY_REPO_ROOT: '' },
    });
    const svg = await extractSvg(await readFile(output, 'utf8'), diagram.theme);
    if (
      /<(?:script|foreignObject|image|use)\b|\son[a-z]+\s*=|(?:href|xlink:href)=["'](?!#)|url\(\s*["']?(?:https?:|\/\/)|@import/i.test(
        svg,
      )
    )
      throw new Error('Archify SVG 含执行内容或外部资源，已拒绝交付');
    return svg;
  } catch (error) {
    const e = error as Error & { stderr?: string };
    throw new Error(`Archify ${type}：${e.stderr?.slice(-4000) || e.message}`);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
