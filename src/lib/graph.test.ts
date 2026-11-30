import { describe as suite, expect, it } from 'vitest';
import { buildGraph, describe, difficultyOf, fuzzyIndexOf, route, search, stairCounts, unreachable } from './graph';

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

  it('예지로비 → 물강: 계단 없이 가능 (융합 엘리베이터 → 외강 → 체육관 경유)', () => {
    const r = route('BY11', 'BY31', 'no-stairs')!;
    expect(r.forced).toBe(false);
    expect(r.stairs).toBe(0);
    expect(ids(r.legs)).toContain('BY33');
  });

  it('예지로비 → 물실: 경사로로 계단 없이 가능', () => {
    const r = route('BY11', 'BY30', 'no-stairs')!;
    expect(r.forced).toBe(false);
    expect(r.stairs).toBe(0);
    expect(r.legs.some((l) => l.kind === 'slope')).toBe(true);
  });

  it('게스트하우스는 강당(창의 엘리베이터)과 이어져 있지 않다', () => {
    const bn30 = g.adj.get('BN30')!.map((l) => l.to);
    expect(bn30).not.toContain('BC40');
    expect(g.adj.get('BN30')!.every((l) => l.kind !== 'elevator')).toBe(true);
    // 강당에서 게스트하우스로 가려면 계단을 거쳐야 한다
    expect(route('BC40', 'BN30', 'no-stairs')!.forced).toBe(true);
  });

  it('강당 → 신관 5층: 창의 엘리베이터 3층이 한 단계', () => {
    const r = route('BC40', 'BN50', 'no-stairs')!;
    const steps = describe(r.legs);
    expect(steps).toHaveLength(1);
    expect(steps[0].text).toContain('엘리베이터로 3층 올라가기');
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
    expect(r.sort()).toEqual(['BY30', 'BY31', 'BY32', 'BY33']);
  });

  it('새로 추가한 장소 검색', () => {
    expect(search('ㅅㅊㄱ')[0].id).toBe('BW12');
    expect(search('vr')[0].id).toBe('BW10');
    expect(search('도서관')[0].id).toBe('BU21');
    expect(search('신관').map((c) => c.id)).toEqual(expect.arrayContaining(['BN40', 'BN50']));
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
  it('예지로비 기준 계단 없이 못 가는 이름 있는 장소 28곳 (지도 업데이트 전 23곳 + 남사 4·5층, 게스트하우스, 신관 2곳)', () => {
    const list = unreachable('BY11');
    expect(list).toHaveLength(28);
    expect(list.map((n) => n.id)).toContain('BE21');
    expect(list.map((n) => n.id)).not.toContain('BY31');
  });
});

suite('stairCounts / difficultyOf', () => {
  it('출발점 기준 최소 계단 수로 쉬움/힘듦/어려움을 나눈다', () => {
    const c = stairCounts('BY11');
    expect(c.get('BY11')).toBe(0);
    expect(c.get('BY22')).toBe(0);
    expect(c.get('BE21')).toBe(1);
    expect(c.get('BE50')).toBe(2);
    expect(difficultyOf(c.get('BY22')!)).toBe('easy');
    expect(difficultyOf(c.get('BE21')!)).toBe('hard');
    expect(difficultyOf(c.get('BE50')!)).toBe('very-hard');
  });

  it('계단 0인 곳 = 계단 없이 갈 수 있는 곳', () => {
    const c = stairCounts('BE30');
    const blocked = new Set(unreachable('BE30').map((n) => n.id));
    for (const n of g.nodes.filter((x) => x.label)) expect(blocked.has(n.id)).toBe(c.get(n.id)! > 0);
  });
});
