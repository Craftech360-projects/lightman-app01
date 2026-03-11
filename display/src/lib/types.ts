// ==========================================
// Base App Config
// ==========================================
export interface AppConfig {
  instanceId: string;
  templateType: string;
  deviceId: string;
  name?: string;
}

// ==========================================
// APP 04 — Media Loop (was Video Loop / TPL-08)
// ==========================================
export interface VideoLoopConfig extends AppConfig {
  templateType: 'video-loop' | 'app04-media-loop';
  videoUrl: string;
  muted: boolean;
  volume: number; // 0-100
  fit: 'cover' | 'contain';
  backgroundColor: string;
  idle?: IdleConfig;
  schedule?: ScheduleConfig;
}

// ==========================================
// APP 03 — Touch Carousel (was Slideshow / TPL-01)
// ==========================================
export interface SlideshowConfig extends AppConfig {
  templateType: 'slideshow' | 'app03-touch-carousel';
  playlistId: string;
  defaultDuration: number; // seconds
  transition: TransitionType;
  transitionDuration: number; // ms
  fit: 'cover' | 'contain';
  backgroundColor: string;
  shuffle: boolean;
  loop: boolean;
  idle?: IdleConfig;
  schedule?: ScheduleConfig;
}

// ==========================================
// APP 01 — Monophone Audio (TPL-03)
// ==========================================
export interface MonophoneAudioConfig extends AppConfig {
  templateType: 'monophone-audio' | 'app01-monophone-audio';
  audioUrl: string;
  idleImageUrl?: string;
  idleVideoUrl?: string;
  controllerId: string; // ESP32 controller ID
  fadeOutDuration: number; // ms
  idle: IdleConfig;
}

// ==========================================
// APP 01 Multi — Button Select Audio (TPL-04)
// ==========================================
export interface ButtonAudioConfig extends AppConfig {
  templateType: 'button-audio' | 'app01-monophone-audio-multi';
  controllerId: string;
  buttons: ButtonItem[];
  idle: IdleConfig;
}

export interface ButtonItem {
  buttonId: number;
  label: string;
  audioUrl: string;
  imageUrl?: string;
  videoUrl?: string;
}

// ==========================================
// APP 02 — Monophone Video (was Video Sync / TPL-05)
// ==========================================
export interface VideoSyncConfig extends AppConfig {
  templateType: 'video-sync' | 'app02-monophone-video';
  videoUrl: string;
  controllerId: string;
  fit: 'cover' | 'contain';
  backgroundColor: string;
  idle: IdleConfig;
}

// ==========================================
// APP 05 — Interactive Map (was Navigation Map / TPL-06)
// ==========================================
export interface NavMapConfig extends AppConfig {
  templateType: 'nav-map' | 'app05-interactive-map';
  mapImageUrl: string;
  hotspots: MapHotspot[];
  idle: IdleConfig;
  inactivityTimeout: number; // ms
}

export interface MapHotspot {
  id: string;
  label: string;
  description?: string;
  x: number; // percentage 0-100
  y: number; // percentage 0-100
  width: number;
  height: number;
}

// ==========================================
// Touch Scroll (TPL-07)
// ==========================================
export interface TouchScrollConfig extends AppConfig {
  templateType: 'touch-scroll';
  contentUrl: string; // URL to fetch scroll content
  autoScroll: boolean;
  autoScrollSpeed: number; // pixels per second
  idle: IdleConfig;
  inactivityTimeout: number; // ms
}

// ==========================================
// APP 06 — Media Browser (was Media Explorer / TPL-02)
// ==========================================
export interface MediaExplorerConfig extends AppConfig {
  templateType: 'media-explorer' | 'app06-media-browser';
  playlistId: string;
  categories?: string[];
  idle: IdleConfig;
  inactivityTimeout: number; // ms
}

// ==========================================
// Proximity Trigger (TPL-09)
// ==========================================
export interface ProximityConfig extends AppConfig {
  templateType: 'proximity';
  controllerId: string;
  activationDistance: number; // cm
  deactivationDelay: number; // ms
  contentType: 'video' | 'slideshow' | 'image';
  videoUrl?: string;
  imageUrl?: string;
  playlistId?: string;
  fit: 'cover' | 'contain';
  backgroundColor: string;
  idle: IdleConfig;
}

