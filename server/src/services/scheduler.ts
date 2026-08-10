import cron from 'node-cron';
import crypto from 'crypto';
import { getDb } from '../lib/db.js';
import { broadcastToDevices, sendToDevice } from './displayWs.js';
import { sendCommandToAgent } from './agentWs.js';
import { pushToAdmins } from './adminWs.js';
import { createAuditLog } from './auditLog.js';
import { sendWolPacket } from './wol.js';
import { getPJLinkClient } from './pjlink.js';
import { getSSSPClient } from './sssp.js';
import { resolveWakeMac } from './deviceWake.js';

// --- Types ---

interface ScheduleRecord {
  id: string;
  site_id: string;
  name: string;
  type: string;
  target_type: string;
  target_ids: string[];
  action: string;
  cron_expression: string;
  payload: Record<string, unknown>;
  is_enabled: boolean;
  /**
   * Gap in seconds inserted between each device when this schedule's power
   * action runs across multiple targets. Null/0 fires every target at once.
   */
  stagger_seconds?: number | null;
}

interface ExecuteResult {
  success: boolean;
  deviceCount: number;
  error?: string;
}

interface TargetDeviceRecord {
  id: string;
  display_name: string | null;
  mac_address: string | null;
  last_health: Record<string, unknown> | string | null;
  type: string;
  config: Record<string, unknown> | string | null;
  agent_connected: boolean;
}

// --- State ---

/** Map of schedule ID to its active cron task. */
const cronJobs = new Map<string, cron.ScheduledTask>();

// --- Public API ---

/**
 * Start the scheduler: load all enabled schedules from DB and register cron jobs.
 * Called once on server startup after DB connection is verified.
 */
export async function startScheduler(): Promise<void> {
  try {
    const db = getDb();
    const schedules: ScheduleRecord[] = await db('schedules')
      .where('is_enabled', true)
      .select('*');

    for (const schedule of schedules) {
      await registerCronJob(schedule);
    }

    console.log(`  Scheduler:   ${schedules.length} active schedule(s)`);
  } catch (err) {
    console.error('[Scheduler] Failed to start:', err);
  }
}

/**
 * Stop all cron jobs. Called during graceful shutdown.
 */
export function stopScheduler(): void {
  for (const [, task] of cronJobs) {
    task.stop();
  }
  cronJobs.clear();
}

/**
 * Register a single schedule as a cron job.
 * If a job already exists for this schedule, it is replaced.
 * Looks up the site's timezone from the DB; falls back to Asia/Kolkata.
 */
export async function registerCronJob(schedule: ScheduleRecord): Promise<void> {
  // Remove existing job for this schedule if any
  unregisterCronJob(schedule.id);

  if (!cron.validate(schedule.cron_expression)) {
    console.error(
      `[Scheduler] Invalid cron expression for schedule ${schedule.id}: ${schedule.cron_expression}`
    );
    return;
  }

  // Resolve timezone from site
  let timezone = 'Asia/Kolkata';
  try {
    const db = getDb();
    const site = await db('sites')
      .where({ id: schedule.site_id })
      .select('timezone')
      .first();
    if (site && site.timezone) {
      timezone = site.timezone;
    }
  } catch (err) {
    console.warn(`[Scheduler] Could not fetch site timezone for schedule ${schedule.id}, using ${timezone}`);
  }

  const task = cron.schedule(
    schedule.cron_expression,
    async () => {
      await executeSchedule(schedule);
    },
    {
      timezone,
    }
  );

  cronJobs.set(schedule.id, task);
}

/**
 * Unregister (stop + remove) a cron job for a schedule.
 */
export function unregisterCronJob(scheduleId: string): void {
  const existing = cronJobs.get(scheduleId);
  if (existing) {
    existing.stop();
    cronJobs.delete(scheduleId);
  }
}

/**
 * Reload a schedule from DB after update.
 * If the schedule is enabled, re-registers the cron job.
 * If disabled or missing, unregisters any existing job.
 */
export async function reloadSchedule(scheduleId: string): Promise<void> {
  const db = getDb();
  const schedule: ScheduleRecord | undefined = await db('schedules')
    .where({ id: scheduleId })
    .first();

  if (!schedule || !schedule.is_enabled) {
    unregisterCronJob(scheduleId);
    return;
  }

  await registerCronJob(schedule);
}

/**
 * Execute a schedule's action immediately.
 * Called by cron jobs and manual execution endpoint.
 */
