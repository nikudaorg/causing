import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { HOUR, formatAmounts } from '@shared/domain';
import { api, useAuthedMutation, type Id } from '@/api';
import { useCheckins } from '@/app/checkins';
import { factorDefaults, useData, useFactorMap, type Entry, type Factor } from '@/app/data';
import { DayStrip } from '@/charts/DayStrip';
import { DeviceSummary } from '@/charts/DeviceSummary';
import { Timetable } from '@/charts/Timetable';
import { useWide, useHoverCapable } from '@/app/media';
import { formatDay, formatDuration, formatTime, startOfLocalDay } from '@/time';
import { Button, Input, Kicker, Toast, cx, kindGlyph, useToasts } from '@/ui';

type Shift = { readonly kind: 'now' } | { readonly kind: 'ago'; readonly ms: number } | { readonly kind: 'at'; readonly t: number };

const shiftChips: readonly { label: string; shift: Shift }[] = [
  { label: 'now', shift: { kind: 'now' } },
  { label: '−15m', shift: { kind: 'ago', ms: 15 * 60_000 } },
  { label: '−1h', shift: { kind: 'ago', ms: HOUR } },
  { label: '−3h', shift: { kind: 'ago', ms: 3 * HOUR } },
];

const resolveShift = (shift: Shift, now: number): number => (shift.kind === 'now' ? now : shift.kind === 'ago' ? now - shift.ms : shift.t);

