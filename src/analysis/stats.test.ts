import { describe, expect, it } from 'vitest';
import { benjaminiHochberg, ols, regularizedIncompleteBeta, tCritical, tTestPValue, welch } from './stats';

describe('t distribution', () => {
  it('matches known two-sided p-values', () => {
    expect(tTestPValue(2.0, 10)).toBeCloseTo(0.0734, 3);
    expect(tTestPValue(1.96, 1e6)).toBeCloseTo(0.05, 3);
    expect(tTestPValue(0, 5)).toBeCloseTo(1, 6);
  });
  it('critical values', () => {
    expect(tCritical(10)).toBeCloseTo(2.228, 2);
    expect(tCritical(1e6)).toBeCloseTo(1.96, 2);
  });
  it('incomplete beta basics', () => {
    expect(regularizedIncompleteBeta(0.5, 1, 1)).toBeCloseTo(0.5, 6);
    expect(regularizedIncompleteBeta(0.25, 2, 3)).toBeCloseTo(0.2617, 3);
  });
});

describe('welch', () => {
  it('detects a clear difference', () => {
    const a = [5.1, 5.3, 4.9, 5.2, 5.0, 5.4];
    const b = [3.0, 3.2, 2.9, 3.1, 3.3, 2.8];
    const r = welch(a, b);
    expect(r).toBeDefined();
    expect(r?.diff).toBeCloseTo(2.1, 1);
    expect((r?.p ?? 1) < 0.001).toBe(true);
  });
});

describe('ols', () => {
  it('recovers a known linear relationship', () => {
    const rows = [[0, 1], [1, 0], [2, 1], [3, 0], [4, 1], [5, 0], [6, 1]];
    const y = rows.map(([x1, x2]) => 1 + 2 * (x1 ?? 0) - 0.5 * (x2 ?? 0));
    const r = ols(rows, y);
    expect(r?.coef[0]).toBeCloseTo(1, 6);
    expect(r?.coef[1]).toBeCloseTo(2, 6);
    expect(r?.coef[2]).toBeCloseTo(-0.5, 6);
  });
  it('returns undefined on singular design', () => {
    expect(ols([[1, 2], [2, 4], [3, 6], [4, 8]], [1, 2, 3, 4])).toBeUndefined();
  });
});

describe('benjaminiHochberg', () => {
  it('adjusts monotonically', () => {
    const q = benjaminiHochberg([0.01, 0.04, 0.03, 0.5]);
    expect(q[0]).toBeCloseTo(0.04, 6);
    expect(q[1]).toBeCloseTo(0.0533, 3);
    expect(q[2]).toBeCloseTo(0.0533, 3);
    expect(q[3]).toBeCloseTo(0.5, 6);
  });
});
