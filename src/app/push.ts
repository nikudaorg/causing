import { useCallback, useEffect, useState } from 'react';
import { api, useAuthedMutation, useAuthedQuery } from '@/api';

const urlBase64ToUint8Array = (base64: string): Uint8Array<ArrayBuffer> => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
};

export type PushState =
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'blocked' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'off' }
  | { readonly kind: 'on'; readonly endpoint: string }
  | { readonly kind: 'error'; readonly message: string };

/** Web Push on this device: subscribe through the service worker and register the subscription with the backend. */
export const usePush = () => {
  const publicKey = useAuthedQuery(api.pushSubs.publicKey, {});
  const subscribe = useAuthedMutation(api.pushSubs.subscribe);
  const unsubscribe = useAuthedMutation(api.pushSubs.unsubscribe);
  const [state, setState] = useState<PushState>({ kind: 'checking' });
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const refresh = useCallback(async () => {
    if (!supported) return setState({ kind: 'unsupported' });
    if (Notification.permission === 'denied') return setState({ kind: 'blocked' });
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    setState(sub ? { kind: 'on', endpoint: sub.endpoint } : { kind: 'off' });
  }, [supported]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enable = useCallback(async () => {
    if (!supported) return;
    if (publicKey === undefined || publicKey === '') return setState({ kind: 'error', message: 'The backend has no VAPID key yet.' });
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return setState({ kind: 'blocked' });
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }));
      const json = sub.toJSON();
      const p256dh = json.keys?.p256dh;
      const auth = json.keys?.auth;
      if (p256dh === undefined || auth === undefined) return setState({ kind: 'error', message: 'The browser returned an incomplete subscription.' });
      await subscribe({ endpoint: sub.endpoint, p256dh, auth, userAgent: navigator.userAgent.slice(0, 200) });
      setState({ kind: 'on', endpoint: sub.endpoint });
    } catch (e) {
      setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }, [supported, publicKey, subscribe]);

  const disable = useCallback(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await unsubscribe({ endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
    setState({ kind: 'off' });
  }, [unsubscribe]);

  return { state, enable, disable, refresh };
};
