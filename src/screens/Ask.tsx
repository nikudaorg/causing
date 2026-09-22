import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { lagBins } from '@shared/domain';
import { effectsOf, type PairResult } from '@/analysis';
import { useData } from '@/app/data';
import { LagProfile } from '@/charts/LagProfile';
import { formatTime } from '@/time';
import { EmptyState, GradeTag, Kicker, cx, kindGlyph } from '@/ui';

const gradeSentence = (p: PairResult): string => {
  switch (p.grade) {
    case 'randomized':
      return 'Randomized days confirm this. Acting on it should hold.';
    case 'correlation':
      return 'A correlation between two things you measure. It may not survive you acting on it.';
    case 'confounded':
      return `Explained by ${p.confounds.filter((c) => c.verdict === 'explained').map((c) => c.label).join(' and ') || 'something that happens alongside'}. Do not expect this from the cause alone.`;
    case 'adjusted': {
      const untestable = p.confounds.filter((c) => c.verdict === 'insufficient').map((c) => c.label);
      const weakened = p.confounds.filter((c) => c.verdict === 'weakened').map((c) => c.label);
      const held = p.confounds.filter((c) => c.verdict === 'holds').map((c) => c.label);
      const base = 'Observational, adjusted for time of day and baseline.';
      if (weakened.length > 0) return `${base} Weaker without ${weakened.join(', ')} nearby, so part of it may belong to them.`;
      if (untestable.length > 0) return `${base} ${untestable.join(', ')} usually happen${untestable.length === 1 ? 's' : ''} alongside and could not be separated yet; a randomized run would.`;
      if (held.length > 0) return `${base} Holds without ${held.join(', ')} nearby. Likely to hold when you act on it, not guaranteed.`;
      return `${base} No co-occurring factor found. Likely to hold when you act on it, not guaranteed.`;
    }
  }
};

export const AskScreen = () => {
  const { factorId } = useParams();
  const navigate = useNavigate();
  const { factors, analysis, now } = useData();
  const result = analysis.kind === 'ready' ? analysis.result : analysis.kind === 'running' ? analysis.previous : undefined;
  const active = useMemo(() => (factors ?? []).filter((f) => !f.archived), [factors]);
  const chosen = active.find((f) => f._id === factorId);
  const effects = useMemo(() => (result === undefined || chosen === undefined ? [] : effectsOf(result, chosen._id)), [result, chosen]);
  const findings = effects.filter((e) => e.isFinding);
  const nothing = effects.filter((e) => !e.isFinding);

  return (
    <div>
      <header>
        <Kicker>Ask</Kicker>
        <h1 className="mt-1 text-[22px]">If I do this now, what should I expect?</h1>
        <p className="mt-1 text-ink-2 tabular">It is {formatTime(now)}. Effects below are averages over all times of day; the lag windows start from the moment you act.</p>
      </header>

      <div className="mt-5 flex flex-wrap gap-1.5" role="list" aria-label="Choose a factor">
        {active.map((f) => (
          <button key={f._id} type="button" role="listitem" aria-pressed={chosen?._id === f._id} onClick={() => navigate(`/ask/${f._id}`)} className={cx('flex h-9 items-center gap-1.5 rounded-sm border px-3 grid-label text-[12px] transition-colors duration-(--dur)', chosen?._id === f._id ? 'border-ink bg-ink text-paper' : 'border-rule-hour bg-sheet hover:bg-wash')}>
            <span className="text-[9px] opacity-70" aria-hidden>
              {kindGlyph[f.kind]}
            </span>
            {f.name}
          </button>
        ))}
        {active.length === 0 ? <p className="text-ink-3">Define factors first.</p> : null}
      </div>

      {chosen === undefined ? (
        <p className="mt-8 text-ink-3">Pick a factor above.</p>
      ) : result === undefined ? (
        <p className="mt-8 text-ink-3">Analysing…</p>
      ) : effects.length === 0 ? (
        <div className="mt-8">
          <EmptyState title={`Nothing estimable for ${chosen.name} yet`} body="Either it has been logged too few times, or no outcome has enough values around it. Keep going; a dozen occurrences with ratings nearby is usually enough to start." />
        </div>
      ) : (
        <>
          <section className="mt-8">
            <Kicker className="mb-2">Expected after {chosen.name}</Kicker>
            {findings.length === 0 ? <p className="text-ink-2">No effect of {chosen.name} clears the bar yet. The closest candidates are listed below.</p> : <ExpectedGrid pairs={findings} />}
          </section>

          <section className="mt-8 flex flex-col gap-4">
            {findings.map((p) => (
              <article key={`${p.causeKey}→${p.outcomeKey}`} className="ruled p-4 md:grid md:grid-cols-[1fr_340px] md:gap-6">
                <div>
                  <div className="flex flex-wrap items-center gap-x-3">
                    <GradeTag grade={p.grade} />
                    <span className="text-[11px] text-ink-3">{p.causeLabel}</span>
                  </div>
                  <h3 className="mt-1.5 text-[17px]">
                    {p.outcomeLabel} <span className="font-normal text-ink-2">{describe(p)}</span>
                  </h3>
                  <p className="mt-1 text-[13px] text-ink-2">{gradeSentence(p)}</p>
                </div>
                <div className="mt-3 md:mt-0">
                  <LagProfile bins={p.bins} best={p.best} unit={p.outcomeUnit} title={`${p.causeLabel} → ${p.outcomeLabel}`} />
                </div>
              </article>
            ))}
          </section>

          {nothing.length > 0 ? (
            <section className="mt-8">
              <Kicker className="mb-2">No clear effect on</Kicker>
              <p className="text-[13px] text-ink-2">
                {nothing.map((p) => `${p.outcomeLabel} (q ${p.best?.q.toFixed(2)})`).join(' · ')}
              </p>
            </section>
          ) : null}

          <p className="mt-10 max-w-[68ch] text-[12px] text-ink-3">
            Correlations can break the moment you act on them; causal estimates generally should not. Where a line says correlation or confounded, the <Link to="/lab" className="underline underline-offset-2">Lab</Link> can propose a randomized run to settle it.
          </p>
        </>
      )}
    </div>
  );
};

