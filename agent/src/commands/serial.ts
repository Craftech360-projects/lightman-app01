import { execSync } from 'child_process';
import { readdirSync, readFileSync, existsSync } from 'fs';
import { platform } from 'os';
import type { CommandHandler } from '../lib/types.js';
import type { Logger } from '../lib/logger.js';

// --- Types ---

export interface ComPortInfo {
  path: string;
  manufacturer?: string;
  serialNumber?: string;
  vendorId?: string;
  productId?: string;
  pnpId?: string;
  friendlyName?: string;
  /** Unique hardware fingerprint: vendorId:productId (stable across reboots) */
  hardwareId?: string;
}

// --- COM Port Discovery (no native dependencies) ---

/**
 * List available serial/COM ports using OS-native methods.
 * No dependency on `serialport` npm package — uses WMI on Windows, sysfs on Linux.
 */
export async function listComPorts(): Promise<ComPortInfo[]> {
  const os = platform();
  if (os === 'win32') return listComPortsWindows();
  if (os === 'linux') return listComPortsLinux();
  return [];
}

function listComPortsWindows(): ComPortInfo[] {
  const ports: ComPortInfo[] = [];
  try {
    // Use PowerShell to query WMI for serial port info (works on all Windows)
    const raw = execSync(
      'powershell -NoProfile -Command "Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -match \'COM\\d+\' } | Select-Object Name, DeviceID, Manufacturer | ConvertTo-Json -Compress"',
      { encoding: 'utf-8', timeout: 10_000 }
    ).trim();

    if (!raw) return ports;

    const entries = JSON.parse(raw.startsWith('[') ? raw : `[${raw}]`);

    for (const entry of entries) {
      const name = entry.Name as string || '';
      const deviceId = entry.DeviceID as string || '';
      const manufacturer = entry.Manufacturer as string || '';

      // Extract COM port number from name like "USB Serial Port (COM3)"
      const comMatch = name.match(/\(COM\d+\)/);
      const path = comMatch ? comMatch[0].replace(/[()]/g, '') : '';
      if (!path) continue;

      // Parse VID/PID from DeviceID like "USB\VID_1A86&PID_7523\5&3A..."
      const vidMatch = deviceId.match(/VID_([0-9A-Fa-f]+)/);
      const pidMatch = deviceId.match(/PID_([0-9A-Fa-f]+)/);
      const vendorId = vidMatch ? vidMatch[1] : undefined;
      const productId = pidMatch ? pidMatch[1] : undefined;

      // Extract serial number (last segment of USB device path after VID/PID)
      const serialMatch = deviceId.match(/\\([^\\]+)$/);
      // Only use as serial if it doesn't look like a bus address
      const serialCandidate = serialMatch ? serialMatch[1] : undefined;
      const serialNumber = serialCandidate && !/^[0-9]&/.test(serialCandidate)
        ? serialCandidate : undefined;

      ports.push({
        path,
        manufacturer: manufacturer || undefined,
        serialNumber,
        vendorId,
        productId,
        pnpId: deviceId || undefined,
        friendlyName: name,
        hardwareId: vendorId && productId ? `${vendorId}:${productId}` : undefined,
      });
    }
  } catch {
    // Fallback: just list registry COM ports without metadata
    try {
      const raw = execSync(
        'reg query HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM',
        { encoding: 'utf-8', timeout: 5_000 }
      );
      const lines = raw.split('\n').filter(l => l.includes('REG_SZ'));
      for (const line of lines) {
        const match = line.match(/\s(COM\d+)\s*$/);
        if (match) {
          ports.push({ path: match[1] });
        }
      }
    } catch {
      // No COM ports available
    }
  }
  return ports;
}

function listComPortsLinux(): ComPortInfo[] {
  const ports: ComPortInfo[] = [];
  const ttyDir = '/sys/class/tty';

  try {
    const entries = readdirSync(ttyDir);
    for (const name of entries) {
      // Only USB/ACM serial devices (ttyUSB*, ttyACM*)
      if (!name.startsWith('ttyUSB') && !name.startsWith('ttyACM')) continue;

      const port: ComPortInfo = { path: `/dev/${name}` };
      const deviceDir = `${ttyDir}/${name}/device`;

      try {
        // Read USB descriptor files
        const uevent = readFileSync(`${deviceDir}/../uevent`, 'utf-8');
        const productMatch = uevent.match(/PRODUCT=([0-9a-fA-F]+)\/([0-9a-fA-F]+)/);
        if (productMatch) {
          port.vendorId = productMatch[1];
          port.productId = productMatch[2];
          port.hardwareId = `${port.vendorId}:${port.productId}`;
        }
      } catch { /* not available */ }

      try {
        const mfg = readFileSync(`${deviceDir}/../manufacturer`, 'utf-8').trim();
        if (mfg) port.manufacturer = mfg;
      } catch { /* not available */ }

      try {
        const sn = readFileSync(`${deviceDir}/../serial`, 'utf-8').trim();
        if (sn) port.serialNumber = sn;
      } catch { /* not available */ }

      ports.push(port);
    }
  } catch {
    // /sys/class/tty not available
  }

  return ports;
}

// --- Register Serial Commands ---

export function registerSerialCommands(
  register: (command: string, handler: CommandHandler) => void,
  logger: Logger
): void {
  // serial:list-ports — enumerate available COM/serial ports
  register('serial:list-ports', async () => {
    logger.info('Scanning COM/serial ports...');
    const ports = await listComPorts();
    logger.info(`Found ${ports.length} COM port(s): ${ports.map(p => p.path).join(', ') || 'none'}`);
    return { ports };
  });

  // serial:open — placeholder for future use (open a serial connection)
  register('serial:open', async (args) => {
    const port = args?.port as string;
    const baudRate = (args?.baudRate as number) || 9600;
    if (!port) throw new Error('Port path is required (e.g. COM3 or /dev/ttyUSB0)');
    logger.info(`serial:open requested for ${port} @ ${baudRate} baud (not yet implemented — use MQTT for hardware events)`);
    return { status: 'acknowledged', port, baudRate, note: 'Direct serial management is handled via MQTT hardware events' };
  });

  // serial:close — placeholder
  register('serial:close', async (args) => {
    const port = args?.port as string;
    if (!port) throw new Error('Port path is required');
    logger.info(`serial:close requested for ${port}`);
    return { status: 'acknowledged', port };
  });
}
