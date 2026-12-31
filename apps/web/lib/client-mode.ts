'use client';
import { useSyncExternalStore } from 'react';

// Only a hint for the menu. What each person can open is always decided by the API.
const key = 'orbe.client';
const listeners = new Set<() => void>();
function store(value: boolean) {
  if ((localStorage.getItem(key) === '1') === value) return;
  if (value) localStorage.setItem(key, '1'); else localStorage.removeItem(key);
  for (const notify of listeners) notify();
}
export const noteMemberships = (memberships: readonly {client?: boolean}[]) => store(memberships.length > 0 && memberships.every(m => m.client));
export const forgetClientOnly = () => store(false);
const subscribe = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify); }; };
export const useClientOnly = () => useSyncExternalStore(subscribe, () => localStorage.getItem(key) === '1', () => false);
