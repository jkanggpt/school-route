import schoolData from '../data/school.json';

// ---------- 타입 ----------
export type Kind = 'flat' | 'stairs' | 'slope' | 'elevator';
export type Mode = 'no-stairs' | 'hard-stairs' | 'normal';
export const MODES: Mode[] = ['no-stairs', 'hard-stairs', 'normal'];

export interface SchoolNode {
  id: string;
  building: string;
  outdoor: boolean;
  floor: number;
  idx: number;
  label: string;
  label_full: string;
  x: number;
  y: number;
  z: number;
}

export interface SchoolEdge {
  a: string;
  b: string;
  distance: number;
  paren?: number | null;
  kind: Kind;
  rise: number;
  note?: string;
  /** 평소 닫혀 있는 길 */
  closed?: boolean;
}

export interface SchoolData {
  nodes: SchoolNode[];
  edges: SchoolEdge[];
}

/** 방향이 정해진 이동 한 구간 (from → to). rise는 이 방향 기준. */
export interface Leg {
  from: string;
  to: string;
  distance: number;
  kind: Kind;
  rise: number;
  /** 평소 닫혀 있는 길 */
  closed?: boolean;
}

export interface RouteOptions {
  /** 평소 닫혀 있는 길은 쓰지 않는다 */
  avoidClosed?: boolean;
}

export interface Graph {
  nodes: SchoolNode[];
  edges: SchoolEdge[];
  byId: Map<string, SchoolNode>;
  adj: Map<string, Leg[]>;
  /** 단계 안내 등에 쓰는 짧은 이름 */
  name: Map<string, string>;
  /** 위치 표기: "예지 3층", "우암 3층 1번", "야외" */
  where: Map<string, string>;
}

// ---------- 그래프 ----------
function whereOf(n: SchoolNode): string {
  return n.outdoor ? '야외' : `${n.building} ${n.floor}층`;
}

export function buildGraph(data: SchoolData = schoolData as SchoolData): Graph {
  const byId = new Map<string, SchoolNode>();
  const adj = new Map<string, Leg[]>();
  for (const n of data.nodes) {
    byId.set(n.id, n);
    adj.set(n.id, []);
  }
  for (const e of data.edges) {
    const closed = !!e.closed;
    adj.get(e.a)?.push({ from: e.a, to: e.b, distance: e.distance, kind: e.kind, rise: e.rise, closed });
    adj.get(e.b)?.push({ from: e.b, to: e.a, distance: e.distance, kind: e.kind, rise: -e.rise, closed });
  }

  // 같은 이름 구분: 이름이 여러 개면 위치를, 같은 층에도 여러 개면 1번/2번을 붙인다.
  const sameLabel = new Map<string, SchoolNode[]>();
  for (const n of data.nodes) {
    if (!n.label) continue;
    const list = sameLabel.get(n.label) ?? [];
    list.push(n);
    sameLabel.set(n.label, list);
  }
  const name = new Map<string, string>();
  const where = new Map<string, string>();
  for (const n of data.nodes) {
    if (!n.label) {
      name.set(n.id, n.outdoor ? '야외 갈림길' : `${n.building} ${n.floor}층 복도`);
      where.set(n.id, whereOf(n));
      continue;
    }
    const base = n.label_full || n.label;
    const dups = sameLabel.get(n.label) ?? [n];
    const sameSpot = dups
      .filter((m) => m.building === n.building && m.floor === n.floor && m.outdoor === n.outdoor)
      .sort((p, q) => p.idx - q.idx);
    const ordinal = sameSpot.length > 1 ? ` ${sameSpot.indexOf(n) + 1}번` : '';
    const w = whereOf(n) + ordinal;
    where.set(n.id, w);
    name.set(n.id, dups.length > 1 ? `${base} (${w})` : base);
  }
  return { nodes: data.nodes, edges: data.edges, byId, adj, name, where };
}

export const graph: Graph = buildGraph();

// ---------- 비용 ----------
/** 엘리베이터 한 번 타기 = 계단 한 층 (약 15걸음). 몇 층을 가든 같다 */
export const ELEVATOR_RIDE_COST = 15;
const FORCED_STAIR_PENALTY = 100000;

/**
 * 한 구간의 비용. 엘리베이터는 타는 순간에만 ELEVATOR_RIDE_COST를 내고,
 * 이미 엘리베이터 안에 있으면(inElevator) 더 올라가거나 내려가도 0.
 */
