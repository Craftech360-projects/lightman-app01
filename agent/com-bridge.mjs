#!/usr/bin/env node
/**
 * com-bridge — a temporary, standalone COM → WebSocket bridge.
 *
 * The display app only ever learns about hardware signals from
 * ws://127.0.0.1:3402 (see display/src/hooks/useSignalTrigger.ts). On a real
 * kiosk the agent opens that socket; on a machine with no agent installed
 * nothing answers, so a configured COM trigger never fires even though the
 * page itself loads fine.
 *
 * This script fills that one gap and nothing else:
 *
 *     node agent/com-bridge.mjs COM3            # 115200 baud (default)
 *     node agent/com-bridge.mjs COM3 9600
 *     node agent/com-bridge.mjs --sim           # no hardware; type chars + Enter
 *
 * Deliberately NOT done here, so that running it cannot perturb a live setup:
 *   - no uplink to the server (the agent normally forwards every event as
 *     `serial-bridge:event`, which fans out to MQTT and the admin UI)
 *   - no device registration, health reporting, or command handling
 *   - binds loopback only, so it is invisible from the network
 *
 * The character mapping below is duplicated from
 * agent/src/services/serialBridge.ts rather than imported from agent/dist/,
 * because dist is a build artifact that goes stale: at time of writing it still
 * carried the pre-31f42fd `1-9` range and would have silently dropped signal 0.
 * Self-contained means this script behaves the same whatever state dist is in.
 */

import { spawn, execSync } from 'child_process';
import { createReadStream } from 'fs';
import { platform } from 'os';
import { WebSocketServer, WebSocket } from 'ws';

const LOCAL_PORT = 3402;
const CONTROLLER_ID = 'local-bridge';

// ---------------------------------------------------------------- arguments

const argv = process.argv.slice(2);
const sim = argv.includes('--sim');
const positional = argv.filter((a) => !a.startsWith('--'));
const comPort = positional[0] || (platform() === 'win32' ? 'COM3' : '/dev/ttyUSB0');
const baudRate = Number(positional[1]) || 115200;

// ------------------------------------------------------------ local socket

const clients = new Set();
const wss = new WebSocketServer({ host: '127.0.0.1', port: LOCAL_PORT });

wss.on('connection', (ws) => {
  clients.add(ws);
  console.log(`[ws] display connected (${clients.size} client${clients.size === 1 ? '' : 's'})`);
  ws.on('close', () => {
    clients.delete(ws);
    console.log(`[ws] display disconnected (${clients.size} left)`);
  });
  ws.on('error', () => clients.delete(ws));
});

wss.on('listening', () => {
  console.log(`[ws] listening on ws://127.0.0.1:${LOCAL_PORT}`);
  console.log(sim ? '[sim] type characters then Enter (* # 0-9, or Present/Clear)'
                  : `[serial] opening ${comPort} @ ${baudRate} baud`);
});

// The agent owns this port on a real kiosk. Failing loudly beats binding
// nothing and leaving the operator to wonder why triggers are silent.
wss.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(
      `\n[fatal] Port ${LOCAL_PORT} is already in use.\n` +
      `        The Lightman agent is probably running on this machine and already\n` +
      `        owns the hardware socket — in which case you do not need this bridge.\n` +
      `        Stop the agent service first if you meant to replace it.\n`
    );
  } else {
    console.error('[fatal] WebSocket server error:', err);
  }
  process.exit(1);
});

/** Broadcast one hardware event in exactly the shape the display expects. */
function emit(type, buttonId) {
  const payload = { type, controllerId: CONTROLLER_ID, timestamp: Date.now() };
  if (buttonId !== undefined) payload.buttonId = buttonId;

  console.log(`[event] ${type}${buttonId !== undefined ? ` buttonId=${buttonId}` : ''}`);

  const frame = JSON.stringify({ type: 'hardware:event', payload });
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(frame);
  }
}

// ------------------------------------------------------------ char decoding

/** Line-delimited words emitted by combined presence-sensor boards. */
const SENSOR_WORDS = {
  'Present': 'sensor:present',
  'Clear': 'sensor:clear',
  'Ready.': 'sensor:ready',
};