export async function executeSchedule(
  schedule: ScheduleRecord
): Promise<ExecuteResult> {
  const startTime = Date.now();

  try {
    const db = getDb();

    // Resolve target devices
    const deviceIds = await resolveTargetDevices(
      db,
      schedule.target_type,
      schedule.target_ids
    );

    if (deviceIds.length === 0) {
      console.log(
        `[Scheduler] No devices found for schedule "${schedule.name}" (${schedule.id})`
      );
      return { success: true, deviceCount: 0 };
    }

    const targetDevices: TargetDeviceRecord[] = await db('devices')
      .whereIn('id', deviceIds)
      .select('id', 'display_name', 'mac_address', 'last_health', 'type', 'config', 'agent_connected');

    const staggerCtx: StaggerContext = {
      staggerSeconds: Number(schedule.stagger_seconds) || 0,
      scheduleId: schedule.id,
      scheduleName: schedule.name,
      siteId: schedule.site_id,
    };

    // Execute action
    switch (schedule.action) {
      case 'power_on': {
        await executeScheduledPowerOn(targetDevices, schedule, staggerCtx);
        break;
      }

      case 'power_off': {
        await executeScheduledPowerOff(targetDevices, schedule, staggerCtx);
        await db('devices')
          .whereIn('id', deviceIds)
          .update({ status: 'offline', updated_at: db.fn.now() });
        break;
      }

      case 'restart':
        broadcastToDevices(deviceIds, {
          type: 'command:reload',
          payload: {
            scheduleId: schedule.id,
            scheduleName: schedule.name,
          },
          timestamp: Date.now(),
        });
        break;

      case 'push_content': {
        const contentId = schedule.payload
          ? (schedule.payload.content_id as string)
          : undefined;
        if (contentId) {
          for (const deviceId of deviceIds) {
            await db('devices')
              .where({ id: deviceId })
              .update({
                config: db.raw('config || ?::jsonb', [
                  JSON.stringify({ assignedContent: contentId }),
                ]),
                updated_at: db.fn.now(),
              });
          }
          broadcastToDevices(deviceIds, {
            type: 'config:updated',
            payload: { contentId, scheduleId: schedule.id },
            timestamp: Date.now(),
          });
        }
        break;
      }

      case 'set_playlist': {
        const playlistId = schedule.payload
          ? (schedule.payload.playlist_id as string)
          : undefined;
        if (playlistId) {
          for (const deviceId of deviceIds) {
            await db('devices')
              .where({ id: deviceId })
              .update({
                config: db.raw('config || ?::jsonb', [
                  JSON.stringify({ assignedPlaylist: playlistId }),
                ]),
                updated_at: db.fn.now(),
              });
          }
          broadcastToDevices(deviceIds, {
            type: 'config:updated',
            payload: { playlistId, scheduleId: schedule.id },
            timestamp: Date.now(),
          });
        }
        break;
      }

      case 'set_config': {
        const configPayload = schedule.payload
          ? (schedule.payload.config as Record<string, unknown>)
          : undefined;
        if (configPayload) {
          for (const deviceId of deviceIds) {
            await db('devices')
              .where({ id: deviceId })
              .update({
                config: db.raw('config || ?::jsonb', [
                  JSON.stringify(configPayload),
                ]),
                updated_at: db.fn.now(),
              });
          }
          broadcastToDevices(deviceIds, {
            type: 'config:updated',
            payload: { scheduleId: schedule.id },
            timestamp: Date.now(),
          });
        }
        break;
      }

      default:
        console.warn(`[Scheduler] Unknown action: ${schedule.action}`);
    }

    // Audit log
    createAuditLog({
      siteId: schedule.site_id,
      action: 'schedule.executed',
      entityType: 'schedule',
      entityId: schedule.id,
      details: {
        scheduleName: schedule.name,
        action: schedule.action,
        targetDevices: deviceIds.length,
        duration_ms: Date.now() - startTime,
      },
    });

    // Notify admins
    pushToAdmins(
      {
        type: 'schedule:executed',
        payload: {
          scheduleId: schedule.id,
          scheduleName: schedule.name,
          action: schedule.action,
          deviceCount: deviceIds.length,
        },
        timestamp: Date.now(),
      },
      schedule.site_id
    );

    console.log(
      `[Scheduler] Executed "${schedule.name}": ${schedule.action} on ${deviceIds.length} device(s)`
    );

    return { success: true, deviceCount: deviceIds.length };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error(`[Scheduler] Failed to execute "${schedule.name}":`, err);

    // Create alert for failed schedule
    try {
      const db = getDb();
      await db('alerts').insert({
        site_id: schedule.site_id,
        type: 'schedule_failed',
        severity: 'medium',
        message: `Schedule "${schedule.name}" failed: ${errorMsg}`,
      });

      pushToAdmins(
        {
          type: 'device:alert',
          payload: {
            type: 'schedule_failed',
            severity: 'medium',
            scheduleId: schedule.id,
            scheduleName: schedule.name,
            error: errorMsg,
          },
          timestamp: Date.now(),
        },
        schedule.site_id
      );
    } catch (alertErr) {
      console.error('[Scheduler] Failed to create alert:', alertErr);
    }

    // Retry once after 30 seconds
    setTimeout(async () => {
      console.log(`[Scheduler] Retrying "${schedule.name}"...`);
      try {
        await executeSchedule(schedule);
      } catch (retryErr) {
        console.error(`[Scheduler] Retry failed for "${schedule.name}":`, retryErr);
      }
    }, 30_000);

    return { success: false, deviceCount: 0, error: errorMsg };
  }
}

