import { useCallback, useEffect, useRef } from 'react';
import { difficultyOf, graph, type Difficulty, type Kind, type Leg } from '../lib/graph';

interface Props {
  legs: Leg[];
  from: string | null;
  to: string | null;
  /** 출발점 기준 최소 계단 수 (없으면 회색) */
  counts: Map<string, number> | null;
}

/** 장소 색: 초록=쉬움, 주황=힘듦, 빨강=어려움 */
export const TIER_COLOR: Record<Difficulty, string> = {
  easy: '#1d7a52',
  hard: '#d9822b',
  'very-hard': '#c4321c',
};

const COLOR: Record<Kind, string> = {
  flat: '#2f5fd0',
  stairs: '#d85a30',
  slope: '#1d9e75',
  elevator: '#6f66d6',
};
const FAINT: Record<Kind, string> = {
  flat: '#b4b2a9',
  stairs: '#e8a48c',
  slope: '#8fd0b9',
  elevator: '#bcb7ef',
};
const DASH: Record<Kind, number[]> = {
  flat: [],
  stairs: [7, 5],
  slope: [3, 4],
  elevator: [],
};

// 화면 중심 = 좌표 범위의 가운데
const xs = graph.nodes.map((n) => n.x);
const ys = graph.nodes.map((n) => n.y);
const zs = graph.nodes.map((n) => n.z);
const mid = (a: number[]) => (Math.min(...a) + Math.max(...a)) / 2;
const CX = mid(xs);
const CY = mid(ys);
const CZ = mid(zs);
const DEFAULT_PITCH = 0.4;

/** 어느 방향으로 돌려도(기본 기울기 기준) 화면에 들어오는 배율 */
const EXTENT = (() => {
  let mx = 0;
  let my = 0;
  const cp = Math.cos(DEFAULT_PITCH), sp = Math.sin(DEFAULT_PITCH);
  for (let k = 0; k < 36; k++) {
    const yaw = (k / 36) * Math.PI * 2;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (const n of graph.nodes) {
      const x = n.x - CX, y = n.y - CY, z = n.z - CZ;
      const xz = x * cy - z * sy;
      const zz = x * sy + z * cy;
      mx = Math.max(mx, Math.abs(xz));
      my = Math.max(my, Math.abs(y * cp - zz * sp));
    }
  }
  return { x: mx, y: my };
})();

/** 건물 구분용 상자: 건물별 노드 범위 + 여백 (야외 제외) */
const BOX_COLOR: Record<string, string> = {
  예지: '#4a6fd1',
  의행: '#a35fa0',
  융합: '#2f8fa0',
  창의: '#8a7560',
  우암: '#66707f',
};
const BOX_PAD = { x: 0.7, y: 0.6, z: 0.7 };
type Vec3 = [number, number, number];
const BUILDINGS = (() => {
  const by = new Map<string, { min: Vec3; max: Vec3 }>();
  for (const n of graph.nodes) {
    if (n.outdoor) continue;
    const b = by.get(n.building) ?? { min: [Infinity, Infinity, Infinity] as Vec3, max: [-Infinity, -Infinity, -Infinity] as Vec3 };
    const p: Vec3 = [n.x, n.y, n.z];
    for (let i = 0; i < 3; i++) {
      b.min[i] = Math.min(b.min[i], p[i]);
      b.max[i] = Math.max(b.max[i], p[i]);
    }
    by.set(n.building, b);
  }
  const pad: Vec3 = [BOX_PAD.x, BOX_PAD.y, BOX_PAD.z];
  return [...by].map(([name, { min, max }]) => {
    const lo = min.map((v, i) => v - pad[i]) as Vec3;
    const hi = max.map((v, i) => v + pad[i]) as Vec3;
    // 꼭짓점 i: x = bit0, y = bit1, z = bit2
    const corners: Vec3[] = Array.from({ length: 8 }, (_, i) => [
      i & 1 ? hi[0] : lo[0],
      i & 2 ? hi[1] : lo[1],
      i & 4 ? hi[2] : lo[2],
    ]);
    return { name, label: `${name}관`, color: BOX_COLOR[name] ?? '#888780', corners };
  });
})();
const BOX_EDGES: [number, number][] = [];
for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) BOX_EDGES.push([i, i | bit]);

