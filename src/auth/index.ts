import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'causing.token';
const listeners = new Set<() => void>();

const read = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

let current: string | null = typeof window === 'undefined' ? null : read();

const notify = () => listeners.forEach((l) => l());

export const tokenStore = {
  get: (): string | null => current,
  set: (token: string): void => {
    current = token;
    try {
      window.localStorage.setItem(STORAGE_KEY, token);
    } catch {
      // Private mode: the token lives for this tab only.
    }
    notify();
  },
  clear: (): void => {
    current = null;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    notify();
  },
  subscribe: (l: () => void): (() => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useToken = (): string | null => useSyncExternalStore(tokenStore.subscribe, tokenStore.get, () => null);