/**
 * Get the number of active cron jobs (for health/status endpoints).
 */
export function getActiveJobCount(): number {
  return cronJobs.size;
}

// --- Helpers ---

function toDeviceConfig(raw: TargetDeviceRecord['config']): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return raw;
}

function sendAgentCommand(
  deviceId: string,
  command: string,
  args?: Record<string, unknown>
): boolean {
  const commandId = crypto.randomUUID();
  return sendCommandToAgent(deviceId, {
    type: 'command',
    payload: { id: commandId, command, ...(args ? { args } : {}) },
    timestamp: Date.now(),
  });
}

// Wake-on-LAN verify-and-retry tuning. A single magic packet after a long
// overnight S5 is occasionally dropped, so we re-send until the agent reconnects
// (proving the machine booted) or the window expires.
const WAKE_MAX_ATTEMPTS = 8;
const WAKE_RETRY_INTERVAL_MS = 90_000; // ~12 min total wake window

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Verify a device actually powered on by watching for a fresh agent connection.
 * The agent sets agent_connected=true and bumps last_seen when its WebSocket
 * connects after boot; requiring last_seen to be newer than the wake start guards
 * against a stale agent_connected flag from before the scheduled shutdown.
 */
async function isDeviceOnlineSince(deviceId: string, sinceMs: number): Promise<boolean> {
  try {
    const db = getDb();
    const row = await db('devices')
      .where({ id: deviceId })
      .select('agent_connected', 'last_seen')
      .first();
    if (!row || !row.agent_connected) return false;
    const lastSeen = row.last_seen ? new Date(row.last_seen as string).getTime() : 0;
    return lastSeen >= sinceMs - 5_000;
  } catch (err) {
    console.error('[Scheduler] isDeviceOnlineSince query failed:', err);
    return false;
  }
}

/** Once a device is up, nudge the display (or agent) to (re)launch the kiosk content. */
function nudgeKiosk(device: TargetDeviceRecord, schedule: ScheduleRecord): void {
  const deliveredDisplay = sendToDevice(device.id, {
    type: 'command:activate',
    payload: { scheduleId: schedule.id, scheduleName: schedule.name },
    timestamp: Date.now(),
  });
  if (!deliveredDisplay) {
    sendAgentCommand(device.id, 'kiosk:launch', {
      scheduleId: schedule.id,
      scheduleName: schedule.name,
    });
  }
}

async function raisePowerOnFailedAlert(
  device: TargetDeviceRecord,
  schedule: ScheduleRecord
): Promise<void> {
  const displayName = device.display_name || device.id;
  try {
    const db = getDb();
    await db('alerts').insert({
      site_id: schedule.site_id,
      type: 'power_on_failed',
      severity: 'high',
      message: `Device "${displayName}" did not power on for schedule "${schedule.name}" after ${WAKE_MAX_ATTEMPTS} Wake-on-LAN attempts`,
    });
    pushToAdmins(
      {
        type: 'device:alert',
        payload: {
          type: 'power_on_failed',
          severity: 'high',
          deviceId: device.id,
          deviceName: displayName,
          scheduleId: schedule.id,
          scheduleName: schedule.name,
        },
        timestamp: Date.now(),
      },
      schedule.site_id
    );
  } catch (err) {
    console.error('[Scheduler] Failed to raise power_on_failed alert:', err);
  }
}

