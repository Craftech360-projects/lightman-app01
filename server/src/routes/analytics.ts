/// <reference path="../types/express.d.ts" />
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../lib/db.js';
import { ForbiddenError } from '../lib/errors.js';
import { sendSuccess } from '../lib/response.js';
import { validateQuery } from '../middleware/validate.js';
import { authUser, requireRole } from '../middleware/auth.js';
import { NotFoundError } from '../lib/errors.js';
import {
  GRAIN_DAYS,
  getChildren,
  getMetrics,
  getSiteTimezone,
  getTopDevices,
  getTrend,
  getZoneHeatmap,
  type Grain,
  type Level,
} from '../services/engagementMetrics.js';

const router = Router();

const ENGAGEMENT_ROLES = ['super_admin', 'site_admin', 'content_manager'] as const;

/** device_health is snapshotted every 5 minutes by healthAggregator.ts. */
const HEALTH_SNAPSHOT_MIN = 5;
/**
 * device_health has a 7-day TTL, so any uptime window longer than that would read
 * the missing rows as downtime. 168h is a hard ceiling, not a preference.
 */
const MAX_UPTIME_HOURS = 168;
/**
 * projectorMonitor.ts warns at 3000h and escalates to high severity at 4000h. A
 * 5000h assumed lamp life makes `remaining` line up with those thresholds; a much
 * larger figure would leave `remaining` permanently huge and the warning useless.
 */
const LAMP_LIFE_HOURS = 5000;
/** Above this a device is reported as "running hot". */
const HOT_TEMP_C = 50;

// --- Schemas ---

const overviewSchema = z.object({
  site_id: z.string().uuid(),
  grain: z.enum(['day', 'week', 'month']).optional(),
  /** Optional: narrow every block below to a single device. */
  device_id: z.string().uuid().optional(),
});
const zonesSchema = z.object({ site_id: z.string().uuid() });
const timeseriesSchema = z.object({
  site_id: z.string().uuid(),
  hours: z.coerce.number().int().min(1).max(168).optional(),
});
const drillSchema = z.object({
  site_id: z.string().uuid(),
  grain: z.enum(['day', 'week', 'month']).optional(),
  level: z.enum(['site', 'zone', 'device']).optional(),
  id: z.string().uuid().optional(),
});
const operationalSchema = z.object({
  site_id: z.string().uuid(),
  hours: z.coerce.number().int().min(1).max(MAX_UPTIME_HOURS).optional(),
  device_id: z.string().uuid().optional(),
});

// --- Helpers ---

function checkSiteAccess(
  req: Express.Request & { user?: { role: string; site_ids: string[] | null } },
  siteId: string
): void {
  if (req.user?.role === 'super_admin') return;
  if (!req.user?.site_ids || !req.user.site_ids.includes(siteId)) {
    throw new ForbiddenError('No access to this site');
  }
}

function parseHealth(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return raw as Record<string, unknown>;
}

