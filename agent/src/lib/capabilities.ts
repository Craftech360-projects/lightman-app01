import { getPlatform } from './platform.js';
import { probeCdpPorts, DEFAULT_CDP_PORT } from './cdp.js';

/**
 * What this agent can do, reported to the server at register time.
 *
 * The server has always stored and served a `capabilities` object
 * (agentWs handleAgentMessage → devices.config.agentCapabilities); the agent
 * simply never sent one. The admin UI uses this to decide whether to offer
 * HiLight at all, so it must *report* reality rather than assume it — per-device
 * agent.config.json survives updates, so an older kiosk may not expose CDP.
 *
 * Keep this small (~4 KB): it rides every register and lands in a jsonb column.
 */

/** Bump when the wire protocol changes incompatibly. */
export const HILIGHT_PROTOCOL_VERSION = 1;

export interface HilightCapability {
  version: number;
  /** Modes that will actually work right now. */
  modes: Array<'cdp' | 'desktop'>;
  cdp: {
    available: boolean;
    ports: number[];
  };
  desktop: {
    available: boolean;
    reason?: string;
  };
  multiScreen: boolean;
  clipboard: boolean;
  fileTransfer: boolean;
  maxFps: number;
}

export interface AgentCapabilities {
  platform: string;
  hilight: HilightCapability;
  [key: string]: unknown;
}

/**
 * The immediately-known shape, safe to send synchronously at register time.
 * CDP reachability is unknown until probed, so it starts pessimistic and is
 * corrected by the `agent:capabilities` delta a moment later.
 */
export function baseCapabilities(): AgentCapabilities {
  return {
    platform: getPlatform(),
    hilight: {
      version: HILIGHT_PROTOCOL_VERSION,
      modes: [],
      cdp: { available: false, ports: [] },
      desktop: { available: false, reason: 'helper-not-installed' },
      multiScreen: false,
      clipboard: false,
      fileTransfer: false,
      maxFps: 15,
    },
  };
}

export interface DesktopProbe {
  available: boolean;
  reason?: string;
  /** Monitors the Session-1 helper can see, which is the authority for
   *  multi-monitor once desktop mode is installed. */
  screens?: number;
}

/**
 * Probe what's actually reachable. Runs off the register path because probing
 * N CDP ports takes a few seconds when Chrome is still starting up.
 *
 * The desktop probe is passed in rather than performed here: it belongs to the
 * helper launcher, and importing that from a lib/ module would invert the
 * dependency between the platform helpers and the services that use them.
 */
export async function probeCapabilities(
  screenCount: number,
  desktop?: DesktopProbe
): Promise<AgentCapabilities> {
  const caps = baseCapabilities();
  const count = Math.max(1, Math.min(screenCount || 1, 8));
  const ports = Array.from({ length: count }, (_, i) => DEFAULT_CDP_PORT + i);

  const probes = await probeCdpPorts(ports);
  const reachable = probes.filter((p) => p.ok).map((p) => p.port);

  caps.hilight.cdp = { available: reachable.length > 0, ports: reachable };
  if (reachable.length > 0) {
    caps.hilight.modes.push('cdp');
  }

  if (desktop?.available) {
    caps.hilight.desktop = { available: true };
    caps.hilight.modes.push('desktop');
    // Only the desktop helper can reach the Windows clipboard; CDP sees the
    // page, which has no clipboard of its own to read.
    caps.hilight.clipboard = true;
  } else if (desktop) {
    caps.hilight.desktop = { available: false, reason: desktop.reason || 'helper-not-installed' };
  }

  caps.hilight.multiScreen = reachable.length > 1 || (desktop?.screens ?? 0) > 1;
  // Transfers are the agent's own filesystem work, so they do not depend on
  // either capture mode being available.
  caps.hilight.fileTransfer = true;

  return caps;
}
