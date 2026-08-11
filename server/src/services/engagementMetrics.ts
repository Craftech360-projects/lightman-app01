import { getDb } from '../lib/db.js';

/**
 * Visitor-engagement metrics: what the Analytics screen reads.
 *
 * Everything here is computed from two real sensor tables — `presence_events`
 * (the HLK-LD2410B presence sensor emitting present/clear via the agent) and
 * `interaction_events` (taps and navigations reported by the display templates).
 * Nothing is estimated or simulated; a site with no sensors and no touch traffic
 * honestly reads zero.
 *
 * The definitions:
 *
 *   visitor  one present -> clear pair on a device: somebody walked up to an exhibit.
 *            On devices with no presence sensor this is inferred from the touch
 *            stream instead (see VISITS), so a touch kiosk still reports visitors.
 *   session  an ENGAGED visitor — one who either dwelled past ENGAGED_DWELL_S or
 *            actually touched something while present. It is a real join, which is
 *            what makes Visitors and Sessions two genuinely different numbers.
 *   dwell    seconds between present and clear, capped at MAX_VISIT_S.
 *
 * These read the RAW event tables rather than `engagement_rollup`, because the
 * rollup is zone-grained (no device_id), counts *all* presence pairs as "sessions"
 * (it is really `visitors`), and carries no event-type split — so it cannot serve
 * this contract at any level. The rollup still backs /api/engagement/*, which is
 * the fast, zone-level view.
 */

/** Same cap as engagementAggregator.ts, so the two subsystems agree on what a visit is. */
export const MAX_VISIT_S = 1800;

/** Dwell at or above this counts as engagement even with no touch. */
export const ENGAGED_DWELL_S = 10;

/**
 * Sessionization gap for the interaction-derived visitor proxy (see VISITS).
 * On devices with NO presence sensor we can't measure occupancy, so a "visit" is
 * inferred from the touch stream: consecutive interactions on a device belong to
 * the same visit until this many seconds elapse with no touch, at which point the
 * next touch starts a new visit. 60s is comfortably longer than a reading pause at
 * a kiosk yet short enough that a genuinely departed visitor's successor is counted
 * separately. (The display itself resets to home after 30s idle — this is the
 * looser, analytics-side boundary.) Tunable without a migration.
 */
export const INTERACTION_VISIT_GAP_S = 60;

/**
 * The bounded taxonomy written by services/interactionEvents.ts, split into the
 * two buckets the Interactions KPI reports. `idle-reset` is deliberately in
 * neither: an inactivity timeout is the system acting, not a visitor.
 *
 * TemplateRouter's universal capture emits a plain `tap` for templates that don't
 * self-report, so `touches` is the bucket that fills first on most sites and
 * `gestures` stays thin until a template is semantically instrumented. The
 * Analytics screen reads interactionsTotal, so the split is informational.
 */
export const TOUCH_TYPES = ['tap', 'button-press', 'screensaver-wake', 'monophone-pickup', 'other'];
export const GESTURE_TYPES = ['navigate', 'carousel-swipe', 'poi-open'];

export type Grain = 'day' | 'week' | 'month';
export type Level = 'site' | 'zone' | 'device';

export const GRAIN_DAYS: Record<Grain, number> = { day: 1, week: 7, month: 30 };

export interface Metrics {
  visitors: number;
  sessions: number;
  avgDwellS: number;
  interactions: { touches: number; gestures: number; presence: number };
  interactionsTotal: number;
  hourly: number[]; // 24
}

export interface Scope {
  siteId: string;
  level: Level;
  id?: string | null;
}

export interface Win {
  tz: string;
  days: number;
  /** 0 = the current window; set to `days` to get the preceding one (for "vs prev"). */
  offsetDays: number;
}

export interface Child {
  id: string;
  name: string;
  level: Level;
  visitors: number;
}

const EMPTY: Metrics = {
  visitors: 0,
  sessions: 0,
  avgDwellS: 0,
  interactions: { touches: 0, gestures: 0, presence: 0 },
  interactionsTotal: 0,
  hourly: new Array(24).fill(0),
};

/**
 * Window bounds are computed in Postgres, not JS: whole days in the site's own
 * timezone, ending at the end of today. Postgres gets DST right; hand-rolled JS
 * timezone arithmetic does not.
 */
const BOUNDS = `
  bounds AS (
    SELECT
      ((date_trunc('day', now() AT TIME ZONE :tz) + interval '1 day'
        - (:offsetDays::int || ' days')::interval) AT TIME ZONE :tz)                    AS win_end,
      ((date_trunc('day', now() AT TIME ZONE :tz) + interval '1 day'
        - ((:offsetDays::int + :days::int) || ' days')::interval) AT TIME ZONE :tz)      AS win_start
  )
`;

