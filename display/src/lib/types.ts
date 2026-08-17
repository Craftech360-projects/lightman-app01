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
  templateType: 'app04-media-loop';
  videoUrl: string;
  muted: boolean;
  volume: number; // 0-100
  fit: 'cover' | 'contain';
  backgroundColor: string;
  subtitlesEnabled?: boolean;   // show subtitles if available (default false)
  subtitlesUrl?: string;        // URL to VTT/SRT subtitle file
  idle?: IdleConfig;
  schedule?: ScheduleConfig;
}

// ==========================================
// APP 03 — Touch Carousel (was Slideshow / TPL-01)
// ==========================================
export interface SlideshowConfig extends AppConfig {
  templateType: 'app03-touch-carousel';
  playlistId: string;
  defaultDuration: number; // seconds
  transition: TransitionType;
  transitionDuration: number; // ms
  fit: 'cover' | 'contain';
  backgroundColor: string;
  shuffle: boolean;
  loop: boolean;
  displayMode?: 'carousel' | 'slideshow' | 'document-viewer'; // default 'carousel'
  carouselTimeout?: number;     // seconds before carousel strip auto-hides (default 5)
  inactivityTimeout?: number;   // seconds before resuming auto-play (default 30)
  documentHomeTimeoutSec?: number; // seconds before document viewer returns to home (default 30)
  carouselHeight?: number;      // px height of carousel strip thumbnails (default 100)
  showCaptions?: boolean;       // show captions/titles for media items (default false)
  captionPosition?: 'bottom' | 'top' | 'overlay'; // where captions appear (default 'bottom')
  audioOutput?: 'none' | 'monophone' | 'screen' | 'directional-speaker'; // audio output for video items
  controllerId?: string;        // ESP32 controller ID (for monophone)
  idle?: IdleConfig;
  schedule?: ScheduleConfig;
}

// ==========================================
// Touch Scroll (TPL-07)
// ==========================================
export interface TouchScrollConfig extends AppConfig {
  templateType: 'touch-scroll';
  contentUrl?: string; // URL to fetch scroll content (legacy)
  playlistId?: string; // playlist-based content (preferred)
  autoScroll: boolean;
  autoScrollSpeed: number; // pixels per second
  backgroundColor?: string;
  fit?: 'cover' | 'contain';
  resetToFirstFrame?: boolean; // scroll back to top after inactivity timeout
  idle?: IdleConfig;
  inactivityTimeout: number; // ms
}

// ==========================================
// APP 08 — Quote Scroll (auto-scrolling quotes + search)
// ==========================================
export interface QuoteItem {
  id: string;
  quote: string;
  author: string;
}

export interface QuoteScrollConfig extends AppConfig {
  templateType: 'app08-quote-scroll';
  quotes: QuoteItem[];
  scrollSpeed: number;          // pixels per second (default 40)
  searchEnabled: boolean;       // show the search button (default true)
  backgroundColor: string;      // Wipro brand: white '#ffffff'
  textColor: string;            // quote text color — Wipro Gray '#4e4f4f'
  accentColor: string;          // author / accent color — Strong Pink '#BE266A'
  quoteFontSizeRem?: number;    // quote font size in rem (default 2.6)
  fontFamily?: string;          // optional font family override
  searchInactivityTimeout?: number; // seconds before search closes on idle (default 30)
}

// ==========================================
// Unity / WebGL — CMS-hosted build shell
// ==========================================
// Loads a Unity (or any) WebGL build hosted from the CMS builds/ folder inside
// a fullscreen iframe. The build's own index.html handles the Unity loader; the
// display just points at it and forwards CMS coordinates as query params so a
// fetch-enabled build can pull its content at runtime (see contentUrl).
export interface UnityWebglConfig extends AppConfig {
  templateType: 'unity-webgl';
  buildId: string;                 // folder name under builds/, e.g. 'mygame'
  buildBaseUrl?: string;           // override base (default '/builds')
  entryFile?: string;              // override entry html (default 'index.html')
  contentUrl?: string;             // CMS content endpoint the build should fetch (forwarded as ?cms=); defaults to this app's /api/apps/:id/webgl-content
  content?: Record<string, unknown>; // server-bound editable content (also fetched by the build via contentUrl)
  backgroundColor?: string;        // page background behind the canvas (default '#000000')
}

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
  orientation?: 'landscape' | 'portrait';
}

export interface DeviceConfig {
  device: DeviceInfo;
  assignedApp?: {
    appId?: string;
    templateType: string;
    instanceId: string;
    revision?: string;
    updatedAt?: string | null;
    url: string;
    config: AnyAppConfig;
  } | null;
}

// ==========================================
// CUSTOM 06 — Reception Program Screen (A-AV02)
// ==========================================
export interface ReceptionProgramConfig extends AppConfig {
  templateType: 'custom06-reception-program';
  screenIndex: number;                      // which screen this device is (0, 1, or 2)
  screens: ReceptionScreenContent[];        // all screens' content
  welcomeSlideDuration: number;             // seconds per welcome slide (default 8)
  infoSlideDuration: number;                // seconds per info slide (default 10)
  stateCycleDuration: number;               // seconds per state before switching (default 30)
  transition: TransitionType;
  transitionDuration: number;               // ms (default 800)
  backgroundColor: string;                  // default '#0f172a'
  accentColor: string;                      // default '#3b82f6'
  textColor: string;                        // default '#ffffff'
  logoUrl?: string;
  footerText?: string;
  hideHeader?: boolean;
  hideCenterLine?: boolean;
  disableOpacity?: boolean;
  showClock: boolean;
  showDate: boolean;
  dateFormat: string;                       // 'short' | 'long'
  idle?: IdleConfig;
  schedule?: ScheduleConfig;
}

export interface ReceptionScreenContent {
  screenIndex: number;
  screenLabel?: string;
  mode?: 'slides' | 'video';
  videoUrl?: string;
  guestNames?: string[];
  guestNameFontSizeRem?: number;
  welcomeSlides: ReceptionWelcomeSlide[];
  infoSlides: ReceptionInfoSlide[];
}

export interface ReceptionWelcomeSlide {
  id: string;
  greeting: string;
  subtitle?: string;
  logoUrl?: string;
  backgroundImageUrl?: string;
  backgroundColor?: string;
  textColor?: string;
}

export interface ReceptionInfoSlide {
  id: string;
  type: 'pre-info' | 'timeline';
  title?: string;
  body?: string;
  imageUrl?: string;
  timelineItems?: ReceptionTimelineItem[];
  backgroundColor?: string;
  textColor?: string;
}

export interface ReceptionTimelineItem {
  section: string;
  duration: string;
  description?: string;
  color?: string;
}

export type AnyAppConfig =
  | VideoLoopConfig
  | SlideshowConfig
  | TouchScrollConfig
  | QuoteScrollConfig
  | UnityWebglConfig
  | ReceptionProgramConfig;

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
