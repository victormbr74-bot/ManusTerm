import { invoke } from '@tauri-apps/api/core';

declare global {
  interface Window { __MANUSTERM_PORTABLE_PREFS__?: boolean }
}

export const portablePreferenceError = 'manusterm:portable-preferences-error';
let portableValues: Map<string, string> | undefined;
let pending = Promise.resolve();

export async function loadPortablePreferences() {
  if (!window.__MANUSTERM_PORTABLE_PREFS__) return;
  const entries = await invoke<Record<string, string>>('portable_preferences_read');
  portableValues = new Map(Object.entries(entries));
}

export function storedPreference(key: string) {
  return portableValues ? portableValues.get(key) ?? null : localStorage.getItem(key);
}

export function storePreference(key: string, value: string | null) {
  if (!portableValues) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return;
  }
  if (storedPreference(key) === value) return;
  if (value === null) portableValues.delete(key);
  else portableValues.set(key, value);
  pending = pending.then(() => invoke<void>('portable_preferences_write', { key, value })).catch(() => {
    window.dispatchEvent(new Event(portablePreferenceError));
  });
}
