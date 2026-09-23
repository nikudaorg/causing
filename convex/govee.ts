'use node';
import { v } from 'convex/values';
import { action, internalAction } from './_generated/server';
import { internal } from './_generated/api';
import { tokenMatches } from './authCore';

const BASE = 'https://openapi.api.govee.com/router/api/v1';

type GoveeDevice = { sku: string; device: string; deviceName: string; type: string; capabilities: { type: string; instance: string }[] };

const headers = (key: string) => ({ 'Content-Type': 'application/json', 'Govee-API-Key': key });

const listDevicesRaw = async (key: string): Promise<GoveeDevice[]> => {
  const res = await fetch(`${BASE}/user/devices`, { headers: headers(key) });
  if (!res.ok) throw new Error(`Govee devices: HTTP ${res.status}`);
  const body = (await res.json()) as { code?: number; message?: string; data?: GoveeDevice[] };
  if (body.code !== 200 || !Array.isArray(body.data)) throw new Error(`Govee devices: ${body.message ?? 'bad response'}`);
  return body.data;
};

const isHygrometer = (d: GoveeDevice): boolean => d.capabilities.some((c) => c.instance === 'sensorTemperature' || c.instance === 'sensorHumidity');

const readState = async (key: string, sku: string, device: string): Promise<{ temperatureF?: number; humidity?: number }> => {
  const res = await fetch(`${BASE}/device/state`, {
    method: 'POST',
    headers: headers(key),
    body: JSON.stringify({ requestId: crypto.randomUUID(), payload: { sku, device } }),
  });
  if (!res.ok) throw new Error(`Govee state: HTTP ${res.status}`);
  const body = (await res.json()) as { code?: number; msg?: string; payload?: { capabilities?: { instance: string; state?: { value?: unknown } }[] } };
  if (body.code !== 200) throw new Error(`Govee state: ${body.msg ?? 'bad response'}`);
  const out: { temperatureF?: number; humidity?: number } = {};
  for (const c of body.payload?.capabilities ?? []) {
    const raw = c.state?.value;
    const num = typeof raw === 'number' ? raw : typeof raw === 'object' && raw !== null && typeof (raw as { value?: unknown }).value === 'number' ? ((raw as { value: number }).value) : undefined;
    if (num === undefined) continue;
    if (c.instance === 'sensorTemperature') out.temperatureF = num;
    if (c.instance === 'sensorHumidity') out.humidity = num;
  }
  return out;
};

/** Devices on the account that report temperature or humidity. Used by Settings to pick one. */
export const listHygrometers = action({
  args: { token: v.string() },
  handler: async (_ctx, { token }) => {
    if (!tokenMatches(token)) throw new Error('unauthorized');
    const key = process.env.GOVEE_API_KEY ?? '';
    if (key.length === 0) return { kind: 'noKey' as const };
    const devices = (await listDevicesRaw(key)).filter(isHygrometer).map((d) => ({ sku: d.sku, device: d.device, name: d.deviceName }));
    return { kind: 'ok' as const, devices };
  },
});

/** Called by the cron every 10 minutes. Reads the chosen (or first) hygrometer and stores one 5-minute bucket per stream. */
export const poll = internalAction({
  args: {},
  handler: async (ctx) => {
    const key = process.env.GOVEE_API_KEY ?? '';
    if (key.length === 0) return;
    const chosen = await ctx.runQuery(internal.goveeState.chosenDevice, {});
    let sku: string;
    let device: string;
    let name: string;
    try {
      if (chosen !== undefined && chosen !== null) {
        [sku, device] = chosen.split('|') as [string, string];
        name = `Govee ${sku}`;
      } else {
        const first = (await listDevicesRaw(key)).find(isHygrometer);
        if (first === undefined) {
          await ctx.runMutation(internal.goveeState.record, { ok: false, message: 'No thermo-hygrometer found on this Govee account.' });
          return;
        }
        sku = first.sku;
        device = first.device;
        name = `Govee ${first.deviceName || first.sku}`;
      }
      const state = await readState(key, sku, device);
      const now = Date.now();
      const bucketStart = Math.floor(now / 300_000) * 300_000;
      const samples: { kind: 'temperature' | 'humidity'; bucketStart: number; value: number; count: number }[] = [];
      const temperatureC = state.temperatureF === undefined ? undefined : Math.round(((state.temperatureF - 32) * 5) / 9 * 10) / 10;
      if (temperatureC !== undefined) samples.push({ kind: 'temperature', bucketStart, value: temperatureC, count: 1 });
      if (state.humidity !== undefined) samples.push({ kind: 'humidity', bucketStart, value: state.humidity, count: 1 });
      if (samples.length === 0) {
        await ctx.runMutation(internal.goveeState.record, { ok: false, message: `Device ${sku} returned no temperature or humidity.` });
        return;
      }
      await ctx.runMutation(internal.device.ingest, { deviceName: name, samples, sessions: [], coveredUntil: now });
      await ctx.runMutation(internal.goveeState.record, { ok: true, message: `Read ${sku}.`, ...(temperatureC !== undefined ? { temperatureC } : {}), ...(state.humidity !== undefined ? { humidity: state.humidity } : {}) });
    } catch (err) {
      await ctx.runMutation(internal.goveeState.record, { ok: false, message: err instanceof Error ? err.message : String(err) });
    }
  },
});