export function legCost(mode: Mode, leg: Pick<Leg, 'kind' | 'distance'>, inElevator = false): number {
  const d = leg.distance;
  switch (leg.kind) {
    case 'stairs':
      return mode === 'no-stairs' ? Infinity : mode === 'hard-stairs' ? d * 6 + 40 : d;
    case 'slope':
      return mode === 'normal' ? d : d * 1.3;
    case 'elevator':
      return inElevator ? 0 : ELEVATOR_RIDE_COST;
    default:
      return d;
  }
}

type LegCostFn = (l: Leg, inElevator: boolean) => number;

/** 상태 = (노드, 엘리베이터를 타고 도착했는가). 엘리베이터 탑승 비용을 한 번만 내게 하려고 상태를 나눈다 */
function search3(g: Graph, start: string, goal: string, cost: LegCostFn): Leg[] | null {
  const key = (id: string, elev: boolean) => (elev ? `${id}#e` : id);
  const startKey = key(start, false);
  const dist = new Map<string, number>([[startKey, 0]]);
  const state = new Map<string, { id: string; elev: boolean }>([[startKey, { id: start, elev: false }]]);
  const prev = new Map<string, { leg: Leg; from: string }>();
  const done = new Set<string>();
  let goalKey: string;
  for (;;) {
    let u: string | null = null;
    let best = Infinity;
    for (const [k, v] of dist) {
      if (!done.has(k) && v < best) {
        best = v;
        u = k;
      }
    }
    if (u === null) return null;
    const s = state.get(u)!;
    if (s.id === goal) {
      goalKey = u;
      break;
    }
    done.add(u);
    for (const l of g.adj.get(s.id) ?? []) {
      const c = cost(l, s.elev);
      const k = key(l.to, l.kind === 'elevator');
      if (!Number.isFinite(c) || done.has(k)) continue;
      const nd = best + c;
      const old = dist.get(k);
      if (old === undefined || nd < old - 1e-9) {
        dist.set(k, nd);
        state.set(k, { id: l.to, elev: l.kind === 'elevator' });
        prev.set(k, { leg: l, from: u });
      }
    }
  }
  const legs: Leg[] = [];
  let cur = goalKey;
  while (cur !== startKey) {
    const p = prev.get(cur)!;
    legs.unshift(p.leg);
    cur = p.from;
  }
  return legs;
}

/** 경로 전체 비용 (엘리베이터는 연속 구간을 한 번 탑승으로 계산) */
export function pathCost(legs: Leg[], mode: Mode): number {
  let total = 0;
  let inElevator = false;
  for (const l of legs) {
    total += legCost(mode, l, inElevator);
    inElevator = l.kind === 'elevator';
  }
  return total;
}

export interface RouteResult {
  legs: Leg[];
  /** 계단 불가 모드에서 계단 없는 길이 없어 계단 최소 경로를 대신 보여주는 경우 */
  forced: boolean;
  /** 계단을 하나도 안 거치는 길이 존재하는가 (모드와 무관) */
  stairFreePossible: boolean;
  stairs: number;
  /** 걷는 거리 (엘리베이터 안은 빼고) */
  distance: number;
  /** 경로에 들어간 평소 닫힌 길 */
  closedLegs: Leg[];
}

export function route(
  from: string,
  to: string,
  mode: Mode,
  opts: RouteOptions = {},
  g: Graph = graph,
): RouteResult | null {
  if (!g.byId.has(from) || !g.byId.has(to)) return null;
  // 닫힌 길을 피하는 옵션이면 그 구간은 못 지나가는 것으로
  const blocked = (l: Leg) => !!opts.avoidClosed && !!l.closed;
  const dijkstra = (gg: Graph, a: string, b: string, cost: LegCostFn) =>
    search3(gg, a, b, (l, e) => (blocked(l) ? Infinity : cost(l, e)));
  const summarize = (legs: Leg[], forced: boolean, stairFreePossible: boolean): RouteResult => ({
    legs,
    forced,
    stairFreePossible,
    stairs: legs.filter((l) => l.kind === 'stairs').length,
    distance: legs.reduce((s, l) => s + (l.kind === 'elevator' ? 0 : l.distance), 0),
    closedLegs: legs.filter((l) => l.closed),
  });
  if (from === to) return summarize([], false, true);

  const stairFree = dijkstra(g, from, to, (l, e) => legCost('no-stairs', l, e));
  if (mode === 'no-stairs') {
    if (stairFree) return summarize(stairFree, false, true);
    // 계단 수 × 100000 + 거리 : 계단 구간 수를 최소로 하는 경로
    const fallback = dijkstra(g, from, to, (l, e) =>
      l.kind === 'stairs' ? FORCED_STAIR_PENALTY + l.distance : legCost('no-stairs', l, e),
    );
    return fallback ? summarize(fallback, true, false) : null;
  }
  const legs = dijkstra(g, from, to, (l, e) => legCost(mode, l, e));
  return legs ? summarize(legs, false, stairFree !== null) : null;
}

