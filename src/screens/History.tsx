import { useMemo, useState, type FormEvent } from 'react';
import { DAY } from '@shared/domain';
import { api, useAuthedMutation } from '@/api';
import { useData, useFactorMap, type Entry } from '@/app/data';
import { DayStrip } from '@/charts/DayStrip';
import { addDays, dayKeyOf, dayStartOf, formatDayLong, formatRelative } from '@/time';
import { Button, ConfirmButton, Field, Input, Kicker, cx } from '@/ui';

const toLocalInput = (t: number): string => {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const HistoryScreen = () => {
  const { entries, entriesReady, now, settings } = useData();
  const factorMap = useFactorMap();
  const [dayKey, setDayKey] = useState(() => dayKeyOf(Date.now()));
  const [selected, setSelected] = useState<Entry | undefined>(undefined);
  const dayStart = dayStartOf(dayKey);
  const dayEntries = useMemo(() => entries.filter((e) => e.at >= dayStart && e.at < dayStart + DAY), [entries, dayStart]);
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
            <button key={k} type="button" onClick={() => setDayKey(k)} aria-pressed={on} className={cx('flex h-12 flex-col items-center justify-center rounded-sm border text-[11px] tabular transition-colors duration-(--dur)', on ? 'border-ink bg-wash' : 'border-rule bg-sheet hover:bg-wash')}>
              <span className="grid-label text-[10px] text-ink-3">{new Date(dayStartOf(k)).toLocaleDateString(undefined, { weekday: 'short' })}</span>
              <span className={cx('mt-0.5', c === 0 ? 'text-ink-3' : 'text-ink')}>{c === 0 ? '·' : c}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-6 md:grid md:grid-cols-[1fr_320px] md:gap-8">
        <section>
          {!entriesReady && entries.length === 0 ? <div className="h-64 animate-pulse rounded-sm bg-wash" /> : <DayStrip dayStart={dayStart} entries={dayEntries} factors={factorMap} now={now} wakeStartMinutes={settings?.wakeStartMinutes ?? 480} onSelect={setSelected} {...(selected !== undefined ? { selectedId: selected._id } : {})} />}
        </section>
        <aside className="mt-6 md:mt-0">{selected !== undefined ? <EntryEditor key={selected._id} entry={selected} onClose={() => setSelected(undefined)} now={now} /> : <p className="text-[13px] text-ink-3">Select an entry to edit its time, value, or note.</p>}</aside>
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
    setBusy(true);
    setError(undefined);
    try {
      await update({ id: entry._id, at: atMs, ...(endMs !== undefined ? { endAt: endMs } : {}), ...(v !== undefined ? { value: v } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const lag = entry.recordedAt - entry.at;
  return (
    <form onSubmit={save} className="anim-land ruled p-4 flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <span className="grid-label text-[13px]">{factor.name}</span>
        <button type="button" onClick={onClose} className="text-[12px] text-ink-3 hover:text-ink">
          close
        </button>
      </div>
      <Field label={factor.kind === 'interval' ? 'Start' : 'Time'}>{(id) => <Input id={id} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="tabular" />}</Field>
      {factor.kind === 'interval' ? <Field label="End" {...(entry.endAt === undefined ? { hint: 'Still running. Set an end to close it.' } : {})}>{(id) => <Input id={id} type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} className="tabular" />}</Field> : null}
      {factor.kind === 'rating' || factor.kind === 'measure' ? <Field label={factor.kind === 'rating' ? `Value (${factor.scaleMin}–${factor.scaleMax})` : `Value${factor.unit ? ` (${factor.unit})` : ''}`}>{(id) => <Input id={id} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="tabular" />}</Field> : null}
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
