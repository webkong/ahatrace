import type { Diagram } from './diagram-schema';
import { diagramTextWidth, wrapDiagramText } from './diagram-text';

export type Point = [number, number];
export interface DiagramBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
type Rect = Omit<DiagramBox, 'id'>;
type Side = 'left' | 'right' | 'top' | 'bottom';
export interface DiagramRoute {
  points: Point[];
  primary: boolean;
  label?: Rect & { lines: string[] };
}
const inflate = (box: Rect, gap: number): Rect => ({
  x: box.x - gap,
  y: box.y - gap,
  width: box.width + gap * 2,
  height: box.height + gap * 2,
});
export const overlaps = (a: Rect, b: Rect, gap = 0) =>
  a.x < b.x + b.width + gap &&
  b.x < a.x + a.width + gap &&
  a.y < b.y + b.height + gap &&
  b.y < a.y + a.height + gap;
export function segmentHits(a: Point, b: Point, box: Rect) {
  if (a[0] === b[0])
    return (
      a[0] > box.x &&
      a[0] < box.x + box.width &&
      Math.max(Math.min(a[1], b[1]), box.y) < Math.min(Math.max(a[1], b[1]), box.y + box.height)
    );
  return (
    a[1] > box.y &&
    a[1] < box.y + box.height &&
    Math.max(Math.min(a[0], b[0]), box.x) < Math.min(Math.max(a[0], b[0]), box.x + box.width)
  );
}
const offset: Record<Side, Point> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
function anchor(box: DiagramBox, side: Side, spread = 0): Point {
  const span = side === 'left' || side === 'right' ? box.height : box.width;
  if (Math.abs(spread) > span / 2 - 12)
    throw new Error(`节点 ${box.id} 端口过密，请分散连接方向、增大节点或拆图`);
  if (side === 'left' || side === 'right')
    return [box.x + (side === 'right' ? box.width : 0), box.y + box.height / 2 + spread];
  return [box.x + box.width / 2 + spread, box.y + (side === 'bottom' ? box.height : 0)];
}
function sides(from: DiagramBox, to: DiagramBox): [Side, Side] {
  const dx = to.x + to.width / 2 - from.x - from.width / 2;
  const dy = to.y + to.height / 2 - from.y - from.height / 2;
  if (
    Math.abs(dy) < 10 ||
    Math.abs(dx) / ((from.width + to.width) / 2) > Math.abs(dy) / ((from.height + to.height) / 2)
  )
    return dx >= 0 ? ['right', 'left'] : ['left', 'right'];
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}
function normalize(points: Point[]) {
  const unique = points.filter(
    (p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1],
  );
  return unique.filter(
    (p, i) =>
      !i ||
      i === unique.length - 1 ||
      !(
        (unique[i - 1][0] === p[0] && p[0] === unique[i + 1][0]) ||
        (unique[i - 1][1] === p[1] && p[1] === unique[i + 1][1])
      ),
  );
}
function routeCrossCost(a: Point, b: Point, routes: DiagramRoute[]) {
  let cost = 0;
  for (const route of routes)
    for (let i = 1; i < route.points.length; i++) {
      const c = route.points[i - 1],
        d = route.points[i];
      if (
        a[0] === b[0] &&
        c[1] === d[1] &&
        Math.min(c[0], d[0]) < a[0] &&
        a[0] < Math.max(c[0], d[0]) &&
        Math.min(a[1], b[1]) < c[1] &&
        c[1] < Math.max(a[1], b[1])
      )
        cost += 160;
      if (
        a[1] === b[1] &&
        c[0] === d[0] &&
        Math.min(a[0], b[0]) < c[0] &&
        c[0] < Math.max(a[0], b[0]) &&
        Math.min(c[1], d[1]) < a[1] &&
        a[1] < Math.max(c[1], d[1])
      )
        cost += 160;
      if (
        (a[0] === b[0] &&
          c[0] === d[0] &&
          a[0] === c[0] &&
          Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1])) <
            Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1]))) ||
        (a[1] === b[1] &&
          c[1] === d[1] &&
          a[1] === c[1] &&
          Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0])) <
            Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])))
      )
        cost += 300;
    }
  return cost;
}

class RouteQueue {
  private items: { key: number; score: number }[] = [];
  get size() {
    return this.items.length;
  }
  push(key: number, score: number) {
    const item = { key, score };
    let i = this.items.length;
    this.items.push(item);
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (this.items[parent].score <= score) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = item;
  }
  pop() {
    const first = this.items[0],
      tail = this.items.pop()!;
    if (this.items.length) {
      let i = 0;
      while (i * 2 + 1 < this.items.length) {
        let child = i * 2 + 1;
        if (child + 1 < this.items.length && this.items[child + 1].score < this.items[child].score)
          child++;
        if (this.items[child].score >= tail.score) break;
        this.items[i] = this.items[child];
        i = child;
      }
      this.items[i] = tail;
    }
    return first;
  }
}