let lineBuffer = '';
let sensorState = 'unknown';

/**
 *   *   → monophone:pickup
 *   #   → monophone:hangup
 *   0-9 → button:press (0 is the released/idle signal, not "no signal")
 */
function processChars(text) {
  for (const char of text) {
    if (char === '\n' || char === '\r') {
      const word = lineBuffer.trim();
      const sensorEvent = word && SENSOR_WORDS[word];
      if (sensorEvent) {
        // Only emit on an actual state change, so a chatty board does not
        // flood the display with duplicate present/clear events.
        const next = word === 'Present' ? 'present' : word === 'Clear' ? 'clear' : sensorState;
        if (next !== sensorState || sensorEvent === 'sensor:ready') {
          sensorState = next;
          emit(sensorEvent);
        }
      }
      lineBuffer = '';
      continue;
    }

    if (char === '*') {
      emit('monophone:pickup');
    } else if (char === '#') {
      emit('monophone:hangup');
    } else if (char >= '0' && char <= '9') {
      emit('button:press', parseInt(char, 10));
    }

    lineBuffer += char;
    if (lineBuffer.length > 50) lineBuffer = '';
  }
}

// ----------------------------------------------------------- serial sources

/**
 * Windows: drive the port through PowerShell so this stays dependency-free —
 * the `serialport` npm package needs a native build toolchain.
 */
function startWindows() {
  const psScript = `
$port = New-Object System.IO.Ports.SerialPort '${comPort}', ${baudRate}, 'None', 8, 'One'
$port.ReadTimeout = 1000
$port.DtrEnable = $true
$port.RtsEnable = $true
try {
  $port.Open()
  [Console]::Out.WriteLine("SERIAL_BRIDGE_READY")
  while ($true) {
    try {
      $char = [char]$port.ReadChar()
      [Console]::Out.Write($char)
      [Console]::Out.Flush()
    } catch [System.TimeoutException] {
    }
  }
} catch {
  [Console]::Error.WriteLine("SERIAL_ERROR: $_")
} finally {
  if ($port.IsOpen) { $port.Close() }
}
`;

  const ps = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  ps.stdout.on('data', (data) => {
    const text = data.toString();
    if (text.includes('SERIAL_BRIDGE_READY')) {
      console.log(`[serial] connected to ${comPort}`);
      const rest = text.replace('SERIAL_BRIDGE_READY', '').replace(/[\r\n]/g, '');
      if (rest) processChars(rest);
      return;
    }
    processChars(text);
  });

  ps.stderr.on('data', (data) => {
    const msg = data.toString().trim();
    if (msg) console.error(`[serial] ${msg}`);
  });

  ps.on('exit', (code) => {
    console.warn(`[serial] reader exited (code ${code}) — retrying in 3s`);
    setTimeout(startWindows, 3000);
  });

  process.on('exit', () => { try { ps.kill(); } catch { /* already gone */ } });
}

/** Linux/macOS: configure the line discipline with stty, then just read it. */
function startPosix() {
  try {
    execSync(`stty -F ${comPort} ${baudRate} raw -echo`, { timeout: 5000 });
  } catch (err) {
    console.error(`[fatal] cannot configure ${comPort}: ${err.message}`);
    process.exit(1);
  }

  console.log(`[serial] connected to ${comPort}`);
  const stream = createReadStream(comPort, { encoding: 'utf-8' });
  stream.on('data', (chunk) => processChars(chunk.toString()));
  stream.on('error', (err) => {
    console.error(`[serial] read error: ${err.message} — retrying in 3s`);
    setTimeout(startPosix, 3000);
  });
}

/** No hardware: treat stdin as the wire, so a trigger can be proved by hand. */
function startSim() {
  process.stdin.setEncoding('utf-8');
  process.stdin.on('data', (chunk) => processChars(chunk));
}

if (sim) startSim();
else if (platform() === 'win32') startWindows();
else startPosix();

process.on('SIGINT', () => {
  console.log('\n[ws] shutting down');
  wss.close();
  process.exit(0);
});
