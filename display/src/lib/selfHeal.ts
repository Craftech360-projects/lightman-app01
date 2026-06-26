'use client';

import { logger } from './logger';

// Persisted in sessionStorage (survives location.reload() within the same tab)
// so the rate-limit/backoff is enforced ACROSS reloads — an in-memory limiter
// would reset on every reload and could not stop a hot reload-loop against a
// persistent fault (e.g. the content server being down).
const STORAGE_KEY = 'lightman_selfheal_reloads';

const BASE_INTERVAL_MS = 90_000;       // min gap before the first repeat reload
const MAX_INTERVAL_MS = 30 * 60_000;   // cap on the backoff gap (30 min)
const WINDOW_MS = 60 * 60_000;         // rolling window for counting reloads (1 h)
const MAX_RELOADS_IN_WINDOW = 6;       // give up entirely after this many in the window
const RELOAD_DELAY_MS = 500;           // brief delay so logs can flush before navigation

function readHistory(): number[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((n): n is number => typeof n === 'number');
  } catch {
    return [];
  }
}

function writeHistory(times: number[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(times));
  } catch {
    // sessionStorage unavailable — proceed without cross-reload persistence.
  }
}

let reloadScheduled = false;

/**
 * Request a full page reload to recover from an unrecoverable display fault
 * (e.g. a video that froze and could not be restarted in place).
 *
 * Rate-limited with exponential backoff and persisted across reloads, so a
 * persistent fault backs off and eventually gives up instead of hot-looping.
 * Safe to call frequently and from multiple call sites.
 *
 * @returns true if a reload was triggered, false if suppressed by the limiter.
 */
export function requestSelfReload(reason: string): boolean {
  if (typeof window === 'undefined') return false;
  if (reloadScheduled) return false;

  const now = Date.now();
  const history = readHistory().filter((t) => now - t < WINDOW_MS);
  const last = history.length > 0 ? history[history.length - 1] : 0;

  // Reloading clearly isn't fixing it — stop and let the nightly power cycle
  // (or the agent backstop) recover, rather than reloading forever.
  if (history.length >= MAX_RELOADS_IN_WINDOW) {
    logger.error(`[selfHeal] Suppressing reload after ${history.length} in the last hour: ${reason}`);
    console.warn(`[selfHeal] Giving up after ${history.length} reloads this hour — ${reason}`);
    return false;
  }

  // Exponential backoff: each recent reload widens the required gap.
  const requiredGap = Math.min(BASE_INTERVAL_MS * Math.pow(2, history.length), MAX_INTERVAL_MS);
  if (last && now - last < requiredGap) {
    const waitS = Math.round((requiredGap - (now - last)) / 1000);
    console.warn(`[selfHeal] Reload throttled (${waitS}s remaining) — ${reason}`);
    return false;
  }

  history.push(now);
  writeHistory(history);
  reloadScheduled = true;

  logger.warn(`[selfHeal] Reloading page to recover: ${reason}`);
  console.warn(`[selfHeal] Reloading page to recover: ${reason}`);

  window.setTimeout(() => {
    try {
      window.location.reload();
    } catch {
      // Nothing more we can do.
    }
  }, RELOAD_DELAY_MS);

  return true;
}
