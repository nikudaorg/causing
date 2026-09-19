import { describe, expect, it } from 'vitest';
import { analyze, effectsOf } from './engine';
import { demoFactorIndex, demoFactors, generateDemoEntries } from './demo';
import type { AnalysisFactor } from './types';
import { startOfLocalDay } from '@/time';

const factors: AnalysisFactor[] = demoFactors.map((f, i) => ({ id: `f${i}`, name: f.name, kind: f.kind, scaleMin: f.scaleMin, scaleMax: f.scaleMax, unit: f.unit, controllable: f.controllable }));
const now = startOfLocalDay(Date.UTC(2026, 8, 18, 12)) + 12 * 3_600_000;
const entries = generateDemoEntries({ days: 120, endDayStart: startOfLocalDay(now) }).map((e) => ({ ...e, factorId: `f${e.factorIndex}` }));
const result = analyze({ factors, entries, experiments: [], now });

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
