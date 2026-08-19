export interface User {
  id: string;
  email: string;
  name: string;
  role: 'super_admin' | 'site_admin' | 'content_manager' | 'operator';
  site_ids: string[] | null;
  is_active: boolean;
  created_at: string;
  last_login: string | null;
}

export interface Site {
  id: string;
  name: string;
  code: string;
  address: string | null;
  timezone: string;
  config: Record<string, unknown> | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AuthState {
  token: string | null;
  user: User | null;
  isAuthenticated: boolean;
  must_change_password: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  setToken: (token: string, user: User) => void;
}

export interface SiteState {
  sites: Site[];
  activeSiteId: string | null;
  setSites: (sites: Site[]) => void;
  setActiveSite: (id: string) => void;
}

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
}

export interface ToastState {
  toasts: Toast[];
  addToast: (type: Toast['type'], message: string) => void;
  removeToast: (id: string) => void;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
}

// App types
export interface App {
  id: string;
  site_id: string;
  name: string;
  template_type: string;
  config: Record<string, unknown>;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  device_count?: number;
}

// Device types
export interface Device {
  id: string;
  site_id: string;
  floor_id: string | null;
  display_name: string;
  slug: string | null;
  pairing_code: string | null;
  type: string;
  mac_address: string;
  ip_address: string | null;
  hostname: string | null;
  capabilities: Record<string, unknown> | null;
  status: 'online' | 'offline' | 'error';
  config: Record<string, unknown> | null;
  last_seen: string | null;
  x_position: number | null;
  y_position: number | null;
  app_id: string | null;
  app_name?: string;
  app_template_type?: string;
  agent_connected?: boolean;
  agent_version?: string | null;
  last_health?: HealthReport | null;
  created_at: string;
  updated_at: string;
}

