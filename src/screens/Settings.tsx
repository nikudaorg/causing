import { useEffect, useState } from 'react';
import { settingsSchema } from '@shared/domain';
import { demoFactors, generateDemoEntries } from '@/analysis';
import { api, useAuthedMutation, useAuthedQuery } from '@/api';
import { tokenStore } from '@/auth';
import { useData } from '@/app/data';
import { clockToMinutes, minutesToClock, startOfLocalDay } from '@/time';
import { Button, ConfirmButton, Field, Input, Kicker, Segmented, cx } from '@/ui';

type Theme = 'system' | 'light' | 'dark';
const THEME_KEY = 'causing.theme';
const readTheme = (): Theme => {
  const v = window.localStorage.getItem(THEME_KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
};
export const applyTheme = (t: Theme) => {
  if (t === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
};
if (typeof document !== 'undefined') applyTheme(readTheme());

export const SettingsScreen = () => {
  const { settings, factors, entries, experiments } = useData();
  const save = useAuthedMutation(api.settings.save);
  const bulk = useAuthedMutation(api.admin.bulkInsert);
  const bulkEntries = useAuthedMutation(api.admin.bulkInsertEntries);
  const clearDemo = useAuthedMutation(api.admin.clearDemo);
  const wipe = useAuthedMutation(api.admin.wipe);
  const checkinStats = useAuthedQuery(api.checkins.stats, {});
  const [wakeStart, setWakeStart] = useState('');
  const [wakeEnd, setWakeEnd] = useState('');
  const [perDay, setPerDay] = useState('3');
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | undefined>(undefined);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [notif, setNotif] = useState<NotificationPermission | 'unsupported'>(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const [demoBusy, setDemoBusy] = useState(false);
  const demoCount = entries.filter((e) => e.source === 'demo').length;

  useEffect(() => {
    if (settings === undefined) return;
    setWakeStart(minutesToClock(settings.wakeStartMinutes));
    setWakeEnd(minutesToClock(settings.wakeEndMinutes));
    setPerDay(String(settings.checkinsPerDay));
  }, [settings]);

  const submit = async () => {
    const s = clockToMinutes(wakeStart);
    const e = clockToMinutes(wakeEnd);
    if (s === undefined || e === undefined) return setErr('Times must look like 08:30.');
    const parsed = settingsSchema.safeParse({ wakeStartMinutes: s, wakeEndMinutes: e, checkinsPerDay: Number(perDay) });
    if (!parsed.success) return setErr('Check-ins per day must be 0–8.');
    if (parsed.data.wakeEndMinutes <= parsed.data.wakeStartMinutes) return setErr('The day must end after it starts.');
    setErr(undefined);
    await save(parsed.data);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2000);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), factors, entries, experiments }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `causing-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const loadDemo = async () => {
    setDemoBusy(true);
    try {
      const demo = generateDemoEntries({ days: 90, endDayStart: startOfLocalDay(Date.now()) - 24 * 3_600_000 });
      const ids = await bulk({ factors: [...demoFactors], entries: [] });
      const rows = demo.map((e) => {
        const factorId = ids[e.factorIndex];
        if (factorId === undefined) throw new Error('bad demo factor index');
        return { factorId, at: e.at, recordedAt: e.recordedAt, source: 'demo' as const, ...(e.endAt !== undefined ? { endAt: e.endAt } : {}), ...(e.value !== undefined ? { value: e.value } : {}) };
      });
      for (let i = 0; i < rows.length; i += 400) await bulkEntries({ entries: rows.slice(i, i + 400) });
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <div className="max-w-[560px]">
      <header>
        <Kicker>Settings</Kicker>
        <h1 className="mt-1 text-[22px]">Rhythm, check-ins, data</h1>
      </header>

      <section className="mt-6 ruled p-4 flex flex-col gap-4">
        <div>
          <h2 className="text-[16px]">Waking window and check-ins</h2>
          <p className="mt-1 text-[13px] text-ink-2">Random check-ins land inside this window. They ask the ratings marked “ask at check-ins”, at moments you did not choose.</p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Day starts">{(id) => <Input id={id} value={wakeStart} onChange={(e) => setWakeStart(e.target.value)} placeholder="08:00" inputMode="numeric" className="tabular" />}</Field>
          <Field label="Day ends">{(id) => <Input id={id} value={wakeEnd} onChange={(e) => setWakeEnd(e.target.value)} placeholder="23:00" inputMode="numeric" className="tabular" />}</Field>
          <Field label="Check-ins/day">{(id) => <Input id={id} type="number" min={0} max={8} value={perDay} onChange={(e) => setPerDay(e.target.value)} className="tabular" />}</Field>
        </div>
        {err !== undefined ? (
          <p className="text-[12px] text-status-critical" role="alert">
            {err}
          </p>
        ) : null}
        <div className="flex items-center justify-between">
          <span className="text-[12px] text-ink-3 tabular">{checkinStats !== undefined ? `${checkinStats.done} answered · ${checkinStats.skipped} skipped · ${checkinStats.missed} missed` : ''}</span>
          <Button variant="primary" onClick={() => void submit()}>
            {saved ? 'Saved' : 'Save'}
          </Button>
        </div>
        <div className="border-t border-rule pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium">Notifications</div>
              <p className="text-[12px] text-ink-3">Fires while the app is open in a tab. There is no push server yet, so a closed app stays silent.</p>
            </div>
            {notif === 'unsupported' ? (
              <span className="text-[12px] text-ink-3">Not supported here</span>
            ) : notif === 'granted' ? (
              <span className="text-[12px] text-status-good-ink">Allowed</span>
            ) : notif === 'denied' ? (
              <span className="text-[12px] text-ink-3">Blocked in browser settings</span>
            ) : (
              <Button size="sm" onClick={() => void Notification.requestPermission().then(setNotif)}>
                Allow
              </Button>
            )}
          </div>
        </div>
      </section>

      <section className="mt-6 ruled p-4 flex flex-col gap-3">
        <h2 className="text-[16px]">Appearance</h2>
        <Segmented
          value={theme}
          ariaLabel="Theme"
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          onChange={(t) => {
            setTheme(t);
            window.localStorage.setItem(THEME_KEY, t);
            applyTheme(t);
          }}
        />
      </section>

      <section className="mt-6 ruled p-4 flex flex-col gap-4">
        <h2 className="text-[16px]">Data</h2>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-medium">Export</div>
            <p className="text-[12px] text-ink-3 tabular">
              {entries.length.toLocaleString()} entries, {(factors ?? []).length} factors, {(experiments ?? []).length} experiments as JSON.
            </p>
          </div>
          <Button size="sm" onClick={exportJson}>
            Download JSON
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3">
          <div>
            <div className="font-medium">Demo data</div>
            <p className="max-w-[40ch] text-[12px] text-ink-3">Ninety synthetic days with planted effects, to see what findings look like. Labelled as demo; remove it before trusting anything.</p>
          </div>
          {demoCount > 0 ? (
            <ConfirmButton label={`Remove ${demoCount.toLocaleString()} demo entries`} confirmLabel="Remove demo entries" variant="secondary" onConfirm={() => clearDemo({}).then(() => undefined)} />
          ) : (
            <Button size="sm" busy={demoBusy} onClick={() => void loadDemo()}>
              Load demo data
            </Button>
          )}
        </div>
        <div className={cx('flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3')}>
          <div>
            <div className="font-medium">Delete everything</div>
            <p className="text-[12px] text-ink-3">Factors, entries, check-ins, experiments. Export first.</p>
          </div>
          <ConfirmButton label="Delete all data" confirmLabel="Yes, delete all" onConfirm={() => wipe({}).then(() => undefined)} />
        </div>
      </section>

      <section className="mt-6 ruled p-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-medium">Signed in on this browser</div>
          <p className="text-[12px] text-ink-3">Signing out forgets the passphrase here only.</p>
        </div>
        <Button size="sm" onClick={() => tokenStore.clear()}>
          Sign out
        </Button>
      </section>
    </div>
  );
};