const describe = (p: PairResult): string => {
  const b = p.best;
  if (b === undefined) return '';
  const bin = lagBins.find((x) => x.key === b.bin);
  const num = Math.abs(b.effect) >= 10 ? b.effect.toFixed(0) : Math.abs(b.effect) >= 1 ? b.effect.toFixed(1) : b.effect.toFixed(2);
  return `${b.effect > 0 ? '+' : ''}${num}${p.outcomeUnit ? ` ${p.outcomeUnit}` : ''}, ${bin?.label} later`;
};

/** Outcomes × lag windows: where and when the effects land, at a glance. Labels carry the numbers; color is a hint. */
const ExpectedGrid = ({ pairs }: { pairs: readonly PairResult[] }) => {
  // Only windows that carry evidence in at least one row; the rest are noise on a phone.
  const shown = lagBins.filter((b) => pairs.some((p) => p.bins.some((x) => x.bin === b.key && x.q <= 0.3)));
  const cols = shown.length > 0 ? shown : lagBins;
  return (
  <div className="relative">
  <div className="overflow-x-auto [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)] md:[mask-image:none]">
    <table className="w-full border-separate border-spacing-0 text-[12px] tabular" style={{ minWidth: 120 + cols.length * 64 }}>
      <thead>
        <tr>
          <th className="sticky left-0 bg-paper py-1 pr-3 text-left kicker text-[10px]">Outcome</th>
          {cols.map((b) => (
            <th key={b.key} className="border-l border-rule-hour py-1 text-center kicker text-[10px] font-semibold">
              {b.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {pairs.map((p) => (
          <tr key={`${p.causeKey}→${p.outcomeKey}`}>
            <td className="sticky left-0 bg-paper py-1 pr-3 font-medium">
              {p.outcomeLabel}
              <span className="ml-1 font-normal text-ink-3">{p.causeLabel.includes('(') ? p.causeLabel.slice(p.causeLabel.indexOf('(')) : ''}</span>
            </td>
            {cols.map((b) => {
              const est = p.bins.find((x) => x.bin === b.key);
              const strong = est !== undefined && est.q <= 0.1;
              const faint = est !== undefined && est.q > 0.1 && est.q <= 0.3;
              const color = est === undefined ? undefined : est.effect > 0 ? 'var(--viz-up)' : 'var(--viz-down)';
              return (
                <td key={b.key} className="h-9 border-l border-t border-rule-hour text-center" title={est === undefined ? 'not estimable' : `${est.effect.toFixed(2)} (q ${est.q.toFixed(2)})`}>
                  {est === undefined ? (
                    <span className="text-ink-3">–</span>
                  ) : (
                    <span className={cx('inline-flex h-7 min-w-9 items-center justify-center rounded-sm px-1.5', strong ? 'font-semibold text-white' : faint ? 'text-ink' : 'text-ink-3')} style={strong ? { background: color } : faint ? { background: 'var(--wash)' } : {}}>
                      {strong || faint ? `${est.effect > 0 ? '+' : ''}${Math.abs(est.effect) >= 10 ? est.effect.toFixed(0) : est.effect.toFixed(1)}` : '·'}
                    </span>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
    <p className="mt-1 text-[11px] text-ink-3">
      Filled = finding (q ≤ 0.1); washed = suggestive (q ≤ 0.3); dot = no evidence; dash = not estimable.{cols.length < lagBins.length ? ' Windows with no evidence are hidden.' : ''}
      <span className="md:hidden"> Scroll sideways for later windows.</span>
    </p>
  </div>
  );
};
