import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, MonitorPlay } from 'lucide-react';
import { api } from '../lib/api';
import { fetchHilightCapabilities, forceReleaseHilight } from '../lib/hilightApi';
import { sendAgentCommand } from '../lib/agentApi';
import { useHilightSession } from '../hooks/useHilightSession';
import { useInvalidateHilightLock } from '../hooks/useHilightLock';
import { useToastStore } from '../stores/toast';
import { Button } from '../components/ui/Button';
import { Spinner } from '../components/ui/Spinner';
import { HilightCanvas } from '../components/hilight/HilightCanvas';
import { HilightToolbar } from '../components/hilight/HilightToolbar';
import { ClipboardPanel } from '../components/hilight/ClipboardPanel';
import { FileTransferPanel } from '../components/hilight/FileTransferPanel';
import { QualityPanel } from '../components/hilight/QualityPanel';
import { SessionBusyCard } from '../components/hilight/SessionBusyCard';
import type { Device } from '../lib/types';

/**
 * Full-page remote control, deliberately outside MainLayout.
 *
 * Not a modal (`.modal` is 520px — a 4K kiosk would render at 0.135×, turning a
 * 44px tap target into 6px, and its Escape-to-close binding is exactly backwards
 * when you need to *send* Escape), and not a tab on the device page (whose
 * polling queries and 232px sidebar would both compete with the frame loop and
 * destroy the session on any navigation).
 */
