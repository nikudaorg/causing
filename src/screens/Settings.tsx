import { useEffect, useState } from 'react';
import { deviceKindSpec, deviceKinds, settingsSchema } from '@shared/domain';
import { config } from '@/app/config';
import { formatRelative } from '@/time';
import { demoFactors, generateDemoEntries } from '@/analysis';
import { useAction } from 'convex/react';
import { usePush } from '@/app/push';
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
  const { settings, factors, entries, experiments, samples, samplesReady, deviceSyncs, now, goveeStatus } = useData();
  const listHygrometers = useAction(api.govee.listHygrometers);
  const setGoveeDevice = useAuthedMutation(api.settings.setGoveeDevice);
  const [hygrometers, setHygrometers] = useState<{ kind: 'idle' } | { kind: 'busy' } | { kind: 'noKey' } | { kind: 'error'; message: string } | { kind: 'ok'; devices: { sku: string; device: string; name: string }[] }>({ kind: 'idle' });
  const save = useAuthedMutation(api.settings.save);
  const bulk = useAuthedMutation(api.admin.bulkInsert);
  const bulkEntries = useAuthedMutation(api.admin.bulkInsertEntries);
  const clearDemo = useAuthedMutation(api.admin.clearDemo);
  const clearDevice = useAuthedMutation(api.admin.clearDeviceData);
  const wipe = useAuthedMutation(api.admin.wipe);
  const checkinStats = useAuthedQuery(api.checkins.stats, {});
  const [wakeStart, setWakeStart] = useState('');
  const [wakeEnd, setWakeEnd] = useState('');
  const [perDay, setPerDay] = useState('3');
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | undefined>(undefined);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const push = usePush();
  const sendTest = useAction(api.push.sendTest);
  const pushCount = useAuthedQuery(api.pushSubs.count, {});
  const [testMsg, setTestMsg] = useState<string | undefined>(undefined);
  const [demoBusy, setDemoBusy] = useState(false);
  const demoCount = entries.filter((e) => e.source === 'demo').length;
  const deviceSleepCount = entries.filter((e) => e.source === 'device').length;
  const siteUrl = config.convexUrl.replace(/\.convex\.cloud$/, '.convex.site');
  const sampleCounts = new Map<string, number>();
  const lastBucket = new Map<string, number>();
  for (const s of samples) {
    sampleCounts.set(s.kind, (sampleCounts.get(s.kind) ?? 0) + 1);
    lastBucket.set(s.kind, Math.max(lastBucket.get(s.kind) ?? 0, s.bucketStart));
  }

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
    await save({ ...parsed.data, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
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
        <div className="border-t border-rule pt-3 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium">Push notifications</div>
              <p className="max-w-[46ch] text-[12px] text-ink-3">Check-ins arrive as real notifications, app closed or not. Enable on each phone or laptop you use. Check-ins are created on the server in your time zone{settings?.timezone ? ` (${settings.timezone})` : ''}.</p>
            </div>
            {push.state.kind === 'unsupported' ? (
              <span className="text-[12px] text-ink-3">Not supported in this browser</span>
            ) : push.state.kind === 'blocked' ? (
              <span className="text-[12px] text-ink-3">Blocked in browser settings</span>
            ) : push.state.kind === 'checking' ? (
              <span className="text-[12px] text-ink-3">Checking…</span>
            ) : push.state.kind === 'on' ? (
              <div className="flex items-center gap-2">
                <span className="text-[12px] text-status-good-ink">On for this device</span>
                <Button size="sm" onClick={() => void push.disable()}>
                  Turn off
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="primary" onClick={() => void push.enable()}>
                Enable on this device
              </Button>
            )}
          </div>
          {push.state.kind === 'error' ? (
            <p className="text-[12px] text-status-critical" role="alert">
              {push.state.message}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 text-[12px] text-ink-3 tabular">
            <span>{pushCount === undefined ? '' : `${pushCount} device${pushCount === 1 ? '' : 's'} subscribed`}</span>
            {pushCount !== undefined && pushCount > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  try {
                    const r = await sendTest({ token: tokenStore.get() ?? '' });
                    setTestMsg(`Sent to ${r.sent}, failed ${r.failed}.`);
                  } catch (e) {
                    setTestMsg(e instanceof Error ? e.message : String(e));
                  }
                }}
              >
                Send a test
              </Button>
            ) : null}
            {testMsg !== undefined ? <span>{testMsg}</span> : null}
          </div>
        </div>
      </section>

      <section className="mt-6 ruled p-4 flex flex-col gap-3">
        <div>
          <h2 className="text-[16px]">Device sync</h2>
          <p className="mt-1 text-[13px] text-ink-2">The Android companion app reads Health Connect and pushes here. Enter this site URL and your passphrase in it.</p>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[13px] font-medium text-ink-2">Site URL for the companion app</span>
          <code className="select-all rounded-sm border border-rule-hour bg-paper px-2.5 py-2 text-[13px] break-all">{siteUrl}</code>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] tabular sm:grid-cols-3">
          {deviceKinds
            .filter((k) => k !== 'sleepSession')
            .map((k) => {
              const n = sampleCounts.get(k) ?? 0;
              const last = lastBucket.get(k);
              return (
                <div key={k} className="flex flex-col border-t border-rule py-1.5">
                  <span className="text-ink-2">{deviceKindSpec[k].label}</span>
                  <span>{samplesReady ? (n === 0 ? 'nothing yet' : `${n.toLocaleString()} buckets · last ${last === undefined ? '' : formatRelative(last, now)}`) : 'loading…'}</span>
                </div>
              );
            })}
          <div className="flex flex-col border-t border-rule py-1.5">
            <span className="text-ink-2">Sleep sessions</span>
            <span>{deviceSleepCount === 0 ? 'nothing yet' : `${deviceSleepCount} spans`}</span>
          </div>
        </div>
        {deviceSyncs !== undefined && deviceSyncs.length > 0 ? (
          <ul className="text-[12px] text-ink-3 tabular">
            {deviceSyncs.map((d) => (
              <li key={d._id}>
                {d.deviceName}: last push {formatRelative(d.lastSeenAt, now)} ({d.lastPayload.samples} samples, {d.lastPayload.sessions} sessions)
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12px] text-ink-3">No device has pushed yet.</p>
        )}
        {samples.length > 0 || deviceSleepCount > 0 ? (
          <div className="flex items-center justify-between gap-2 border-t border-rule pt-3">
            <p className="text-[12px] text-ink-3">Removes every pushed bucket and device span; the next sync re-fetches the last 30 days.</p>
            <ConfirmButton label="Remove device data" confirmLabel="Remove all device data" variant="secondary" onConfirm={() => clearDevice({})} />
          </div>
        ) : null}
      </section>

      <section className="mt-6 ruled p-4 flex flex-col gap-3">
        <div>
          <h2 className="text-[16px]">Govee hygrometer</h2>
          <p className="mt-1 text-[13px] text-ink-2">
            The backend polls the Govee cloud every 10 minutes and stores room temperature (converted to °C) and humidity as device streams. Get a key in the Govee Home app (Profile → Apply for API key), then run <code className="rounded-sm bg-paper px-1">npx convex env set --prod GOVEE_API_KEY …</code>.
          </p>
        </div>
        <div className="text-[13px] tabular">
          {goveeStatus === undefined ? (
            <span className="text-ink-3">Not polled yet. Once the key is set, the first reading arrives within 10 minutes.</span>
          ) : (
            <span className={goveeStatus.ok ? 'text-ink' : 'text-status-critical'}>
              {goveeStatus.ok ? `Last reading ${formatRelative(goveeStatus.lastPollAt, now)}: ${goveeStatus.temperatureC ?? '–'} °C, ${goveeStatus.humidity ?? '–'} % humidity.` : `Last poll ${formatRelative(goveeStatus.lastPollAt, now)} failed: ${goveeStatus.message}`}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
          <span className="text-[13px] text-ink-2">Device: {settings?.goveeDevice ?? 'first hygrometer found'}</span>
          <Button
            size="sm"
            busy={hygrometers.kind === 'busy'}
            onClick={async () => {
              setHygrometers({ kind: 'busy' });
              try {
                const token = tokenStore.get() ?? '';
                const r = await listHygrometers({ token });
                setHygrometers(r.kind === 'noKey' ? { kind: 'noKey' } : { kind: 'ok', devices: r.devices });
              } catch (e) {
                setHygrometers({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
              }
            }}
          >
            Find devices
          </Button>
          {hygrometers.kind === 'noKey' ? <span className="text-[12px] text-ink-3">GOVEE_API_KEY is not set on this deployment.</span> : null}
          {hygrometers.kind === 'error' ? <span className="text-[12px] text-status-critical">{hygrometers.message}</span> : null}
          {hygrometers.kind === 'ok' && hygrometers.devices.length === 0 ? <span className="text-[12px] text-ink-3">No temperature or humidity device on this account.</span> : null}
        </div>
        {hygrometers.kind === 'ok' && hygrometers.devices.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {hygrometers.devices.map((d) => {
              const id = `${d.sku}|${d.device}`;
              const on = settings?.goveeDevice === id;
              return (
                <li key={id} className="flex items-center justify-between gap-2 text-[13px]">
                  <span>
                    {d.name || d.sku} <span className="text-ink-3">{d.sku}</span>
                  </span>
                  <Button size="sm" variant={on ? 'primary' : 'secondary'} onClick={() => void setGoveeDevice({ goveeDevice: id })}>
                    {on ? 'Selected' : 'Use this one'}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : null}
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
