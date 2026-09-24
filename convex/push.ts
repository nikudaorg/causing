'use node';
import { v } from 'convex/values';
import webpush from 'web-push';
import { action, internalAction, type ActionCtx } from './_generated/server';
import { internal } from './_generated/api';
import { tokenMatches } from './authCore';

type Payload = { title: string; body: string; tag: string; url: string };

const vapid = () => {
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? '';
  const privateKey = process.env.VAPID_PRIVATE_KEY ?? '';
  const subject = process.env.VAPID_SUBJECT ?? 'mailto:owner@example.com';
  if (publicKey.length === 0 || privateKey.length === 0) return undefined;
  return { publicKey, privateKey, subject };
};

/** Send one payload to every subscription; prune the ones the push service says are gone. */
const sendToAll = async (ctx: ActionCtx, payload: Payload): Promise<{ sent: number; failed: number }> => {
  const keys = vapid();
  if (keys === undefined) return { sent: 0, failed: 0 };
  const subs = await ctx.runQuery(internal.pushSubs.all, {});
  let sent = 0;
  let failed = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { vapidDetails: keys, TTL: 3 * 3600, urgency: 'high' });
      sent += 1;
      await ctx.runMutation(internal.pushSubs.markResult, { endpoint: s.endpoint, ok: true, gone: false });
    } catch (err) {
      failed += 1;
      const status = (err as { statusCode?: number }).statusCode;
      await ctx.runMutation(internal.pushSubs.markResult, { endpoint: s.endpoint, ok: false, gone: status === 404 || status === 410 });
    }
  }
  return { sent, failed };
};

/** Scheduled at each check-in's moment; skips check-ins already answered or skipped. */
export const sendCheckin = internalAction({
  args: { checkinId: v.id('checkins') },
  handler: async (ctx, { checkinId }) => {
    const pending = await ctx.runQuery(internal.pushSubs.checkinIsPending, { checkinId });
    if (!pending) {
      console.log(`sendCheckin ${checkinId}: already resolved, not sending`);
      return;
    }
    const r = await sendToAll(ctx, { title: 'Check-in', body: 'A moment to rate how things are right now.', tag: `checkin-${checkinId}`, url: '/' });
    console.log(`sendCheckin ${checkinId}: sent ${r.sent}, failed ${r.failed}`);
  },
});

export const sendTest = action({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (!tokenMatches(token)) throw new Error('unauthorized');
    return sendToAll(ctx, { title: 'Causing', body: 'Push works on this device.', tag: 'test', url: '/settings' });
  },
});
