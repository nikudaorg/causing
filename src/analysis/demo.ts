import { DAY, HOUR, type FactorInput } from '@shared/domain';
import { createRng } from './stats';

/**
 * Synthetic demo data with planted, known effects. Used to verify the engine
 * and to let a new user see what findings look like. Clearly labelled as demo.
 *
 * Planted truths (all times local):
 *  - Coffee raises Productivity by ~1.2 points for 30m–2h.
 *  - Walk (end) lowers Stress by ~1.0 point for 0–2h.
 *  - Seeing people raises Stress by ~0.7 for the following two days.
 *  - Longer sleep raises next-day Productivity (~0.35 per hour).
 *  - Heart rate tracks Stress contemporaneously.
 *  - Deadline days raise both Coffee frequency and Stress: a confounder
 *    that makes Coffee look like it raises Stress.
 */
export const demoFactors: readonly FactorInput[] = [
  { name: 'Coffee', kind: 'event', scaleMin: 0, scaleMax: 1, lowLabel: '', highLabel: '', unit: '', controllable: true, askAtCheckin: false, exogenous: false, subjective: false, aggregation: 'level', amounts: [], presets: [] },
  { name: 'Walk', kind: 'interval', scaleMin: 0, scaleMax: 1, lowLabel: '', highLabel: '', unit: '', controllable: true, askAtCheckin: false, exogenous: false, subjective: false, aggregation: 'level', amounts: [], presets: [] },
  { name: 'Sleep', kind: 'interval', scaleMin: 0, scaleMax: 1, lowLabel: '', highLabel: '', unit: '', controllable: false, askAtCheckin: false, exogenous: false, subjective: false, aggregation: 'level', amounts: [], presets: [] },
  { name: 'Saw people', kind: 'event', scaleMin: 0, scaleMax: 1, lowLabel: '', highLabel: '', unit: '', controllable: true, askAtCheckin: false, exogenous: false, subjective: false, aggregation: 'level', amounts: [], presets: [] },
  { name: 'Deadline', kind: 'event', scaleMin: 0, scaleMax: 1, lowLabel: '', highLabel: '', unit: '', controllable: false, askAtCheckin: false, exogenous: false, subjective: false, aggregation: 'level', amounts: [], presets: [] },
  { name: 'Productivity', kind: 'rating', scaleMin: 1, scaleMax: 7, lowLabel: 'stuck', highLabel: 'flowing', unit: '', controllable: false, askAtCheckin: true, exogenous: false, subjective: true, aggregation: 'level', amounts: [], presets: [] },
  { name: 'Stress', kind: 'rating', scaleMin: 1, scaleMax: 7, lowLabel: 'calm', highLabel: 'wired', unit: '', controllable: false, askAtCheckin: true, exogenous: false, subjective: true, aggregation: 'level', amounts: [], presets: [] },
  { name: 'Heart rate', kind: 'measure', scaleMin: 0, scaleMax: 1, lowLabel: '', highLabel: '', unit: 'bpm', controllable: false, askAtCheckin: false, exogenous: false, subjective: false, aggregation: 'level', amounts: [], presets: [] },
];

export const demoFactorIndex = {
  coffee: 0,
  walk: 1,
  sleep: 2,
  people: 3,
  deadline: 4,
  productivity: 5,
  stress: 6,
  heartRate: 7,
} as const;

export type DemoEntry = {
  readonly factorIndex: number;
  readonly at: number;
  readonly endAt?: number;
  readonly value?: number;
  readonly recordedAt: number;
  readonly source: 'demo';
};

const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