export function HilightPage() {
  const { id: deviceId = '' } = useParams<{ id: string }>();
  const toast = useToastStore((s) => s.addToast);
  const invalidateLock = useInvalidateHilightLock();

  const [keyboardCaptured, setKeyboardCaptured] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [installingHelper, setInstallingHelper] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const autoStarted = useRef(false);
  const autoFullscreened = useRef(false);

  const { data: device } = useQuery({
    queryKey: ['device', deviceId],
    queryFn: () => api.get<Device>(`/devices/${deviceId}`),
    enabled: !!deviceId,
  });

  const {
    data: capabilities,
    isLoading: capsLoading,
    refetch: refetchCapabilities,
  } = useQuery({
    queryKey: ['hilight', 'capabilities', deviceId],
    queryFn: () => fetchHilightCapabilities(deviceId),
    enabled: !!deviceId,
    staleTime: 15_000,
    // While the device says it cannot capture, keep asking. The agent re-probes
    // its own capabilities on a timer, so a helper that was still starting up
    // resolves itself — without this the operator sits on a dead-end card and
    // has to know to press Re-check.
    refetchInterval: (query) =>
      query.state.data?.hilight && !query.state.data.hilight.desktop.available ? 10_000 : false,
  });

  const session = useHilightSession(deviceId);
  const { phase, connect, disconnect, error, endReason, busyHolder, info, stats } = session;

  // Start as soon as we know the device can take a session. One shot — a failed
  // attempt must not retry in a loop against a device that is genuinely busy.
  //
  // Always desktop: this page is for driving the machine, and the Chrome view
  // cannot reach the shell, the taskbar or any window outside the kiosk tab —
  // which is the half of the job an operator actually opens it for.
  useEffect(() => {
    if (autoStarted.current) return;
    if (!deviceId || !capabilities) return;
    if (!capabilities.agent_connected) return;
    // No desktop helper means no picture worth having. Starting anyway would
    // burn the one server-wide session lock, so show the reason instead and
    // let the operator start the helper.
    if (capabilities.hilight && !capabilities.hilight.desktop.available) return;
    autoStarted.current = true;
    void connect({ mode: 'desktop' }).finally(invalidateLock);
  }, [deviceId, capabilities, connect, invalidateLock]);

  useEffect(() => {
    if (phase === 'ended' || phase === 'error') invalidateLock();
  }, [phase, invalidateLock]);

  const screens = useMemo(() => {
    const ports = capabilities?.hilight?.cdp.ports ?? [];
    const detected = capabilities?.detected_screens ?? [];
    const count = Math.max(ports.length, detected.length, 1);
    return Array.from({ length: count }, (_, index) => ({
      index,
      label: detected[index]?.name || `Screen ${index + 1}`,
      available: ports.length === 0 ? index === 0 : ports.includes(9222 + index),
    }));
  }, [capabilities]);

  const live = phase === 'live';

  const goFullscreen = useCallback(async () => {
    const el = shellRef.current;
    if (!el || document.fullscreenElement) return;
    await el.requestFullscreen();
    // Only available in fullscreen, and only in Chromium — it is what lets
    // Ctrl+W, Alt+Tab and friends reach the kiosk instead of this browser.
    const kb = (navigator as Navigator & {
      keyboard?: { lock: (keys?: string[]) => Promise<void> };
    }).keyboard;
    if (kb?.lock) {
      await kb.lock();
      setKeyboardCaptured(true);
    }
  }, []);

  const leaveFullscreen = useCallback(async () => {
    if (!document.fullscreenElement) return;
    await document.exitFullscreen().catch(() => undefined);
  }, []);

  /** The toolbar button, which toggles and may complain. */
  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await leaveFullscreen();
      else await goFullscreen();
    } catch {
      toast('error', 'Fullscreen was blocked by the browser');
    }
  }, [goFullscreen, leaveFullscreen, toast]);

  // Open fullscreen. Attempted as soon as the shell exists rather than when the
  // stream goes live, because the only user activation we can spend is the
  // click that navigated here, and that expires in a few seconds. Silent on
  // failure: a blocked auto-request is not the operator's problem, and the
  // toolbar button is right there.
  useEffect(() => {
    if (autoFullscreened.current) return;
    if (!shellRef.current) return;
    autoFullscreened.current = true;
    void goFullscreen().catch(() => undefined);
    // No dependency array on purpose: this has to re-check on whichever render
    // finally mounts the shell, and the ref makes it a one-shot regardless.
  });

  // Leaving fullscreen is part of ending the session — nobody wants to be left
  // in a borderless window staring at a dead canvas.
  useEffect(() => {
    if (phase === 'ended' || phase === 'error') void leaveFullscreen();
  }, [phase, leaveFullscreen]);

  useEffect(() => {
    return () => {
      void leaveFullscreen();
    };
  }, [leaveFullscreen]);

  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setKeyboardCaptured(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const handleForceRelease = useCallback(async () => {
    setReleasing(true);
    try {
      await forceReleaseHilight();
      toast('success', 'Session released — reconnecting');
      invalidateLock();
      autoStarted.current = true;
      await connect({ mode: 'desktop' });
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not release the session');
    } finally {
      setReleasing(false);
    }
  }, [connect, invalidateLock, toast]);

  const deviceName = device?.display_name || device?.slug || 'Device';

  // --- Blocking states ---

  if (capsLoading) {
    return <CenteredShell><Spinner /></CenteredShell>;
  }

  if (capabilities && !capabilities.agent_connected) {
    return (
      <CenteredShell>
        <div className="card" style={{ maxWidth: 460, display: 'grid', gap: 10 }}>
          <div className="row" style={{ gap: 8, fontWeight: 600 }}>
            <AlertTriangle size={16} /> Agent offline
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-2)', margin: 0, lineHeight: 1.6 }}>
            {deviceName} is not connected, so there is nothing to control. Remote rides the
            agent's own connection — if the machine is powered on, check the LIGHTMAN service.
          </p>
          <Link to={`/devices/${deviceId}`}>
            <Button variant="secondary" size="sm">Back to device</Button>
          </Link>
        </div>
      </CenteredShell>
    );
  }

  if (capabilities && capabilities.hilight === null) {
    return (
      <CenteredShell>
        <div className="card" style={{ maxWidth: 460, display: 'grid', gap: 10 }}>
          <div className="row" style={{ gap: 8, fontWeight: 600 }}>
            <AlertTriangle size={16} /> Agent is too old for remote control
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-2)', margin: 0, lineHeight: 1.6 }}>
            This device is running agent {capabilities.agent_version || 'an unknown version'},
            which predates remote control. It will pick the feature up automatically on the next
            auto-update — usually within five minutes — with no reboot.
          </p>
          <Link to={`/devices/${deviceId}`}>
            <Button variant="secondary" size="sm">Back to device</Button>
          </Link>
        </div>
      </CenteredShell>
    );
  }

  // Agent is up and new enough, but its desktop helper is not. This used to be
  // an endless "Connecting to …" spinner: both relay sockets attach happily, so the
  // session went 'active' and simply never produced a picture.
  if (capabilities && capabilities.hilight && !capabilities.hilight.desktop.available) {
    const desktopReason = capabilities.hilight.desktop.reason || 'unavailable';
    return (
      <CenteredShell>
        <div className="card" style={{ maxWidth: 520, display: 'grid', gap: 12 }}>
          <div className="row" style={{ gap: 8, fontWeight: 600 }}>
            <AlertTriangle size={16} /> Nothing to capture on {deviceName}
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-2)', margin: 0, lineHeight: 1.6 }}>
            The agent is online and supports remote control, but its desktop helper is not
            running, so there is no screen to stream.
          </p>
          <div style={{ display: 'grid', gap: 6, fontSize: 12 }}>
            <Row label="Desktop helper" value={helperReasonLabel(desktopReason)} />
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <Button
              size="sm"
              disabled={installingHelper}
              onClick={async () => {
                setInstallingHelper(true);
                try {
                  await sendAgentCommand(deviceId, 'hilight:helper-install', undefined, true, 60_000);
                  await refetchCapabilities();
                  toast('success', 'Asked the device to start its desktop helper');
                } catch (err) {
                  toast(
                    'error',
                    err instanceof Error ? err.message : 'Could not reach the agent'
                  );
                } finally {
                  setInstallingHelper(false);
                }
              }}
            >
              {installingHelper ? 'Starting helper…' : 'Start desktop helper'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void refetchCapabilities()}>
              Re-check
            </Button>
            <Link to={`/devices/${deviceId}`}>
              <Button variant="secondary" size="sm">Back to device</Button>
            </Link>
          </div>

          {/* The last resort, and deliberately a decision rather than a silent
              fallback. Chrome view cannot reach the shell, the taskbar or
              anything outside the kiosk tab, so it is never what this page
              starts with — but seeing what the visitor sees beats seeing
              nothing while the helper is being fixed. */}
          {capabilities.hilight.cdp.available && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'grid', gap: 6 }}>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  autoStarted.current = true;
                  void goFullscreen().catch(() => undefined);
                  void connect({ mode: 'cdp' }).finally(invalidateLock);
                }}
              >
                <MonitorPlay size={13} /> Watch the Chrome view instead
              </Button>
              <span style={{ fontSize: 11, color: 'var(--text-2)', lineHeight: 1.5 }}>
                Shows the kiosk page only. Clicks and typing reach the page, but not the
                Windows desktop — no Alt+Tab, no taskbar, no other window.
              </span>
            </div>
          )}

          <p style={{ fontSize: 11, color: 'var(--text-2)', margin: 0, lineHeight: 1.6 }}>
            The helper needs someone logged in on the machine — it runs in the interactive
            session, which is where the real screen lives. A box sitting at the lock screen
            with nobody logged in has no desktop to capture. This page re-checks on its own
            every few seconds, so a helper that is still starting will clear it without you
            doing anything.
          </p>
        </div>
      </CenteredShell>
    );
  }

  if (busyHolder) {
    return (
      <CenteredShell>
        <SessionBusyCard
          holder={busyHolder}
          onForceRelease={handleForceRelease}
          releasing={releasing}
        />
      </CenteredShell>
    );
  }

  // --- Live session ---

  return (
    <div
      ref={shellRef}
      style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}
    >
      <HilightToolbar
        deviceName={deviceName}
        phase={phase}
        info={info}
        stats={stats}
        screens={screens}
        onScreenChange={session.setScreen}
        onFullscreen={toggleFullscreen}
        onKeyframe={session.requestKeyframe}
        onDisconnect={() => void disconnect()}
        keyboardCaptured={keyboardCaptured}
      />

      {error && (
        <div
          className="row"
          style={{
            gap: 8,
            padding: '6px 12px',
            fontSize: 12,
            background: 'var(--warn-bg)',
            color: 'var(--warn)',
          }}
        >
          <AlertTriangle size={13} /> {error}
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <HilightCanvas
          canvasRef={session.canvasRef}
          sourceSize={session.sourceSize}
          sendInput={session.sendInput}
          interactive={live}
          keyboardCaptured={keyboardCaptured}
        />

        <aside
          style={{
            width: 260,
            flexShrink: 0,
            borderLeft: '1px solid var(--border)',
            padding: 12,
            overflowY: 'auto',
            // A grid item's min-width is `auto`, so one long file name would
            // push a card past 260px and turn the whole sidebar into a
            // horizontal scroller. minmax(0, 1fr) lets the cards shrink, and
            // the panels ellipsise inside them.
            overflowX: 'hidden',
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            gap: 12,
            alignContent: 'start',
          }}
        >
          <QualityPanel
            onChange={session.setQuality}
            disabled={!live}
            throttleLevel={stats.throttleLevel}
          />

          <ClipboardPanel
            clipboardText={session.clipboardText}
            onPush={session.pushClipboard}
            onPull={session.pullClipboard}
            // The Windows clipboard only exists behind the desktop helper; in
            // Chrome view there is nothing to read or write.
            disabled={!live || info?.mode !== 'desktop'}
          />

          {capabilities?.hilight?.fileTransfer && (
            <FileTransferPanel
              deviceId={deviceId}
              files={session.files}
              filesRoot={session.filesRoot}
              download={session.download}
              onRefresh={session.listFiles}
              onFetch={session.fetchFile}
              onDelete={session.deleteFile}
              disabled={!live}
            />
          )}

          <div className="card" style={{ display: 'grid', gap: 8, fontSize: 12 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>Session</div>
            <Row label="Frames" value={String(stats.frames)} />
            <Row label="Dropped" value={String(stats.dropped)} />
            <Row
              label="Source"
              value={info?.width ? `${info.width}×${info.height}` : '—'}
            />
            {info?.title && <Row label="Page" value={info.title} />}
          </div>

          <p style={{ fontSize: 11, color: 'var(--text-2)', lineHeight: 1.6, margin: 0 }}>
            Visitors can see the cursor move and will see anything you do. This is
            administration-grade video (~8–15 fps), not a way to judge playback smoothness.
          </p>
        </aside>
      </div>

      {phase !== 'live' && (
        <Overlay>
          {phase === 'requesting' || phase === 'connecting' ? (
            <div style={{ display: 'grid', gap: 10, justifyItems: 'center' }}>
              <div className="row" style={{ gap: 10 }}>
                <Spinner />
                <span>Connecting to {deviceName}…</span>
              </div>
              {/* A recoverable agent error (e.g. the desktop helper is down and it
                  fell back to Chrome view) does not change phase, so without this the
                  operator sits behind a silent spinner while the device is telling
                  them exactly what is wrong. */}
              {error && (
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-2)',
                    maxWidth: 380,
                    textAlign: 'center',
                    lineHeight: 1.5,
                  }}
                >
                  {error}
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 12, justifyItems: 'center', textAlign: 'center' }}>
              <MonitorPlay size={28} />
              <div>
                <div style={{ fontWeight: 600 }}>
                  {phase === 'ended' ? 'Session ended' : 'Could not connect'}
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-2)', marginTop: 4 }}>
                  {error || endReasonLabel(endReason)}
                </div>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <Button
                  onClick={() => {
                    // A real click, so fullscreen is allowed again here — the
                    // auto-attempt on mount is a one-shot.
                    void goFullscreen().catch(() => undefined);
                    void connect({ mode: 'desktop' });
                  }}
                >
                  Reconnect
                </Button>
                <Link to={`/devices/${deviceId}`}>
                  <Button variant="secondary">Back to device</Button>
                </Link>
              </div>
            </div>
          )}
        </Overlay>
      )}
    </div>
  );
}

