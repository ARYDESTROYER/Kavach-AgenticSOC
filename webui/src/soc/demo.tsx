/**
 * Demo mode React context for the SOC console (Round-2 Wave 5).
 *
 * A single, app-wide source of truth for the demo tenant state (off | seeded |
 * live). It polls GET /api/demo/status on an interval and re-fetches on demand
 * (after enable/reset/disable, or on navigation) so every surface (the shell's
 * top-bar demo chip, the SAMPLE badge on demo rows, the "(simulated)" cost suffix,
 * the muted health chip, and the destructive-action guard) reflects the live state.
 *
 * BACK-COMPAT / ISOLATION: when demo is OFF (the default) every value here is inert:
 * `active` is false, `useDemoGuard()` returns "not guarded", and nothing renders. A
 * failed status fetch is swallowed (treated as OFF) so a backend without the demo
 * endpoints (or auth without the grant) never breaks the console. That OFF stand-in
 * (also the value before the first read lands) is marked `confirmed: false`: it is no
 * answer, so a consumer that must tell "Demo left" from "the read failed" (the chat's
 * caches, `chat/demo-identity.ts`) ignores it. Synthetic data is a backend concern;
 * this context only reads NON-secret status metadata.
 *
 * SIGNED OUT: the status needs a session, so it is read (and polled) only while
 * `useSessionKey()` names one. The sign-in page sends no status request; signing in
 * reads it at once; signing out, or another person signing in, returns to the OFF
 * stand-in and drops any reply still in flight from the session that ended.
 */
import * as React from 'react';
import { api } from '@/lib/api';
import type { DemoStatus } from '@/lib/types';
import { useSessionKey } from './session-key';

/** Poll cadence for the demo status (ms). Cheap GET; demo is a rare, opt-in state. */
const POLL_MS = 20_000;

const OFF: DemoStatus = { mode: 'off', active: false, run_id: null };

/**
 * The last demo answer this browser saw (Round 19 INT, SRC 13): a layout hint only, so the
 * top bar draws the chips a reload will end up with (the Demo chip, or the health pill it
 * mutes) before the first read lands, and the header does not shift. Never a security or
 * write decision: `active` stays the read's answer. Read and written defensively (a private
 * window, blocked storage): without it the hint is off.
 */
const DEMO_HINT_KEY = 'soc.demo.active-hint';

function readDemoHint(): boolean {
  try {
    return window.localStorage.getItem(DEMO_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDemoHint(active: boolean): void {
  try {
    window.localStorage.setItem(DEMO_HINT_KEY, active ? '1' : '0');
  } catch {
    /* storage refused: the next load guesses off */
  }
}

export interface DemoContextValue {
  /** The live demo status (defaults to an OFF stub before the first fetch). */
  status: DemoStatus;
  /** True when the demo tenant is active (mode !== 'off'). */
  active: boolean;
  /** Whether this session's first status read is still pending (also while signed out). */
  loading: boolean;
  /**
   * Layout only: `active` once a read landed, else the last answer this browser saw. The
   * top bar reserves the chips with it so a reload does not shift the header; nothing that
   * gates an action reads it.
   */
  expected?: boolean;
  /**
   * False while `status` is the OFF stand-in, not an answer: before the first read lands
   * and after a failed read (a network blip, a 502/503, a 429, no grant). True when it
   * came from a read. Absent outside a provider, where the inert OFF value is the answer.
   */
  confirmed?: boolean;
  /**
   * Re-fetch GET /api/demo/status now (call after enable/reset/disable + on nav). Without
   * a session it sends nothing and resolves to the OFF stand-in.
   */
  refresh: () => Promise<DemoStatus>;
}

const DemoContext = React.createContext<DemoContextValue | null>(null);

/** True when a status indicates the demo tenant is active. */
export function isDemoActive(status: DemoStatus | null | undefined): boolean {
  if (!status) return false;
  if (typeof status.active === 'boolean') return status.active;
  return status.mode !== 'off';
}

export const DemoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const sessionKey = useSessionKey();
  // The last answer of this session's reads; null while none has landed (`loading`).
  const [status, setStatus] = React.useState<DemoStatus | null>(null);
  // Read once per provider: the guess for the first frames, until a read answers.
  const [hint] = React.useState(readDemoHint);
  // The read session a reply belongs to: null without a session and after unmount, so
  // nothing is requested then and a reply from an ended session never lands.
  const sessionRef = React.useRef<object | null>(null);

  const refresh = React.useCallback(async (): Promise<DemoStatus> => {
    const session = sessionRef.current;
    let next = OFF;
    if (session) {
      try {
        next = await api.demo.status();
      } catch {
        // No demo endpoint / no grant / backend down: the OFF stand-in (inert).
      }
      if (sessionRef.current === session) {
        setStatus(next);
        // Only a real answer teaches the next load (the OFF stand-in of a failed read does not).
        if (next !== OFF) writeDemoHint(isDemoActive(next));
      }
    }
    return next;
  }, []);

  React.useEffect(() => {
    if (sessionKey === null) return undefined;
    sessionRef.current = {};
    void refresh();
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => {
      sessionRef.current = null;
      clearInterval(t);
      // The session ended: the next one starts from the OFF stand-in (no answer yet).
      setStatus(null);
    };
  }, [sessionKey, refresh]);

  const value = React.useMemo<DemoContextValue>(
    () => ({
      status: status ?? OFF,
      active: isDemoActive(status),
      loading: !status,
      confirmed: !!status && status !== OFF,
      expected: status ? isDemoActive(status) : hint,
      refresh,
    }),
    [status, hint, refresh],
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
};

/**
 * Access the demo context. Returns an inert OFF value when used outside a provider
 * (so leaf components, e.g. badges in isolated tests, never throw). Surfaces that
 * own demo controls should still be mounted under <DemoProvider>.
 */
export function useDemo(): DemoContextValue {
  const ctx = React.useContext(DemoContext);
  if (ctx) return ctx;
  return { status: OFF, active: false, loading: false, expected: false, refresh: async () => OFF };
}

export interface DemoGuard {
  /** True while the demo tenant is active (so real-write actions must be blocked). */
  active: boolean;
  /** True when a real-destructive action should be DISABLED right now. */
  disabled: boolean;
  /** A tooltip/aria reason to show on a disabled control. */
  reason: string;
}

/**
 * Gate a real-destructive action (running a real connector, changing live policy,
 * sending real notifications, …) while demo mode is active. In demo, such actions
 * would touch REAL stores/sources and must be disabled with an explanatory tooltip;
 * when demo is off the guard is fully inert.
 *
 * Usage: wire `disabled`/`reason` onto the trigger's disabled + title/aria-disabled:
 *   const guard = useDemoGuard();
 *   <Button
 *     disabled={guard.disabled}
 *     aria-disabled={guard.disabled || undefined}
 *     title={guard.disabled ? guard.reason : undefined}
 *     onClick={guard.disabled ? undefined : run}
 *   >Run</Button>
 */
export function useDemoGuard(): DemoGuard {
  const { active } = useDemo();
  return React.useMemo<DemoGuard>(() => {
    const reason = 'Not available in Demo mode, which blocks real actions.';
    return {
      active,
      disabled: active,
      reason,
    };
  }, [active]);
}
