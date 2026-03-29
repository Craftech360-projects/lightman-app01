import cron from 'node-cron';
import { getDb } from '../lib/db.js';
import { broadcastToDevices } from './displayWs.js';
import { pushToAdmins } from './adminWs.js';
import { createAuditLog } from './auditLog.js';
import { sendWolPacket } from './wol.js';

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
}

interface ExecuteResult {
  success: boolean;
  deviceCount: number;
  error?: string;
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

    // Execute action
    switch (schedule.action) {
      case 'power_on': {
        // Send WOL packets to all devices with MAC addresses
        const devicesWithMac = await db('devices')
          .whereIn('id', deviceIds)
          .whereNotNull('mac_address')
          .select('id', 'display_name', 'mac_address');

        for (const device of devicesWithMac) {
          try {
            console.log(`[Scheduler] Sending WOL to ${device.display_name} (${device.mac_address})`);
            await sendWolPacket(device.mac_address);
          } catch (err) {
            console.error(`[Scheduler] WOL failed for ${device.display_name}:`, err);
          }
        }

        // Also send WebSocket activate command for devices already online
        broadcastToDevices(deviceIds, {
          type: 'command:activate',
          payload: {
            scheduleId: schedule.id,
            scheduleName: schedule.name,
          },
          timestamp: Date.now(),
        });
        break;
      }

      case 'power_off':
        await db('devices')
          .whereIn('id', deviceIds)
          .update({ status: 'offline', updated_at: db.fn.now() });
        broadcastToDevices(deviceIds, {
          type: 'command:idle',
          payload: {
            scheduleId: schedule.id,
            scheduleName: schedule.name,
          },
          timestamp: Date.now(),
        });
        break;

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