/**
 * Devices in scope. One CTE serves all three levels: when :scopeId is NULL (site
 * level) the guards short-circuit to TRUE.
 */
const SCOPE = `
  scope AS (
    SELECT d.id AS device_id
    FROM devices d
    WHERE d.site_id = :siteId
      AND (:level <> 'device' OR d.id = :scopeId::uuid)
      AND (:level <> 'zone'   OR EXISTS (
            SELECT 1 FROM device_group_members m
            WHERE m.device_id = d.id AND m.group_id = :scopeId::uuid))
  )
`;

/**
 * Pair each `present` with the `clear` that follows it on the same device.
 *
 * Three things here are load-bearing:
 *  - The scan reaches MAX_VISIT_S *past* win_end, so a `present` landing a second
 *    before the boundary can still find its `clear`.
 *  - No look-back is needed: a visit is attributed to its `present`, so a `present`
 *    at >= win_start only ever needs rows at or after itself.
 *  - `present`->`present` re-fires (sensor chatter) and unpaired trailing `present`
 *    rows fall out via `next_state = 'clear'`; sessions left open forever fall out
 *    via the MAX_VISIT_S cap.
 */
const VISITS = `
  ev AS (
    SELECT pe.device_id,
           pe.zone_id,
           pe.state,
           pe.occurred_at,
           LEAD(pe.occurred_at) OVER (PARTITION BY pe.device_id ORDER BY pe.occurred_at) AS next_at,
           LEAD(pe.state)       OVER (PARTITION BY pe.device_id ORDER BY pe.occurred_at) AS next_state
    FROM presence_events pe
    JOIN scope s ON s.device_id = pe.device_id
    CROSS JOIN bounds b
    WHERE pe.site_id = :siteId
      AND pe.occurred_at >= b.win_start
      AND pe.occurred_at <  b.win_end + (:maxVisitS::int || ' seconds')::interval
  ),
  presence_visits AS (
    SELECT ev.device_id,
           ev.zone_id,
           ev.occurred_at AS started_at,
           ev.next_at     AS ended_at,
           EXTRACT(EPOCH FROM (ev.next_at - ev.occurred_at))::float8 AS dwell_s
    FROM ev
    CROSS JOIN bounds b
    WHERE ev.state = 'present'
      AND ev.next_state = 'clear'
      AND ev.next_at - ev.occurred_at <= (:maxVisitS::int || ' seconds')::interval
      AND ev.occurred_at >= b.win_start
      AND ev.occurred_at <  b.win_end
  ),
  -- Devices that reported ANY presence event in the window own authoritative
  -- occupancy data; they are excluded from the interaction-derived fallback below
  -- so a sensor-equipped exhibit is never double-counted.
  presence_devices AS (
    SELECT DISTINCT pe.device_id
    FROM presence_events pe
    JOIN scope s ON s.device_id = pe.device_id
    CROSS JOIN bounds b
    WHERE pe.site_id = :siteId
      AND pe.occurred_at >= b.win_start
      AND pe.occurred_at <  b.win_end + (:maxVisitS::int || ' seconds')::interval
  ),
  -- Interaction-derived visits for sensor-less devices: sessionize the touch stream
  -- so a burst of taps separated by lulls > INTERACTION_VISIT_GAP_S becomes distinct
  -- visits. idle-reset is excluded (that's the system, not a visitor).
  ix AS (
    SELECT ie.device_id,
           ie.zone_id,
           ie.occurred_at,
           LAG(ie.occurred_at) OVER (PARTITION BY ie.device_id ORDER BY ie.occurred_at) AS prev_at
    FROM interaction_events ie
    JOIN scope s ON s.device_id = ie.device_id
    CROSS JOIN bounds b
    WHERE ie.site_id = :siteId
      AND ie.event_type <> 'idle-reset'
      AND NOT EXISTS (SELECT 1 FROM presence_devices pd WHERE pd.device_id = ie.device_id)
      AND ie.occurred_at >= b.win_start
      AND ie.occurred_at <  b.win_end
  ),
  ix_marked AS (
    SELECT ix.*,
           CASE
             WHEN prev_at IS NULL
                  OR occurred_at - prev_at > (:visitGapS::int || ' seconds')::interval
             THEN 1 ELSE 0
           END AS is_new_visit
    FROM ix
  ),
  ix_grouped AS (
    SELECT ix_marked.*,
           SUM(is_new_visit) OVER (
             PARTITION BY device_id ORDER BY occurred_at
             ROWS UNBOUNDED PRECEDING
           ) AS visit_no
    FROM ix_marked
  ),
  interaction_visits AS (
    SELECT device_id,
           (array_agg(zone_id ORDER BY occurred_at))[1] AS zone_id,
           min(occurred_at)                             AS started_at,
           max(occurred_at)                             AS ended_at,
           EXTRACT(EPOCH FROM (max(occurred_at) - min(occurred_at)))::float8 AS dwell_s,
           count(*)::int                                AS touch_count
    FROM ix_grouped
    GROUP BY device_id, visit_no
  ),
  -- One unified visit stream. 'source' lets getMetrics count sensor vs. proxy
  -- separately (only sensor presence feeds the Interactions total); 'touch_count'
  -- drives the engagement rule for proxy visits. Downstream queries that only need
  -- device_id / zone_id / started_at / dwell_s ignore the extra columns.
  visits AS (
    SELECT device_id, zone_id, started_at, ended_at, dwell_s,
           'presence'::text AS source, NULL::int AS touch_count
    FROM presence_visits
    UNION ALL
    SELECT device_id, zone_id, started_at, ended_at, dwell_s,
           'interaction'::text AS source, touch_count
    FROM interaction_visits
  )
`;