function helperReasonLabel(reason: string): string {
  switch (reason) {
    case 'helper-not-running':
      return 'installed but not running';
    case 'no-interactive-session':
      return 'nobody is logged in on the machine';
    case 'not-windows':
      return 'desktop capture is Windows-only';
    case 'script-missing':
      return 'helper script missing — reinstall the agent';
    case 'probe-failed':
      return 'the agent could not probe it';
    default:
      return reason;
  }
}

function endReasonLabel(reason: string | null): string {
  switch (reason) {
    case 'idle_timeout':
      return 'Released after 15 minutes with no input.';
    case 'admin_disconnect':
      return 'The connection to your browser dropped.';
    case 'agent_disconnect':
      return 'The device went offline.';
    case 'agent_error':
      return 'The device stopped sending frames.';
    case 'slow_admin':
      return 'Your connection could not keep up with the stream.';
    case 'force_released':
      return 'An administrator ended this session.';
    case 'connect_timeout':
      return 'The device did not connect in time.';
    case 'no_frames':
      return (
        'The device connected but never sent a picture. It has no capture source: ' +
        'Chrome is not running with remote debugging, and the desktop helper is not ' +
        'running either.'
      );
    case 'server_restart':
      return 'The server restarted.';
    case 'hidden':
      return (
        'Ended because you switched away from this tab. One session runs across the ' +
        'whole fleet, so it frees itself the moment nobody is watching.'
      );
    default:
      return 'The session is no longer active.';
  }
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
      <span style={{ color: 'var(--text-2)' }}>{label}</span>
      <span
        style={{
          fontVariantNumeric: 'tabular-nums',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          maxWidth: 140,
        }}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}

function CenteredShell({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg)',
        padding: 24,
      }}
    >
      {children}
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(0,0,0,0.72)',
        color: '#fff',
        zIndex: 50,
      }}
    >
      <div className="card" style={{ padding: 24 }}>{children}</div>
    </div>
  );
}
