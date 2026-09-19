import { useEffect, useMemo, useRef } from 'react';
import { HOUR } from '@shared/domain';
import { api, useAuthedMutation, useAuthedQuery, type Doc } from '@/api';
import { dayKeyOf, dayStartOf } from '@/time';
import { useData } from './data';

const STALE_MS = 3 * HOUR;

/**
 * Keeps today's random check-ins scheduled, expires stale ones, and returns the
 * one that is due right now (if any). Random moments the owner did not choose
 * are the main defence against "I only rate when I feel like it" bias.
 */
export const useCheckins = () => {
  const { settings, now } = useData();
  const dayKey = dayKeyOf(now);
  const today = useAuthedQuery(api.checkins.forDay, { dayKey });
  const ensureDay = useAuthedMutation(api.checkins.ensureDay);
  const expire = useAuthedMutation(api.checkins.expire);
  const resolve = useAuthedMutation(api.checkins.resolve);
  const scheduledFor = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (settings === undefined || today === undefined || today.length > 0 || settings.checkinsPerDay === 0) return;
    if (scheduledFor.current === dayKey) return;
    scheduledFor.current = dayKey;
    const start = Math.max(Date.now() + 5 * 60_000, dayStartOf(dayKey) + settings.wakeStartMinutes * 60_000);
    const end = dayStartOf(dayKey) + settings.wakeEndMinutes * 60_000;
    if (end - start < 30 * 60_000) return;
    const times: number[] = [];
    for (let i = 0; i < settings.checkinsPerDay; i += 1) times.push(start + Math.random() * (end - start));
    times.sort((a, b) => a - b);
    // Keep a minimum gap so two check-ins never land within 40 minutes.
    const spaced = times.filter((t, i) => i === 0 || t - (times[i - 1] ?? 0) > 40 * 60_000);
    void ensureDay({ dayKey, scheduledAts: spaced });
  }, [settings, today, dayKey, ensureDay]);

  useEffect(() => {
    void expire({ olderThan: Date.now() - STALE_MS });
  }, [expire, dayKey]);

  const due = useMemo<Doc<'checkins'> | undefined>(() => {
    if (today === undefined) return undefined;
    return today.filter((c) => c.status === 'pending' && c.scheduledAt <= now && c.scheduledAt > now - STALE_MS).sort((a, b) => a.scheduledAt - b.scheduledAt)[0];
  }, [today, now]);

  const next = useMemo(() => today?.filter((c) => c.status === 'pending' && c.scheduledAt > now).sort((a, b) => a.scheduledAt - b.scheduledAt)[0], [today, now]);

  // Local notification while the tab is alive (no push server involved).
  useEffect(() => {
    if (next === undefined || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const delay = Math.max(0, next.scheduledAt - Date.now());
    const t = window.setTimeout(() => {
      try {
        new Notification('Check-in', { body: 'A moment to rate how things are right now.', tag: `checkin-${next._id}` });
      } catch {
        // Notifications unsupported in this context.
      }
    }, delay);
    return () => window.clearTimeout(t);
  }, [next]);

  return { due, next, todays: today ?? [], resolve };
};