const toLocalInput = (t: number): string => {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const LogScreen = () => {
  const { factors, entries, entriesReady, now, settings, samples } = useData();
  const factorMap = useFactorMap();
  const navigate = useNavigate();
  const create = useAuthedMutation(api.entries.create);
  const remove = useAuthedMutation(api.entries.remove);
  const finish = useAuthedMutation(api.entries.finishInterval);
  const { toast, show, dismiss } = useToasts();
  const [shift, setShift] = useState<Shift>({ kind: 'now' });
  const [picking, setPicking] = useState(false);
  const [expanded, setExpanded] = useState<Id<'factors'> | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [highlight, setHighlight] = useState<string | undefined>(undefined);
  const searchRef = useRef<HTMLInputElement>(null);
  const checkins = useCheckins();
  const wide = useWide();
  const hoverable = useHoverCapable();

  const logAt = resolveShift(shift, now);
  const dayStart = startOfLocalDay(now);
  const todaysSamples = useMemo(() => samples.filter((s) => s.bucketStart >= dayStart && s.bucketStart < dayStart + 24 * HOUR), [samples, dayStart]);
  const todays = useMemo(() => entries.filter((e) => e.at < dayStart + 24 * HOUR && (e.endAt ?? (factorMap.get(e.factorId)?.kind === 'interval' ? now : e.at)) >= dayStart), [entries, dayStart, factorMap, now]);
  const openByFactor = useMemo(() => {
    const m = new Map<string, Entry>();
    for (const e of entries) {
      const f = factorMap.get(e.factorId);
      if (f?.kind === 'interval' && e.endAt === undefined && now - e.at < 48 * HOUR) m.set(e.factorId, e);
    }
    return m;
  }, [entries, factorMap, now]);
  const countToday = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of todays) m.set(e.factorId, (m.get(e.factorId) ?? 0) + 1);
    return m;
  }, [todays]);

  const active = useMemo(() => (factors ?? []).filter((f) => !f.archived), [factors]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q.length === 0 ? active : active.filter((f) => f.name.toLowerCase().includes(q));
  }, [active, query]);

  const afterLog = useCallback(
    (id: Id<'entries'>, message: string) => {
      setHighlight(id);
      show(message, async () => {
        await remove({ id });
      });
      setQuery('');
    },
    [remove, show],
  );

  const logValue = useCallback(
    async (factor: Factor, value: number) => {
      setExpanded(undefined);
      setNote('');
      const id = await create({ factorId: factor._id, at: logAt, value, source: 'manual', ...(note.trim() ? { note: note.trim() } : {}) });
      afterLog(id, `${factor.name} ${value}${factor.unit ? ` ${factor.unit}` : ''} · ${formatTime(logAt)}`);
    },
    [create, logAt, note, afterLog],
  );

  const press = useCallback(
    async (factor: Factor) => {
      const hasAmounts = factorDefaults(factor).amounts.length > 0;
      if (factor.kind === 'event') {
        if (hasAmounts) {
          setExpanded((cur) => (cur === factor._id ? undefined : factor._id));
          return;
        }
        const id = await create({ factorId: factor._id, at: logAt, source: 'manual' });
        afterLog(id, `${factor.name} · ${formatTime(logAt)}`);
        return;
      }
      if (factor.kind === 'interval') {
        const open = openByFactor.get(factor._id);
        if (open !== undefined) {
          if (hasAmounts) {
            setExpanded((cur) => (cur === factor._id ? undefined : factor._id));
            return;
          }
          const endAt = Math.max(logAt, open.at + 60_000);
          await finish({ id: open._id, endAt });
          setHighlight(open._id);
          show(`${factor.name} ended · ${formatDuration(endAt - open.at)}`);
          return;
        }
        const id = await create({ factorId: factor._id, at: logAt, source: 'manual' });
        afterLog(id, `${factor.name} started · ${formatTime(logAt)}`);
        return;
      }
      setExpanded((cur) => (cur === factor._id ? undefined : factor._id));
    },
    [create, finish, logAt, openByFactor, afterLog, show],
  );

  /** Log an occurrence (or close a running span) together with its amounts. */
  const logWithAmounts = useCallback(
    async (factor: Factor, amounts: Record<string, number>) => {
      setExpanded(undefined);
      setNote('');
      const summary = formatAmounts(amounts, factorDefaults(factor).amounts);
      const open = factor.kind === 'interval' ? openByFactor.get(factor._id) : undefined;
      if (open !== undefined) {
        const endAt = Math.max(logAt, open.at + 60_000);
        await finish({ id: open._id, endAt, amounts });
        setHighlight(open._id);
        show(`${factor.name} ended · ${formatDuration(endAt - open.at)}${summary ? ` · ${summary}` : ''}`);
        return;
      }
      const id = await create({ factorId: factor._id, at: logAt, source: 'manual', amounts, ...(note.trim() ? { note: note.trim() } : {}) });
      afterLog(id, `${factor.name}${summary ? ` · ${summary}` : ''} · ${formatTime(logAt)}`);
    },
    [create, finish, logAt, note, openByFactor, afterLog, show],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setExpanded(undefined);
        setPicking(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const first = visible[0];
    if (first !== undefined) void press(first);
    else if (query.trim().length > 0) navigate(`/factors?new=${encodeURIComponent(query.trim())}`);
  };

  const expandedFactor = expanded === undefined ? undefined : factorMap.get(expanded);
  const shifted = shift.kind !== 'now';
  // Blind rating: while a value is being entered (or a check-in is due), that factor's earlier values are hidden.
  const maskValues = useMemo(() => {
    const m = new Set<string>();
    if (expandedFactor !== undefined && (expandedFactor.kind === 'rating' || expandedFactor.kind === 'measure')) m.add(expandedFactor._id);
    if (checkins.due !== undefined) for (const f of active) if (f.askAtCheckin) m.add(f._id);
    return m;
  }, [expandedFactor, checkins.due, active]);

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <Kicker>{formatDay(now)}</Kicker>
          <h1 className="mt-1 flex items-baseline gap-2 text-[28px] leading-none tabular">
            <span>{formatTime(logAt)}</span>
            <span className={cx('text-[13px] font-normal', shifted ? 'text-ink underline decoration-rule-day underline-offset-4' : 'text-ink-2')}>{shifted ? 'logging in the past' : 'logging now'}</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Logging time">
          {shiftChips.map((c) => {
            const on = JSON.stringify(c.shift) === JSON.stringify(shift);
            return (
              <button
                key={c.label}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setShift(c.shift);
                  setPicking(false);
                }}
                className={cx('h-8 rounded-full border px-3 text-[13px] tabular transition-colors duration-(--dur)', on ? 'border-ink bg-ink text-paper' : 'border-rule-hour bg-sheet text-ink-2 hover:bg-wash')}
              >
                {c.label}
              </button>
            );
          })}
          <button type="button" aria-pressed={shift.kind === 'at'} onClick={() => setPicking((p) => !p)} className={cx('h-8 rounded-full border px-3 text-[13px] transition-colors duration-(--dur)', shift.kind === 'at' ? 'border-ink bg-ink text-paper' : 'border-rule-hour bg-sheet text-ink-2 hover:bg-wash')}>
            pick…
          </button>
          {picking ? (
            <input
              type="datetime-local"
              autoFocus
              className="h-8 rounded-sm border border-rule-hour bg-sheet px-2 text-[13px] tabular"
              defaultValue={toLocalInput(logAt)}
              max={toLocalInput(now)}
              onChange={(e) => {
                const t = new Date(e.target.value).getTime();
                if (Number.isFinite(t)) setShift({ kind: 'at', t: Math.min(t, now) });
              }}
              aria-label="Exact time"
            />
          ) : null}
        </div>
      </header>

      {checkins.due !== undefined ? <CheckinCard factors={active.filter((f) => f.askAtCheckin)} checkinId={checkins.due._id} scheduledAt={checkins.due.scheduledAt} onDone={(status) => checkins.resolve({ id: checkins.due?._id as Id<'checkins'>, status })} /> : null}

      <form onSubmit={onSearchSubmit} className="mt-6">
        <Input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={active.length === 0 ? 'Name your first factor and press Enter' : hoverable ? 'Find a factor… (press / )' : 'Find a factor…'} aria-label="Find a factor" enterKeyHint="go" autoComplete="off" />
      </form>

      {factors === undefined ? (
        <div className="mt-3 grid grid-cols-3 gap-2 md:grid-cols-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-[68px] animate-pulse rounded-sm bg-wash" />
          ))}
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-2 md:grid-cols-5 lg:grid-cols-6" role="list" aria-label="Factor keys">
          {visible.map((f) => {
            const open = openByFactor.get(f._id);
            const count = countToday.get(f._id) ?? 0;
            const isExpanded = expanded === f._id;
            return (
              <button
                key={f._id}
                type="button"
                role="listitem"
                onClick={() => void press(f)}
                aria-expanded={f.kind === 'rating' || f.kind === 'measure' ? isExpanded : undefined}
                className={cx(
                  'group relative flex h-[68px] flex-col justify-between rounded-sm border bg-sheet px-2.5 py-2 text-left transition-[background-color,border-color,transform] duration-(--dur) ease-(--ease) active:scale-[0.98]',
                  open !== undefined ? 'border-express' : isExpanded ? 'border-ink bg-wash' : 'border-rule-hour hover:bg-wash',
                )}
              >
                <span className="flex items-center justify-between text-[10px] text-ink-3">
                  <span aria-hidden>{kindGlyph[f.kind]}</span>
                  {open !== undefined ? <span className="kicker text-[10px] text-express-ink tabular express-live">{formatDuration(now - open.at)}</span> : count > 0 ? <span className="tabular">×{count}</span> : null}
                </span>
                <span className="grid-label line-clamp-2 text-[13px] leading-[1.15] text-ink">{f.name}</span>
              </button>
            );
          })}
          {query.trim().length > 0 && visible.length === 0 ? (
            <Link to={`/factors?new=${encodeURIComponent(query.trim())}`} className="flex h-[68px] items-center justify-center rounded-sm border border-dashed border-rule-hour px-2 text-center text-[13px] text-ink-2 hover:bg-wash">
              Add “{query.trim()}”
            </Link>
          ) : null}
          {active.length === 0 && query.trim().length === 0 ? (
            <Link to="/factors?new=" className="col-span-3 flex h-[68px] items-center justify-center rounded-sm border border-dashed border-rule-hour text-[13px] text-ink-2 hover:bg-wash md:col-span-5 lg:col-span-6">
              Define your first factor
            </Link>
          ) : null}
        </div>
      )}

      {expandedFactor !== undefined ? (
        expandedFactor.kind === 'event' || expandedFactor.kind === 'interval' ? (
          <AmountStrip factor={expandedFactor} ending={openByFactor.has(expandedFactor._id)} note={note} onNote={setNote} onSubmit={(a) => void logWithAmounts(expandedFactor, a)} onClose={() => setExpanded(undefined)} />
        ) : (
          <ValueStrip factor={expandedFactor} note={note} onNote={setNote} onValue={(v) => void logValue(expandedFactor, v)} onClose={() => setExpanded(undefined)} />
        )
      ) : null}

      <section className="mt-8">
        <div className="mb-2 flex items-baseline justify-between">
          <Kicker>Today</Kicker>
          <Link to="/history" className="text-[12px] text-ink-2 hover:text-ink">
            History →
          </Link>
        </div>
        {!entriesReady && entries.length === 0 ? (
          <div className="h-40 animate-pulse rounded-sm bg-wash" />
        ) : wide ? (
          <Timetable from={Math.max(dayStart, Math.min(dayStart + (settings?.wakeStartMinutes ?? 480) * 60_000 - HOUR, now - 6 * HOUR))} to={Math.min(dayStart + 24 * HOUR, Math.max(now + 2 * HOUR, dayStart + (settings?.wakeEndMinutes ?? 1380) * 60_000))} entries={todays} factors={active} now={now} maskValues={maskValues} samples={todaysSamples} {...(highlight !== undefined ? { highlightId: highlight } : {})} />
        ) : (
          <>
            <DeviceSummary factors={active} samples={todaysSamples} />
            <DayStrip dayStart={dayStart} entries={todays} factors={factorMap} now={now} wakeStartMinutes={settings?.wakeStartMinutes ?? 8 * 60} window={{ from: now - 3 * HOUR, to: now + HOUR }} pxPerHour={36} maskValues={maskValues} {...(highlight !== undefined ? { highlightId: highlight } : {})} />
          </>
        )}
      </section>

      <Toast toast={toast} onDismiss={dismiss} />
    </div>
  );
};