/**
 * Wake a PC/kiosk device via Wake-on-LAN, verifying it actually boots and
 * re-sending the magic packet every WAKE_RETRY_INTERVAL_MS until the agent
 * reconnects or the window expires. Runs detached so one slow device does not
 * block the rest of the schedule.
 */
async function wakePcWithRetry(
  device: TargetDeviceRecord,
  schedule: ScheduleRecord
): Promise<void> {
  const displayName = device.display_name || device.id;
  const wakeTarget = resolveWakeMac(device);
  if (!wakeTarget.mac) {
    console.warn(`[Scheduler] No MAC for ${displayName}; cannot Wake-on-LAN`);
    return;
  }

  const startedAt = Date.now();

  for (let attempt = 1; attempt <= WAKE_MAX_ATTEMPTS; attempt++) {
    if (await isDeviceOnlineSince(device.id, startedAt)) {
      console.log(`[Scheduler] ${displayName} online after ${attempt - 1} WOL attempt(s)`);
      nudgeKiosk(device, schedule);
      return;
    }

    try {
      console.log(
        `[Scheduler] WOL ${displayName} (${wakeTarget.mac}, source=${wakeTarget.source}) attempt ${attempt}/${WAKE_MAX_ATTEMPTS}`
      );
      await sendWolPacket(wakeTarget.mac);
    } catch (err) {
      console.error(
        `[Scheduler] WOL send failed for ${displayName} (attempt ${attempt}):`,
        err instanceof Error ? err.message : err
      );
    }

    await delay(WAKE_RETRY_INTERVAL_MS);
  }

  if (await isDeviceOnlineSince(device.id, startedAt)) {
    console.log(`[Scheduler] ${displayName} online after ${WAKE_MAX_ATTEMPTS} WOL attempt(s)`);
    nudgeKiosk(device, schedule);
    return;
  }

  console.error(`[Scheduler] ${displayName} did NOT power on after ${WAKE_MAX_ATTEMPTS} WOL attempts`);
  await raisePowerOnFailedAlert(device, schedule);
}

export interface StaggerContext {
  /** Seconds to wait between devices. 0 keeps the original all-at-once behaviour. */
  staggerSeconds: number;
  scheduleId?: string;
  scheduleName?: string;
  siteId?: string;
}

/**
 * A stable order for a staggered run.
 *
 * With a gap between devices the sequence becomes visible to staff — screens
 * come up one after another — so it must be the same every morning rather than
 * whatever order Postgres happened to return. Sorted by display name, falling
 * back to id so unnamed devices still land somewhere deterministic.
 */
function orderForStagger(devices: TargetDeviceRecord[]): TargetDeviceRecord[] {
  return [...devices].sort((a, b) =>
    (a.display_name || a.id).localeCompare(b.display_name || b.id)
  );
}

/**
 * Report which device a staggered run is on, so the admin UI can show progress
 * instead of a schedule that appears to hang for several minutes.
 */
function pushStaggerProgress(
  ctx: StaggerContext,
  phase: 'power_on' | 'power_off',
  index: number,
  total: number,
  device: TargetDeviceRecord
): void {
  if (ctx.staggerSeconds <= 0) return;
  pushToAdmins(
    {
      type: 'scheduler:progress',
      payload: {
        scheduleId: ctx.scheduleId,
        scheduleName: ctx.scheduleName,
        phase,
        index,
        total,
        deviceId: device.id,
        deviceName: device.display_name,
      },
      timestamp: Date.now(),
    },
    ctx.siteId
  );
}

async function executeScheduledPowerOn(
  targetDevices: TargetDeviceRecord[],
  schedule: ScheduleRecord,
  ctx: StaggerContext
): Promise<void> {
  const ordered = orderForStagger(targetDevices);
  const gapMs = Math.max(0, ctx.staggerSeconds) * 1000;

  for (let i = 0; i < ordered.length; i++) {
    const device = ordered[i];
    const displayName = device.display_name || device.id;
    const config = toDeviceConfig(device.config);

    await powerOnOneDevice(device, displayName, config, schedule);
    pushStaggerProgress(ctx, 'power_on', i + 1, ordered.length, device);

    // The gap goes between devices, never after the last one — a trailing sleep
    // would just delay the schedule's completion for no benefit.
    if (gapMs > 0 && i < ordered.length - 1) {
      await delay(gapMs);
    }
  }
}

