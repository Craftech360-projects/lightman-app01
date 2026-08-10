/**
 * Human labels for device status. Lives apart from Status.tsx so that file
 * exports components only (react-refresh requires it).
 *
 * Two vocabularies land here. `Device['status']` is the connectivity answer —
 * can we reach the machine — and is only online | offline | error today.
 * `DeviceSyncPhase` (stores/deviceSync.ts) answers something different: what is
 * the screen actually doing with the config we pushed. Both are typed as a
 * loose Record with a fallback at the call site, so a status added server-side
 * degrades to its raw string rather than rendering a blank badge.
 */
export const STATUS_LABEL: Record<string, string> = {
  // Connectivity
  online: 'Online',
  offline: 'Offline',
  error: 'Error',
  warning: 'Warning',
  restarting: 'Restarting',
  updating: 'Updating',
  scheduled_off: 'Scheduled off',
  /** A child device whose parent PC is powered down. Not a fault. */
  unavailable: 'Parent off',

  // Sync phases
  idle: 'Idle',
  syncing: 'Syncing',
  rendering: 'Rendering',
  live: 'Live on screen',
  waiting: 'Agent offline',
  failed: 'Sync failed',
};

/** Status -> the `.badge` modifier class that carries its severity. */
export const STATUS_BADGE: Record<string, string> = {
  online: 'ok',
  live: 'ok',
  offline: 'bad',
  failed: 'bad',
  error: 'warn',
  warning: 'warn',
  restarting: 'info',
  updating: 'info',
  syncing: 'info',
  rendering: 'info',
  idle: 'muted',
  waiting: 'muted',
  unavailable: 'muted',
  scheduled_off: 'muted',
};

export function statusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status;
}

export function statusBadge(status: string): string {
  return STATUS_BADGE[status] ?? 'muted';
}