// ---------- 안내 문구 ----------
export interface Step {
  kind: Kind;
  text: string;
  distance: number;
  from: string;
  to: string;
  /** 합쳐진 원래 구간 수 */
  legs: number;
  /** 평소 닫혀 있는 길이 들어 있는가 */
  closed: boolean;
}

export function describe(legs: Leg[], g: Graph = graph): Step[] {
  const out: Step[] = [];
  const nm = (id: string) => g.name.get(id) ?? id;
  // 엘리베이터 안은 걷는 거리가 아니므로 0
  const sum = (ls: Leg[]) => ls.reduce((s, l) => s + (l.kind === 'elevator' ? 0 : l.distance), 0);
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    let j = i;
    if (l.kind === 'flat') {
      // 닫힌 길은 따로 한 단계로 보여 준다
      while (j + 1 < legs.length && legs[j + 1].kind === 'flat' && !!legs[j + 1].closed === !!l.closed) j++;
    } else if (l.kind === 'elevator') {
      while (
        j + 1 < legs.length &&
        legs[j + 1].kind === 'elevator' &&
        Math.sign(legs[j + 1].rise) === Math.sign(l.rise)
      )
        j++;
    }
    const run = legs.slice(i, j + 1);
    const end = legs[j].to;
    const up = l.rise > 0;
    let text: string;
    if (l.kind === 'flat') {
      text = `${nm(end)}까지 이동`;
    } else if (l.kind === 'elevator') {
      // 건물마다 층 번호 체계가 달라 높이(y, 한 층 = 2)로 센다. 최소 구간당 1층
      const floors = run.reduce((acc, x) => {
        const dy = Math.abs(g.byId.get(x.to)!.y - g.byId.get(x.from)!.y);
        return acc + Math.max(1, Math.round(dy / 2));
      }, 0);
      text = `엘리베이터로 ${floors}층 ${up ? '올라가기' : '내려가기'} → ${nm(end)}`;
    } else if (l.kind === 'stairs') {
      text = `계단으로 ${up ? '올라가기' : '내려가기'} → ${nm(end)}`;
    } else {
      text = `경사로로 ${up ? '올라가기' : '내려가기'} → ${nm(end)}`;
    }
    out.push({
      kind: l.kind,
      text,
      distance: sum(run),
      from: l.from,
      to: end,
      legs: run.length,
      closed: run.some((x) => x.closed),
    });
    i = j;
  }
  return out;
}

// ---------- 계단 없이 못 가는 곳 ----------
export function reachableWithoutStairs(start: string, opts: RouteOptions = {}, g: Graph = graph): Set<string> {
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length) {
    const u = queue.shift()!;
    for (const l of g.adj.get(u) ?? []) {
      if (l.kind !== 'stairs' && !(opts.avoidClosed && l.closed) && !seen.has(l.to)) {
        seen.add(l.to);
        queue.push(l.to);
      }
    }
  }
  return seen;
}

/** start에서 각 장소까지 최소로 지나야 하는 계단 구간 수 (0-1 BFS). 못 가는 곳은 Infinity */
export function stairCounts(start: string, opts: RouteOptions = {}, g: Graph = graph): Map<string, number> {
  const best = new Map<string, number>();
  for (const n of g.nodes) best.set(n.id, Infinity);
  if (!g.byId.has(start)) return best;
  best.set(start, 0);
  const deque: string[] = [start];
  while (deque.length) {
    const u = deque.shift()!;
    const du = best.get(u)!;
    for (const l of g.adj.get(u) ?? []) {
      if (opts.avoidClosed && l.closed) continue;
      const w = l.kind === 'stairs' ? 1 : 0;
      if (du + w < best.get(l.to)!) {
        best.set(l.to, du + w);
        if (w === 0) deque.unshift(l.to);
        else deque.push(l.to);
      }
    }
  }
  return best;
}