/** Inline value entry for ratings and measures. No previous value is shown: blind by design. */
const ValueStrip = ({ factor, note, onNote, onValue, onClose }: { factor: Factor; note: string; onNote: (s: string) => void; onValue: (v: number) => void; onClose: () => void }) => {
  const [text, setText] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (factor.kind === 'measure') ref.current?.focus();
  }, [factor]);
  const values = useMemo(() => Array.from({ length: factor.scaleMax - factor.scaleMin + 1 }, (_, i) => factor.scaleMin + i), [factor]);
  return (
    <div className="anim-land mt-2 rounded-lg border border-ink bg-sheet p-3" role="group" aria-label={`Rate ${factor.name}`}>
      <div className="flex items-baseline justify-between">
        <span className="grid-label text-[13px]">{factor.name}</span>
        <button type="button" onClick={onClose} className="-my-2 -mr-2 h-8 rounded-sm px-2 text-[12px] text-ink-2 hover:bg-wash hover:text-ink">
          close
        </button>
      </div>
      {factor.kind === 'rating' ? (
        <>
          <div className="mt-2 grid gap-1" style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}>
            {values.map((v) => (
              <button key={v} type="button" onClick={() => onValue(v)} className="h-12 rounded-sm border border-rule-hour bg-paper text-[16px] font-medium tabular transition-colors duration-(--dur) hover:border-ink hover:bg-wash active:bg-ink active:text-paper">
                {v}
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-ink-3">
            <span>{factor.lowLabel || factor.scaleMin}</span>
            <span>{factor.highLabel || factor.scaleMax}</span>
          </div>
        </>
      ) : (
        <>
          {factorDefaults(factor).presets.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {factorDefaults(factor).presets.map((p) => (
                <button key={p} type="button" onClick={() => onValue(p)} className="h-10 rounded-sm border border-rule-hour bg-paper px-3 text-[15px] tabular transition-colors duration-(--dur) hover:border-ink hover:bg-wash active:bg-ink active:text-paper">
                  {p}
                  {factor.unit ? <span className="ml-1 text-[12px] text-ink-3">{factor.unit}</span> : null}
                </button>
              ))}
            </div>
          ) : null}
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const v = Number(text.replace(',', '.'));
              if (Number.isFinite(v)) onValue(v);
            }}
          >
            <Input ref={ref} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder={factorDefaults(factor).aggregation === 'amount' ? `amount${factor.unit ? ` in ${factor.unit}` : ''} since last entry` : factor.unit ? `value in ${factor.unit}` : 'value'} aria-label={`${factor.name} value`} className="tabular" />
            <Button type="submit" variant="primary">
              Log
            </Button>
          </form>
        </>
      )}
      <input value={note} onChange={(e) => onNote(e.target.value)} placeholder="note (optional)" aria-label="Note" className="mt-2 h-8 w-full rounded-sm border border-rule bg-transparent px-2 text-[13px] placeholder:text-ink-3 focus:border-ink focus:outline-none" />
    </div>
  );
};

