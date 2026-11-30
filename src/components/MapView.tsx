import { useCallback, useEffect, useRef } from 'react';
import { graph, type Kind, type Leg } from '../lib/graph';

interface Props {
  legs: Leg[];
  from: string | null;
  to: string | null;
}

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

export default function MapView({ legs, from, to }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef({ yaw: -0.6, pitch: DEFAULT_PITCH });
  const dataRef = useRef({ legs, from, to });
  dataRef.current = { legs, from, to };

  const draw = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const { legs, from, to } = dataRef.current;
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

    // 노드
    for (const n of graph.nodes) {
      const [x, y] = P(n.id);
      const hit = onPath.has(n.id);
      ctx.globalAlpha = !hasRoute || hit ? 1 : 0.4;
      ctx.fillStyle = hit ? '#1f1e1c' : '#8a8880';
      ctx.beginPath();
      ctx.arc(x, y, hit ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 출발(초록) / 도착(빨강)
    const pin = (id: string | null, color: string) => {
      if (!id || !graph.byId.has(id)) return;
      const [x, y] = P(id);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fill();
    };
    pin(from, '#1d7a52');
    pin(to, '#b42318');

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
      ctx.font = `${strong ? '700 14px' : '12px'} system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 4;
      ctx.strokeText(n.label, x + 9, y - 6);
      ctx.fillStyle = strong ? '#1f1e1c' : '#5f5e58';
      ctx.fillText(n.label, x + 9, y - 6);
    }
  }, []);

  useEffect(() => {
    draw();
  }, [legs, from, to, draw]);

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
