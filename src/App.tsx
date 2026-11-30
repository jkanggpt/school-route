import { useEffect, useMemo, useRef, useState } from 'react';
import Combobox, { type QuickPick } from './components/Combobox';
import MapView from './components/MapView';
import {
  candidateOf,
  describe,
  difficultyOf,
  graph,
  MODES,
  route,
  stairCounts,
  type Kind,
  type Mode,
  type RouteResult,
} from './lib/graph';

const MODE_INFO: Record<Mode, { title: string; sub: string }> = {
  'no-stairs': { title: '계단 불가', sub: '휠체어·카트' },
  'hard-stairs': { title: '계단 어려움', sub: '목발·깁스' },
  normal: { title: '일반', sub: '걷기' },
};

const TAG: Record<Kind, string> = { flat: '평지', stairs: '계단', slope: '경사로', elevator: '엘리베이터' };

const QUICK: QuickPick[] = [
  { id: 'BY11', label: '예지로비' },
  { id: 'BE21', label: '식당' },
  { id: 'BY12', label: '행정실' },
  { id: 'BY22', label: '자습실' },
  { id: 'BC40', label: '강당' },
];

const HOME = 'BY11';

function readUrl(): { from: string | null; to: string | null; mode: Mode; avoidClosed: boolean } {
  const p = new URLSearchParams(window.location.search);
  const valid = (id: string | null) => (id && graph.byId.get(id)?.label ? id : null);
  const m = p.get('mode') as Mode | null;
  return {
    from: p.has('from') ? valid(p.get('from')) : HOME,
    to: valid(p.get('to')),
    mode: m && MODES.includes(m) ? m : 'no-stairs',
    avoidClosed: p.get('closed') === 'avoid',
  };
}