/** Amounts riding on an occurrence: quick chips per amount, or type; a single amount with chips logs in one tap. */
const AmountStrip = ({ factor, ending, note, onNote, onSubmit, onClose }: { factor: Factor; ending: boolean; note: string; onNote: (s: string) => void; onSubmit: (amounts: Record<string, number>) => void; onClose: () => void }) => {
  const specs = factorDefaults(factor).amounts;
  const [values, setValues] = useState<Record<string, string>>({});
  const single = specs.length === 1 ? specs[0] : undefined;
  const parsed = (): Record<string, number> | undefined => {
    const out: Record<string, number> = {};
    for (const spec of specs) {
      const raw = values[spec.key];
      if (raw === undefined || raw.trim() === '') continue;
      const n = Number(raw.replace(',', '.'));
      if (!Number.isFinite(n)) return undefined;
      out[spec.key] = n;
    }
    return out;
  };
  return (
    <div className="anim-land mt-2 rounded-lg border border-ink bg-sheet p-3" role="group" aria-label={`${factor.name} amounts`}>
      <div className="flex items-baseline justify-between">
        <span className="grid-label text-[13px]">
          {factor.name}
          {ending ? <span className="ml-2 font-normal normal-case tracking-normal text-ink-2">ending now</span> : null}
        </span>
        <button type="button" onClick={onClose} className="-my-2 -mr-2 h-8 rounded-sm px-2 text-[12px] text-ink-2 hover:bg-wash hover:text-ink">
          close
        </button>
      </div>
      <form
        className="mt-2 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const p = parsed();
          if (p !== undefined) onSubmit(p);
        }}
      >
        {specs.map((spec) => (
          <div key={spec.key} className="flex flex-wrap items-center gap-1.5">
            <span className="w-[88px] shrink-0 text-[13px] text-ink-2">{spec.label}</span>
            {spec.presets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  if (single !== undefined) onSubmit({ [single.key]: p });
                  else setValues((v) => ({ ...v, [spec.key]: String(p) }));
                }}
                className={cx('h-9 rounded-sm border px-3 text-[14px] tabular transition-colors duration-(--dur) hover:border-ink hover:bg-wash', values[spec.key] === String(p) ? 'border-ink bg-wash' : 'border-rule-hour bg-paper')}
              >
                {p}
                {spec.unit ? <span className="ml-1 text-[11px] text-ink-3">{spec.unit}</span> : null}
              </button>
            ))}
            <input inputMode="decimal" value={values[spec.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [spec.key]: e.target.value }))} placeholder={spec.unit || 'amount'} aria-label={`${spec.label} amount`} className="h-9 w-[92px] rounded-sm border border-rule-hour bg-paper px-2 text-[14px] tabular placeholder:text-ink-3 focus:border-ink focus:outline-none" />
          </div>
        ))}
        <div className="flex items-center gap-2">
          <input value={note} onChange={(e) => onNote(e.target.value)} placeholder="note (optional)" aria-label="Note" className="h-9 flex-1 rounded-sm border border-rule bg-transparent px-2 text-[13px] placeholder:text-ink-3 focus:border-ink focus:outline-none" />
          <Button type="submit" variant="primary">
            {ending ? 'End' : 'Log'}
          </Button>
        </div>
        <p className="text-[11px] text-ink-3">Leave an amount blank if you do not know it; the entry still counts as an occurrence.</p>
      </form>
    </div>
  );
};

