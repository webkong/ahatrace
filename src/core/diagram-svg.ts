import { evidenceLabels, roleLabels, type Diagram } from './diagram-schema';
import { layoutDiagram } from './diagram-layout';
export { layoutDiagram, type DiagramBox } from './diagram-layout';
export { wrapDiagramText } from './diagram-text';

const xml = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const font = '-apple-system,BlinkMacSystemFont,Segoe UI,PingFang SC,Microsoft YaHei,sans-serif';
const lightPalette = {
  frontend: ['#eff7ff', '#a9c9e8', '#245c8d'],
  backend: ['#edf8f3', '#a2cfbb', '#24684d'],
  database: ['#f4f0fc', '#c3b5df', '#71529b'],
  external: ['#f5f6f8', '#cbd1d9', '#5a6574'],
  queue: ['#fff6e9', '#dfc49e', '#966628'],
  gate: ['#fff4e8', '#e2bf8b', '#946223'],
};
const darkPalette = {
  frontend: ['#11273a', '#28617a', '#5ac8ee'],
  backend: ['#102b28', '#2c705a', '#55d7a7'],
  database: ['#231e39', '#68528f', '#b8a0ed'],
  external: ['#1b2433', '#4b586c', '#a6b5cb'],
  queue: ['#302417', '#87633c', '#efb665'],
  gate: ['#302719', '#8e703c', '#f2c46d'],
};
function text(
  lines: string[],
  x: number,
  y: number,
  size: number,
  color: string,
  lineHeight = size * 1.5,
  weight = 400,
) {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}">${lines
    .map((line, i) => `<tspan x="${x}" dy="${i ? lineHeight : 0}">${xml(line)}</tspan>`)
    .join('')}</text>`;
}
const icons: Record<Diagram['nodes'][number]['type'], string> = {
  frontend:
    '<rect x="1" y="2" width="16" height="12" rx="2"/><path d="M1 6H17 M6 18H12 M9 14V18"/>',
  backend:
    '<rect x="1" y="2" width="16" height="6" rx="2"/><rect x="1" y="11" width="16" height="6" rx="2"/><path d="M4 5H5 M4 14H5 M8 5H14 M8 14H14"/>',
  database:
    '<ellipse cx="9" cy="4" rx="7" ry="3"/><path d="M2 4V15C2 19 16 19 16 15V4 M2 9C2 13 16 13 16 9"/>',
  external:
    '<circle cx="9" cy="9" r="8"/><path d="M1 9H17 M9 1C4 6 4 12 9 17 M9 1C14 6 14 12 9 17"/>',
  queue:
    '<rect x="0" y="5" width="5" height="9" rx="1"/><rect x="7" y="5" width="5" height="9" rx="1"/><path d="M14 9H20 M17 6L20 9L17 12"/>',
  gate: '<path d="M9 0L18 9L9 18L0 9Z M9 5V10 M9 12V13"/>',
};

// Only validated fields become escaped text or controlled SVG geometry.
// No foreign markup, remote asset, CSS input, or executable input is accepted.
export function renderDiagramSvg(
  diagram: Diagram,
  focus?: { nodeIds: string[]; edgeIndices?: number[] },
): string {
  const l = layoutDiagram(diagram),
    prefix = `a-${diagram.id}`;
  const dark = diagram.theme === 'dark',
    palette = dark ? darkPalette : lightPalette;
  const canvas = dark ? '#0b1220' : '#ffffff',
    ink = dark ? '#e5edf8' : '#1e293b';
  const muted = dark ? '#a0b1c8' : '#58697d',
    rule = dark ? '#263347' : '#e6ebf0';
  const normalEdge = dark ? '#7e92ae' : '#83909f',
    primaryEdge = dark ? '#55d7a7' : '#2c8062';
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${l.width}" height="${l.height}" viewBox="0 0 ${l.width} ${l.height}" role="img" aria-labelledby="${prefix}-title ${prefix}-desc">`,
    `<title id="${prefix}-title">${xml(diagram.title)}</title><desc id="${prefix}-desc">${xml(diagram.question + ' ' + diagram.conclusion)}</desc>`,
    '<defs>',
    ...[
      ['normal', normalEdge],
      ['primary', primaryEdge],
    ].map(
      ([id, color]) =>
        `<marker id="${prefix}-${id}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M1 1L7 4L1 7" fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></marker>`,
    ),
    '</defs>',
    `<g font-family="${font}"><rect width="100%" height="100%" rx="12" fill="${canvas}"/>`,
    text(
      [`AHATRACE    /    ${roleLabels[diagram.role]}    /    ${evidenceLabels[diagram.evidence]}`],
      36,
      28,
      10,
      muted,
      15,
      600,
    ),
    text(l.title, 36, 62, 23, ink, 30, 650),
    `<path d="M36 84H${l.width - 36}" stroke="${rule}"/>`,
  ];
  if (!diagram.nodes.every((n) => n.pos))
    diagram.lanes.forEach((lane, i) => {
      const box = l.boxes.find((b) => diagram.nodes.find((n) => n.id === b.id)!.lane === i);
      if (box) parts.push(text([lane], box.x, box.y - 16, 11, muted, 16, 600));
    });
  for (const group of l.groups)
    parts.push(
      `<g data-group="${xml(group.id)}"><rect x="${group.x}" y="${group.y}" width="${group.width}" height="${group.height}" rx="10" fill="${dark ? '#101b2b' : '#f8fafb'}" stroke="${rule}" stroke-dasharray="5 4"/>`,
      text([group.label], group.x + 12, group.y + 19, 12, muted, 16, 500),
      '</g>',
    );
  if (diagram.kind === 'sequence')
    for (const box of l.boxes)
      parts.push(
        `<path d="M${box.x + box.width / 2} ${box.y + box.height}V${l.footerY - 20}" stroke="${dark ? '#42526a' : '#c6d3df'}" stroke-dasharray="4 5"/>`,
      );
  l.routes.forEach((route, i) => {
    const edge = diagram.edges[i],
      color = route.primary ? primaryEdge : normalEdge;
    parts.push(
      `<polyline data-edge="${i}" opacity="${!focus || focus.edgeIndices?.includes(i) || (focus.nodeIds.includes(edge.source) && focus.nodeIds.includes(edge.target)) ? 1 : 0.25}" points="${route.points.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="${route.primary ? 2 : 1.4}" stroke-linejoin="round" ${edge.dashed ? 'stroke-dasharray="5 5"' : ''} marker-end="url(#${prefix}-${route.primary ? 'primary' : 'normal'})"/>`,
    );
  });
  for (const node of diagram.nodes) {
    const box = l.boxes.find((b) => b.id === node.id)!;
    let [fill, stroke, ink] = palette[node.type];
    if (node.tone === 'danger')
      [fill, stroke, ink] = dark
        ? ['#321f24', '#97594e', '#f09580']
        : ['#fff2f0', '#dfb2a9', '#a14f3e'];
    if (node.tone === 'warning')
      [fill, stroke, ink] = dark
        ? ['#302719', '#8e703c', '#f2c46d']
        : ['#fff8ed', '#dfc391', '#946223'];
    const labels = l.labelLines.get(node.id)!,
      details = l.detailLines.get(node.id)!;
    parts.push(
      `<g data-node="${xml(node.id)}" opacity="${!focus || focus.nodeIds.includes(node.id) ? 1 : 0.3}"><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="${diagram.kind === 'state' ? 20 : 7}" fill="${fill}" stroke="${focus?.nodeIds.includes(node.id) ? primaryEdge : stroke}" stroke-width="${focus?.nodeIds.includes(node.id) ? 2.5 : 1.2}"/>`,
      `<g transform="translate(${box.x + 16},${box.y + 17})" fill="none" stroke="${ink}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${icons[node.type]}</g>`,
      text(labels, box.x + 44, box.y + 32, 15, dark ? '#e5edf8' : '#26374b', 21, 600),
    );
    if (diagram.kind === 'state' && node.stateRole === 'final')
      parts.push(
        `<rect x="${box.x + 5}" y="${box.y + 5}" width="${box.width - 10}" height="${box.height - 10}" rx="16" fill="none" stroke="${stroke}"/>`,
      );
    if (diagram.kind === 'state' && node.stateRole === 'initial')
      parts.push(
        `<circle cx="${box.x + box.width - 16}" cy="${box.y + 16}" r="4" fill="${primaryEdge}"/>`,
      );
    if (details.length)
      parts.push(text(details, box.x + 16, box.y + 40 + labels.length * 21, 12, muted, 18));
    parts.push('</g>');
  }
  // Labels sit on their actual routes and are drawn last, with measured masks.
  l.routes.forEach((route, i) => {
    if (!route.label) return;
    const label = route.label,
      sequence = diagram.kind === 'sequence';
    parts.push(
      `<g data-edge-label="${i}"><rect x="${label.x}" y="${label.y}" width="${label.width}" height="${label.height}" rx="4" fill="${canvas}" ${sequence ? '' : `stroke="${rule}" stroke-width=".7"`}/>`,
      text(
        label.lines,
        label.x + (sequence ? 0 : 9),
        label.y + (sequence ? 14 : 17),
        sequence ? 13 : 12,
        muted,
        sequence ? 19 : 17,
      ),
      '</g>',
    );
  });
  parts.push(
    `<path d="M36 ${l.footerY}H${l.width - 36}" stroke="${rule}"/>`,
    `<path d="M36 ${l.footerY + 18}V${l.footerY + 18 + l.conclusion.length * 20}" stroke="${primaryEdge}" stroke-width="3"/>`,
    text(l.conclusion, 48, l.footerY + 32, 13, dark ? '#adcebf' : '#385f50', 20, 500),
    '</g></svg>',
  );
  return parts.join('\n');
}
