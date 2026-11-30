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

function fitScale(W: number, H: number): number {
  return Math.min((W / 2 - 22) / EXTENT.x, (H / 2 - 18) / EXTENT.y);
}

export default function MapView({ legs, from, to, counts }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef({ yaw: -0.6, pitch: DEFAULT_PITCH });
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

    const { yaw, pitch } = view.current;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const s = fitScale(W, H);
    const P = (id: string): [number, number] => {
      const n = graph.byId.get(id)!;
      const x = n.x - CX, y = n.y - CY, z = n.z - CZ;
      const xz = x * cy - z * sy;
      let zz = x * sy + z * cy;
      const yy = y * cp - zz * sp;
      zz = y * sp + zz * cp;
      const f = 45 / (45 + zz);
      return [W / 2 + xz * s * f, H / 2 - yy * s * f];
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

    // 전체 그래프 (흐리게)
    ctx.lineCap = 'round';
    ctx.globalAlpha = hasRoute ? 0.45 : 0.9;
    for (const e of graph.edges) line(e.a, e.b, FAINT[e.kind], 1.5, DASH[e.kind]);
    ctx.globalAlpha = 1;

    // 경로 강조
    for (const l of legs) line(l.from, l.to, '#ffffff', 10, []);
    for (const l of legs) line(l.from, l.to, COLOR[l.kind], 6, DASH[l.kind]);
    ctx.setLineDash([]);

    // 노드: 출발점 기준 난이도 색 (이름 있는 장소는 크게)
    const FONT = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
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

  // 드래그 회전 (마우스·터치 공통 pointer 이벤트)
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const rotate = (dx: number, dy: number) => {
    const v = view.current;
    v.yaw += dx * 0.01;
    v.pitch = Math.max(-1.4, Math.min(1.4, v.pitch + dy * 0.01));
    draw();
  };

  return (
    <canvas
      ref={canvasRef}
      className="map-canvas"
      role="img"
      tabIndex={0}
      aria-label="학교 3D 지도. 드래그하거나 방향키로 돌려볼 수 있어요."
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        rotate(e.clientX - d.x, e.clientY - d.y);
        drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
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
        }
      }}
    />
  );
}