// ==========================================
// Multi-Screen Exhibit (TPL-10)
// ==========================================
export interface MultiScreenConfig extends AppConfig {
  templateType: 'multi-screen';
  exhibitId: string;
  screenIndex: number;
  totalScreens: number;
  contentType: 'video' | 'slideshow' | 'image';
  videoUrl?: string;
  imageUrl?: string;
  playlistId?: string;
  fit: 'cover' | 'contain';
  backgroundColor: string;
}

// ==========================================
// Catalog Name Aliases
// ==========================================
export type MediaLoopConfig = VideoLoopConfig;
export type TouchCarouselConfig = SlideshowConfig;
export type MonophoneVideoConfig = VideoSyncConfig;
export type InteractiveMapConfig = NavMapConfig;
export type MediaBrowserConfig = MediaExplorerConfig;

// ==========================================
// Shared Types
// ==========================================
export type TransitionType = 'fade' | 'slide-left' | 'slide-right' | 'dissolve' | 'none';

export interface IdleConfig {
  type: 'image' | 'video';
  url: string;
  transitionDuration: number; // ms, default 1000
}

export interface ScheduleConfig {
  activeFrom: string; // "09:00"
  activeTo: string;   // "18:00"
  timezone: string;   // "Asia/Kolkata"
}

export interface PlaylistItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  duration?: number; // seconds, override for images
  metadata?: Record<string, unknown>;
}

export interface Playlist {
  id: string;
  name: string;
  items: PlaylistItem[];
}

// ==========================================
// Content Types
// ==========================================
export interface ContentItem {
  id: string;
  type: 'image' | 'video' | 'audio' | 'pdf';
  url: string;
  name: string;
  mimeType: string;
  size: number;
  metadata?: Record<string, unknown>;
}

export interface ContentVersion {
  id: string;
  contentId: string;
  version: number;
  url: string;
  createdAt: string;
}

// ==========================================
// Device Types
// ==========================================
export interface DeviceInfo {
  id: string;
  name: string;
  apiKey: string;
  model?: string;
  platform?: 'tizen' | 'webos' | 'windows' | 'android' | 'linux' | 'unknown';
  chromiumVersion?: number;
  resolution?: { width: number; height: number };
  capabilities?: string[];
}

export interface DeviceConfig {
  device: DeviceInfo;
  assignedApp?: {
    appId?: string;
    templateType: string;
    instanceId: string;
    url: string;
    config: AnyAppConfig;
  };
}

export type AnyAppConfig =
  | VideoLoopConfig
  | SlideshowConfig
  | MonophoneAudioConfig
  | ButtonAudioConfig
  | VideoSyncConfig
  | NavMapConfig
  | TouchScrollConfig
  | MediaExplorerConfig
  | ProximityConfig
  | MultiScreenConfig;

// ==========================================
// WebSocket Event Types
// ==========================================
export type WSEventType =
  | 'content:updated'
  | 'playlist:updated'
  | 'config:updated'
  | 'command:reload'
  | 'command:restart'
  | 'command:idle'
  | 'command:activate'
  | 'command:navigate';

export interface WSEvent<T = unknown> {
  type: WSEventType;
  payload: T;
  timestamp: number;
}

export interface WSContentUpdated {
  contentId: string;
  newUrl: string;
}

export interface WSPlaylistUpdated {
  playlistId: string;
}

export interface WSConfigUpdated {
  config: AnyAppConfig;
}

export interface WSNavigate {
  url: string;
}

// ==========================================
// MQTT Event Types (Hardware)
// ==========================================
export type MqttEventType =
  | 'monophone:pickup'
  | 'monophone:hangup'
  | 'button:press'
  | 'proximity:enter'
  | 'proximity:leave';

export interface MqttEvent {
  type: MqttEventType;
  controllerId: string;
  timestamp: number;
  buttonId?: number;   // for button:press
  distance?: number;   // for proximity:enter
}

// ==========================================
// Heartbeat
// ==========================================
export interface HeartbeatPayload {
  deviceId: string;
  status: 'playing' | 'idle' | 'error' | 'loading';
  currentContent?: string;
  templateType?: string;
  uptime: number; // seconds since page load
  memoryUsage?: number;
  timestamp: number;
}

// ==========================================
// Logging
// ==========================================
export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

export interface LogEntry {
  level: LogLevel;
  message: string;
  context?: Record<string, unknown>;
  timestamp: number;
}

// ==========================================
// API Response Wrappers
// ==========================================
export interface ApiResponse<T> {
  data: T;
  success: boolean;
  error?: string;
}