/** A prompted, blind rating card. The moment was chosen by the app, not the owner. */
const CheckinCard = ({ factors, checkinId, scheduledAt, onDone }: { factors: readonly Factor[]; checkinId: Id<'checkins'>; scheduledAt: number; onDone: (status: 'done' | 'skipped') => Promise<unknown> }) => {
  const create = useAuthedMutation(api.entries.create);
  const [values, setValues] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const allSet = factors.every((f) => values[f._id] !== undefined);
  const submit = async () => {
    setBusy(true);
    try {
      const at = Date.now();
      await Promise.all(factors.map((f) => create({ factorId: f._id, at, value: values[f._id] ?? f.scaleMin, source: 'checkin', checkinId })));
      await onDone('done');
    } finally {
      setBusy(false);
    }
  };
  if (factors.length === 0) {
    return (
      <div className="anim-land mt-5 rounded-lg border border-express bg-sheet p-4">
        <Kicker className="text-express-ink">Check-in</Kicker>
        <p className="mt-1 text-ink-2">
          No rating factor is marked “ask at check-ins”. Mark one in <Link to="/factors" className="underline">Factors</Link>, or turn check-ins off in Settings.
        </p>
        <Button size="sm" className="mt-3" onClick={() => void onDone('skipped')}>
          Dismiss
        </Button>
      </div>
    );
  }
  return (
    <div className="anim-land mt-5 rounded-lg border border-express bg-sheet p-4" role="region" aria-label="Check-in">
      <div className="flex items-baseline justify-between">
        <Kicker className="text-express-ink">Check-in · scheduled {formatTime(scheduledAt)}</Kicker>
        <button type="button" onClick={() => void onDone('skipped')} className="-my-2 -mr-2 h-8 rounded-sm px-2 text-[12px] text-ink-2 hover:bg-wash hover:text-ink">
          skip
        </button>
      </div>
      <p className="mt-1 text-ink-2">Right now, without thinking about earlier answers:</p>
      <div className="mt-3 flex flex-col gap-3">
        {factors.map((f) => {
          const values_ = Array.from({ length: f.scaleMax - f.scaleMin + 1 }, (_, i) => f.scaleMin + i);
          return (
            <div key={f._id} role="radiogroup" aria-label={f.name}>
              <div className="grid-label mb-1 text-[12px]">{f.name}</div>
              <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${values_.length}, minmax(0, 1fr))` }}>
                {values_.map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={values[f._id] === v} onClick={() => setValues((s) => ({ ...s, [f._id]: v }))} className={cx('h-10 rounded-sm border text-[15px] tabular transition-colors duration-(--dur)', values[f._id] === v ? 'border-ink bg-ink text-paper' : 'border-rule-hour bg-paper hover:bg-wash')}>
                    {v}
                  </button>
                ))}
              </div>
              <div className="mt-0.5 flex justify-between text-[11px] text-ink-3">
                <span>{f.lowLabel || f.scaleMin}</span>
                <span>{f.highLabel || f.scaleMax}</span>
              </div>
            </div>
          );
        })}
      </div>
      <Button variant="primary" className="mt-3 w-full" disabled={!allSet} busy={busy} onClick={() => void submit()}>
        Save check-in
      </Button>
    </div>
  );
};
