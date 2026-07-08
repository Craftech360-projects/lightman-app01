import mqtt from 'mqtt';
import crypto from 'node:crypto';
import { env } from '../lib/env.js';
import { getDb } from '../lib/db.js';
import { pushToAdmins } from './adminWs.js';

let client: mqtt.MqttClient | null = null;

interface HardwareEvent {
  type: 'monophone:pickup' | 'monophone:hangup' | 'button:press' | 'proximity:enter' | 'proximity:leave';
  controllerId: string;
  timestamp: number;
  buttonId?: number;
  distance?: number;
}

/**
 * Connect to MQTT broker and subscribe to hardware event topics.
 */
export function startMqttClient(): void {
  if (!env.MQTT_URL) {
    console.log('  MQTT:        skipped (no MQTT_URL)');
    return;
  }

  try {
    client = mqtt.connect(env.MQTT_URL, {
      clientId: `lightman-server-${Date.now()}`,
      clean: true,
      connectTimeout: 5000,
      reconnectPeriod: 5000,
    });

    client.on('connect', () => {
      console.log('  MQTT:        connected');
      // Subscribe to device topics:
      //  - events            : existing hardware-controller events (esp32_mcu, serial bridge)
      //  - status/inventory  : ESP32 SD-audio devices (retained)
      //  - cmd/result        : ESP32 SD-audio command acks/progress
      const topics = [
        'lightman/devices/+/events',
        'lightman/devices/+/status',
        'lightman/devices/+/inventory',
        'lightman/devices/+/cmd/result',
      ];
      client!.subscribe(topics, { qos: 1 }, (err) => {
        if (err) {
          console.error('[MQTT] Subscribe error:', err);
        }
      });
    });

    client.on('message', (topic, message) => {
      try {
        handleMqttMessage(topic, message);
      } catch (err) {
        console.error('[MQTT] Message handling error:', err);
      }
    });

    client.on('error', (err) => {
      console.error('[MQTT] Connection error:', err.message);
    });

    client.on('offline', () => {
      console.warn('[MQTT] Broker offline, will retry...');
    });
  } catch (err) {
    console.error('[MQTT] Failed to initialize:', err);
  }
}

/**
 * Disconnect from MQTT broker.
 */
export function stopMqttClient(): void {
  if (client) {
    client.end(true);
    client = null;
  }
}

/**
 * Check if MQTT client is currently connected to the broker.
 */
export function isMqttConnected(): boolean {
  return client !== null && client.connected;
}

/**
 * Publish a command to an MQTT device (for future use).
 */
export function publishCommand(controllerId: string, command: Record<string, unknown>): void {
  if (!client || !client.connected) return;
  const topic = `lightman/devices/${controllerId}/commands`;
  client.publish(topic, JSON.stringify(command));
}

/**
 * Publish a command to an ESP32 SD-audio device.
 * Topics are keyed by the device's (static) IP: lightman/devices/{ip}/cmd.
 * A UUID `id` is stamped on every command so the ESP can correlate its
 * cmd/result acks. Returns the command id, or null if the broker is down.
 */
export function publishAudioCommand(ip: string, command: Record<string, unknown>): string | null {
  if (!client || !client.connected) {
    console.log(`[MQTT] cmd NOT sent to ${ip} — broker disconnected (action=${command.action})`);
    return null;
  }
  const id = typeof command.id === 'string' && command.id ? command.id : crypto.randomUUID();
  const topic = `lightman/devices/${ip}/cmd`;
  const payload = { ...command, id, ts: Date.now() };
  client.publish(topic, JSON.stringify(payload), { qos: 1 });
  console.log(`[MQTT] cmd -> ${topic}: ${JSON.stringify(payload)}`);
  return id;
}

/**
 * Publish a hardware event to MQTT (used by serial bridge).
 * The display app subscribes to lightman/devices/{controllerId}/events
 * so publishing here makes serial-bridge events reach the display.
 */