function avg(values: number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((a, b) => a + b, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

// --- Routes ---

/**
 * GET /api/analytics/overview
 *
 * Two blocks in one response:
 *  - the fleet block (total / status / online_pct / avg_* / alerts) — the same
 *    numbers the Dashboard already shows, in one round trip; and
 *  - the visitor block (grain / kpis / hourly / heatmap / top) computed from the
 *    engagement tables.
 *
 * Left on `authUser` with no role gate: the fleet half is what operators see all
 * day, and gating it would take that away. The visitor-only endpoints below are
 * role-gated instead.
 */
router.get('/overview', authUser, validateQuery(overviewSchema), async (req, res, next) => {
  try {
    const { site_id, grain: grainRaw, device_id } = req.query as {
      site_id: string;
      grain?: Grain;
      device_id?: string;
    };
    checkSiteAccess(req, site_id);

    const grain: Grain = grainRaw ?? 'week';
    const days = GRAIN_DAYS[grain];

    const db = getDb();
    const devices: Array<{ status: string; last_health: unknown }> = await db('devices')
      .where('site_id', site_id)
      .modify((q) => {
        // The device filter narrows the fleet half too, so the KPI row stays
        // internally consistent: "1/1 online" alongside that device's visitors.
        if (device_id) q.where('id', device_id);
      })
      .select('status', 'last_health');

    const statusCounts: Record<string, number> = {
      online: 0,
      offline: 0,
      error: 0,
      restarting: 0,
    };
    const cpu: number[] = [];
    const mem: number[] = [];
    const temp: number[] = [];

    for (const d of devices) {
      statusCounts[d.status] = (statusCounts[d.status] || 0) + 1;
      const h = parseHealth(d.last_health);
      if (typeof h.cpuUsage === 'number') cpu.push(h.cpuUsage);
      if (typeof h.memPercent === 'number') mem.push(h.memPercent);
      if (typeof h.cpuTemp === 'number') temp.push(h.cpuTemp);
    }

    const total = devices.length;
    const online = statusCounts.online || 0;

    // Open alerts grouped by severity
    const alertRows: Array<{ severity: string; count: string }> = await db('alerts')
      .where('site_id', site_id)
      .where('is_acknowledged', false)
      .modify((q) => {
        if (device_id) q.where('device_id', device_id);
      })
      .select('severity')
      .count('* as count')
      .groupBy('severity');

    const alertsBySeverity = { low: 0, medium: 0, high: 0, critical: 0, total: 0 };
    for (const row of alertRows) {
      const n = Number(row.count) || 0;
      if (row.severity in alertsBySeverity) {
        (alertsBySeverity as Record<string, number>)[row.severity] = n;
      }
      alertsBySeverity.total += n;
    }

    // --- visitor block ---
    const tz = await getSiteTimezone(site_id);
    const scope = device_id
      ? { siteId: site_id, level: 'device' as Level, id: device_id }
      : { siteId: site_id, level: 'site' as Level };
    const [cur, prev, heatmap, top] = await Promise.all([
      getMetrics(scope, { tz, days, offsetDays: 0 }),
      getMetrics(scope, { tz, days, offsetDays: days }),
      getZoneHeatmap(scope, { tz, days, offsetDays: 0 }),
      getTopDevices(scope, { tz, days, offsetDays: 0 }, 5),
    ]);

    sendSuccess(res, {
      total,
      status: statusCounts,
      online_pct: total > 0 ? Math.round((online / total) * 1000) / 10 : 0,
      avg_cpu: avg(cpu),
      avg_mem: avg(mem),
      avg_temp: avg(temp),
      alerts: alertsBySeverity,

      grain,
      // Every number below comes from a real sensor or a real touch. Kept as an
      // explicit flag so the UI never has to assume — if a future source is ever
      // estimated, this is what tells the operator.
      simulated: false,
      kpis: {
        visitors: cur.visitors,
        visitorsPrev: prev.visitors,
        sessions: cur.sessions,
        avgDwellS: cur.avgDwellS,
        interactions: cur.interactionsTotal,
        devicesOnline: online,
        devicesTotal: total,
        // A rough estimate (140W per online screen over an 8h day). No device
        // reports real draw, so the UI must label this "(est.)".
        powerKwh: Math.round(online * 0.14 * 8 * 10) / 10,
      },
      hourly: cur.hourly,
      heatmap,
      top,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/analytics/drill?level=site|zone|device&id=
 *
 * The Analytics screen's breadcrumb drill-down: whole site -> zone -> device,
 * returning the same standardized metric block at every level so the numbers read
 * consistently however you slice them.
 */
router.get(
  '/drill',
  authUser,
  requireRole([...ENGAGEMENT_ROLES]),
  validateQuery(drillSchema),
  async (req, res, next) => {
    try {
      const { site_id, grain: grainRaw, level: levelRaw, id } = req.query as {
        site_id: string;
        grain?: Grain;
        level?: Level;
        id?: string;
      };
      checkSiteAccess(req, site_id);

      const grain: Grain = grainRaw ?? 'week';
      const level: Level = levelRaw ?? 'site';
      const days = GRAIN_DAYS[grain];
      const db = getDb();

      // Resolve a human name for the crumb, and reject ids that aren't in this site.
      let name: string;
      if (level === 'site') {
        const site = await db('sites').where({ id: site_id }).first('name');
        name = site?.name ?? 'Whole site';
      } else if (level === 'zone') {
        if (!id) throw new NotFoundError('Zone id required');
        const zone = await db('device_groups').where({ id, site_id, type: 'zone' }).first('name');
        if (!zone) throw new NotFoundError('Zone not found');
        name = zone.name;
      } else {
        if (!id) throw new NotFoundError('Device id required');
        const device = await db('devices')
          .where({ id, site_id })
          .first('display_name', 'hostname', 'slug', 'type');
        if (!device) throw new NotFoundError('Device not found');
        name = device.display_name || device.hostname || device.slug || 'Device';
      }

      const tz = await getSiteTimezone(site_id);
      const scope = { siteId: site_id, level, id: id ?? null };
      const win = { tz, days, offsetDays: 0 };

      const [metrics, children, trend] = await Promise.all([
        getMetrics(scope, win),
        getChildren(scope, win),
        getTrend(scope, win),
      ]);

      sendSuccess(res, { level, name, metrics, children, trend });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/analytics/operational
 *
 * The operational card set: fleet uptime, status mix, projector lamp hours, and
 * devices running hot.
 */
router.get(
  '/operational',
  authUser,
  requireRole([...ENGAGEMENT_ROLES]),
  validateQuery(operationalSchema),
  async (req, res, next) => {
    try {
      const { site_id, hours: hoursRaw, device_id } = req.query as unknown as {
        site_id: string;
        hours?: number;
        device_id?: string;
      };
      checkSiteAccess(req, site_id);

      const hours = Math.min(Number(hoursRaw) || 24, MAX_UPTIME_HOURS);
      const db = getDb();

      const devices: Array<{
        id: string;
        slug: string | null;
        status: string;
        last_seen: Date | null;
        config: unknown;
      }> = await db('devices')
        .where('site_id', site_id)
        .modify((q) => {
          if (device_id) q.where('id', device_id);
        })
        .select('id', 'slug', 'status', 'last_seen', 'config');

      const byStatus: Record<string, number> = {};
      for (const d of devices) byStatus[d.status] = (byStatus[d.status] || 0) + 1;

      /*
       * Real time-coverage uptime: what share of the health snapshots we EXPECTED in
       * the window actually landed. Devices that never ran an agent (last_seen null)
       * are excluded from the denominator — they'd otherwise read as permanent
       * downtime — but they still appear in byStatus.
       */
      const eligible = devices.filter((d) => d.last_seen !== null);
      const expectedPerDevice = Math.floor((hours * 60) / HEALTH_SNAPSHOT_MIN);
      const expected = eligible.length * expectedPerDevice;

      let uptimePct = 0;
      if (expected > 0) {
        const since = new Date(Date.now() - hours * 3600_000);
        const row = await db('device_health')
          .whereIn(
            'device_id',
            eligible.map((d) => d.id)
          )
          .where('recorded_at', '>=', since)
          .count('* as count')
          .first();
        const actual = Number(row?.count) || 0;
        uptimePct = Math.max(0, Math.min(100, Math.round((actual / expected) * 1000) / 10));
      }

      // Latest sample per device in the last 15 min, kept only if it is running hot.
      const hotRes = await db.raw(
        `
        SELECT DISTINCT ON (h.device_id)
               h.device_id,
               h.cpu_temp,
               COALESCE(d.slug, d.id::text) AS code
        FROM device_health h
        JOIN devices d ON d.id = h.device_id
        WHERE d.site_id = :siteId
          AND (:deviceId::uuid IS NULL OR d.id = :deviceId::uuid)
          AND h.recorded_at >= now() - interval '15 minutes'
          AND h.cpu_temp IS NOT NULL
        ORDER BY h.device_id, h.recorded_at DESC
        `,
        { siteId: site_id, deviceId: device_id ?? null }
      );
      const hotDevices = (hotRes.rows ?? [])
        .filter((r: { cpu_temp: number }) => Number(r.cpu_temp) > HOT_TEMP_C)
        .map((r: { code: string; cpu_temp: number }) => ({ id: r.code, tempC: Math.round(Number(r.cpu_temp)) }))
        .sort((a: { tempC: number }, b: { tempC: number }) => b.tempC - a.tempC);

      /*
       * Lamp hours are already persisted: projectorMonitor.ts merges
       * `projector_lamp_hours` into devices.config every 5 minutes. With no projector
       * on site this is [] and the UI hides the card entirely — which is the honest
       * behaviour, not a bug.
       */
      const lamps = devices
        .map((d) => {
          const cfg = (typeof d.config === 'string' ? safeJson(d.config) : d.config) as
            | Record<string, unknown>
            | undefined;
          const raw = cfg?.projector_lamp_hours;
          if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
          const lampHours = Math.round(raw);
          return {
            id: d.slug || d.id,
            lampHours,
            remaining: Math.max(0, LAMP_LIFE_HOURS - lampHours),
          };
        })
        .filter((l): l is { id: string; lampHours: number; remaining: number } => l !== null)
        .sort((a, b) => a.remaining - b.remaining);

      sendSuccess(res, { uptimePct, byStatus, lamps, hotDevices });
    } catch (err) {
      next(err);
    }
  }
);

function safeJson(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * GET /api/analytics/health-timeseries?hours=24
 * Hourly aggregation of device health for charting.
 */
router.get(
  '/health-timeseries',
  authUser,
  validateQuery(timeseriesSchema),
  async (req, res, next) => {
    try {
      const { site_id, hours: rawHours } = req.query as unknown as z.infer<
        typeof timeseriesSchema
      >;
      checkSiteAccess(req, site_id);

      const hours = rawHours || 24;
      const db = getDb();

      const rows = await db('device_health')
        .join('devices', 'device_health.device_id', 'devices.id')
        .where('devices.site_id', site_id)
        .andWhereRaw("device_health.recorded_at >= NOW() - (? || ' hours')::interval", [hours])
        .select(db.raw("date_trunc('hour', device_health.recorded_at) as bucket"))
        .avg('device_health.cpu_usage as avg_cpu')
        .avg('device_health.mem_percent as avg_mem')
        .avg('device_health.cpu_temp as avg_temp')
        .count('* as samples')
        .groupByRaw("date_trunc('hour', device_health.recorded_at)")
        .orderByRaw("date_trunc('hour', device_health.recorded_at) asc");

      const buckets = rows.map((r: Record<string, unknown>) => ({
        bucket: r.bucket,
        avg_cpu: r.avg_cpu !== null ? Math.round(Number(r.avg_cpu) * 10) / 10 : null,
        avg_mem: r.avg_mem !== null ? Math.round(Number(r.avg_mem) * 10) / 10 : null,
        avg_temp: r.avg_temp !== null ? Math.round(Number(r.avg_temp) * 10) / 10 : null,
        samples: Number(r.samples) || 0,
      }));

      sendSuccess(res, { hours, buckets });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/analytics/zones
 * Per-zone health (% of member devices online) for a heatmap.
 */
router.get('/zones', authUser, validateQuery(zonesSchema), async (req, res, next) => {
  try {
    const { site_id } = req.query as { site_id: string };
    checkSiteAccess(req, site_id);

    const db = getDb();
    const rows = await db('device_groups')
      .leftJoin('device_group_members', 'device_groups.id', 'device_group_members.group_id')
      .leftJoin('devices', 'device_group_members.device_id', 'devices.id')
      .where('device_groups.site_id', site_id)
      .where('device_groups.type', 'zone')
      .groupBy('device_groups.id', 'device_groups.name', 'device_groups.color')
      .select('device_groups.id', 'device_groups.name', 'device_groups.color')
      .count('devices.id as total')
      .select(db.raw("count(*) FILTER (WHERE devices.status = 'online') as online"));

    const zones = rows.map((r: Record<string, unknown>) => {
      const total = Number(r.total) || 0;
      const online = Number(r.online) || 0;
      return {
        id: r.id,
        name: r.name,
        color: r.color || null,
        total,
        online,
        health_pct: total > 0 ? Math.round((online / total) * 1000) / 10 : 0,
      };
    });

    sendSuccess(res, { zones });
  } catch (err) {
    next(err);
  }
});

export default router;
