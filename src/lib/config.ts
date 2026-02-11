export interface AppEnvironment {
  apiUrl: string;
  wsUrl: string;
  mqttUrl: string;
  deviceId: string;
  deviceApiKey: string;
  idleTimeout: number;
  heartbeatInterval: number;
  reconnectMaxDelay: number;
}

function getEnvVar(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function getEnvNumber(name: string, fallback: number): number {
  const value = process.env[name];
  if (!value) return fallback;
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) {
    throw new Error(`Environment variable ${name} must be a number, got: ${value}`);
  }
  return parsed;
}

export function getConfig(): AppEnvironment {
  return {
    apiUrl: getEnvVar('NEXT_PUBLIC_API_URL', 'http://localhost:3001/api'),
    wsUrl: getEnvVar('NEXT_PUBLIC_WS_URL', 'ws://localhost:3001/ws'),
    mqttUrl: getEnvVar('NEXT_PUBLIC_MQTT_URL', 'ws://localhost:3001:1884'),
    deviceId: getEnvVar('NEXT_PUBLIC_DEVICE_ID', 'dev-local-001'),
    deviceApiKey: getEnvVar('NEXT_PUBLIC_DEVICE_API_KEY', 'dev-api-key-local'),
    idleTimeout: getEnvNumber('NEXT_PUBLIC_IDLE_TIMEOUT', 300000),
    heartbeatInterval: getEnvNumber('NEXT_PUBLIC_HEARTBEAT_INTERVAL', 30000),
    reconnectMaxDelay: getEnvNumber('NEXT_PUBLIC_RECONNECT_MAX_DELAY', 30000),
  };
}

// Singleton for client-side usage
let _config: AppEnvironment | null = null;

export function config(): AppEnvironment {
  if (!_config) {
    _config = getConfig();
  }
  return _config;
}