export function publishEvent(controllerId: string, event: Record<string, unknown>): void {
  if (!client || !client.connected) {
    console.log(`[MQTT] Cannot publish event (not connected) — controllerId: ${controllerId}, type: ${event.type}`);
    return;
  }
  const topic = `lightman/devices/${controllerId}/events`;
  client.publish(topic, JSON.stringify(event));
  console.log(`[MQTT] Published ${event.type} to ${topic}`);
}

async function handleMqttMessage(topic: string, message: Buffer): Promise<void> {
  // Topic shapes:
  //   lightman/devices/{controllerId}/events        (hardware controllers)
  //   lightman/devices/{ip}/status                   (esp32 audio, retained)
  //   lightman/devices/{ip}/inventory                (esp32 audio, retained)
  //   lightman/devices/{ip}/cmd/result               (esp32 audio acks)
  const parts = topic.split('/');
  if (parts[0] !== 'lightman' || parts[1] !== 'devices' || !parts[2]) {
    return;
  }
  const idKey = parts[2];

  if (parts.length === 4) {
    switch (parts[3]) {
      case 'events':
        return handleHardwareEvent(idKey, message);
      case 'status':
        return handleAudioStatus(idKey, message);
      case 'inventory':
        return handleAudioInventory(idKey, message);
      default:
        return;
    }
  }
  if (parts.length === 5 && parts[3] === 'cmd' && parts[4] === 'result') {
    return handleAudioCmdResult(idKey, message);
  }
}

/**
 * ESP32 SD-audio: retained status heartbeat.
 * Device is matched by its static IP (the MQTT topic key) + type.
 * Unknown IPs are ignored — the admin adds the device before it is tracked.
 */
async function handleAudioStatus(ipKey: string, message: Buffer): Promise<void> {
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(message.toString());
  } catch {
    console.error(`[MQTT] Invalid audio status JSON from ${ipKey}`);
    return;
  }

  const db = getDb();
  const device = await db('devices')
    .where({ ip_address: ipKey, type: 'esp32_audio' })
    .first();
  if (!device) return;

  const online = payload.online !== false;
  const newStatus = online ? 'online' : 'offline';
  if (device.status !== newStatus) {
    console.log(
      `[MQTT] status ${ipKey}: ${device.status} -> ${newStatus} ` +
      `(fw=${payload.fw ?? '?'} variant=${payload.variant ?? '?'} heap=${payload.free_heap ?? '?'} uptime=${payload.uptime ?? '?'})`,
    );
  }
  await db('devices').where({ id: device.id }).update({
    last_seen: db.fn.now(),
    status: newStatus,
    config: db.raw("coalesce(config,'{}'::jsonb) || ?::jsonb", [JSON.stringify({ lastStatus: payload })]),
  });

  pushToAdmins({
    type: 'audio:status',
    payload: { deviceId: device.id, ip: ipKey, status: online ? 'online' : 'offline', lastStatus: payload },
    timestamp: Date.now(),
  }, device.site_id);
}

/**
 * ESP32 SD-audio: retained full inventory of files on the SD card.
 * Replaces the cached list in devices.config.audioInventory.
 */
async function handleAudioInventory(ipKey: string, message: Buffer): Promise<void> {
  let payload: { files?: unknown[] };
  try {
    payload = JSON.parse(message.toString());
  } catch {
    console.error(`[MQTT] Invalid audio inventory JSON from ${ipKey}`);
    return;
  }

  const db = getDb();
  const device = await db('devices')
    .where({ ip_address: ipKey, type: 'esp32_audio' })
    .first();
  if (!device) return;

  const files = Array.isArray(payload.files) ? payload.files : [];
  console.log(`[MQTT] inventory ${ipKey}: ${files.length} file(s)`);
  await db('devices').where({ id: device.id }).update({
    last_seen: db.fn.now(),
    config: db.raw("coalesce(config,'{}'::jsonb) || ?::jsonb", [JSON.stringify({ audioInventory: files })]),
  });

  pushToAdmins({
    type: 'audio:inventory',
    payload: { deviceId: device.id, files, count: files.length },
    timestamp: Date.now(),
  }, device.site_id);
}

