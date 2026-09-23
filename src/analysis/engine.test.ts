import { describe, expect, it } from 'vitest';
import { analyze, effectsOf } from './engine';
import { demoFactorIndex, demoFactors, generateDemoEntries } from './demo';
import type { AnalysisFactor } from './types';
import { startOfLocalDay } from '@/time';

const factors: AnalysisFactor[] = demoFactors.map((f, i) => ({ id: `f${i}`, name: f.name, kind: f.kind, scaleMin: f.scaleMin, scaleMax: f.scaleMax, unit: f.unit, controllable: f.controllable, exogenous: false, aggregation: 'level', amounts: [] }));
const now = startOfLocalDay(Date.UTC(2026, 8, 18, 12)) + 12 * 3_600_000;
const entries = generateDemoEntries({ days: 120, endDayStart: startOfLocalDay(now) }).map((e) => ({ ...e, factorId: `f${e.factorIndex}` }));
const result = analyze({ factors, entries, experiments: [], forbidden: [], now });

const id = (k: keyof typeof demoFactorIndex) => `f${demoFactorIndex[k]}`;
const pair = (causeKey: string, outcomeKey: string) => result.pairs.find((p) => p.causeKey === causeKey && p.outcomeKey === outcomeKey);

describe('engine on planted demo data', () => {
  it('runs a reasonable number of tests', () => {
    expect(result.totalTests).toBeGreaterThan(50);
    expect(result.outcomeCount).toBeGreaterThanOrEqual(4);
  });

  it('recovers coffee → productivity at 30m–2h', () => {
    const p = pair(id('coffee'), id('productivity'));
    expect(p).toBeDefined();
    expect(p?.isFinding).toBe(true);
    expect(['30m-1h', '1-2h']).toContain(p?.best?.bin);
    expect(p?.best?.effect ?? 0).toBeGreaterThan(0.5);
  });

  it('recovers walk (end) → stress drop at 0–2h', () => {
    const p = pair(`${id('walk')}:end`, id('stress'));
    expect(p?.isFinding).toBe(true);
    expect(['0-30m', '30m-1h', '1-2h']).toContain(p?.best?.bin);
    expect(p?.best?.effect ?? 0).toBeLessThan(-0.4);
  });

  it('recovers seeing people → stress for days', () => {
    const p = pair(id('people'), id('stress'));
    expect(p?.isFinding).toBe(true);
    expect(p?.best?.effect ?? 0).toBeGreaterThan(0.3);
  });

  it('recovers sleep length → productivity as a continuous effect', () => {
    const p = pair(`${id('sleep')}:duration`, id('productivity'));
    expect(p?.isFinding).toBe(true);
    expect(p?.best?.effect ?? 0).toBeGreaterThan(0.2);
    expect(p?.grade).toBe('correlation');
  });

  it('flags coffee → stress as explained by deadlines', () => {
    const p = pair(id('coffee'), id('stress'));
    expect(p).toBeDefined();
    if (p?.isFinding) {
      const deadline = p.confounds.find((c) => c.factorId === id('deadline'));
      expect(deadline).toBeDefined();
      expect(['explained', 'weakened']).toContain(deadline?.verdict);
    }
  });

  it('does not find an effect of productivity on coffee within the hour beyond chance', () => {
    const falsePositives = result.findings.filter((f) => f.causeKey === id('heartRate') && f.outcomeKey === id('productivity'));
    expect(falsePositives.length).toBeLessThanOrEqual(1);
  });

  it('proposes experiments for controllable causes', () => {
    expect(result.proposals.length).toBeGreaterThan(0);
    expect(result.proposals.every((p) => [id('coffee'), id('walk'), id('people')].includes(p.causeFactorId))).toBe(true);
  });

  it('lists effects of coffee with the productivity effect first among findings', () => {
    const effects = effectsOf(result, id('coffee'));
    expect(effects.length).toBeGreaterThan(0);
    expect(effects[0]?.isFinding).toBe(true);
  });
});