export const generateDemoEntries = (opts: { days: number; endDayStart: number; seed?: number }): DemoEntry[] => {
  const rng = createRng(opts.seed ?? 7);
  const gauss = (): number => {
    const u = Math.max(rng(), 1e-9);
    const v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const entries: DemoEntry[] = [];
  const coffees: number[] = [];
  const walkEnds: number[] = [];
  const people: number[] = [];
  const deadlines: number[] = [];
  const sleepLengthByDay = new Map<number, number>();

  const push = (e: Omit<DemoEntry, 'recordedAt' | 'source'> & { recordedAt?: number }) =>
    entries.push({ ...e, recordedAt: e.recordedAt ?? e.at + rng() * 20 * 60_000, source: 'demo' });

  const firstDay = opts.endDayStart - (opts.days - 1) * DAY;
  for (let d = 0; d < opts.days; d += 1) {
    const day = firstDay + d * DAY;
    const deadline = rng() < 0.15;
    if (deadline) {
      const t = day + 9 * HOUR + rng() * HOUR;
      deadlines.push(t);
      push({ factorIndex: demoFactorIndex.deadline, at: t });
    }
    // Sleep: ended this morning, 5.5–9h.
    const wake = day + 7 * HOUR + gauss() * 0.6 * HOUR;
    const length = clamp(7.2 + gauss() * 1.1, 4.5, 10);
    push({ factorIndex: demoFactorIndex.sleep, at: wake - length * HOUR, endAt: wake, recordedAt: wake + 5 * 60_000 });
    sleepLengthByDay.set(d, length);

    // Coffee: morning most days; deadline days add an afternoon one and more chance.
    const coffeeCount = deadline ? 2 + (rng() < 0.6 ? 1 : 0) : rng() < 0.75 ? 1 + (rng() < 0.3 ? 1 : 0) : 0;
    for (let c = 0; c < coffeeCount; c += 1) {
      const t = c === 0 ? wake + (0.5 + rng() * 1.5) * HOUR : day + (11 + rng() * 6) * HOUR;
      coffees.push(t);
      push({ factorIndex: demoFactorIndex.coffee, at: t });
    }
    // Walk: about every other day, afternoon, 25–60 min.
    if (rng() < 0.5) {
      const start = day + (13 + rng() * 6) * HOUR;
      const end = start + (25 + rng() * 35) * 60_000;
      walkEnds.push(end);
      push({ factorIndex: demoFactorIndex.walk, at: start, endAt: end, recordedAt: end + 60_000 });
    }
    // Saw people: ~30% of days, evening.
    if (rng() < 0.3) {
      const t = day + (17 + rng() * 4) * HOUR;
      people.push(t);
      push({ factorIndex: demoFactorIndex.people, at: t });
    }
  }
  coffees.sort((a, b) => a - b);
  walkEnds.sort((a, b) => a - b);
  people.sort((a, b) => a - b);
  deadlines.sort((a, b) => a - b);

  const within = (times: readonly number[], t: number, fromH: number, toH: number): boolean =>
    times.some((x) => t - x >= fromH * HOUR && t - x < toH * HOUR);

  // Ratings: ~4 per day at random waking times (experience-sampling style).
  for (let d = 0; d < opts.days; d += 1) {
    const day = firstDay + d * DAY;
    const sleepLen = sleepLengthByDay.get(d) ?? 7;
    const n = 3 + (rng() < 0.6 ? 1 : 0);
    for (let k = 0; k < n; k += 1) {
      const t = day + (8 + rng() * 14) * HOUR;
      const hour = (t - day) / HOUR;
      const circadianProd = hour < 12 ? 0.5 : hour < 16 ? 0 : -0.4;
      let productivity = 4 + circadianProd + 0.35 * (sleepLen - 7.2);
      if (within(coffees, t, 0.5, 2)) productivity += 1.2;
      productivity += gauss() * 0.9;
      let stress = 3.5;
      if (within(walkEnds, t, 0, 2)) stress -= 1.0;
      if (within(people, t, 0, 48)) stress += 0.7;
      if (within(deadlines, t, 0, 14)) stress += 1.4;
      stress += gauss() * 0.9;
      const prodValue = clamp(Math.round(productivity), 1, 7);
      const stressValue = clamp(Math.round(stress), 1, 7);
      push({ factorIndex: demoFactorIndex.productivity, at: t, value: prodValue });
      push({ factorIndex: demoFactorIndex.stress, at: t + 60_000, value: stressValue });
      if (rng() < 0.6) {
        push({ factorIndex: demoFactorIndex.heartRate, at: t + 120_000, value: Math.round(62 + 4 * (stress - 3.5) + gauss() * 5) });
      }
    }
  }
  return entries.sort((a, b) => a.at - b.at);
};
