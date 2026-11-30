import { describe as suite, expect, it } from 'vitest';
import { buildGraph, describe, fuzzyIndexOf, route, search, unreachable } from './graph';

const g = buildGraph();
const ids = (legs: { from: string; to: string }[]) =>
  legs.length ? [legs[0].from, ...legs.map((l) => l.to)] : [];

suite('route — 계단 불가', () => {
  it('예지로비 → 식당: 불가 판정, 최소 경로 계단 1구간', () => {
    const r = route('BY11', 'BE21', 'no-stairs')!;
    expect(r.forced).toBe(true);
    expect(r.stairFreePossible).toBe(false);
    expect(r.stairs).toBe(1);
    expect(ids(r.legs).at(-1)).toBe('BE21');
  });

  it('예지로비 → 강당: 불가 판정, 계단 1구간', () => {
    const r = route('BY11', 'BC40', 'no-stairs')!;
    expect(r.forced).toBe(true);
    expect(r.stairs).toBe(1);
  });

  it('예지로비 → 물강: 경사로로 계단 없이 가능', () => {
    const r = route('BY11', 'BY31', 'no-stairs')!;
    expect(r.forced).toBe(false);
    expect(r.stairs).toBe(0);
    expect(r.legs.some((l) => l.kind === 'slope')).toBe(true);
  });

  it('예지로비 → 자습실: 융합 엘리베이터 이용', () => {
    const r = route('BY11', 'BY22', 'no-stairs')!;
    expect(r.forced).toBe(false);
    expect(r.stairs).toBe(0);
    const elev = r.legs.filter((l) => l.kind === 'elevator');
    expect(elev.length).toBeGreaterThan(0);
    expect(elev.every((l) => g.byId.get(l.from)!.building === '융합')).toBe(true);
  });

  it('음악실 → 외강 3층: 엘리베이터 2층이 한 단계로 합쳐짐', () => {
    const r = route('BU10', 'BU30', 'no-stairs')!;
    expect(r.legs).toHaveLength(2);
    const steps = describe(r.legs);
    expect(steps).toHaveLength(1);
    expect(steps[0].kind).toBe('elevator');
    expect(steps[0].legs).toBe(2);
    expect(steps[0].text).toContain('2층 올라가기');
  });
});

suite('route — 다른 모드', () => {
  it('일반, 예지로비 → 물강: 계단 2구간', () => {
    const r = route('BY11', 'BY31', 'normal')!;
    expect(r.stairs).toBe(2);
    expect(r.stairFreePossible).toBe(true);
  });

  it('계단 어려움은 계단을 피해 돌아갈 수 있으면 돌아간다', () => {
    const r = route('BY11', 'BY31', 'hard-stairs')!;
    expect(r.stairs).toBe(0);
  });

  it('출발 = 도착이면 빈 경로', () => {
    const r = route('BY11', 'BY11', 'no-stairs')!;
    expect(r.legs).toHaveLength(0);
    expect(r.forced).toBe(false);
  });

  it('없는 id면 null', () => {
    expect(route('NOPE', 'BY11', 'normal')).toBeNull();
  });
});

suite('describe', () => {
  it('연속 평지 구간은 하나로 합친다', () => {
    const r = route('BY11', 'BY22', 'no-stairs')!;
    const steps = describe(r.legs);
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i].kind === 'flat' && steps[i - 1].kind === 'flat').toBe(false);
    }
    expect(steps.reduce((s, x) => s + x.distance, 0)).toBe(r.distance);
  });
});

suite('search', () => {
  it('초성 "ㅅㄷ" → 식당이 첫 후보', () => {
    expect(search('ㅅㄷ')[0].id).toBe('BE21');
  });

  it('"물리" → 물실/물강', () => {
    const top = search('물리').map((c) => c.id);
    expect(top.slice(0, 2).sort()).toEqual(['BY30', 'BY31']);
  });

  it('후보 표시 형식', () => {
    const c = search('물강')[0];
    expect(c.id).toBe('BY31');
    expect(c.text).toBe('물리 강의실 (물강) · 예지 3층');
  });

  it('같은 층의 같은 이름은 1번/2번으로 구분', () => {
    const texts = search('수강').map((c) => c.text);
    expect(texts).toContain('수학 강의실 (수강) · 우암 3층 1번');
    expect(texts).toContain('수학 강의실 (수강) · 우암 3층 2번');
  });

  it('층 표기와 건물명으로 검색', () => {
    const r = search('예지 3층').map((c) => c.id);
    expect(r.sort()).toEqual(['BY30', 'BY31', 'BY32']);
  });

  it('이름 없는 노드는 후보에서 제외', () => {
    expect(search('').every((c) => g.byId.get(c.id)!.label !== '')).toBe(true);
  });

  it('fuzzyIndexOf는 초성/음절을 섞어 찾는다', () => {
    expect(fuzzyIndexOf('식당', 'ㅅㄷ')).toBe(0);
    expect(fuzzyIndexOf('물리실험실', '실ㅎ')).toBe(2);
    expect(fuzzyIndexOf('식당', 'ㄱ')).toBe(-1);
  });
});

suite('unreachable', () => {
  it('예지로비 기준 계단 없이 못 가는 이름 있는 장소 23곳', () => {
    const list = unreachable('BY11');
    expect(list).toHaveLength(23);
    expect(list.map((n) => n.id)).toContain('BE21');
    expect(list.map((n) => n.id)).not.toContain('BY31');
  });
});