function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (const q of p.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function fitScale(W: number, H: number): number {
  return Math.min((W / 2 - 22) / EXTENT.x, (H / 2 - 18) / EXTENT.y);
}

export default function MapView({ legs, from, to, counts }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef({ yaw: -0.6, pitch: DEFAULT_PITCH, zoom: 1, panX: 0, panY: 0 });
  const dataRef = useRef({ legs, from, to, counts });
  dataRef.current = { legs, from, to, counts };

  const draw = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const { legs, from, to, counts } = dataRef.current;
    const W = cv.clientWidth;
    const H = cv.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const { yaw, pitch, zoom, panX, panY } = view.current;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const s = fitScale(W, H) * zoom;
    const project = (px: number, py: number, pz: number): [number, number] => {
      const x = px - CX, y = py - CY, z = pz - CZ;
      const xz = x * cy - z * sy;
      let zz = x * sy + z * cy;
      const yy = y * cp - zz * sp;
      zz = y * sp + zz * cp;
      const f = 45 / (45 + zz);
      return [W / 2 + panX + xz * s * f, H / 2 + panY - yy * s * f];
    };
    const P = (id: string): [number, number] => {
      const n = graph.byId.get(id)!;
      return project(n.x, n.y, n.z);
    };
    const line = (a: string, b: string, color: string, width: number, dash: number[]) => {
      const p = P(a), q = P(b);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
      ctx.stroke();
    };

    const hasRoute = legs.length > 0;
    const onPath = new Set<string>();
    legs.forEach((l) => {
      onPath.add(l.from);
      onPath.add(l.to);
    });

    const FONT = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

    // 건물 상자 (아주 희미하게)
    ctx.lineJoin = 'round';
    for (const b of BUILDINGS) {
      const pts = b.corners.map((c) => project(c[0], c[1], c[2]));
      const hull = convexHull(pts);
      ctx.globalAlpha = 0.06;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      hull.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      for (const [i, j] of BOX_EDGES) {
        ctx.moveTo(pts[i][0], pts[i][1]);
        ctx.lineTo(pts[j][0], pts[j][1]);
      }
      ctx.stroke();
      // 건물 이름: 상자 윗면 가운데 위
      const topFace = pts.filter((_, i) => i & 2);
      const top: [number, number] = [
        topFace.reduce((a, q) => a + q[0], 0) / topFace.length,
        Math.min(...topFace.map((q) => q[1])),
      ];
      ctx.globalAlpha = 0.75;
      ctx.font = `600 12px ${FONT}`;
      ctx.fillStyle = b.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(b.label, Math.min(W - 20, Math.max(20, top[0])), Math.max(14, top[1] - 3));
      ctx.textAlign = 'start';
    }
    ctx.globalAlpha = 1;

    // 전체 그래프 (흐리게)
    ctx.lineCap = 'round';
    ctx.globalAlpha = hasRoute ? 0.45 : 0.9;
    for (const e of graph.edges) line(e.a, e.b, FAINT[e.kind], 1.5, DASH[e.kind]);
    ctx.globalAlpha = 1;

    // 경로 강조
    for (const l of legs) line(l.from, l.to, '#ffffff', 10, []);
    for (const l of legs) line(l.from, l.to, COLOR[l.kind], 6, DASH[l.kind]);
    ctx.setLineDash([]);

    // 평소 닫힌 길: 구간 가운데에 X
    const closedOnRoute = new Set(legs.filter((l) => l.closed).map((l) => [l.from, l.to].sort().join('|')));
    for (const e of graph.edges) {
      if (!e.closed) continue;
      const p = P(e.a), q = P(e.b);
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      const hot = closedOnRoute.has([e.a, e.b].sort().join('|'));
      const r = hot ? 8 : 6;
      ctx.lineCap = 'round';
      for (const [color, width] of [['#ffffff', hot ? 7 : 5.5], [hot ? '#b42318' : '#3a2a1a', hot ? 3.5 : 2.5]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(mx - r, my - r);
        ctx.lineTo(mx + r, my + r);
        ctx.moveTo(mx + r, my - r);
        ctx.lineTo(mx - r, my + r);
        ctx.stroke();
      }
    }

    // 노드: 출발점 기준 난이도 색 (이름 있는 장소는 크게)
    for (const n of graph.nodes) {
      const [x, y] = P(n.id);
      const hit = onPath.has(n.id);
      const c = counts?.get(n.id);
      const color = c === undefined ? '#8a8880' : TIER_COLOR[difficultyOf(c)];
      const r = (n.label ? 5 : 3) + (hit ? 1.5 : 0);
      ctx.globalAlpha = !hasRoute || hit ? 1 : 0.7;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, r + 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (hit) {
        ctx.strokeStyle = '#1f1e1c';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // 출발 / 도착: 노드 위에 꼬리표
    const flag = (id: string | null, text: string, color: string) => {
      if (!id || !graph.byId.has(id)) return;
      const [x, y] = P(id);
      ctx.font = `700 13px ${FONT}`;
      const w = ctx.measureText(text).width + 14;
      const h = 22;
      const top = y - h - 12;
      ctx.fillStyle = color;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x - w / 2, top, w, h, 6);
      else ctx.rect(x - w / 2, top, w, h);
      ctx.moveTo(x - 5, top + h);
      ctx.lineTo(x, top + h + 7);
      ctx.lineTo(x + 5, top + h);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(text, x, top + h / 2 + 0.5);
      ctx.textAlign = 'start';
      // 노드 테두리 강조
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.stroke();
    };

    // 이름: 경로 위 장소(없으면 전체)를 표시
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';
    for (const n of graph.nodes) {
      if (!n.label) continue;
      const isEnd = n.id === from || n.id === to;
      const show = isEnd || (hasRoute ? onPath.has(n.id) : true);
      if (!show) continue;
      const [x, y] = P(n.id);
      const strong = isEnd || onPath.has(n.id);
      ctx.font = `${strong ? '700 14px' : '12px'} ${FONT}`;
      // 오른쪽 끝에서 잘리면 왼쪽에, 출발/도착 꼬리표가 있으면 꼬리표에 안 가리게 노드 옆 가운데에
      const tw = ctx.measureText(n.label).width;
      const left = x + 9 + tw > W - 4;
      const gap = isEnd ? 13 : 9;
      const lx = left ? x - gap - tw : x + gap;
      const ly = isEnd ? y + 5 : y - 6;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 4;
      ctx.strokeText(n.label, lx, ly);
      ctx.fillStyle = strong ? '#1f1e1c' : '#5f5e58';
      ctx.fillText(n.label, lx, ly);
    }

    // 꼬리표는 이름 위에 그린다
    flag(from, '출발', '#1d7a52');
    flag(to, '도착', '#b42318');
  }, []);

  useEffect(() => {
    draw();
  }, [legs, from, to, counts, draw]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(cv);
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener?.('change', draw);
    return () => {
      ro.disconnect();
      mq.removeEventListener?.('change', draw);
    };
  }, [draw]);

  // ---------- 조작: 한 손가락/마우스 드래그 = 회전, 휠·두 손가락 = 확대·이동 ----------
  const rotate = (dx: number, dy: number) => {
    const v = view.current;
    v.yaw += dx * 0.01;
    v.pitch = Math.max(-1.4, Math.min(1.4, v.pitch + dy * 0.01));
    draw();
  };

  /** (cx, cy) 화면 지점을 중심으로 k배 확대 */
  const zoomAt = useCallback(
    (k: number, cx?: number, cy?: number) => {
      const cv = canvasRef.current;
      if (!cv) return;
      const v = view.current;
      const next = Math.max(0.6, Math.min(5, v.zoom * k));
      const r = next / v.zoom;
      const ox = (cx ?? cv.clientWidth / 2) - cv.clientWidth / 2;
      const oy = (cy ?? cv.clientHeight / 2) - cv.clientHeight / 2;
      v.panX = ox - (ox - v.panX) * r;
      v.panY = oy - (oy - v.panY) * r;
      v.zoom = next;
      draw();
    },
    [draw],
  );

  const resetView = () => {
    Object.assign(view.current, { yaw: -0.6, pitch: DEFAULT_PITCH, zoom: 1, panX: 0, panY: 0 });
    draw();
  };

  // 휠 확대 (passive 리스너로는 페이지 스크롤을 막을 수 없어서 직접 등록)
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = cv.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; mx: number; my: number } | null>(null);
  const local = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const pinchState = () => {
    const [a, b] = [...pointers.current.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };
  const release = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    pinch.current = pointers.current.size === 2 ? pinchState() : null;
  };

  return (
    <div className="map-wrap">
      <canvas
        ref={canvasRef}
        className="map-canvas"
        role="img"
        tabIndex={0}
        aria-label="학교 3D 지도. 드래그하거나 방향키로 돌리고, + - 키로 확대할 수 있어요."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, local(e));
          if (pointers.current.size === 2) pinch.current = pinchState();
        }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId);
          if (!prev) return;
          const p = local(e);
          pointers.current.set(e.pointerId, p);
          if (pointers.current.size >= 2 && pinch.current) {
            const now = pinchState();
            const v = view.current;
            v.panX += now.mx - pinch.current.mx;
            v.panY += now.my - pinch.current.my;
            if (pinch.current.dist > 0) zoomAt(now.dist / pinch.current.dist, now.mx, now.my);
            else draw();
            pinch.current = now;
          } else if (pointers.current.size === 1) {
            rotate(p.x - prev.x, p.y - prev.y);
          }
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={(e) => {
          const k: Record<string, [number, number]> = {
            ArrowLeft: [-20, 0],
            ArrowRight: [20, 0],
            ArrowUp: [0, -20],
            ArrowDown: [0, 20],
          };
          if (k[e.key]) {
            e.preventDefault();
            rotate(...k[e.key]);
          } else if (e.key === '+' || e.key === '=') {
            e.preventDefault();
            zoomAt(1.25);
          } else if (e.key === '-') {
            e.preventDefault();
            zoomAt(0.8);
          }
        }}
      />
      <div className="map-tools" role="group" aria-label="지도 확대">
        <button type="button" className="map-btn" aria-label="확대" onClick={() => zoomAt(1.3)}>
          +
        </button>
        <button type="button" className="map-btn" aria-label="축소" onClick={() => zoomAt(1 / 1.3)}>
          −
        </button>
        <button type="button" className="map-btn" aria-label="처음 보기로" onClick={resetView}>
          <span aria-hidden="true">⟲</span>
        </button>
      </div>
    </div>
  );
}