function buildUrl(from: string | null, to: string | null, mode: Mode, avoidClosed: boolean): string {
  const p = new URLSearchParams();
  if (from) p.set('from', from);
  if (to) p.set('to', to);
  p.set('mode', mode);
  if (avoidClosed) p.set('closed', 'avoid');
  return `${window.location.origin}${window.location.pathname}?${p.toString()}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

const nameOf = (id: string) => graph.name.get(id) ?? id;

export default function App() {
  const initial = useMemo(readUrl, []);
  const [from, setFrom] = useState<string | null>(initial.from);
  const [to, setTo] = useState<string | null>(initial.to);
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [avoidClosed, setAvoidClosed] = useState(initial.avoidClosed);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number>();

  const result = useMemo(
    () => (from && to ? route(from, to, mode, { avoidClosed }) : null),
    [from, to, mode, avoidClosed],
  );
  // 경로가 평소 닫힌 길을 지나면, 그 길을 피하는 대체 경로도 미리 계산해 둔다
  const alt = useMemo(
    () => (from && to && !avoidClosed && result?.closedLegs.length ? route(from, to, mode, { avoidClosed: true }) : null),
    [from, to, mode, avoidClosed, result],
  );
  const steps = useMemo(() => (result ? describe(result.legs) : []), [result]);
  // 출발점 기준 최소 계단 수 → 지도 색과 '계단 없이 갈 수 없는 곳' 목록에 같이 쓴다
  const counts = useMemo(() => (from ? stairCounts(from, { avoidClosed }) : null), [from, avoidClosed]);
  const blocked = useMemo(() => {
    if (!counts) return { hard: [], veryHard: [] };
    const named = graph.nodes.filter((n) => n.label && (counts.get(n.id) ?? Infinity) > 0);
    return {
      hard: named.filter((n) => difficultyOf(counts.get(n.id)!) === 'hard'),
      veryHard: named.filter((n) => difficultyOf(counts.get(n.id)!) === 'very-hard'),
    };
  }, [counts]);
  const blockedCount = blocked.hard.length + blocked.veryHard.length;
  const resultRef = useRef<HTMLElement>(null);

  useEffect(() => {
    window.history.replaceState(null, '', buildUrl(from, to, mode, avoidClosed));
  }, [from, to, mode, avoidClosed]);

  const share = async () => {
    const ok = await copyText(buildUrl(from, to, mode, avoidClosed));
    setToast(ok ? '링크를 복사했어요' : '복사하지 못했어요. 주소창의 링크를 복사해 주세요');
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2500);
  };

  const goTo = (id: string) => {
    setTo(id);
    resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <main className="page">
      <header className="hero">
        <h1>계단 없는 서울과고 길찾기</h1>
        <p className="lead">휠체어, 목발, 무거운 카트 — 계단이 힘든 사람을 위한 교내 경로 안내</p>
      </header>

      <div className="layout">
        <div className="col-controls">
      <section ref={resultRef} className="card result" aria-label="이동 방식과 경로 결과">
        <fieldset className="modes">
          <legend className="field-label">이동 방식</legend>
          <div className="seg" role="group" aria-label="이동 방식">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                className={'seg-btn' + (mode === m ? ' is-on' : '')}
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
              >
                <span className="seg-title">{MODE_INFO[m].title}</span>
                <span className="seg-sub">{MODE_INFO[m].sub}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div aria-live="polite">
          <Result
            from={from}
            to={to}
            mode={mode}
            result={result}
            steps={steps}
            onShare={share}
            avoidClosed={avoidClosed}
            alt={alt}
            onToggleClosed={() => setAvoidClosed((v) => !v)}
          />
        </div>
        <p className="toast" role="status">
          {toast}
        </p>
      </section>

      <section className="card" aria-label="출발과 도착">
        <div className="places">
          <Combobox
            label="출발"
            value={from}
            onChange={setFrom}
            placeholder="출발지 검색 (장소, 층, 초성)"
            quick={QUICK}
          />
          <div className="swap-row">
            <button
              type="button"
              className="swap"
              aria-label="출발과 도착 바꾸기"
              onClick={() => {
                setFrom(to);
                setTo(from);
              }}
            >
              <span aria-hidden="true">⇅</span> 출발↔도착 바꾸기
            </button>
          </div>
          <Combobox
            label="도착"
            value={to}
            onChange={setTo}
            placeholder="도착지 검색 (예: 식당, ㅅㄷ, 3층)"
            quick={QUICK}
          />
        </div>
      </section>


        </div>
        <div className="col-map">
      <section className="card map-card" aria-label="3D 지도">
        <h2 className="card-title">3D 지도</h2>
        <MapView legs={result?.legs ?? []} from={from} to={to} counts={counts} />
        <ul className="legend" aria-label="지도 범례">
          <li><i className="lg lg-route" />내 경로</li>
          <li><i className="lg lg-stairs" />계단</li>
          <li><i className="lg lg-slope" />경사로</li>
          <li><i className="lg lg-elev" />엘리베이터</li>
          <li><i className="x-legend" aria-hidden="true">✕</i>평소 닫힌 길</li>
          <li><i className="flag flag-start">출발</i></li>
          <li><i className="flag flag-end">도착</i></li>
        </ul>
        <ul className="legend" aria-label="장소 색 (출발점 기준)">
          <li><i className="dot dot-easy" />쉬움 · 계단 없이</li>
          <li><i className="dot dot-hard" />힘듦 · 계단 1구간</li>
          <li><i className="dot dot-very-hard" />어려움 · 계단 2구간 이상</li>
        </ul>
        <p className="hint">드래그로 돌리기 · 휠이나 두 손가락으로 확대 · 희미한 상자는 건물이에요</p>
      </section>

      <section className="card blocked-card">
        <details className="blocked">
          <summary>
            계단 없이 갈 수 없는 곳{' '}
            {from && <span className="count">{blockedCount}곳</span>}
            <span className="summary-sub">{from ? `${nameOf(from)}에서 출발할 때` : '출발지를 고르면 보여드려요'}</span>
          </summary>
          {from && blockedCount === 0 && <p className="blocked-none">계단 없이 모든 곳에 갈 수 있어요.</p>}
          {from &&
            ([
              ['hard', '힘듦 — 계단 1구간을 지나야 해요', blocked.hard],
              ['very-hard', '어려움 — 계단 2구간 이상 지나야 해요', blocked.veryHard],
            ] as const).map(([tier, heading, list]) =>
              list.length ? (
                <div key={tier} className="blocked-group">
                  <h3 className={`blocked-heading tier-${tier}`}>
                    <i className={`dot dot-${tier}`} aria-hidden="true" />
                    {heading} <span className="summary-sub">{list.length}곳</span>
                  </h3>
                  <ul className="blocked-list">
                    {list.map((n) => {
                      const c = candidateOf(n.id)!;
                      return (
                        <li key={n.id}>
                          <button
                            type="button"
                            className="blocked-item"
                            onClick={() => goTo(n.id)}
                            aria-label={`${c.text}, 도착지로 정하기`}
                          >
                            <span>{c.title}</span>
                            <span className="opt-where"> · {c.where}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null,
            )}
          {from && blockedCount > 0 && <p className="hint">장소를 누르면 도착지로 정해서 계단을 가장 적게 지나는 길을 보여드려요.</p>}
        </details>
      </section>
        </div>
      </div>


      <footer className="foot">
        데이터: 직접 실측한 교내 이동 경로 · 거리 단위는 걸음 기준 추정
      </footer>
    </main>
  );
}

interface ResultProps {
  from: string | null;
  to: string | null;
  mode: Mode;
  result: RouteResult | null;
  steps: ReturnType<typeof describe>;
  onShare: () => void;
  avoidClosed: boolean;
  alt: RouteResult | null;
  onToggleClosed: () => void;
}

function verdictShort(r: RouteResult): string {
  if (r.forced) return `계단 없이는 불가능 · 계단 ${r.stairs}구간`;
  if (r.stairs > 0) return `계단 ${r.stairs}구간 · 약 ${Math.round(r.distance)}걸음`;
  return `계단 없이 가능 · 약 ${Math.round(r.distance)}걸음`;
}

function ClosedNotice({ result, avoidClosed, alt, onToggle }: {
  result: RouteResult;
  avoidClosed: boolean;
  alt: RouteResult | null;
  onToggle: () => void;
}) {
  if (avoidClosed) {
    return (
      <div className="notice notice-info">
        <p className="notice-title">평소 닫힌 길은 피해서 찾았어요</p>
        <button type="button" className="notice-btn" onClick={onToggle}>
          닫힌 길도 포함해서 보기
        </button>
      </div>
    );
  }
  if (!result.closedLegs.length) return null;
  const pairs = [...new Set(result.closedLegs.map((l) => `${nameOf(l.from)} ↔ ${nameOf(l.to)}`))];
  return (
    <div className="notice notice-closed" role="alert">
      <p className="notice-title">
        <span aria-hidden="true" className="x-badge">✕</span>
        평소 닫혀 있는 길을 지나요
      </p>
      <p className="notice-sub">{pairs.join(', ')} — 문이 닫혀 있으면 지나갈 수 없어요.</p>
      <button type="button" className="notice-btn" onClick={onToggle}>
        닫힌 길 피해서 대체 경로 보기
        {alt && <span className="notice-btn-sub">{verdictShort(alt)}</span>}
      </button>
    </div>
  );
}

function Result({ from, to, mode, result, steps, onShare, avoidClosed, alt, onToggleClosed }: ResultProps) {
  if (!from || !to) {
    return (
      <div className="empty">
        <p className="empty-title">{!from ? '출발지를 골라 주세요' : '어디로 갈까요?'}</p>
        <p className="empty-sub">도착지를 검색하거나 자주 가는 곳을 누르면 바로 경로가 나와요.</p>
      </div>
    );
  }
  if (from === to) {
    return (
      <div className="verdict v-ok">
        <span className="verdict-title">이미 도착해 있어요</span>
        <span className="verdict-sub">출발지와 도착지가 같아요.</span>
      </div>
    );
  }
  if (!result) {
    return (
      <div className="verdict v-bad">
        <span className="verdict-title">경로를 찾지 못했어요</span>
      </div>
    );
  }

  const kinds = [...new Set(result.legs.map((l) => l.kind))].filter((k) => k !== 'flat');
  let cls: string;
  let title: string;
  let sub: string;
  if (result.forced) {
    cls = 'v-bad';
    title = '계단 없이는 불가능';
    sub = `계단 없이는 갈 수 없어요. 계단을 가장 적게 지나는 경로를 대신 보여드려요 (계단 ${result.stairs}구간).`;
  } else if (result.stairs > 0) {
    cls = 'v-warn';
    title = `계단 ${result.stairs}구간 지남`;
    if (!result.stairFreePossible) sub = '계단 없는 길이 없어서 계단을 지나야 해요.';
    else if (mode === 'hard-stairs') sub = '계단을 피하면 너무 멀어 일부 계단을 지나요. 계단을 아예 피하려면 ‘계단 불가’를 고르세요.';
    else sub = '가장 짧은 길이에요. 계단 없는 길도 있어요 — ‘계단 불가’를 눌러 보세요.';
  } else {
    cls = 'v-ok';
    title = '계단 없이 가능';
    sub = kinds.length ? `${kinds.map((k) => TAG[k]).join(', ')} 이용` : '모두 평지예요';
  }

  return (
    <>
      <div className={`verdict ${cls}`}>
        <span className="verdict-title">
          <span aria-hidden="true" className="verdict-icon">
            {cls === 'v-ok' ? '✓' : cls === 'v-warn' ? '!' : '✕'}
          </span>
          {title}
        </span>
        <span className="verdict-sub">{sub}</span>
      </div>

      <ClosedNotice result={result} avoidClosed={avoidClosed} alt={alt} onToggle={onToggleClosed} />

      <dl className="stats">
        <div>
          <dt>총 거리</dt>
          <dd>약 {Math.round(result.distance)}걸음</dd>
        </div>
        <div>
          <dt>단계</dt>
          <dd>{steps.length}단계</dd>
        </div>
        <div>
          <dt>이동 방식</dt>
          <dd>{MODE_INFO[mode].title}</dd>
        </div>
      </dl>

      <ol className="steps">
        <li className="step step-start">
          <span className="step-num" aria-hidden="true">출발</span>
          <span className="step-text">
            <b>{nameOf(from)}</b>에서 출발
          </span>
        </li>
        {steps.map((s, i) => (
          <li key={i} className={`step step-${s.kind}`}>
            <span className="step-num" aria-hidden="true">{i + 1}</span>
            <span className="step-text">
              {s.text}
              <span className="step-meta">
                <span className={`tag t-${s.kind}`}>{TAG[s.kind]}</span>
                {s.closed && <span className="tag t-closed">✕ 평소 닫힘</span>}
                {s.kind !== 'elevator' && <span className="step-dist">약 {Math.round(s.distance)}걸음</span>}
              </span>
            </span>
          </li>
        ))}
        <li className="step step-end">
          <span className="step-num" aria-hidden="true">도착</span>
          <span className="step-text">
            <b>{nameOf(to)}</b> 도착
          </span>
        </li>
      </ol>

      <button type="button" className="share" onClick={onShare}>
        이 경로 링크 복사하기
      </button>
    </>
  );
}
