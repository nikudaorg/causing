import { useMemo, useState, type FormEvent } from 'react';
import { DAY } from '@shared/domain';
import { api, useAuthedMutation } from '@/api';
import { factorDefaults, useData, useFactorMap, type Entry } from '@/app/data';
import { DayStrip } from '@/charts/DayStrip';
import { DeviceSummary } from '@/charts/DeviceSummary';
import { Timetable } from '@/charts/Timetable';
import { useWide } from '@/app/media';
import { addDays, dayKeyOf, dayStartOf, formatDayLong, formatRelative, formatTime } from '@/time';
import { Button, ConfirmButton, Field, Input, Kicker, cx } from '@/ui';

const toLocalInput = (t: number): string => {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const HistoryScreen = () => {
  const { entries, entriesReady, now, settings, factors, samples } = useData();
  const wide = useWide();
  const factorMap = useFactorMap();
  const [dayKey, setDayKey] = useState(() => dayKeyOf(Date.now()));
  const [selected, setSelected] = useState<Entry | undefined>(undefined);
  const dayStart = dayStartOf(dayKey);
  // Anything that starts on the day, plus spans that started earlier and reach into it (last night's sleep).
  const dayEntries = useMemo(() => entries.filter((e) => e.at < dayStart + DAY && (e.endAt ?? e.at) >= dayStart), [entries, dayStart]);
  const daySamples = useMemo(() => samples.filter((s) => s.bucketStart >= dayStart && s.bucketStart < dayStart + DAY), [samples, dayStart]);
  const isToday = dayKey === dayKeyOf(now);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entries) {
      const k = dayKeyOf(e.at);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [entries]);
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(dayKey, i - 6)), [dayKey]);

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Kicker>History</Kicker>
          <h1 className="mt-1 text-[22px]">{formatDayLong(dayStart)}</h1>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" onClick={() => setDayKey(addDays(dayKey, -1))} aria-label="Previous day">
            ←
          </Button>
          <input type="date" value={dayKey} max={dayKeyOf(now)} onChange={(e) => e.target.value && setDayKey(e.target.value)} className="h-8 rounded-sm border border-rule-hour bg-sheet px-2 text-[13px] tabular" aria-label="Choose a day" />
          <Button size="sm" onClick={() => setDayKey(addDays(dayKey, 1))} disabled={isToday} aria-label="Next day">
            →
          </Button>
          {!isToday ? (
            <Button size="sm" variant="ghost" onClick={() => setDayKey(dayKeyOf(now))}>
              Today
            </Button>
          ) : null}
        </div>
      </header>

      <div className="mt-4 grid grid-cols-7 gap-1" aria-label="Recent days">
        {week.map((k) => {
          const c = counts.get(k) ?? 0;
          const on = k === dayKey;
          return (
            <button key={k} type="button" onClick={() => setDayKey(k)} aria-pressed={on} aria-label={`${k}, ${c} entries`} className={cx('flex h-13 flex-col items-center justify-center rounded-sm border tabular transition-colors duration-(--dur)', on ? 'border-ink bg-wash' : 'border-rule bg-sheet hover:bg-wash')}>
              <span className="grid-label text-[10px] text-ink-3">{new Date(dayStartOf(k)).toLocaleDateString(undefined, { weekday: 'short' })}</span>
              <span className="text-[13px] text-ink">{new Date(dayStartOf(k)).getDate()}</span>
              <span className="mt-0.5 flex h-1.5 items-center gap-0.5" aria-hidden>
                {Array.from({ length: Math.min(4, Math.ceil(c / 5)) }).map((_, j) => (
                  <span key={j} className="size-1 rounded-full bg-ink-2" />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-6">
        <section>
          {!entriesReady && entries.length === 0 ? (
            <div className="h-64 animate-pulse rounded-sm bg-wash" />
          ) : wide ? (
            <Timetable from={dayStart} to={dayStart + DAY} entries={dayEntries} factors={factors ?? []} now={now} samples={daySamples} onSelect={setSelected} {...(selected !== undefined ? { selectedId: selected._id } : {})} />
          ) : (
            <>
              <DeviceSummary factors={factors ?? []} samples={daySamples} />
              <DayStrip dayStart={dayStart} entries={dayEntries} factors={factorMap} now={now} wakeStartMinutes={settings?.wakeStartMinutes ?? 480} onSelect={setSelected} {...(selected !== undefined ? { selectedId: selected._id } : {})} />
            </>
          )}
        </section>
        {selected !== undefined ? (
          <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-30 max-h-[70dvh] overflow-y-auto px-3 md:static md:mt-6 md:max-h-none md:px-0">
            <div className="mx-auto max-w-[520px]">
              <EntryEditor key={selected._id} entry={selected} onClose={() => setSelected(undefined)} now={now} />
            </div>
          </div>
        ) : (
          <p className="mt-4 text-[13px] text-ink-2">{wide ? 'Hover an entry for details; click it to edit.' : 'Tap an entry to edit its time, value, or note.'}</p>
        )}
      </div>
    </div>
  );
};

const EntryEditor = ({ entry, onClose, now }: { entry: Entry; onClose: () => void; now: number }) => {
  const factorMap = useFactorMap();
  const factor = factorMap.get(entry.factorId);
  const update = useAuthedMutation(api.entries.update);
  const remove = useAuthedMutation(api.entries.remove);
  const [at, setAt] = useState(toLocalInput(entry.at));
  const [endAt, setEndAt] = useState(entry.endAt === undefined ? '' : toLocalInput(entry.endAt));
  const [value, setValue] = useState(entry.value === undefined ? '' : String(entry.value));
  const [note, setNote] = useState(entry.note ?? '');
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(entry.amounts ?? {}).map(([k, v]) => [k, String(v)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  if (factor === undefined) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const atMs = new Date(at).getTime();
    if (!Number.isFinite(atMs)) return setError('Time is not valid.');
    const endMs = endAt === '' ? undefined : new Date(endAt).getTime();
    if (endMs !== undefined && (!Number.isFinite(endMs) || endMs <= atMs)) return setError('End must be after start.');
    const v = value === '' ? undefined : Number(value.replace(',', '.'));
    if (v !== undefined && !Number.isFinite(v)) return setError('Value is not a number.');
    const amountRecord: Record<string, number> = {};
    for (const [k, raw] of Object.entries(amounts)) {
      if (raw.trim() === '') continue;
      const n = Number(raw.replace(',', '.'));
      if (!Number.isFinite(n)) return setError('An amount is not a number.');
      amountRecord[k] = n;
    }
    setBusy(true);
    setError(undefined);
    try {
      await update({ id: entry._id, at: atMs, ...(endMs !== undefined ? { endAt: endMs } : {}), ...(v !== undefined ? { value: v } : {}), ...(note.trim() ? { note: note.trim() } : {}), ...(Object.keys(amountRecord).length > 0 ? { amounts: amountRecord } : {}) });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const lag = entry.recordedAt - entry.at;
  return (
    <form onSubmit={save} className="anim-rise ruled p-4 flex flex-col gap-3 shadow-(--shadow-float) md:shadow-none">
      <div className="flex items-center justify-between">
        <span className="grid-label text-[13px]">
          {factor.name} <span className="ml-1 font-normal normal-case tracking-normal text-ink-2 tabular">{formatTime(entry.at)}</span>
        </span>
        <button type="button" onClick={onClose} className="-my-2 -mr-2 h-8 rounded-sm px-2 text-[12px] text-ink-2 hover:bg-wash hover:text-ink">
          close
        </button>
      </div>
      <Field label={factor.kind === 'interval' ? 'Start' : 'Time'}>{(id) => <Input id={id} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="tabular" />}</Field>
      {factor.kind === 'interval' ? <Field label="End" {...(entry.endAt === undefined ? { hint: 'Still running. Set an end to close it.' } : {})}>{(id) => <Input id={id} type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} className="tabular" />}</Field> : null}
      {factor.kind === 'rating' || factor.kind === 'measure' ? <Field label={factor.kind === 'rating' ? `Value (${factor.scaleMin}–${factor.scaleMax})` : `Value${factor.unit ? ` (${factor.unit})` : ''}`}>{(id) => <Input id={id} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="tabular" />}</Field> : null}
      {factorDefaults(factor).amounts.map((spec) => (
        <Field key={spec.key} label={`${spec.label}${spec.unit ? ` (${spec.unit})` : ''}`}>
          {(id) => <Input id={id} inputMode="decimal" value={amounts[spec.key] ?? ''} onChange={(e) => setAmounts((a) => ({ ...a, [spec.key]: e.target.value }))} className="tabular" />}
        </Field>
      ))}
      <Field label="Note">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <p className="text-[11px] text-ink-3 tabular">
        Recorded {formatRelative(entry.recordedAt, now)}
        {lag > 5 * 60_000 ? ` · ${Math.round(lag / 60_000)} min after the moment` : ''} · source: {entry.source}
      </p>
      {error !== undefined ? (
        <p className="text-[12px] text-status-critical" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <ConfirmButton
          label="Delete"
          confirmLabel="Delete entry"
          onConfirm={async () => {
            await remove({ id: entry._id });
            onClose();
          }}
        />
        <Button type="submit" variant="primary" busy={busy}>
          Save
        </Button>
      </div>
    </form>
  );
};
