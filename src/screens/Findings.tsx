import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { lagBins } from '@shared/domain';
import type { PairResult } from '@/analysis';
import { useData } from '@/app/data';
import { LagLegend, LagProfile } from '@/charts/LagProfile';
import { EmptyState, GradeTag, Kicker, Select, cx } from '@/ui';

const fmtEffect = (p: PairResult): string => {
  const b = p.best;
  if (b === undefined) return '';
  const v = b.effect;
  const num = Math.abs(v) >= 10 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(1) : v.toFixed(2);
  return `${v > 0 ? '+' : ''}${num}${p.outcomeUnit ? ` ${p.outcomeUnit}` : ''}`;
};

export const FindingsScreen = () => {
  const { analysis, entriesReady, entries, factors } = useData();
  const [filter, setFilter] = useState<string>('all');
  const result = analysis.kind === 'ready' ? analysis.result : analysis.kind === 'running' ? analysis.previous : undefined;
  const findings = useMemo(() => (result?.findings ?? []).filter((p) => filter === 'all' || p.causeFactorId === filter || p.outcomeFactorId === filter), [result, filter]);
  const suggestive = useMemo(() => (result?.pairs ?? []).filter((p) => !p.isFinding && p.best !== undefined && p.best.q <= 0.3 && (filter === 'all' || p.causeFactorId === filter || p.outcomeFactorId === filter)).sort((a, b) => (a.best?.q ?? 1) - (b.best?.q ?? 1)), [result, filter]);

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Kicker>Findings</Kicker>
          <h1 className="mt-1 text-[22px]">What moves what, and when</h1>
        </div>
        <div className="flex items-center gap-2">
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by factor" className="w-auto min-w-[160px]">
            <option value="all">All factors</option>
            {(factors ?? []).map((f) => (
              <option key={f._id} value={f._id}>
                {f.name}
              </option>
            ))}
          </Select>
        </div>
      </header>

      <p className={cx('mt-2 text-[12px] text-ink-3 tabular transition-opacity duration-(--dur)', analysis.kind === 'running' ? 'opacity-60' : '')}>
        {result === undefined
          ? entriesReady
            ? 'Analysing…'
            : `Loading ${entries.length.toLocaleString()} entries…`
          : `${result.totalTests.toLocaleString()} lagged tests across ${result.causeCount} causes and ${result.outcomeCount} outcomes · false-discovery rate held at 10%${result.skippedByKnowledge > 0 ? ` · ${result.skippedByKnowledge} pairs excluded by your assumptions` : ''}${analysis.kind === 'ready' ? ` · ${analysis.ms} ms` : ' · updating'}`}
      </p>

      {result !== undefined && result.totalTests === 0 ? (
        <div className="mt-8">
          <EmptyState title="Nothing to test yet" body="Findings need at least one rating or measure with about eight values, plus something that happens (a moment or a span). Keep logging; this page fills in on its own." action={<Link to="/" className="text-express-ink underline underline-offset-2">Back to the log</Link>} />
        </div>
      ) : null}

      {result !== undefined && result.totalTests > 0 && findings.length === 0 ? (
        <div className="mt-8">
          <EmptyState title="No finding clears the bar yet" body="Tests ran, but nothing survives the false-discovery control at 10%. That is the honest answer for now. Suggestive results, if any, are listed below." />
        </div>
      ) : null}

      {findings.length > 0 ? (
        <div className={cx('mt-6 transition-opacity duration-(--dur)', analysis.kind === 'running' ? 'opacity-70' : '')}>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <Kicker>
              {findings.length} finding{findings.length === 1 ? '' : 's'} · strongest evidence first
            </Kicker>
            <LagLegend />
          </div>
          <div className="ruled divide-y divide-rule-hour">
            {findings.map((p) => (
              <FindingCard key={`${p.causeKey}→${p.outcomeKey}`} pair={p} />
            ))}
          </div>
        </div>
      ) : null}

      {suggestive.length > 0 ? (
        <section className="mt-10">
          <Kicker className="mb-2">Suggestive · q ≤ 0.3, not yet a finding</Kicker>
          <ul className="ruled divide-y divide-rule">
            {suggestive.slice(0, 12).map((p) => (
              <li key={`${p.causeKey}→${p.outcomeKey}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-[13px]">
                <span>
                  <span className="font-medium">{p.causeLabel}</span> <span className="text-ink-3">→</span> {p.outcomeLabel}
                </span>
                <span className="text-ink-2 tabular">
                  {fmtEffect(p)} at {lagBins.find((b) => b.key === p.best?.bin)?.label} · n {p.best?.nTreated} · q {p.best?.q.toFixed(2)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <details className="mt-10 text-[13px] text-ink-2">
        <summary className="cursor-pointer kicker">How these are computed</summary>
        <div className="mt-3 flex max-w-[68ch] flex-col gap-2 leading-relaxed">
          <p>For each thing that happens (a moment, or the start or end of a span) and each thing you rate or measure, the app looks at nine windows after the cause: 0–30 minutes out to 2–3 days. For every occurrence it takes the outcome's mean in that window, then compares it with matched control moments: the same time of day on other days, with no occurrence of the cause nearby. Both get the outcome's level in the four hours before as a baseline, so slow drifts and time-of-day rhythms are adjusted away.</p>
          <p>Continuous causes (ratings, measures, span lengths) are handled the same way with a slope instead of a difference; the effect shown is per one standard deviation of the cause. These can only ever be graded as correlation.</p>
          <p>All tests are corrected together with Benjamini–Hochberg; a finding needs q ≤ 0.10. For each finding the app then looks for other factors that tend to co-occur with the cause within two hours, re-estimates without those moments, and grades the result: adjusted (holds), confounded (vanishes), or randomized when a Lab experiment on the same pair agrees.</p>
          <p>Self-report caveats apply. Ratings prompted by check-ins are less selective than ratings you chose to make; backdated entries carry recall noise. The evidence grades are about design, not about the truth of your ratings.</p>
        </div>
      </details>
    </div>
  );
};

const FindingCard = ({ pair }: { pair: PairResult }) => {
  const best = pair.best;
  if (best === undefined) return null;
  const bin = lagBins.find((b) => b.key === best.bin);
  const direction = best.effect > 0 ? 'higher' : 'lower';
  return (
    <article className="p-4 md:grid md:grid-cols-[1fr_360px] md:gap-6">
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <GradeTag grade={pair.grade} />
          <span className="text-[11px] text-ink-3 tabular">
            n {best.nTreated}
            {best.nControl > 0 ? ` vs ${best.nControl}` : ''} · q {best.q < 0.001 ? '<0.001' : best.q.toFixed(3)}
          </span>
        </div>
        <h3 className="mt-2 text-[17px] leading-snug">
          <Link to={`/ask/${pair.causeFactorId}`} className="underline-offset-2 hover:underline">
            {pair.causeLabel}
          </Link>{' '}
          <span className="text-ink-3">→</span> {pair.outcomeLabel}
        </h3>
        <p className="mt-1 text-ink-2">
          {pair.outcomeLabel} is <span className="font-semibold text-ink tabular">{fmtEffect(pair)}</span> {direction} {bin?.label} after {pair.causeLabel.toLowerCase()}
          {pair.causeKind === 'continuous' ? ' (per one standard deviation)' : ''}. Effect size d = {best.d.toFixed(2)}.
        </p>
        {pair.experiment?.intentionToTreat !== undefined ? (
          <p className="mt-2 text-[13px] text-ink-2">
            Lab: randomized days give <span className="font-medium text-ink tabular">{pair.experiment.intentionToTreat.effect > 0 ? '+' : ''}{pair.experiment.intentionToTreat.effect.toFixed(2)}</span> per day (CI {pair.experiment.intentionToTreat.ciLow.toFixed(2)} to {pair.experiment.intentionToTreat.ciHigh.toFixed(2)}, p {pair.experiment.intentionToTreat.p.toFixed(3)}).
          </p>
        ) : null}
        {pair.confounds.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1 text-[12px]">
            {pair.confounds.map((c) => (
              <li key={c.factorId} className="flex flex-wrap items-baseline gap-x-2 text-ink-2">
                <span className={cx('kicker text-[10px]', c.verdict === 'explained' ? 'text-express-ink' : c.verdict === 'weakened' ? 'text-ink' : 'text-ink-3')}>{c.verdict === 'explained' ? 'explained by' : c.verdict === 'weakened' ? 'weakened without' : c.verdict === 'holds' ? 'holds without' : 'untestable without'}</span>
                <span className="text-ink">{c.label}</span>
                <span className="text-ink-3 tabular">
                  ({Math.round(c.coOccurrence * 100)}% co-occur{c.effectWithout !== undefined ? `; without: ${c.effectWithout > 0 ? '+' : ''}${c.effectWithout.toFixed(2)}, n ${c.nWithout}` : ''})
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="mt-4 md:mt-0">
        <LagProfile bins={pair.bins} best={best} unit={pair.outcomeUnit} title={`${pair.causeLabel} → ${pair.outcomeLabel}`} showLegend={false} />
      </div>
    </article>
  );
};