/** Power on one device, whatever it is. Extracted so the staggered loop above stays legible. */
async function powerOnOneDevice(
  device: TargetDeviceRecord,
  displayName: string,
  config: Record<string, unknown>,
  schedule: ScheduleRecord
): Promise<void> {
  // Hardware-specific power control (projectors / Samsung displays) — single shot.
  if (device.type === 'projector') {
    const pjlinkClient = getPJLinkClient(config);
    if (!pjlinkClient) {
      console.warn(`[Scheduler] Projector ${displayName} has no PJLink host configured`);
      return;
    }
    const result = await pjlinkClient.powerOn();
    if (!result.success) {
      console.warn(`[Scheduler] PJLink power_on failed for ${displayName}: ${result.error}`);
    }
    return;
  }
  if (device.type === 'samsung_display') {
    const ssspClient = getSSSPClient(config);
    if (!ssspClient) {
      console.warn(`[Scheduler] Samsung display ${displayName} has no SSSP host configured`);
      return;
    }
    const result = await ssspClient.powerOn();
    if (!result.success) {
      console.warn(`[Scheduler] SSSP power_on failed for ${displayName}: ${result.error}`);
    }
    return;
  }

  // PC/kiosk devices: Wake-on-LAN with verification + retry, detached so a slow
  // device doesn't hold up the others. This is the fix for missed overnight wakes.
  //
  // Detached matters for the stagger too: the retry window is ~12 minutes, so
  // awaiting it would make the gap between devices the retry window rather than
  // the operator's configured seconds.
  void wakePcWithRetry(device, schedule);
}

async function executeScheduledPowerOff(
  targetDevices: TargetDeviceRecord[],
  schedule: ScheduleRecord,
  ctx: StaggerContext
): Promise<void> {
  const ordered = orderForStagger(targetDevices);
  const gapMs = Math.max(0, ctx.staggerSeconds) * 1000;

  for (let i = 0; i < ordered.length; i++) {
    const device = ordered[i];
    const displayName = device.display_name || device.id;
    const config = toDeviceConfig(device.config);

    await powerOffOneDevice(device, displayName, config, schedule);
    pushStaggerProgress(ctx, 'power_off', i + 1, ordered.length, device);

    if (gapMs > 0 && i < ordered.length - 1) {
      await delay(gapMs);
    }
  }
}

/** Power off one device, whatever it is. */
async function powerOffOneDevice(
  device: TargetDeviceRecord,
  displayName: string,
  config: Record<string, unknown>,
  schedule: ScheduleRecord
): Promise<void> {
  // Hardware-specific power control
  if (device.type === 'projector') {
    const pjlinkClient = getPJLinkClient(config);
    if (!pjlinkClient) {
      console.warn(`[Scheduler] Projector ${displayName} has no PJLink host configured`);
    } else {
      const result = await pjlinkClient.powerOff();
      if (!result.success) {
        console.warn(`[Scheduler] PJLink power_off failed for ${displayName}: ${result.error}`);
      }
    }
    return;
  }
  if (device.type === 'samsung_display') {
    const ssspClient = getSSSPClient(config);
    if (!ssspClient) {
      console.warn(`[Scheduler] Samsung display ${displayName} has no SSSP host configured`);
    } else {
      const result = await ssspClient.powerOff();
      if (!result.success) {
        console.warn(`[Scheduler] SSSP power_off failed for ${displayName}: ${result.error}`);
      }
    }
    return;
  }

  // Put display into idle immediately (visual feedback) when connected.
  sendToDevice(device.id, {
    type: 'command:idle',
    payload: {
      scheduleId: schedule.id,
      scheduleName: schedule.name,
    },
    timestamp: Date.now(),
  });

  // Ask agent to shut down the OS for real power-off.
  if (device.agent_connected) {
    const deliveredAgent = sendAgentCommand(device.id, 'system:shutdown');
    if (!deliveredAgent) {
      console.warn(`[Scheduler] Could not deliver shutdown command to ${displayName}`);
    }
  }
}

async function resolveTargetDevices(
  db: ReturnType<typeof getDb>,
  targetType: string,
  targetIds: string[]
): Promise<string[]> {
  if (targetType === 'device') {
    return targetIds;
  }
  // group or zone: resolve to member device IDs
  const members = await db('device_group_members')
    .whereIn('group_id', targetIds)
    .select('device_id');
  return [
    ...new Set(members.map((m: { device_id: string }) => m.device_id)),
  ];
}