// Content types
export interface Content {
  id: string;
  site_id: string;
  name: string;
  type: string;
  mime_type: string;
  description: string | null;
  current_version: number;
  is_active: boolean;
  file_path: string;
  file_size: number;
  hash: string;
  metadata: Record<string, unknown> | null;
  url: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ContentVersion {
  id: string;
  content_id: string;
  version_number: number;
  file_path: string;
  file_size: number;
  hash: string;
  metadata: Record<string, unknown> | null;
  created_by: string;
  created_at: string;
}

// Playlist types
export interface Playlist {
  id: string;
  site_id: string;
  name: string;
  description: string | null;
  loop: boolean;
  is_active: boolean;
  item_count: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface PlaylistItem {
  id: string;
  contentId: string;
  content: {
    name: string;
    type: string;
  };
  position: number;
  duration: number;
  transition: 'fade' | 'slide-left' | 'slide-right' | 'dissolve' | 'none';
  url: string;
  config: Record<string, unknown> | null;
}

// Exhibition types
export interface Exhibition {
  id: string;
  site_id: string;
  name: string;
  description: string | null;
  start_date: string;
  end_date: string;
  is_active: boolean;
  assignment_count?: number;
  created_at: string;
}

export interface ExhibitionAssignment {
  id: string;
  deviceId: string;
  device: {
    name: string;
    type: string;
    status: Device['status'];
  };
  content: {
    id: string;
    name: string;
    type: string;
  } | null;
  playlist: {
    id: string;
    name: string;
  } | null;
  config: Record<string, unknown> | null;
}

// Schedule types
export type ScheduleType = 'power' | 'content' | 'playlist' | 'maintenance' | 'event';
export type ScheduleTargetType = 'device' | 'group' | 'zone';

export interface Schedule {
  id: string;
  site_id: string;
  name: string;
  type: ScheduleType;
  target_type: ScheduleTargetType;
  target_ids: string[];
  action: string;
  cron_expression: string;
  payload: Record<string, unknown> | null;
  is_enabled: boolean;
  /**
   * Seconds between each device when a power action runs across several targets.
   * Null/0 fires them all on the same tick.
   */
  stagger_seconds: number | null;
  created_by: string;
  created_at: string;
}

export interface DeviceGroup {
  id: string;
  site_id: string;
  name: string;
  description: string | null;
  created_at: string;
}

export interface Zone {
  id: string;
  site_id: string;
  name: string;
}

// Alert types
export interface Alert {
  id: string;
  site_id: string;
  device_id: string | null;
  type: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  message: string;
  is_acknowledged: boolean;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

// Audit log types
export interface AuditLog {
  id: string;
  site_id: string;
  user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
  user_name?: string;
  user_email?: string;
}

// Agent types
export interface HealthReport {
  cpuUsage: number;
  memPercent: number;
  diskPercent: number;
  cpuTemp: number | null;
  gpuTemp: number | null;
  uptime: number;
  throttled: boolean | null;
  sdCardReadOnly: boolean | null;
  platform?: string;
  osVersion?: string;
  hostname?: string;
  nodeVersion?: string;
  cpuModel?: string;
  cpuCores?: number;
  systemUptime?: number;
  screenCount?: number;
  screens?: Array<{
    hardwareId: string;
    name: string;
    width: number;
    height: number;
    x: number;
    y: number;
    primary: boolean;
  }>;
}

export interface HealthHistoryEntry {
  cpu_usage: number | null;
  mem_percent: number | null;
  disk_percent: number | null;
  cpu_temp: number | null;
  uptime: number | null;
  recorded_at: string;
}

export interface AgentInfo {
  agent_connected: boolean;
  agent_version: string | null;
  capabilities: Record<string, unknown> | null;
  last_health: HealthReport | null;
}

export interface AgentCommandResult {
  commandId: string;
  command: string;
  delivered: boolean;
  result?: Record<string, unknown>;
}

export interface Screenshot {
  filename: string;
  size: number;
  timestamp: number;
  url: string;
}

export interface AgentStatusDevice {
  id: string;
  slug: string;
  display_name: string;
  agent_connected: boolean;
  status: string;
  platform: string;
  current_version: string | null;
  latest_version: string | null;
  update_status: 'up_to_date' | 'update_available' | 'unknown' | 'no_release';
  last_seen: string | null;
}

export interface AgentStatusResponse {
  latest_versions: Record<string, { version: string; id: string; checksum: string; created_at: string }>;
  devices: AgentStatusDevice[];
}

export interface PushUpdateResponse {
  total: number;
  delivered: number;
  failed: number;
  devices: Array<{ id: string; slug: string; delivered: boolean; error?: string }>;
}

// Floor types
export interface Floor {
  id: string;
  site_id: string;
  name: string;
  level: number;
  background_image: string | null;
  created_at: string;
}

// Analytics types

export type Grain = 'day' | 'week' | 'month';

/**
 * `GET /api/analytics/overview` — mirrors the payload assembled in
 * server/src/routes/analytics.ts. Two blocks in one round trip: the fleet half
 * (total / status / online_pct / avg_* / alerts) and the visitor half
 * (kpis / hourly / heatmap / top). Shared by the Dashboard and Analytics so
 * the two screens can never drift on field names.
 */
export interface AnalyticsOverview {
  total: number;
  status: Record<string, number>;
  online_pct: number;
  avg_cpu: number | null;
  avg_mem: number | null;
  avg_temp: number | null;
  alerts: { low: number; medium: number; high: number; critical: number; total: number };
  grain: Grain;
  /** Server-set flag: false while every figure comes from a real sensor or touch. */
  simulated: boolean;
  kpis: {
    visitors: number;
    visitorsPrev: number;
    sessions: number;
    avgDwellS: number;
    interactions: number;
    devicesOnline: number;
    devicesTotal: number;
    /** Estimated, not metered — label it as such wherever it is shown. */
    powerKwh: number;
  };
  /** 24 entries, indexed by the site's local hour. */
  hourly: number[];
  heatmap: Array<{ zone: string; visitors: number }>;
  top: Array<{ code: string; name: string; visitors: number }>;
}

// ─── HiLight remote desktop ──────────────────────────────────────────────────
// Hand-mirrored from server/src/services/hilightSession.ts. There is no shared
// package between admin/ and server/, so these must be kept in step by hand.

export type HilightMode = 'cdp' | 'desktop';

/** Who currently holds the one server-wide session. */
export interface HilightHolder {
  session_id: string;
  device_id: string;
  device_name: string;
  device_slug: string;
  site_id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  mode: HilightMode;
  screen_index: number;
  status: 'pending' | 'active' | 'ending';
  started_at: string;
  seconds_idle: number;
  seconds_elapsed: number;
  is_self: boolean;
  can_force_release: boolean;
  /** Seconds until the idle timeout ends it on its own. */
  stale_after_seconds: number;
}

export interface HilightLockState {
  active: boolean;
  session: HilightHolder | null;
  force_release_min_idle_seconds: number;
}

/** 201 body from POST /devices/:id/hilight/session. */
export interface HilightGrant {
  session_id: string;
  device_id: string;
  device_name: string;
  device_slug: string;
  mode: HilightMode;
  screen_index: number;
  status: string;
  started_at: string;
  /** Single-purpose relay credential — not the admin JWT, and it dies with the session. */
  relay_token: string;
  relay_path: string;
  heartbeat_ms: number;
  idle_timeout_ms: number;
}

export interface HilightCapabilities {
  agent_connected: boolean;
  agent_version: string | null;
  /** null means the agent predates remote control — show "update the agent", not a broken button. */
  hilight: {
    version: number;
    modes: HilightMode[];
    cdp: { available: boolean; ports: number[] };
    desktop: { available: boolean; reason?: string };
    multiScreen: boolean;
    clipboard: boolean;
    fileTransfer: boolean;
    maxFps: number;
  } | null;
  detected_screens: Array<{ hardwareId: string; name: string; width: number; height: number }> | null;
  busy: boolean;
  busy_here: boolean;
}

export interface HilightSessionRow {
  id: string;
  user_name: string | null;
  user_email: string | null;
  mode: HilightMode;
  screen_index: number;
  status: string;
  end_reason: string | null;
  started_at: string;
  connected_at: string | null;
  ended_at: string | null;
  duration_ms: number | null;
  frame_count: number;
  dropped_frame_count: number;
  bytes_sent: string | number;
  input_event_count: number;
  ip_address: string | null;
}
