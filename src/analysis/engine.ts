import { DAY, HOUR, lagBins, type Aggregation, type LagBin } from '@shared/domain';
import { dayKeyOf, dayStartOf, hourOfDay } from '@/time';
import { benjaminiHochberg, createRng, mean, ols, sd, tCritical, tTestPValue, welch } from './stats';
import type {
  AnalysisEntry,
  AnalysisExperiment,
  AnalysisFactor,
  AnalysisInput,
  Forbidden,
  AnalysisResult,
  BinEstimate,
  Cause,
  ConfoundCheck,
  EffectSummary,
  EvidenceGrade,
  ExperimentOutcomeResult,
  ExperimentResult,
  Occurrences,
  PairResult,
  Proposal,
  Series,
} from './types';

// ---------------------------------------------------------------------------
// Tunables. These are the analysis's honest assumptions; the UI explains them.

const COALESCE_MS = 30 * 60_000; // repeated occurrences within 30 min count once
const PRE_WINDOW_MS = 4 * HOUR; // baseline window before an occurrence
const CONTROLS_PER_OCCURRENCE = 2;
const CONTROL_JITTER_MS = 60 * 60_000;
const CONTROL_DRAWS = 12;
const MIN_TREATED = 5;
const MIN_CONTROL = 5;
const MIN_CONTINUOUS = 8;
const FINDING_Q = 0.1;
const SUGGESTIVE_Q = 0.3;
const CONFOUND_WINDOW_MS = 2 * HOUR;

// ---------------------------------------------------------------------------
// Sorted-array helpers.

