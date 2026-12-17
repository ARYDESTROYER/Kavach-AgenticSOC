/**
 * useOnline: the browser's own online signal (Round 20 CHATUI D23, SPEC 5.8):
 * `navigator.onLine` at mount, then the window's `online` and `offline` events. A hint
 * only (a seeded Demo on the same machine answers with the network off, a captive network
 * reads as online): the chat never blocks Send on it and never sends anything by itself.
 */
import * as React from 'react';

function readOnline(): boolean {
  return typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean' ? true : navigator.onLine;
}

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

export function useOnline(): boolean {
  return React.useSyncExternalStore(subscribe, readOnline, () => true);
}