function bind(scope: Scope, win: Win) {
  return {
    siteId: scope.siteId,
    level: scope.level,
    scopeId: scope.id ?? null,
    tz: win.tz,
    days: win.days,
    offsetDays: win.offsetDays,
    maxVisitS: MAX_VISIT_S,
    engagedDwellS: ENGAGED_DWELL_S,
    visitGapS: INTERACTION_VISIT_GAP_S,
  };
}

export async function getSiteTimezone(siteId: string): Promise<string> {
  const db = getDb();
  const row = await db('sites').where({ id: siteId }).first('timezone');
  return row?.timezone || 'UTC';
}

/** The standardized metric block, at site / zone / device level. */
export async function getMetrics(scope: Scope, win: Win): Promise<Metrics> {
  const db = getDb();

  // Visitors / sessions / dwell, bucketed by local hour-of-day.
  const visitSql = `
    WITH ${BOUNDS}, ${SCOPE}, ${VISITS},
    engaged AS (
      SELECT v.started_at,
             v.dwell_s,
             v.source,
             (CASE
                WHEN v.source = 'interaction'
                  -- Proxy visits are made of touches, so "touched something" is
                  -- always true and can't distinguish engagement. Instead a visit
                  -- is engaged if the visitor did more than one thing (explored)
                  -- or lingered past the dwell threshold.
                  THEN (v.touch_count >= 2 OR v.dwell_s >= :engagedDwellS::int)
                ELSE (v.dwell_s >= :engagedDwellS::int
                      OR EXISTS (
                           SELECT 1 FROM interaction_events ie
                           WHERE ie.device_id = v.device_id
                             AND ie.occurred_at >= v.started_at
                             AND ie.occurred_at <= v.ended_at
                             AND ie.event_type <> 'idle-reset'
                         ))
              END) AS engaged
      FROM visits v
    )
    SELECT EXTRACT(HOUR FROM (started_at AT TIME ZONE :tz))::int AS hour,
           count(*)::int                                          AS visitors,
           count(*) FILTER (WHERE engaged)::int                   AS sessions,
           count(*) FILTER (WHERE source = 'presence')::int       AS presence_visitors,
           COALESCE(sum(dwell_s), 0)::float8                      AS dwell_s
    FROM engaged
    GROUP BY 1
  `;

  // The type lists are passed as one comma-joined scalar and split in SQL. Knex expands
  // a JS array binding into a comma-separated value list, which would turn ANY(:x) into
  // ANY('a','b') and fail to parse — string_to_array sidesteps that with a single bind.
  const interactionSql = `
    WITH ${BOUNDS}, ${SCOPE}
    SELECT
      count(*) FILTER (WHERE ie.event_type = ANY(string_to_array(:touchTypes, ',')))   ::int AS touches,
      count(*) FILTER (WHERE ie.event_type = ANY(string_to_array(:gestureTypes, ','))) ::int AS gestures
    FROM interaction_events ie
    JOIN scope s ON s.device_id = ie.device_id
    CROSS JOIN bounds b
    WHERE ie.site_id = :siteId
      AND ie.occurred_at >= b.win_start
      AND ie.occurred_at <  b.win_end
  `;

  const params = bind(scope, win);

  const [visitRes, intRes] = await Promise.all([
    db.raw(visitSql, params),
    db.raw(interactionSql, {
      ...params,
      touchTypes: TOUCH_TYPES.join(','),
      gestureTypes: GESTURE_TYPES.join(','),
    }),
  ]);

  const rows: Array<{ hour: number; visitors: number; sessions: number; presence_visitors: number; dwell_s: number }> = visitRes.rows ?? [];
  if (rows.length === 0) {
    const i = intRes.rows?.[0] ?? { touches: 0, gestures: 0 };
    const touches = Number(i.touches) || 0;
    const gestures = Number(i.gestures) || 0;
    return {
      ...EMPTY,
      hourly: new Array(24).fill(0),
      interactions: { touches, gestures, presence: 0 },
      interactionsTotal: touches + gestures,
    };
  }

  const hourly = new Array(24).fill(0);
  let visitors = 0;
  let sessions = 0;
  let dwellTotal = 0;
  let presenceVisitors = 0;
  for (const r of rows) {
    const h = Number(r.hour);
    if (h >= 0 && h < 24) hourly[h] += Number(r.visitors) || 0;
    visitors += Number(r.visitors) || 0;
    sessions += Number(r.sessions) || 0;
    presenceVisitors += Number(r.presence_visitors) || 0;
    dwellTotal += Number(r.dwell_s) || 0;
  }

  const i = intRes.rows?.[0] ?? { touches: 0, gestures: 0 };
  const touches = Number(i.touches) || 0;
  const gestures = Number(i.gestures) || 0;
  // Presence counts as its own bucket inside the Interactions KPI — walking up to
  // an exhibit is an engagement even when nobody touches it. It is fed from SENSOR
  // presence only, never the interaction-derived proxy, since those visits are made
  // of taps already counted under `touches` and re-adding them would inflate the
  // total. So the Interactions KPI is unchanged on sensor-less sites.
  const presence = presenceVisitors;

  return {
    visitors,
    sessions,
    avgDwellS: visitors > 0 ? Math.round(dwellTotal / visitors) : 0,
    interactions: { touches, gestures, presence },
    interactionsTotal: touches + gestures + presence,
    hourly,
  };
}