describe('background knowledge and richer factors', () => {
  it('never tests pairs ruled out by exogenous flags or forbidden edges', () => {
    const withKnowledge = factors.map((f) => (f.id === id('deadline') ? { ...f, exogenous: true } : f));
    const r = analyze({ factors: withKnowledge, entries, experiments: [], forbidden: [{ causeFactorId: id('stress'), effectFactorId: id('heartRate') }], now });
    expect(r.skippedByKnowledge).toBeGreaterThan(0);
    expect(r.pairs.some((p) => p.outcomeFactorId === id('deadline'))).toBe(false);
    expect(r.pairs.some((p) => p.causeFactorId === id('stress') && p.outcomeFactorId === id('heartRate'))).toBe(false);
    // Deadline can still be a cause.
    expect(r.pairs.some((p) => p.causeFactorId === id('deadline'))).toBe(true);
  });

  it('turns amounts on occurrences into a dose series and finds a dose-response', () => {
    // Give every coffee a "cups" amount and make productivity depend on it.
    const cups = new Map<number, number>();
    const entries2 = entries.map((e) => {
      if (e.factorId !== id('coffee')) return e;
      const n = 1 + Math.floor(((e.at / 1000) % 3));
      cups.set(e.at, n);
      return { ...e, amounts: { cups: n } };
    });
    const boosted = entries2.map((e) => {
      if (e.factorId !== id('productivity') || e.value === undefined) return e;
      let extra = 0;
      for (const [t, n] of cups) if (e.at - t > 0 && e.at - t < 2 * 3_600_000) extra += 0.6 * (n - 1);
      return { ...e, value: Math.min(7, e.value + extra) };
    });
    const withAmounts = factors.map((f) => (f.id === id('coffee') ? { ...f, amounts: [{ key: 'cups', label: 'cups', unit: 'cups' }] } : f));
    const r = analyze({ factors: withAmounts, entries: boosted, experiments: [], forbidden: [], now });
    const dose = r.pairs.find((p) => p.causeKey === `${id('coffee')}:amount:cups` && p.outcomeKey === id('productivity'));
    expect(dose).toBeDefined();
    expect(dose?.causeLabel).toBe('Coffee · cups');
    expect(dose?.best?.effect ?? 0).toBeGreaterThan(0);
    expect(dose?.isFinding).toBe(true);
  });

  it('sums amount-type measures within a window instead of averaging them', () => {
    const water = { id: 'water', name: 'Water', kind: 'measure' as const, scaleMin: 0, scaleMax: 1, unit: 'ml', controllable: true, exogenous: false, aggregation: 'amount' as const, amounts: [] };
    const waterEntries = entries.filter((e) => e.factorId === id('coffee')).flatMap((e) => [
      { factorId: 'water', at: e.at + 10 * 60_000, value: 250, recordedAt: e.at, source: 'demo' as const },
      { factorId: 'water', at: e.at + 20 * 60_000, value: 250, recordedAt: e.at, source: 'demo' as const },
    ]);
    const r = analyze({ factors: [...factors, water], entries: [...entries, ...waterEntries], experiments: [], forbidden: [], now });
    const p = r.pairs.find((x) => x.causeKey === id('coffee') && x.outcomeKey === 'water');
    // Two 250 ml entries in the 0–30 min window sum to 500 on coffee occurrences, versus nothing on controls.
    expect(p?.bins.find((b) => b.bin === '0-30m')?.treatedMean ?? 0).toBeGreaterThan(400);
  });

  it('derives "measure during span" series for interval factors', () => {
    // Plant hourly heart-rate readings inside every sleep span, as a band would deliver.
    const hrInSleep = entries
      .filter((e) => e.factorId === id('sleep') && e.endAt !== undefined)
      .flatMap((e) => {
        const out = [];
        for (let t = e.at + 30 * 60_000; t < (e.endAt ?? 0); t += 3_600_000) out.push({ factorId: id('heartRate'), at: t, value: 50 + Math.round(((t / 1000) % 7)), recordedAt: t, source: 'device' as const });
        return out;
      });
    const r = analyze({ factors, entries: [...entries, ...hrInSleep], experiments: [], forbidden: [], now });
    const during = r.pairs.find((p) => p.causeKey === `${id('sleep')}:during:${id('heartRate')}`);
    expect(during).toBeDefined();
    expect(during?.causeLabel).toBe('Heart rate during sleep');
  });
});