const lowerBound = (xs: readonly number[], x: number): number => {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((xs[mid] ?? 0) < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

const countInRange = (xs: readonly number[], from: number, to: number): number =>
  Math.max(0, lowerBound(xs, to) - lowerBound(xs, from));

const hasInRange = (xs: readonly number[], from: number, to: number): boolean => countInRange(xs, from, to) > 0;

type Indexed = {
  readonly times: readonly number[];
  readonly prefix: readonly number[]; // prefix sums of values
  readonly aggregation: Aggregation;
};

const indexSeries = (s: Series): Indexed => {
  const prefix: number[] = [0];
  for (let i = 0; i < s.values.length; i += 1) prefix.push((prefix[i] ?? 0) + (s.values[i] ?? 0));
  return { times: s.times, prefix, aggregation: s.aggregation };
};

/** Series values with time in [from, to): the mean for a level, the sum for an amount; undefined when empty. */
const windowMean = (ix: Indexed, from: number, to: number): number | undefined => {
  const a = lowerBound(ix.times, from);
  const b = lowerBound(ix.times, to);
  if (b <= a) {
    // An amount with no entries inside the tracked period is zero, not missing (no water logged = none drunk).
    const first = ix.times[0];
    const last = ix.times[ix.times.length - 1];
    if (ix.aggregation === 'amount' && first !== undefined && last !== undefined && from >= first - DAY && to <= last + DAY) return 0;
    return undefined;
  }
  const total = (ix.prefix[b] ?? 0) - (ix.prefix[a] ?? 0);
  return ix.aggregation === 'amount' ? total : total / (b - a);
};

// ---------------------------------------------------------------------------
// Building causes and outcomes from raw entries.

const sortedPairs = (points: { t: number; v: number }[]): { times: number[]; values: number[] } => {
  points.sort((x, y) => x.t - y.t);
  return { times: points.map((p) => p.t), values: points.map((p) => p.v) };
};

const makeSeries = (
  key: string,
  factor: AnalysisFactor,
  label: string,
  unit: string,
  derived: Series['derived'],
  points: { t: number; v: number }[],
  aggregation: Aggregation = 'level',
  extraFactorIds: readonly string[] = [],
): Series => {
  const { times, values } = sortedPairs(points);
  return { key, factorId: factor.id, label, unit, derived, aggregation, factorIds: [factor.id, ...extraFactorIds], times, values, sd: sd(values), mean: values.length > 0 ? mean(values) : 0 };
};

const coalesce = (times: number[]): number[] => {
  times.sort((a, b) => a - b);
  const out: number[] = [];
  for (const t of times) {
    const last = out[out.length - 1];
    if (last === undefined || t - last >= COALESCE_MS) out.push(t);
  }
  return out;
};

export type Prepared = {
  readonly causes: readonly Cause[];
  readonly outcomes: readonly Series[];
  readonly occurrencesByFactor: ReadonlyMap<string, Occurrences>; // start/at alignment, for confound checks
};

export const prepare = (factors: readonly AnalysisFactor[], entries: readonly AnalysisEntry[]): Prepared => {
  const byFactor = new Map<string, AnalysisEntry[]>();
  for (const e of entries) {
    const list = byFactor.get(e.factorId);
    if (list === undefined) byFactor.set(e.factorId, [e]);
    else list.push(e);
  }
  const causes: Cause[] = [];
  const outcomes: Series[] = [];
  const occurrencesByFactor = new Map<string, Occurrences>();

  // Named amounts on occurrences become dose series aligned at the occurrence (cups on a coffee, protein on a meal).
  const amountSeries = (f: AnalysisFactor, es: readonly AnalysisEntry[]) => {
    for (const spec of f.amounts) {
      const points = es.flatMap((e) => {
        const v = e.amounts?.[spec.key];
        return v === undefined ? [] : [{ t: e.at, v }];
      });
      const series = makeSeries(`${f.id}:amount:${spec.key}`, f, `${f.name} · ${spec.label}`, spec.unit, 'amount', points, 'level');
      if (series.times.length >= MIN_CONTINUOUS && series.sd > 0) causes.push({ kind: 'continuous', series });
    }
  };

  for (const f of factors) {
    const es = byFactor.get(f.id) ?? [];
    if (f.kind === 'event') {
      const occ: Occurrences = { key: `${f.id}`, factorId: f.id, label: f.name, alignment: 'at', times: coalesce(es.map((e) => e.at)) };
      causes.push({ kind: 'binary', occ });
      occurrencesByFactor.set(f.id, occ);
      amountSeries(f, es);
    } else if (f.kind === 'interval') {
      const start: Occurrences = { key: `${f.id}:start`, factorId: f.id, label: `${f.name} (start)`, alignment: 'start', times: coalesce(es.map((e) => e.at)) };
      const ends = es.flatMap((e) => (e.endAt === undefined ? [] : [e.endAt]));
      const end: Occurrences = { key: `${f.id}:end`, factorId: f.id, label: `${f.name} (end)`, alignment: 'end', times: coalesce(ends) };
      causes.push({ kind: 'binary', occ: start }, { kind: 'binary', occ: end });
      occurrencesByFactor.set(f.id, start);
      const durations = es.flatMap((e) => (e.endAt === undefined ? [] : [{ t: e.endAt, v: (e.endAt - e.at) / HOUR }]));
      const series = makeSeries(`${f.id}:duration`, f, `${f.name} length`, 'h', 'duration', durations);
      if (series.times.length >= MIN_CONTINUOUS) {
        causes.push({ kind: 'continuous', series });
        outcomes.push(series);
      }
      amountSeries(f, es);
    } else {
      const points = es.flatMap((e) => (e.value === undefined ? [] : [{ t: e.at, v: e.value }]));
      const series = makeSeries(f.id, f, f.name, f.unit, 'none', points, f.aggregation);
      if (series.times.length >= MIN_CONTINUOUS) {
        causes.push({ kind: 'continuous', series });
        outcomes.push(series);
      }
    }
  }

  // "X during S": a measure aggregated inside each span of an interval factor, attached to the span's end
  // (room temperature during sleep, heart rate during a walk, water during a work block).
  const measures = outcomes.filter((o) => o.derived === 'none' && factors.find((f) => f.id === o.factorId)?.kind === 'measure');
  for (const f of factors) {
    if (f.kind !== 'interval') continue;
    const spans = (byFactor.get(f.id) ?? []).filter((e) => e.endAt !== undefined && e.endAt > e.at);
    if (spans.length < MIN_CONTINUOUS) continue;
    for (const m of measures) {
      const ix = indexSeries(m);
      const points = spans.flatMap((e) => {
        const v = windowMean(ix, e.at, e.endAt as number);
        return v === undefined ? [] : [{ t: e.endAt as number, v }];
      });
      const mf = factors.find((x) => x.id === m.factorId);
      if (mf === undefined) continue;
      const series = makeSeries(`${f.id}:during:${m.key}`, mf, `${m.label} during ${f.name.toLowerCase()}`, m.unit, 'during', points, 'level', [f.id]);
      if (series.times.length >= MIN_CONTINUOUS && series.sd > 0) causes.push({ kind: 'continuous', series });
    }
  }
  return { causes, outcomes, occurrencesByFactor };
};

// ---------------------------------------------------------------------------
// Per-outcome context: hour-of-day baseline and the days that have data.

type OutcomeContext = {
  readonly series: Series;
  readonly ix: Indexed;
  readonly hourMeans: readonly number[]; // 24 entries
  readonly dayStarts: readonly number[]; // local midnight of every day with data
};

const outcomeContext = (series: Series): OutcomeContext => {
  const sums = Array<number>(24).fill(0);
  const counts = Array<number>(24).fill(0);
  const days = new Set<string>();
  for (let i = 0; i < series.times.length; i += 1) {
    const t = series.times[i] ?? 0;
    const h = Math.floor(hourOfDay(t)) % 24;
    sums[h] = (sums[h] ?? 0) + (series.values[i] ?? 0);
    counts[h] = (counts[h] ?? 0) + 1;
    days.add(dayKeyOf(t));
  }
  const hourMeans = sums.map((s, h) => ((counts[h] ?? 0) > 0 ? s / (counts[h] ?? 1) : series.mean));
  return { series, ix: indexSeries(series), hourMeans, dayStarts: [...days].map(dayStartOf).sort((a, b) => a - b) };
};

const baselineFor = (ctx: OutcomeContext, t0: number): { pre: number; imputed: boolean } => {
  const pre = windowMean(ctx.ix, t0 - PRE_WINDOW_MS, t0);
  if (pre !== undefined) return { pre, imputed: false };
  return { pre: ctx.hourMeans[Math.floor(hourOfDay(t0)) % 24] ?? ctx.series.mean, imputed: true };
};

// ---------------------------------------------------------------------------
// Estimation.

type RawEstimate = Omit<BinEstimate, 'q'>;

const hashKey = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

const estimateBinary = (occ: Occurrences, ctx: OutcomeContext, bin: LagBin, times: readonly number[]): RawEstimate | undefined => {
  const from = bin.start * HOUR;
  const to = bin.end * HOUR;
  const rng = createRng(hashKey(`${occ.key}|${ctx.series.key}|${bin.key}`));
  const rows: number[][] = [];
  const ys: number[] = [];
  const treated: number[] = [];
  const control: number[] = [];

  for (const t0 of times) {
    const post = windowMean(ctx.ix, t0 + from, t0 + to);
    if (post === undefined) continue;
    const { pre } = baselineFor(ctx, t0);
    rows.push([1, pre]);
    ys.push(post);
    treated.push(post);
    // Matched controls: same time of day on other days, no occurrence nearby.
    const tod = t0 - dayStartOf(dayKeyOf(t0));
    let found = 0;
    for (let draw = 0; draw < CONTROL_DRAWS && found < CONTROLS_PER_OCCURRENCE; draw += 1) {
      const day = ctx.dayStarts[Math.floor(rng() * ctx.dayStarts.length)];
      if (day === undefined) break;
      const tc = day + tod + (rng() * 2 - 1) * CONTROL_JITTER_MS;
      if (Math.abs(tc - t0) < DAY) continue;
      if (hasInRange(occ.times, tc - PRE_WINDOW_MS, tc + to)) continue;
      const postC = windowMean(ctx.ix, tc + from, tc + to);
      if (postC === undefined) continue;
      const { pre: preC } = baselineFor(ctx, tc);
      rows.push([0, preC]);
      ys.push(postC);
      control.push(postC);
      found += 1;
    }
  }
  if (treated.length < MIN_TREATED || control.length < MIN_CONTROL) return undefined;
  const fit = ols(rows, ys);
  if (fit === undefined) return undefined;
  const effect = fit.coef[1] ?? 0;
  const se = fit.se[1] ?? 0;
  const t = se > 0 ? effect / se : 0;
  const crit = tCritical(fit.df);
  return {
    bin: bin.key,
    effect,
    se,
    ciLow: effect - crit * se,
    ciHigh: effect + crit * se,
    p: tTestPValue(t, fit.df),
    d: ctx.series.sd > 0 ? effect / ctx.series.sd : 0,
    nTreated: treated.length,
    nControl: control.length,
    treatedMean: mean(treated),
    controlMean: mean(control),
  };
};

const estimateContinuous = (cause: Series, ctx: OutcomeContext, bin: LagBin): RawEstimate | undefined => {
  const from = bin.start * HOUR;
  const to = bin.end * HOUR;
  const rows: number[][] = [];
  const ys: number[] = [];
  for (let i = 0; i < cause.times.length; i += 1) {
    const t0 = cause.times[i] ?? 0;
    const x = cause.values[i] ?? 0;
    const post = windowMean(ctx.ix, t0 + from, t0 + to);
    if (post === undefined) continue;
    const { pre } = baselineFor(ctx, t0);
    rows.push([x, pre]);
    ys.push(post);
  }
  if (rows.length < MIN_CONTINUOUS || cause.sd === 0) return undefined;
  const fit = ols(rows, ys);
  if (fit === undefined) return undefined;
  const slope = fit.coef[1] ?? 0;
  const slopeSe = fit.se[1] ?? 0;
  const effect = slope * cause.sd;
  const se = slopeSe * cause.sd;
  const t = se > 0 ? effect / se : 0;
  const crit = tCritical(fit.df);
  return {
    bin: bin.key,
    effect,
    se,
    ciLow: effect - crit * se,
    ciHigh: effect + crit * se,
    p: tTestPValue(t, fit.df),
    d: ctx.series.sd > 0 ? effect / ctx.series.sd : 0,
    nTreated: rows.length,
    nControl: 0,
    treatedMean: mean(ys),
    controlMean: mean(ys),
  };
};

/** Every factor a cause draws on (a derived series can involve two). */
const causeFactorIds = (c: Cause): readonly string[] => (c.kind === 'binary' ? [c.occ.factorId] : c.series.factorIds);

const createConstraintCheck = (factors: readonly AnalysisFactor[], forbidden: readonly Forbidden[]) => {
  const exogenous = new Set(factors.filter((f) => f.exogenous).map((f) => f.id));
  const pairs = new Set(forbidden.map((f) => `${f.causeFactorId}→${f.effectFactorId}`));
  return {
    /** Is "cause may affect effect" ruled out by background knowledge? */
    ruledOut: (causeIds: readonly string[], effectId: string): boolean => exogenous.has(effectId) || causeIds.some((c) => pairs.has(`${c}→${effectId}`)),
  };
};

const causeKey = (c: Cause): string => (c.kind === 'binary' ? c.occ.key : c.series.key);
const causeFactorId = (c: Cause): string => (c.kind === 'binary' ? c.occ.factorId : c.series.factorId);
const causeLabel = (c: Cause): string => (c.kind === 'binary' ? c.occ.label : c.series.label);

const pickBest = (bins: readonly BinEstimate[]): BinEstimate | undefined => {
  let best: BinEstimate | undefined;
  for (const b of bins) {
    if (best === undefined || b.q < best.q || (b.q === best.q && Math.abs(b.d) > Math.abs(best.d))) best = b;
  }
  return best;
};

// ---------------------------------------------------------------------------
// Confounding: stratify on co-occurring factors.

const confoundChecks = (
  cause: Occurrences,
  ctx: OutcomeContext,
  best: BinEstimate,
  others: readonly Occurrences[],
  spanMs: number,
  ruledOut: (causeIds: readonly string[], effectId: string) => boolean,
): ConfoundCheck[] => {
  const bin = lagBins.find((b) => b.key === best.bin);
  if (bin === undefined) return [];
  const out: ConfoundCheck[] = [];
  for (const other of others) {
    if (other.factorId === cause.factorId || other.times.length === 0) continue;
    // A factor that cannot affect the outcome cannot confound it.
    if (ruledOut([other.factorId], ctx.series.factorId)) continue;
    const near = cause.times.filter((t) => hasInRange(other.times, t - CONFOUND_WINDOW_MS, t + CONFOUND_WINDOW_MS));
    const fraction = cause.times.length > 0 ? near.length / cause.times.length : 0;
    const rate = other.times.length / Math.max(spanMs, DAY);
    const baseRate = 1 - Math.exp(-rate * 2 * CONFOUND_WINDOW_MS);
    if (fraction < 0.25 || fraction < 1.5 * baseRate) continue;
    const without = cause.times.filter((t) => !hasInRange(other.times, t - CONFOUND_WINDOW_MS, t + CONFOUND_WINDOW_MS));
    const est = estimateBinary(cause, ctx, bin, without);
    let verdict: ConfoundCheck['verdict'];
    if (est === undefined) verdict = 'insufficient';
    else {
      const ratio = Math.sign(est.effect) === Math.sign(best.effect) ? Math.abs(est.effect) / Math.max(Math.abs(best.effect), 1e-9) : 0;
      verdict = ratio < 0.5 ? 'explained' : ratio < 0.75 ? 'weakened' : 'holds';
    }
    out.push({ factorId: other.factorId, label: other.label.replace(/ \((start|end)\)$/, ''), coOccurrence: fraction, verdict, effectWithout: est?.effect, nWithout: without.length });
  }
  return out.sort((a, b) => b.coOccurrence - a.coOccurrence).slice(0, 4);
};

// ---------------------------------------------------------------------------
// Experiments.

const summarize = (a: readonly number[], b: readonly number[], outcomeSd: number): EffectSummary | undefined => {
  const w = welch(a, b);
  if (w === undefined) return undefined;
  return { effect: w.diff, ciLow: w.ciLow, ciHigh: w.ciHigh, p: w.p, d: outcomeSd > 0 ? w.diff / outcomeSd : 0, nA: a.length, nB: b.length };
};

const analyzeExperiment = (
  x: AnalysisExperiment,
  factors: readonly AnalysisFactor[],
  occurrencesByFactor: ReadonlyMap<string, Occurrences>,
  outcomeCtx: ReadonlyMap<string, OutcomeContext>,
  now: number,
): ExperimentResult => {
  const occ = occurrencesByFactor.get(x.causeFactorId);
  const todayKey = dayKeyOf(now);
  const days = x.assignments.map((a) => {
    const start = dayStartOf(a.dayKey);
    const did = occ !== undefined && hasInRange(occ.times, start, start + DAY);
    const dayOver = a.dayKey < todayKey;
    const compliance: 'complied' | 'violated' | 'pending' =
      a.arm === 'do' ? (did ? 'complied' : dayOver ? 'violated' : 'pending') : did ? 'violated' : dayOver ? 'complied' : 'pending';
    return { dayKey: a.dayKey, arm: a.arm, compliance };
  });
  const decided = days.filter((d) => d.compliance !== 'pending');
  const complianceRate = decided.length > 0 ? decided.filter((d) => d.compliance === 'complied').length / decided.length : 0;
  const outcomes: ExperimentOutcomeResult[] = [];
  for (const outcomeId of x.outcomeFactorIds) {
    const ctx = outcomeCtx.get(outcomeId);
    const label = factors.find((f) => f.id === outcomeId)?.name ?? outcomeId;
    const doVals: number[] = [];
    const dontVals: number[] = [];
    const doPP: number[] = [];
    const dontPP: number[] = [];
    if (ctx !== undefined) {
      for (const d of days) {
        const start = dayStartOf(d.dayKey);
        const v = windowMean(ctx.ix, start, start + DAY);
        if (v === undefined) continue;
        (d.arm === 'do' ? doVals : dontVals).push(v);
        if (d.compliance === 'complied') (d.arm === 'do' ? doPP : dontPP).push(v);
      }
    }
    const outcomeSd = ctx?.series.sd ?? 0;
    outcomes.push({
      experimentId: x.id,
      outcomeFactorId: outcomeId,
      outcomeLabel: label,
      intentionToTreat: summarize(doVals, dontVals, outcomeSd),
      perProtocol: summarize(doPP, dontPP, outcomeSd),
      doArm: { n: doVals.length, mean: doVals.length > 0 ? mean(doVals) : 0 },
      dontArm: { n: dontVals.length, mean: dontVals.length > 0 ? mean(dontVals) : 0 },
    });
  }
  return { experimentId: x.id, days, complianceRate, daysElapsed: days.filter((d) => d.dayKey < todayKey).length, outcomes };
};

// ---------------------------------------------------------------------------
// Main entry point.

export const analyze = (input: AnalysisInput): AnalysisResult => {
  const { causes, outcomes, occurrencesByFactor } = prepare(input.factors, input.entries);
  const ctxByKey = new Map<string, OutcomeContext>();
  for (const o of outcomes) ctxByKey.set(o.key, outcomeContext(o));
  const ctxByFactor = new Map<string, OutcomeContext>();
  for (const o of outcomes) if (o.derived === 'none') ctxByFactor.set(o.factorId, ctxByKey.get(o.key) as OutcomeContext);

  const allTimes = input.entries.map((e) => e.at);
  const spanMs = allTimes.length > 0 ? Math.max(...allTimes) - Math.min(...allTimes) : 0;
  const { ruledOut } = createConstraintCheck(input.factors, input.forbidden);
  let skippedByKnowledge = 0;

  // 1. Estimate every (cause, outcome, bin).
  type Slot = { cause: Cause; outcome: Series; raw: RawEstimate };
  const slots: Slot[] = [];
  for (const cause of causes) {
    for (const outcome of outcomes) {
      if (causeFactorIds(cause).includes(outcome.factorId)) continue;
      if (ruledOut(causeFactorIds(cause), outcome.factorId)) {
        skippedByKnowledge += 1;
        continue;
      }
      const ctx = ctxByKey.get(outcome.key);
      if (ctx === undefined) continue;
      for (const bin of lagBins) {
        const raw = cause.kind === 'binary' ? estimateBinary(cause.occ, ctx, bin, cause.occ.times) : estimateContinuous(cause.series, ctx, bin);
        if (raw !== undefined) slots.push({ cause, outcome, raw });
      }
    }
  }

  // 2. Control the false discovery rate across every test at once.
  const qs = benjaminiHochberg(slots.map((s) => s.raw.p));

  // 3. Group into pairs.
  const grouped = new Map<string, { cause: Cause; outcome: Series; bins: BinEstimate[] }>();
  slots.forEach((s, i) => {
    const key = `${causeKey(s.cause)}→${s.outcome.key}`;
    const est: BinEstimate = { ...s.raw, q: qs[i] ?? 1 };
    const g = grouped.get(key);
    if (g === undefined) grouped.set(key, { cause: s.cause, outcome: s.outcome, bins: [est] });
    else g.bins.push(est);
  });

  // 4. Experiments.
  const experimentResults = input.experiments.map((x) => analyzeExperiment(x, input.factors, occurrencesByFactor, ctxByFactor, input.now));
  const experimentByPair = new Map<string, ExperimentOutcomeResult>();
  for (const r of experimentResults) {
    const x = input.experiments.find((e) => e.id === r.experimentId);
    if (x === undefined) continue;
    for (const o of r.outcomes) {
      const key = `${x.causeFactorId}→${o.outcomeFactorId}`;
      const existing = experimentByPair.get(key);
      const better = existing === undefined || (o.intentionToTreat?.nA ?? 0) + (o.intentionToTreat?.nB ?? 0) > (existing.intentionToTreat?.nA ?? 0) + (existing.intentionToTreat?.nB ?? 0);
      if (better) experimentByPair.set(key, o);
    }
  }

  // 5. Pair summaries with confound checks and evidence grades.
  const allOccurrences = [...occurrencesByFactor.values()];
  const pairs: PairResult[] = [];
  for (const g of grouped.values()) {
    const bins = [...g.bins].sort((a, b) => lagBins.findIndex((x) => x.key === a.bin) - lagBins.findIndex((x) => x.key === b.bin));
    const best = pickBest(bins);
    const isFinding = best !== undefined && best.q <= FINDING_Q;
    const ctx = ctxByKey.get(g.outcome.key);
    const confounds = isFinding && g.cause.kind === 'binary' && ctx !== undefined && best !== undefined ? confoundChecks(g.cause.occ, ctx, best, allOccurrences, spanMs, ruledOut) : [];
    const experiment = experimentByPair.get(`${causeFactorId(g.cause)}→${g.outcome.factorId}`);
    const randomized = experiment?.intentionToTreat !== undefined && experiment.intentionToTreat.p < 0.05;
    let grade: EvidenceGrade;
    if (randomized) grade = 'randomized';
    else if (confounds.some((c) => c.verdict === 'explained')) grade = 'confounded';
    else if (g.cause.kind === 'binary') grade = 'adjusted';
    else grade = 'correlation';
    pairs.push({
      causeKey: causeKey(g.cause),
      causeFactorId: causeFactorId(g.cause),
      causeLabel: causeLabel(g.cause),
      causeKind: g.cause.kind,
      outcomeKey: g.outcome.key,
      outcomeFactorId: g.outcome.factorId,
      outcomeLabel: g.outcome.label,
      outcomeUnit: g.outcome.unit,
      outcomeSd: g.outcome.sd,
      bins,
      best,
      isFinding,
      grade,
      confounds,
      experiment,
    });
  }

  const gradeRank: Record<EvidenceGrade, number> = { randomized: 0, adjusted: 1, correlation: 2, confounded: 3 };
  const findings = pairs
    .filter((p) => p.isFinding)
    .sort((a, b) => gradeRank[a.grade] - gradeRank[b.grade] || Math.abs(b.best?.d ?? 0) - Math.abs(a.best?.d ?? 0));

  // 6. Experiment proposals: where would one randomized trial buy the most certainty?
  const tested = new Set(input.experiments.filter((x) => x.status !== 'abandoned').flatMap((x) => x.outcomeFactorIds.map((o) => `${x.causeFactorId}→${o}`)));
  const proposals: Proposal[] = [];
  const seen = new Set<string>();
  for (const p of pairs) {
    const factor = input.factors.find((f) => f.id === p.causeFactorId);
    if (factor === undefined || !factor.controllable || p.causeKind !== 'binary' || p.best === undefined) continue;
    const outcomeFactor = input.factors.find((f) => f.id === p.outcomeFactorId);
    if (outcomeFactor === undefined || outcomeFactor.kind === 'interval') continue;
    const pairId = `${p.causeFactorId}→${p.outcomeFactorId}`;
    if (tested.has(pairId) || seen.has(pairId)) continue;
    const d = Math.abs(p.best.d);
    if (p.best.q > SUGGESTIVE_Q || d < 0.2) continue;
    let score = d;
    let reason: string;
    if (p.grade === 'confounded') {
      const c = p.confounds.find((x) => x.verdict === 'explained');
      score *= 2.5;
      reason = `The observed effect on ${p.outcomeLabel} may be explained by ${c?.label ?? 'another factor'} happening at the same time. Randomizing separates them.`;
    } else if (p.best.q > FINDING_Q) {
      score *= 1.6;
      reason = `Suggestive but uncertain (q = ${p.best.q.toFixed(2)}). A randomized run would settle whether the effect on ${p.outcomeLabel} is real.`;
    } else if (p.confounds.some((x) => x.verdict === 'weakened')) {
      score *= 1.8;
      reason = `The effect on ${p.outcomeLabel} weakens when co-occurring factors are removed. Randomization would give a clean estimate.`;
    } else {
      reason = `Observational evidence is decent; a randomized run would upgrade it to a causal estimate for ${p.outcomeLabel}.`;
    }
    seen.add(pairId);
    proposals.push({ causeFactorId: p.causeFactorId, causeLabel: factor.name, outcomeFactorId: p.outcomeFactorId, outcomeLabel: outcomeFactor.name, reason, lengthDays: d < 0.4 ? 21 : 14, score });
  }
  proposals.sort((a, b) => b.score - a.score);

  return { pairs, findings, experiments: experimentResults, proposals: proposals.slice(0, 5), totalTests: slots.length, outcomeCount: outcomes.length, causeCount: causes.length, skippedByKnowledge };
};

/** Every estimated relationship where the given factor is the cause, best evidence first. */
export const effectsOf = (result: AnalysisResult, causeFactorId: string): readonly PairResult[] => {
  const gradeRank: Record<EvidenceGrade, number> = { randomized: 0, adjusted: 1, correlation: 2, confounded: 3 };
  return result.pairs
    .filter((p) => p.causeFactorId === causeFactorId && p.best !== undefined)
    .sort((a, b) => Number(b.isFinding) - Number(a.isFinding) || gradeRank[a.grade] - gradeRank[b.grade] || (a.best?.q ?? 1) - (b.best?.q ?? 1));
};