/**
 * A calendar day in a given timezone, as `YYYY-MM-DD`.
 *
 * Both halves of getTrend key off this. Neither may go through `Date`'s own
 * formatting: `toISOString()` is UTC, and a bare `date` column comes back from
 * pg parsed to *local* midnight, so on a server east of UTC the two disagree by
 * a day and every visit lands in the previous slot. `en-CA` is ISO-shaped.
 */
function dayKeyInTz(instant: number, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(instant));
}

/** Visitors per day across the window — the drill-down's sparkline. */
export async function getTrend(scope: Scope, win: Win): Promise<number[]> {
  const db = getDb();
  // to_char, not ::date — a bare date is re-parsed by the driver into a JS Date
  // in the *server's* timezone, which is not necessarily the site's.
  const sql = `
    WITH ${BOUNDS}, ${SCOPE}, ${VISITS}
    SELECT to_char((started_at AT TIME ZONE :tz)::date, 'YYYY-MM-DD') AS day,
           count(*)::int AS visitors
    FROM visits
    GROUP BY 1
    ORDER BY 1
  `;
  const res = await db.raw(sql, bind(scope, win));
  const byDay = new Map<string, number>();
  for (const r of res.rows ?? []) {
    byDay.set(String(r.day), Number(r.visitors) || 0);
  }

  // Densify: one slot per day in the window, oldest first. The window is defined
  // in the site's timezone (see BOUNDS), so the slots must be too.
  const out: number[] = [];
  const end = Date.now() - win.offsetDays * 86400_000;
  for (let i = win.days - 1; i >= 0; i--) {
    out.push(byDay.get(dayKeyInTz(end - i * 86400_000, win.tz)) ?? 0);
  }
  return out;
}

/**
 * The next level down: site -> zones, zone -> its devices, device -> nothing.
 *
 * Zone attribution reads presence_events.zone_id (snapshotted at ingest) rather than
 * current group membership, so history stays stable and agrees with /api/engagement/*.
 * A consequence worth knowing: visits from devices in no zone still count toward the
 * site total but appear under no zone, so children need not sum to their parent.
 */
