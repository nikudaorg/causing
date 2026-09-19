import { DAY, HOUR } from '@shared/domain';

/** Local-calendar day key, e.g. 2026-09-19. */
export const dayKeyOf = (t: number): string => {
  const d = new Date(t);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/** Local midnight that starts the given day key. */
export const dayStartOf = (dayKey: string): number => {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime();
};

export const startOfLocalDay = (t: number): number => dayStartOf(dayKeyOf(t));

export const addDays = (dayKey: string, n: number): string => dayKeyOf(dayStartOf(dayKey) + n * DAY + 12 * HOUR);

/** Hours since local midnight, fractional. */
export const hourOfDay = (t: number): number => {
  const d = new Date(t);
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
};

export const minutesOfDay = (t: number): number => {
  const d = new Date(t);
  return d.getHours() * 60 + d.getMinutes();
};

export const formatTime = (t: number): string =>
  new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });

export const formatDay = (t: number): string =>
  new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export const formatDayLong = (t: number): string =>
  new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

export const formatDuration = (ms: number): string => {
  const totalMin = Math.round(ms / 60_000);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}m`;
};

export const formatRelative = (t: number, now: number): string => {
  const diff = now - t;
  if (Math.abs(diff) < 60_000) return 'now';
  const abs = Math.abs(diff);
  const s = abs < HOUR ? `${Math.round(abs / 60_000)}m` : abs < DAY ? `${Math.round((abs / HOUR) * 10) / 10}h` : `${Math.round(abs / DAY)}d`;
  return diff > 0 ? `${s} ago` : `in ${s}`;
};

export const formatLagHours = (h: number): string => {
  if (h < 1) return `${Math.round(h * 60)}m`;
  if (h < 24) return `${Math.round(h * 10) / 10}h`;
  return `${Math.round((h / 24) * 10) / 10}d`;
};

export const minutesToClock = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export const clockToMinutes = (clock: string): number | undefined => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(clock.trim());
  if (m === null) return undefined;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 23 || mm > 59) return undefined;
  return h * 60 + mm;
};
