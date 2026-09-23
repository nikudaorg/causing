import { useMemo } from 'react';
import { HOUR, formatAmounts } from '@shared/domain';
import type { Entry, Factor } from '@/app/data';
import { formatDuration, formatTime } from '@/time';
import { cx, kindGlyph } from '@/ui';

const ROW = 22;

type Placed = {
  readonly entry: Entry;
  readonly factor: Factor;
  readonly tickY: number;
  readonly labelY: number;
  readonly endY: number | undefined;
};

/**
 * One day drawn as a ruled strip: time runs down, hour rules across, entries
 * as ticks with labels, spans as bars. The now-rule is the express red line.
 */
export const DayStrip = ({
  dayStart,
  entries,
  factors,
  now,
  wakeStartMinutes,
  onSelect,
  selectedId,
  highlightId,
  window,
  maskValues,
  pxPerHour = 40,
}: {
  dayStart: number;
  entries: readonly Entry[];
  factors: ReadonlyMap<string, Factor>;
  now: number;
  wakeStartMinutes: number;
  onSelect?: (entry: Entry) => void;
  selectedId?: string;
  highlightId?: string;
  /** Restrict the visible range (e.g. the last few hours on the Log screen). */
  window?: { from: number; to: number };
  /** Factor ids whose values must not be shown (blind rating). */
  maskValues?: ReadonlySet<string>;
  pxPerHour?: number;
}) => {
  const isToday = now >= dayStart && now < dayStart + 24 * HOUR;
  const sorted = useMemo(() => [...entries].filter((e) => window === undefined || (e.endAt ?? e.at) >= window.from).sort((a, b) => a.at - b.at), [entries, window]);
  const firstT = sorted[0]?.at;
  const lastT = sorted.reduce((m, e) => Math.max(m, e.endAt ?? e.at), 0);
  const loAuto = Math.floor(Math.min(firstT ?? Infinity, dayStart + wakeStartMinutes * 60_000, isToday ? now : Infinity) / HOUR) * HOUR - HOUR;
  const hiAuto = Math.min(dayStart + 24 * HOUR, Math.ceil(Math.max(lastT, isToday ? now : 0, loAuto + 3 * HOUR) / HOUR) * HOUR + HOUR);
  const lo = window === undefined ? loAuto : Math.max(dayStart, Math.floor(window.from / HOUR) * HOUR);
  const hi = window === undefined ? hiAuto : Math.min(dayStart + 24 * HOUR, Math.ceil(window.to / HOUR) * HOUR);
  const yOf = (t: number) => ((t - lo) / HOUR) * pxPerHour;

  const placed = useMemo<Placed[]>(() => {
    const out: Placed[] = [];
    let cursor = -Infinity;
    for (const e of sorted) {
      const factor = factors.get(e.factorId);
      if (factor === undefined) continue;
      const tickY = yOf(Math.max(e.at, lo));
      const labelY = Math.max(tickY, cursor + ROW);
      cursor = labelY;
      out.push({ entry: e, factor, tickY, labelY, endY: e.endAt === undefined ? undefined : yOf(e.endAt) });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, factors, lo]);

  const height = Math.max(yOf(hi), (placed[placed.length - 1]?.labelY ?? 0) + ROW) + 8;
  const hours: number[] = [];
  for (let t = Math.ceil(lo / HOUR) * HOUR; t <= hi; t += HOUR) hours.push(t);

  return (
    <div className="relative select-none" style={{ height }}>
      {hours.map((t) => {
        const h = new Date(t).getHours();
        const major = h === 0 || h === 12;
        return (
          <div key={t} className="absolute inset-x-0 flex items-center" style={{ top: yOf(t) }}>
            <span className="w-11 shrink-0 pr-2 text-right grid-label text-[11px] text-ink-3 tabular -translate-y-1/2">{String(h).padStart(2, '0')}</span>
            <span className="h-px flex-1" style={{ background: major ? 'var(--rule-day)' : 'var(--rule-hour)' }} />
          </div>
        );
      })}
      {hours.slice(0, -1).map((t) => (
        <div key={`${t}-half`} className="absolute left-11 right-0 h-px" style={{ top: yOf(t + HOUR / 2), background: 'var(--rule)' }} />
      ))}
      {isToday && now >= lo && now <= hi ? (
        <div className="absolute left-11 right-0 z-10 flex items-center" style={{ top: yOf(now) }}>
          <span className="-ml-1.5 size-0 border-y-[4px] border-l-[6px] border-y-transparent border-l-express" aria-hidden />
          <span className="h-0.5 flex-1 bg-express" />
          <span className="kicker ml-1 text-[10px] text-express-ink tabular -translate-y-1/2">now</span>
        </div>
      ) : null}
      {placed.map(({ entry, factor, tickY, labelY, endY }) => {
        const selected = selectedId === entry._id;
        const isOpen = factor.kind === 'interval' && entry.endAt === undefined;
        const spanEnd = endY ?? (isOpen && isToday ? yOf(now) : undefined);
        const masked = maskValues?.has(factor._id) ?? false;
        const amountText = formatAmounts(entry.amounts, factor.amounts);
        const text =
          factor.kind === 'rating' || factor.kind === 'measure'
            ? masked
              ? `${factor.name} · hidden while rating`
              : `${factor.name} ${entry.value ?? ''}${factor.unit ? ` ${factor.unit}` : factor.kind === 'rating' ? `/${factor.scaleMax}` : ''}`
            : factor.kind === 'interval'
              ? `${factor.name}${entry.endAt !== undefined ? ` · ${formatDuration(entry.endAt - entry.at)}` : isOpen ? ' · running' : ''}${amountText ? ` · ${amountText}` : ''}`
              : `${factor.name}${amountText ? ` · ${amountText}` : ''}`;
        return (
          <div key={entry._id} className={cx('absolute left-11 right-0', highlightId === entry._id ? 'anim-land' : '')} style={{ top: 0 }}>
            {spanEnd !== undefined ? <span className={cx('absolute left-0 w-[3px] rounded-full', isOpen ? 'bg-express express-live' : 'bg-ink-2')} style={{ top: tickY, height: Math.max(3, Math.min(spanEnd, yOf(hi)) - tickY) }} aria-hidden /> : null}
            <span className="absolute left-0 h-px w-3 bg-ink" style={{ top: tickY }} aria-hidden />
            {labelY - tickY > 2 ? <span className="absolute left-3 w-px bg-rule-hour" style={{ top: tickY, height: labelY - tickY }} aria-hidden /> : null}
            <button
              type="button"
              onClick={onSelect === undefined ? undefined : () => onSelect(entry)}
              className={cx(
                'absolute left-4 flex h-[22px] max-w-[calc(100%-16px)] -translate-y-1/2 items-center gap-1.5 rounded-sm pl-1.5 pr-2 text-left text-[13px] transition-colors duration-(--dur) before:absolute before:-inset-y-2 before:inset-x-0 before:content-[""]',
                onSelect === undefined ? 'cursor-default' : 'hover:bg-wash',
                selected ? 'bg-wash ring-1 ring-ink' : '',
              )}
              style={{ top: labelY }}
              aria-label={`${text} at ${formatTime(entry.at)}`}
            >
              <span className="text-[9px] text-ink-3" aria-hidden>
                {kindGlyph[factor.kind]}
              </span>
              <span className="truncate">{text}</span>
              <span className="text-[11px] text-ink-3 tabular">{formatTime(entry.at)}</span>
              {entry.note !== undefined && entry.note.length > 0 ? (
                <span className="text-[11px] text-ink-3" aria-label="has note">
                  ¶
                </span>
              ) : null}
            </button>
          </div>
        );
      })}
      {placed.length === 0 ? <p className="absolute left-14 top-2 text-[12px] text-ink-2">Nothing logged{isToday ? (window === undefined ? ' yet today' : ' in the last few hours') : ' this day'}.</p> : null}
    </div>
  );
};