/**
 * ESP32 SD-audio: ack/progress for a command (update_file/scan/delete_file).
 * Tracks the in-flight replace in devices.config.currentTransfer; clears it on done.
 */
async function handleAudioCmdResult(ipKey: string, message: Buffer): Promise<void> {
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(message.toString());
  } catch {
    console.error(`[MQTT] Invalid audio cmd/result JSON from ${ipKey}`);
    return;
  }

  console.log(
    `[MQTT] cmd/result ${ipKey}: action=${payload.action ?? '?'} status=${payload.status ?? '?'} ` +
    `progress=${payload.progress ?? '-'}% error=${payload.error ?? 'none'} id=${payload.id ?? '?'}`,
  );

  const db = getDb();
  const device = await db('devices')
    .where({ ip_address: ipKey, type: 'esp32_audio' })
    .first();
  if (!device) return;

  let config: Record<string, unknown> = {};
  try {
    config = typeof device.config === 'string' ? JSON.parse(device.config) : (device.config || {});
  } catch {
    config = {};
  }

  // Firmware OTA acks go to config.otaTransfer; audio replaces go to currentTransfer.
  const isOta = payload.action === 'ota';
  const stateKey = isOta ? 'otaTransfer' : 'currentTransfer';
  const prev = (config[stateKey] && typeof config[stateKey] === 'object')
    ? { ...(config[stateKey] as Record<string, unknown>) }
    : {};

  if (typeof payload.status === 'string') prev.status = payload.status;
  if (typeof payload.progress === 'number') prev.progress = payload.progress;
  prev.error = typeof payload.error === 'string' ? payload.error : null;
  prev.commandId = payload.id;

  const done = payload.status === 'done';
  const patch = { [stateKey]: done ? null : prev };
  await db('devices').where({ id: device.id }).update({
    last_seen: db.fn.now(),
    config: db.raw("coalesce(config,'{}'::jsonb) || ?::jsonb", [JSON.stringify(patch)]),
  });

  pushToAdmins({
    type: isOta ? 'audio:ota' : 'audio:transfer',
    payload: { deviceId: device.id, ...payload },
    timestamp: Date.now(),
  }, device.site_id);
}

async function handleHardwareEvent(controllerId: string, message: Buffer): Promise<void> {
  let event: HardwareEvent;
  try {
    event = JSON.parse(message.toString());
  } catch {
    console.error(`[MQTT] Invalid JSON from ${controllerId}`);
    return;
  }

  // Log the event
  console.log(`[MQTT] Hardware event: ${event.type} from ${controllerId}`);

  // Update controller last_seen in devices table (if it's tracked as a device)
  try {
    const db = getDb();
    await db('devices')
      .where({ mac_address: controllerId })
      .orWhere({ id: controllerId })
      .update({ last_seen: db.fn.now(), status: 'online' });
  } catch {
    // Controller might not be in devices table, that's OK
  }

  // Forward to admin UI via admin WebSocket
  // Get the site_id for this controller (if available)
  try {
    const db = getDb();
    const device = await db('devices')
      .where({ mac_address: controllerId })
      .orWhere({ id: controllerId })
      .select('site_id')
      .first();

    pushToAdmins({
      type: 'hardware:event',
      payload: {
        ...event,
        controllerId,
      },
      timestamp: Date.now(),
    }, device?.site_id);
  } catch {
    // Forward without site filtering if lookup fails
    pushToAdmins({
      type: 'hardware:event',
      payload: { ...event, controllerId },
      timestamp: Date.now(),
    });
  }
}