// Dijkstra on an orthogonal visibility grid. Physical distance and turns matter,
// unlike counting grid hops; inflated obstacles prevent border-hugging routes.
function gridRoute(
  start: Point,
  end: Point,
  obstacles: Rect[],
  width: number,
  bottom: number,
  routes: DiagramRoute[],
): Point[] {
  const sorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
  const xs = sorted([
    24,
    width - 24,
    start[0],
    end[0],
    ...obstacles.flatMap((b) => [b.x, b.x + b.width]),
  ]);
  const ys = sorted([
    100,
    bottom,
    start[1],
    end[1],
    ...obstacles.flatMap((b) => [b.y, b.y + b.height]),
  ]);
  const key = (x: number, y: number, dir: number) => (y * xs.length + x) * 3 + dir;
  const first = key(xs.indexOf(start[0]), ys.indexOf(start[1]), 0);
  const distances = new Map<number, number>([[first, 0]]),
    previous = new Map<number, number>();
  const pending = new RouteQueue();
  pending.push(first, 0);
  let last = -1;
  while (pending.size) {
    const { key: current, score } = pending.pop();
    if (score !== distances.get(current)) continue;
    const dir = current % 3,
      cell = Math.floor(current / 3),
      x = cell % xs.length,
      y = Math.floor(cell / xs.length);
    if (xs[x] === end[0] && ys[y] === end[1]) {
      last = current;
      break;
    }
    for (const [nx, ny, nd] of [
      [x + 1, y, 1],
      [x - 1, y, 1],
      [x, y + 1, 2],
      [x, y - 1, 2],
    ]) {
      if (nx < 0 || nx >= xs.length || ny < 0 || ny >= ys.length) continue;
      const a: Point = [xs[x], ys[y]],
        b: Point = [xs[nx], ys[ny]];
      if (obstacles.some((box) => segmentHits(a, b, box))) continue;
      const k = key(nx, ny, nd),
        next =
          score +
          Math.abs(b[0] - a[0]) +
          Math.abs(b[1] - a[1]) +
          (dir && dir !== nd ? 42 : 0) +
          routeCrossCost(a, b, routes);
      if (next < (distances.get(k) ?? Infinity)) {
        distances.set(k, next);
        previous.set(k, current);
        pending.push(k, next);
      }
    }
  }
  if (last < 0) throw new Error('无法排线：请调整相邻节点的位置，为分支留出通道');
  const points: Point[] = [];
  for (let k = last; k !== undefined; k = previous.get(k)!) {
    const cell = Math.floor(k / 3);
    points.unshift([xs[cell % xs.length], ys[Math.floor(cell / xs.length)]]);
  }
  return normalize(points);
}

function placeLabel(
  text: string,
  points: Point[],
  boxes: Rect[],
  labels: Rect[],
  routes: DiagramRoute[],
  width: number,
  bottom: number,
  pinned?: Point,
) {
  const lines = wrapDiagramText(text, 210, 12);
  const w = Math.max(...lines.map((s) => diagramTextWidth(s, 12))) + 18,
    h = lines.length * 17 + 8;
  const candidates: Point[] = [];
  if (pinned) candidates.push(pinned);
  else {
    const segments = points
      .slice(1)
      .map((p, i) => ({
        a: points[i],
        b: p,
        length: Math.abs(p[0] - points[i][0]) + Math.abs(p[1] - points[i][1]),
      }))
      .sort((a, b) => b.length - a.length);
    for (const { a, b, length } of segments)
      for (const f of [0.5, 0.35, 0.65]) {
        const x = a[0] + (b[0] - a[0]) * f,
          y = a[1] + (b[1] - a[1]) * f;
        if (a[1] === b[1] && length >= w + 12) candidates.push([x, y]);
        if (a[0] === b[0] && length >= h + 12)
          candidates.push([x + w / 2 + 8, y], [x - w / 2 - 8, y]);
      }
  }
  for (const [x, y] of candidates) {
    const rect = { x: x - w / 2, y: y - h / 2, width: w, height: h, lines };
    if (rect.x < 16 || rect.x + w > width - 16 || rect.y < 96 || rect.y + h > bottom + 24) continue;
    if (boxes.some((b) => overlaps(rect, b, 5)) || labels.some((b) => overlaps(rect, b, 6)))
      continue;
    if (
      routes.some((r) =>
        r.points.slice(1).some((p, i) => segmentHits(r.points[i], p, inflate(rect, 4))),
      )
    )
      continue;
    return rect;
  }
  throw new Error(`连线标签「${text}」空间不足，请调整节点间距或 labelAt；不能隐藏关系说明`);
}