export type Difficulty = 'easy' | 'hard' | 'very-hard';

/** 초록=쉬움(계단 없이), 주황=힘듦(계단 1구간), 빨강=어려움(계단 2구간 이상) */
export function difficultyOf(stairs: number): Difficulty {
  return stairs === 0 ? 'easy' : stairs === 1 ? 'hard' : 'very-hard';
}

/** start에서 계단 없이는 도달할 수 없는 이름 있는 장소 */
export function unreachable(start: string, opts: RouteOptions = {}, g: Graph = graph): SchoolNode[] {
  const ok = reachableWithoutStairs(start, opts, g);
  return g.nodes.filter((n) => n.label && !ok.has(n.id));
}

// ---------- 검색 ----------
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';

function initialOf(ch: string): string | null {
  const c = ch.charCodeAt(0);
  if (c < 0xac00 || c > 0xd7a3) return null;
  return CHO[Math.floor((c - 0xac00) / 588)];
}

function charMatches(target: string, q: string): boolean {
  if (target === q) return true;
  // 쿼리 글자가 초성(자음)이면 그 초성으로 시작하는 음절과 일치
  if (CHO.includes(q)) return initialOf(target) === q;
  return false;
}

/** 초성 검색을 지원하는 indexOf. 못 찾으면 -1 */
export function fuzzyIndexOf(target: string, query: string): number {
  const t = [...target];
  const q = [...query];
  if (!q.length) return 0;
  outer: for (let i = 0; i + q.length <= t.length; i++) {
    for (let k = 0; k < q.length; k++) if (!charMatches(t[i + k], q[k])) continue outer;
    return i;
  }
  return -1;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

export interface Candidate {
  id: string;
  /** "물리 강의실 (물강)" */
  title: string;
  /** "예지 3층" */
  where: string;
  /** "물리 강의실 (물강) · 예지 3층" */
  text: string;
  score: number;
}

const BUILDING_ORDER = ['예지', '의행', '융합', '창의', '우암', '야외'];

export function candidateOf(id: string, g: Graph = graph): Candidate | null {
  const n = g.byId.get(id);
  if (!n || !n.label) return null;
  const title = n.label_full && n.label_full !== n.label ? `${n.label_full} (${n.label})` : n.label;
  const where = g.where.get(id) ?? whereOf(n);
  return { id, title, where, text: `${title} · ${where}`, score: 0 };
}

function tokenScore(n: SchoolNode, tok: string): number {
  const label = norm(n.label);
  const full = norm(n.label_full);
  const floor = `${n.floor}층`;
  let best = 0;
  const consider = (field: string, exact: number, prefix: number, contains: number) => {
    if (!field) return;
    const i = fuzzyIndexOf(field, tok);
    if (i < 0) return;
    const s = i === 0 && [...field].length === [...tok].length ? exact : i === 0 ? prefix : contains;
    if (s > best) best = s;
  };
  consider(label, 100, 80, 55);
  consider(full, 90, 70, 50);
  consider(norm(n.building), 30, 25, 15);
  if (!n.outdoor) {
    consider(floor, 30, 25, 0);
    consider(norm(`${n.building}${floor}`), 35, 30, 20);
    consider(norm(`${n.building}관`), 30, 25, 15);
  }
  consider(norm(`${n.building}${n.outdoor ? '' : floor}${n.label}${n.label_full}`), 10, 10, 8);
  consider(n.id.toLowerCase(), 20, 15, 0);
  return best;
}

/** 이름 있는 장소를 검색. 빈 쿼리면 전체 목록 */
export function search(query: string, g: Graph = graph, limit = 50): Candidate[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const out: Candidate[] = [];
  for (const n of g.nodes) {
    if (!n.label) continue;
    let score = 0;
    let ok = true;
    for (const t of tokens) {
      const s = tokenScore(n, t);
      if (!s) {
        ok = false;
        break;
      }
      score += s;
    }
    if (!ok) continue;
    out.push({ ...candidateOf(n.id, g)!, score });
  }
  const order = (n: SchoolNode) => {
    const b = BUILDING_ORDER.indexOf(n.building);
    return (b < 0 ? 99 : b) * 1000 + n.floor * 10 + n.idx;
  };
  out.sort((p, q) => q.score - p.score || order(g.byId.get(p.id)!) - order(g.byId.get(q.id)!));
  return out.slice(0, limit);
}