export async function getChildren(scope: Scope, win: Win): Promise<Child[]> {
  if (scope.level === 'device') return [];
  const db = getDb();
  const params = bind(scope, win);

  if (scope.level === 'site') {
    const sql = `
      WITH ${BOUNDS}, ${SCOPE}, ${VISITS}
      SELECT g.id, g.name, COALESCE(v.visitors, 0)::int AS visitors
      FROM device_groups g
      LEFT JOIN (SELECT zone_id, count(*) AS visitors FROM visits WHERE zone_id IS NOT NULL GROUP BY zone_id) v
             ON v.zone_id = g.id
      WHERE g.site_id = :siteId AND g.type = 'zone'
      ORDER BY visitors DESC, g.name ASC
    `;
    const res = await db.raw(sql, params);
    return (res.rows ?? []).map((r: { id: string; name: string; visitors: number }) => ({
      id: r.id,
      name: r.name,
      level: 'device' as Level, // clicking a zone drills to its devices
      visitors: Number(r.visitors) || 0,
    }));
  }

  // zone -> devices
  const sql = `
    WITH ${BOUNDS}, ${SCOPE}, ${VISITS}
    SELECT d.id,
           COALESCE(d.display_name, d.hostname, d.slug, d.id::text) AS name,
           COALESCE(v.visitors, 0)::int AS visitors
    FROM devices d
    JOIN device_group_members m ON m.device_id = d.id AND m.group_id = :scopeId::uuid
    LEFT JOIN (SELECT device_id, count(*) AS visitors FROM visits GROUP BY device_id) v
           ON v.device_id = d.id
    WHERE d.site_id = :siteId
    ORDER BY visitors DESC, name ASC
  `;
  const res = await db.raw(sql, params);
  return (res.rows ?? []).map((r: { id: string; name: string; visitors: number }) => ({
    id: r.id,
    name: r.name,
    level: 'device' as Level,
    visitors: Number(r.visitors) || 0,
  }));
}

/**
 * Visitors per zone — the dashboard's "busiest zones" and Analytics' heatmap.
 *
 * Takes a Scope rather than a bare siteId so the Analytics screen's device filter
 * narrows this the same way it narrows every other block. Under a device scope the
 * site-level `getChildren` query still lists every zone, but only the filtered
 * device's visits land in `visits`, so the other zones honestly read zero.
 */
export async function getZoneHeatmap(scope: Scope, win: Win): Promise<Array<{ zone: string; visitors: number }>> {
  const db = getDb();
  // Deliberately not `getChildren({...scope, level: 'site'})`: the SCOPE CTE keys off
  // `level`, so rewriting it to 'site' would widen the filter back to the whole site.
  const sql = `
    WITH ${BOUNDS}, ${SCOPE}, ${VISITS}
    SELECT g.name, COALESCE(v.visitors, 0)::int AS visitors
    FROM device_groups g
    LEFT JOIN (SELECT zone_id, count(*) AS visitors FROM visits WHERE zone_id IS NOT NULL GROUP BY zone_id) v
           ON v.zone_id = g.id
    WHERE g.site_id = :siteId AND g.type = 'zone'
    ORDER BY visitors DESC, g.name ASC
  `;
  const res = await db.raw(sql, bind(scope, win));
  return (res.rows ?? []).map((r: { name: string; visitors: number }) => ({
    zone: r.name,
    visitors: Number(r.visitors) || 0,
  }));
}

/**
 * Top devices by visitors. Engagement is measured per device (that is where the
 * sensor and the touch stream are), so this is a device list even though an
 * operator thinks of it as "the busiest exhibits".
 */
export async function getTopDevices(
  scope: Scope,
  win: Win,
  limit = 5
): Promise<Array<{ code: string; name: string; visitors: number }>> {
  const db = getDb();
  // Joined to `scope` rather than filtered on site_id alone, so a device-scoped
  // request lists that device only instead of the whole site with zeroes.
  const sql = `
    WITH ${BOUNDS}, ${SCOPE}, ${VISITS}
    SELECT COALESCE(d.slug, d.id::text)                            AS code,
           COALESCE(d.display_name, d.hostname, d.slug, 'Device')  AS name,
           count(v.device_id)::int                                  AS visitors
    FROM devices d
    JOIN scope s ON s.device_id = d.id
    LEFT JOIN visits v ON v.device_id = d.id
    GROUP BY 1, 2
    ORDER BY visitors DESC, name ASC
    LIMIT :limit
  `;
  const res = await db.raw(sql, { ...bind(scope, win), limit });
  return (res.rows ?? []).map((r: { code: string; name: string; visitors: number }) => ({
    code: r.code,
    name: r.name,
    visitors: Number(r.visitors) || 0,
  }));
}
