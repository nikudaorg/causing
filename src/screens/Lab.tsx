import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { Proposal } from '@/analysis';
import { createRng } from '@/analysis/stats';
import { api, useAuthedMutation, type Id } from '@/api';
import { useData, useFactorMap, type Experiment } from '@/app/data';
import { addDays, dayKeyOf, dayStartOf, formatDay } from '@/time';
import { Button, ConfirmButton, EmptyState, Kicker, Select, cx } from '@/ui';

const balancedArms = (n: number, seed: number): ('do' | 'dont')[] => {
  const rng = createRng(seed);
  const arms: ('do' | 'dont')[] = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 'do' : 'dont'));
  for (let i = arms.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = arms[i] as 'do' | 'dont';
    arms[i] = arms[j] as 'do' | 'dont';
    arms[j] = a;
  }
  return arms;
};

export const LabScreen = () => {
  const { analysis, experiments, factors, now } = useData();
  const factorMap = useFactorMap();
  const create = useAuthedMutation(api.experiments.create);
  const result = analysis.kind === 'ready' ? analysis.result : analysis.kind === 'running' ? analysis.previous : undefined;
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [customCause, setCustomCause] = useState('');
  const [customOutcome, setCustomOutcome] = useState('');
  const active = (experiments ?? []).filter((x) => x.status === 'active');
  const finished = (experiments ?? []).filter((x) => x.status !== 'active');
  const controllable = useMemo(() => (factors ?? []).filter((f) => !f.archived && f.controllable && (f.kind === 'event' || f.kind === 'interval')), [factors]);
  const outcomes = useMemo(() => (factors ?? []).filter((f) => !f.archived && (f.kind === 'rating' || f.kind === 'measure')), [factors]);

  const start = async (causeId: Id<'factors'>, outcomeIds: Id<'factors'>[], lengthDays: number) => {
    const cause = factorMap.get(causeId);
    if (cause === undefined) return;
    setBusy(causeId);
    try {
      const startDayKey = addDays(dayKeyOf(now), 1);
      const arms = balancedArms(lengthDays, Date.now());
      const assignments = arms.map((arm, i) => ({ dayKey: addDays(startDayKey, i), arm }));
      const instructions = `Each morning, check today's arm. On "do" days, ${cause.name.toLowerCase()} at least once and log it as usual. On "don't" days, skip it entirely. Keep everything else as normal and keep rating.`;
      await create({ causeFactorId: causeId, outcomeFactorIds: outcomeIds, startDayKey, lengthDays, assignments, instructions });
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <div>
      <header>
        <Kicker>Lab</Kicker>
        <h1 className="mt-1 text-[22px]">Randomized self-experiments</h1>
        <p className="mt-1 max-w-[62ch] text-ink-2">A coin decides each day whether you do the thing. That breaks the link between the cause and whatever else made you do it, so the difference between arms is causal.</p>
      </header>

      {active.length > 0 ? (
        <section className="mt-6 flex flex-col gap-4">
          {active.map((x) => (
            <ExperimentCard key={x._id} experiment={x} />
          ))}
        </section>
      ) : null}

      <section className="mt-8">
        <Kicker className="mb-2">Proposed next</Kicker>
        {result === undefined ? (
          <p className="text-ink-3">Analysing…</p>
        ) : result.proposals.length === 0 ? (
          <EmptyState title="No proposal yet" body="Proposals come from observational findings on factors marked controllable. Log a few weeks and mark the things you can choose to do in Factors, or start one by hand below." />
        ) : (
          <ul className="flex flex-col gap-2">
            {result.proposals.map((p) => (
              <ProposalRow key={`${p.causeFactorId}→${p.outcomeFactorId}`} proposal={p} busy={busy === p.causeFactorId} onStart={() => void start(p.causeFactorId as Id<'factors'>, [p.outcomeFactorId as Id<'factors'>], p.lengthDays)} />
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <Kicker className="mb-2">Start one by hand</Kicker>
        <div className="ruled flex flex-wrap items-end gap-3 p-4">
          <label className="flex flex-col gap-1 text-[13px] text-ink-2">
            Randomize
            <Select value={customCause} onChange={(e) => setCustomCause(e.target.value)} className="w-auto min-w-[160px]">
              <option value="">choose…</option>
              {controllable.map((f) => (
                <option key={f._id} value={f._id}>
                  {f.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-[13px] text-ink-2">
            Outcome
            <Select value={customOutcome} onChange={(e) => setCustomOutcome(e.target.value)} className="w-auto min-w-[160px]">
              <option value="">choose…</option>
              {outcomes.map((f) => (
                <option key={f._id} value={f._id}>
                  {f.name}
                </option>
              ))}
            </Select>
          </label>
          <Button variant="primary" disabled={customCause === '' || customOutcome === ''} busy={busy === customCause && customCause !== ''} onClick={() => void start(customCause as Id<'factors'>, [customOutcome as Id<'factors'>], 14)}>
            Start 14-day run
          </Button>
          {controllable.length === 0 ? (
            <p className="w-full text-[12px] text-ink-3">
              Nothing is marked controllable. Mark moments or spans you can choose to do in <Link to="/factors" className="underline">Factors</Link>.
            </p>
          ) : null}
        </div>
      </section>

      {finished.length > 0 ? (
        <section className="mt-8 flex flex-col gap-4">
          <Kicker>Finished</Kicker>
          {finished.map((x) => (
            <ExperimentCard key={x._id} experiment={x} />
          ))}
        </section>
      ) : null}
    </div>
  );
};

const ProposalRow = ({ proposal, busy, onStart }: { proposal: Proposal; busy: boolean; onStart: () => void }) => (
  <li className="ruled flex flex-wrap items-center justify-between gap-3 p-4">
    <div className="min-w-0 flex-1">
      <div className="text-[15px] font-medium">
        Randomize {proposal.causeLabel} <span className="font-normal text-ink-3">for</span> {proposal.outcomeLabel}
      </div>
      <p className="mt-0.5 text-[13px] text-ink-2">{proposal.reason}</p>
    </div>
    <Button variant="primary" busy={busy} onClick={onStart}>
      Start {proposal.lengthDays}-day run
    </Button>
  </li>
);

const ExperimentCard = ({ experiment }: { experiment: Experiment }) => {
  const { analysis, now } = useData();
  const factorMap = useFactorMap();
  const setStatus = useAuthedMutation(api.experiments.setStatus);
  const remove = useAuthedMutation(api.experiments.remove);
  const cause = factorMap.get(experiment.causeFactorId);
  const result = analysis.kind === 'ready' ? analysis.result : analysis.kind === 'running' ? analysis.previous : undefined;
  const r = result?.experiments.find((x) => x.experimentId === experiment._id);
  const todayKey = dayKeyOf(now);
  const today = experiment.assignments.find((a) => a.dayKey === todayKey);
  const tomorrow = experiment.assignments.find((a) => a.dayKey === addDays(todayKey, 1));
  const lastDay = experiment.assignments[experiment.assignments.length - 1]?.dayKey ?? experiment.startDayKey;
  const over = todayKey > lastDay;
  if (cause === undefined) return null;

  return (
    <article className={cx('ruled p-4', experiment.status !== 'active' ? 'opacity-90' : '')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Kicker>
            {experiment.status === 'active' ? (over ? 'Run complete · mark it done' : 'Active') : experiment.status} · {experiment.lengthDays} days from {formatDay(dayStartOf(experiment.startDayKey))}
          </Kicker>
          <h3 className="mt-1 text-[17px]">
            Randomizing {cause.name} <span className="font-normal text-ink-3">for</span> {experiment.outcomeFactorIds.map((id) => factorMap.get(id)?.name ?? '?').join(', ')}
          </h3>
        </div>
        {experiment.status === 'active' ? (
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void setStatus({ id: experiment._id, status: 'done' })}>
              Mark done
            </Button>
            <ConfirmButton label="Abandon" confirmLabel="Abandon run" onConfirm={() => setStatus({ id: experiment._id, status: 'abandoned' })} />
          </div>
        ) : (
          <ConfirmButton label="Delete" confirmLabel="Delete run" onConfirm={() => remove({ id: experiment._id })} />
        )}
      </div>

      {experiment.status === 'active' && !over ? (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className={cx('rounded-sm border p-3', today === undefined ? 'border-rule' : today.arm === 'do' ? 'border-ink' : 'border-express')}>
            <Kicker>Today</Kicker>
            <div className="mt-1 text-[20px] font-semibold">{today === undefined ? 'Not started' : today.arm === 'do' ? `Do: ${cause.name}` : `Skip ${cause.name}`}</div>
            {r !== undefined ? <div className="mt-0.5 text-[12px] text-ink-2">{r.days.find((d) => d.dayKey === todayKey)?.compliance === 'violated' ? 'Logged the opposite so far.' : r.days.find((d) => d.dayKey === todayKey)?.compliance === 'complied' ? 'On track.' : 'Pending.'}</div> : null}
          </div>
          <div className="rounded-sm border border-rule p-3">
            <Kicker>Tomorrow</Kicker>
            <div className="mt-1 text-[16px] text-ink-2">{tomorrow === undefined ? '—' : tomorrow.arm === 'do' ? `Do` : `Skip`}</div>
            <div className="mt-0.5 text-[12px] text-ink-3">Revealed a day ahead so you can plan; still random.</div>
          </div>
        </div>
      ) : null}

      <p className="mt-3 text-[13px] text-ink-2">{experiment.instructions}</p>

      {r !== undefined ? (
        <div className="mt-4">
          <div className="flex flex-wrap gap-x-4 text-[12px] text-ink-2 tabular">
            <span>
              Day {Math.min(r.daysElapsed + (today !== undefined ? 1 : 0), experiment.lengthDays)} of {experiment.lengthDays}
            </span>
            <span>Compliance {Math.round(r.complianceRate * 100)}%</span>
          </div>
          <ol className="mt-2 flex flex-wrap gap-1" aria-label="Days">
            {r.days.map((d) => (
              <li key={d.dayKey} title={`${d.dayKey}: ${d.arm}, ${d.compliance}`} className={cx('flex h-6 w-7 items-center justify-center rounded-[3px] border text-[10px] grid-label', d.arm === 'do' ? 'border-ink' : 'border-rule-hour', d.compliance === 'violated' ? 'bg-express-wash text-express-ink' : d.compliance === 'complied' ? (d.arm === 'do' ? 'bg-ink text-paper' : 'bg-wash') : 'text-ink-3')}>
                {d.arm === 'do' ? 'do' : '–'}
              </li>
            ))}
          </ol>
          <ul className="mt-3 flex flex-col gap-2">
            {r.outcomes.map((o) => (
              <li key={o.outcomeFactorId} className="text-[13px]">
                <span className="font-medium">{o.outcomeLabel}</span>{' '}
                {o.intentionToTreat === undefined ? (
                  <span className="text-ink-3">needs at least two rated days in each arm.</span>
                ) : (
                  <span className="text-ink-2 tabular">
                    do {o.doArm.mean.toFixed(2)} ({o.doArm.n}d) vs skip {o.dontArm.mean.toFixed(2)} ({o.dontArm.n}d): <span className="font-semibold text-ink">{o.intentionToTreat.effect > 0 ? '+' : ''}{o.intentionToTreat.effect.toFixed(2)}</span> per day, CI {o.intentionToTreat.ciLow.toFixed(2)} to {o.intentionToTreat.ciHigh.toFixed(2)}, p {o.intentionToTreat.p.toFixed(3)}
                    {o.perProtocol !== undefined && o.perProtocol.nA + o.perProtocol.nB < o.intentionToTreat.nA + o.intentionToTreat.nB ? ` · complied days only: ${o.perProtocol.effect > 0 ? '+' : ''}${o.perProtocol.effect.toFixed(2)} (p ${o.perProtocol.p.toFixed(3)})` : ''}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
};