export function layoutDiagram(diagram: Diagram) {
  const authored = diagram.nodes.every((n) => n.pos);
  const sequence = diagram.kind === 'sequence';
  const laneWidth = diagram.lanes.length === 1 ? 440 : 220,
    gap = 104,
    margin = 48;
  const labelLines = new Map<string, string[]>(),
    detailLines = new Map<string, string[]>(),
    heights = new Map<string, number>();
  for (const n of diagram.nodes) {
    const w = n.width ?? laneWidth;
    const label = wrapDiagramText(n.label, w - 64, 15),
      detail = n.detail ? wrapDiagramText(n.detail, w - 32, 12) : [];
    labelLines.set(n.id, label);
    detailLines.set(n.id, detail);
    heights.set(n.id, 34 + label.length * 21 + (detail.length ? 8 + detail.length * 18 : 0));
  }
  const rowCount = sequence ? 1 : Math.max(...diagram.nodes.map((n) => n.rank)) + 1;
  const originX = authored ? 48 - Math.min(...diagram.nodes.map((n) => n.pos![0])) : 48;
  const originY = authored ? 128 - Math.min(...diagram.nodes.map((n) => n.pos![1])) : 124;
  const rows: number[] = [],
    rowHeights: number[] = [];
  let y = 138;
  for (let i = 0; i < rowCount; i++) {
    rows.push(y);
    const h = Math.max(
      0,
      ...diagram.nodes.filter((n) => sequence || n.rank === i).map((n) => heights.get(n.id)!),
    );
    rowHeights.push(h);
    y += h + 88;
  }
  const boxes = diagram.nodes.map((n) => ({
    id: n.id,
    x: authored ? n.pos![0] + originX : margin + n.lane * (laneWidth + gap),
    y: authored ? n.pos![1] + originY : rows[sequence ? 0 : n.rank],
    width: n.width ?? laneWidth,
    height: heights.get(n.id)!,
  }));
  for (const a of boxes)
    for (const b of boxes)
      if (a !== b && overlaps(a, b, 16))
        throw new Error(`节点 ${a.id} 与 ${b.id} 重叠或间距不足，请调整构图`);
  const width = Math.max(
    640,
    ...boxes.map((b) => b.x + b.width + margin),
    ...diagram.edges.flatMap((e) => (e.via ?? []).map((p) => p[0] + originX + margin)),
  );
  const groups = diagram.groups.map((g) => {
    const members = boxes.filter((b) => g.nodeIds.includes(b.id));
    const x = Math.min(...members.map((b) => b.x)) - 20,
      y = Math.min(...members.map((b) => b.y)) - 36;
    const rect = {
      id: g.id,
      label: g.label,
      x,
      y,
      width: Math.max(...members.map((b) => b.x + b.width)) - x + 20,
      height: Math.max(...members.map((b) => b.y + b.height)) - y + 20,
    };
    if (boxes.some((b) => !g.nodeIds.includes(b.id) && overlaps(rect, b)))
      throw new Error(`分组 ${g.label} 包含非成员节点，请聚拢分组成员`);
    if (diagramTextWidth(g.label, 12) > rect.width - 24)
      throw new Error(`分组 ${g.label} 标题过长`);
    return rect;
  });
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + 44;
  const routes: DiagramRoute[] = [],
    labels: Rect[] = [];
  const primary = (i: number) =>
    diagram.mainPath.some(
      (id, n) =>
        id === diagram.edges[i].source && diagram.mainPath[n + 1] === diagram.edges[i].target,
    );
  const messageStart = Math.max(...boxes.map((b) => b.y + b.height)) + 56;
  let messageY = messageStart;
  const endpointSides = diagram.edges.map((e) => {
    const f = boxes.find((b) => b.id === e.source)!,
      t = boxes.find((b) => b.id === e.target)!;
    const [s, d] = sides(f, t);
    return [e.sourceSide ?? s, e.targetSide ?? d] as [Side, Side];
  });
  const portSpread = (index: number, endpoint: 'source' | 'target') => {
    const id = diagram.edges[index][endpoint],
      side = endpointSides[index][endpoint === 'source' ? 0 : 1];
    const peers: { i: number; end: string }[] = [];
    diagram.edges.forEach((e, i) => {
      if (e.source === id && endpointSides[i][0] === side) peers.push({ i, end: 'source' });
      if (e.target === id && endpointSides[i][1] === side) peers.push({ i, end: 'target' });
    });
    return (
      (peers.findIndex((p) => p.i === index && p.end === endpoint) - (peers.length - 1) / 2) * 24
    );
  };
  for (const [i, edge] of diagram.edges.entries()) {
    const from = boxes.find((b) => b.id === edge.source)!,
      to = boxes.find((b) => b.id === edge.target)!;
    if (sequence) {
      const x1 = from.x + from.width / 2,
        x2 = to.x + to.width / 2;
      const labelX = Math.max(48, Math.min(Math.min(x1, x2), width - 340));
      const lines = wrapDiagramText(`${i + 1}  ${edge.label}`, width - labelX - 48, 13);
      const h = lines.length * 19;
      messageY += h + 14;
      const points: Point[] =
        from.id === to.id
          ? [
              [x1, messageY],
              [x1 + 52, messageY],
              [x1 + 52, messageY + 20],
              [x1, messageY + 20],
            ]
          : [
              [x1, messageY],
              [x2, messageY],
            ];
      routes.push({
        points,
        primary: !edge.dashed,
        label: { x: labelX, y: messageY - h - 8, width: width - labelX - 40, height: h, lines },
      });
      messageY += from.id === to.id ? 62 : 40;
      continue;
    }
    const [fs, ts] = endpointSides[i];
    const start = anchor(from, fs, portSpread(i, 'source')),
      end = anchor(to, ts, portSpread(i, 'target'));
    const a: Point = [start[0] + offset[fs][0] * 20, start[1] + offset[fs][1] * 20];
    const b: Point = [end[0] + offset[ts][0] * 20, end[1] + offset[ts][1] * 20];
    const obstacles = [
      ...boxes.map((box) => inflate(box, 12)),
      ...groups.map((g) => ({ x: g.x, y: g.y, width: g.width, height: 26 })),
      ...labels.map((l) => inflate(l, 6)),
    ];
    let points: Point[];
    if (edge.via)
      points = normalize([
        start,
        a,
        ...edge.via.map(([x, y]) => [x + originX, y + originY] as Point),
        b,
        end,
      ]);
    else {
      try {
        points = normalize([start, ...gridRoute(a, b, obstacles, width, bottom, routes), end]);
      } catch (error) {
        throw new Error(`${edge.source} → ${edge.target}：${(error as Error).message}`);
      }
    }
    for (let k = 1; k < points.length; k++) {
      if (points[k][0] < 16 || points[k - 1][0] < 16 || points[k][1] < 92 || points[k - 1][1] < 92)
        throw new Error(`连线 ${edge.source} → ${edge.target} 越过图形内容边界，请调整 via`);
      if (points[k][0] !== points[k - 1][0] && points[k][1] !== points[k - 1][1])
        throw new Error(`连线 ${edge.source} → ${edge.target} 的 via 不是正交路径`);
      for (const box of boxes)
        if (segmentHits(points[k - 1], points[k], box))
          throw new Error(`连线穿过节点 ${box.id}，请调整端口或 via`);
    }
    const route: DiagramRoute = { points, primary: primary(i) };
    if (edge.label) {
      const pin = edge.labelAt
        ? ([edge.labelAt[0] + originX, edge.labelAt[1] + originY] as Point)
        : undefined;
      route.label = placeLabel(
        edge.label,
        points,
        [...boxes, ...groups.map((g) => ({ x: g.x, y: g.y, width: g.width, height: 26 }))],
        labels,
        routes,
        width,
        bottom,
        pin,
      );
      labels.push(route.label);
    }
    routes.push(route);
  }
  if (!sequence)
    for (const [i, route] of routes.entries()) {
      if (!route.label) continue;
      for (const [j, other] of routes.entries()) {
        if (i === j) continue;
        if (
          other.points
            .slice(1)
            .some((p, k) => segmentHits(other.points[k], p, inflate(route.label!, 4)))
        )
          throw new Error(`标签「${diagram.edges[i].label}」遮挡其他关系，请调整 via 或 labelAt`);
      }
    }
  const footerY =
    (sequence
      ? messageY
      : Math.max(bottom, ...routes.flatMap((r) => r.points.map((p) => p[1] + 24)))) + 8;
  const title = wrapDiagramText(diagram.title, width - 96, 23);
  if (title.length > 1) throw new Error('图标题过长，请缩短标题或加宽构图；问题与详解放在指南正文');
  const conclusion = wrapDiagramText(diagram.conclusion, width - 112, 13);
  const height = footerY + 40 + conclusion.length * 20;
  return {
    width,
    height,
    boxes,
    groups,
    routes,
    rows,
    rowHeights,
    title,
    labelLines,
    detailLines,
    messageStart,
    conclusion,
    footerY,
  };
}
