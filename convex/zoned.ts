// Local-time arithmetic for an IANA zone without a date library.

const partsOf = (t: number, timeZone: string): { y: number; m: number; d: number; h: number; min: number } => {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const map: Record<string, number> = {};
  for (const p of fmt.formatToParts(new Date(t))) if (p.type !== 'literal') map[p.type] = Number(p.value);
  return { y: map.year ?? 1970, m: map.month ?? 1, d: map.day ?? 1, h: map.hour ?? 0, min: map.minute ?? 0 };
};

/** yyyy-mm-dd of the instant in the zone. */
export const zonedDayKey = (t: number, timeZone: string): string => {
  const p = partsOf(t, timeZone);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
};

/** The instant at `minutesOfDay` on `dayKey` in the zone (DST handled by a two-step offset correction). */
export const zonedInstant = (dayKey: string, minutesOfDay: number, timeZone: string): number => {
  const [y, m, d] = dayKey.split('-').map(Number) as [number, number, number];
  let guess = Date.UTC(y, m - 1, d, Math.floor(minutesOfDay / 60), minutesOfDay % 60);
  for (let i = 0; i < 2; i += 1) {
    const p = partsOf(guess, timeZone);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    const target = Date.UTC(y, m - 1, d, Math.floor(minutesOfDay / 60), minutesOfDay % 60);
    guess += target - asUtc;
  }
  return guess;
};
