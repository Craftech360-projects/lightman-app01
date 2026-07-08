import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { adminWs } from '../../lib/ws';
import { useToastStore } from '../../stores/toast';
import { Spinner } from '../ui/Spinner';
import { Button } from '../ui/Button';
import {
  RefreshCcw,
  Cpu,
  HardDrive,
  MemoryStick,
  Clock,
  Wifi,
  WifiOff,
  AlertTriangle,
  Upload,
  X,
} from 'lucide-react';

interface LastStatus {
  ip?: string;
  name?: string;
  variant?: string;
  fw?: string;
  sd_free_bytes?: number;
  sd_total_bytes?: number;
  sd_ok?: boolean;
  online?: boolean;
  uptime?: number;
  free_heap?: number;
  min_free_heap?: number;
  link_up?: boolean;
  last_error?: string;
}

interface OtaTransfer {
  filename?: string;
  variant?: string;
  status?: string;
  progress?: number;
  error?: string | null;
}

interface StatusResponse {
  id: string;
  status: string;
  last_seen: string | null;
  ip_address: string | null;
  lastStatus: LastStatus | null;
  currentTransfer: unknown;
  // otaTransfer may or may not be present in the status payload — read defensively.
  otaTransfer?: OtaTransfer | null;
}

function formatBytes(n?: number): string {
  if (n === undefined || n === null || Number.isNaN(n)) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[i]}`;
}

/** Plain-English hint for the cryptic device/ESP-IDF error codes. */
function describeError(code?: string | null): string {
  if (!code) return '';
  const c = code.toLowerCase();
  if (c.includes('invalid_arg'))
    return 'device rejected at esp_ota_begin — no OTA partition or a bad size/handle arg (failed BEFORE downloading)';
  if (c.includes('validate'))
    return 'image failed validation — corrupt image, wrong chip, or wrong flash config';
  if (c.includes('no_mem')) return 'device ran out of memory during the update';
  if (c.includes('rollback'))
    return 'new image booted but failed its self-check — rolled back to the previous firmware';
  if (c.includes('sha') || c.includes('mismatch'))
    return 'downloaded bytes do not match the expected SHA-256';
  if (c.includes('http') || c.includes('status'))
    return 'firmware download returned a non-200 HTTP status';
  if (c.includes('variant')) return 'firmware variant does not match this device';
  if (c.includes('flash')) return 'flash write failed while applying the image';
  return '';
}

function formatUptime(seconds?: number): string {
  if (seconds === undefined || seconds === null) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-surface-400">{label}</div>
      <div className="text-[13px] font-medium text-surface-800">{value}</div>
    </div>
  );
}

export function Esp32AgentTab({ deviceId }: { deviceId: string }) {
  const queryClient = useQueryClient();
  const addToast = useToastStore((s) => s.addToast);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [ota, setOta] = useState<OtaTransfer | null>(null);
  const [uploading, setUploading] = useState(false);
  const [otaLog, setOtaLog] = useState<{ t: string; msg: string }[]>([]);

  const pushLog = useCallback((msg: string) => {
    setOtaLog((prev) => [...prev.slice(-49), { t: new Date().toLocaleTimeString(), msg }]);
  }, []);

  const statusKey = useMemo(() => ['audio-status', deviceId], [deviceId]);

  const { data: status, isFetching, refetch } = useQuery({
    queryKey: statusKey,
    queryFn: () => api.get<StatusResponse>(`/audio/devices/${deviceId}/status`),
    refetchInterval: 30000,
  });

  useEffect(() => {
    setOta(status?.otaTransfer ?? null);
  }, [status?.otaTransfer]);

  // Live OTA progress + status refresh over the admin WebSocket.
  useEffect(() => {
    const unsubOta = adminWs.on('audio:ota', (_e, data) => {
      const d = data as { deviceId: string; status?: string; progress?: number; error?: string | null };
      if (d.deviceId !== deviceId) return;
      if (d.status === 'done') {
        pushLog('✓ done — device flashed, rebooting');
        setOta(null);
        addToast('success', 'Firmware flashed — device is rebooting…');
        setTimeout(() => queryClient.invalidateQueries({ queryKey: statusKey }), 8000);
      } else if (d.status === 'error') {
        const desc = describeError(d.error);
        pushLog(`✗ error: ${d.error ?? 'unknown'}${desc ? ` — ${desc}` : ''}`);
        setOta((o) => ({ ...(o || {}), status: 'error', error: d.error ?? 'error' }));
        addToast('error', `OTA failed: ${d.error ?? 'unknown error'}`);
      } else {
        const label = d.status === 'downloading' && (d.progress ?? 0) === 0 ? 'downloading (fetching image)' : d.status ?? 'update';
        pushLog(`${label}${typeof d.progress === 'number' ? ` ${d.progress}%` : ''}`);
        setOta((o) => ({ ...(o || {}), status: d.status, progress: d.progress }));
      }
    });
    const unsubStatus = adminWs.on('audio:status', (_e, data) => {
      const d = data as { deviceId: string };
      if (d.deviceId !== deviceId) return;
      queryClient.invalidateQueries({ queryKey: statusKey });
    });
    return () => {
      unsubOta();
      unsubStatus();
    };
  }, [deviceId, queryClient, addToast, statusKey, pushLog]);

  const handleBinSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.bin$/i.test(file.name)) {
      addToast('error', 'Firmware must be a .bin file');
      return;
    }
    const isOnline = status?.status === 'online';
    if (
      !window.confirm(
        `Flash "${file.name}" to this device?\n\nThe device will download the image, verify it, and REBOOT. ` +
          `Make sure the filename starts with the correct variant (e.g. monophone_btn-1.1.0.bin).` +
          (isOnline
            ? ''
            : `\n\n⚠ This device is currently OFFLINE — the update will not start until it reconnects. ` +
              `You can Cancel it from here in the meantime.`),
      )
    ) {
      return;
    }
    const formData = new FormData();
    formData.append('file', file);
    setUploading(true);
    try {
      await api.upload(`/audio/devices/${deviceId}/ota`, formData);
      pushLog(`▶ upload sent: ${file.name}${isOnline ? '' : ' (device OFFLINE — will wait for reconnect)'}`);
      setOta({ filename: file.name, status: 'pending', progress: 0 });
      addToast('info', 'Firmware stored — the device is downloading it…');
    } catch (err) {
      pushLog(`✗ upload failed: ${err instanceof Error ? err.message : 'error'}`);
      addToast('error', err instanceof Error ? err.message : 'OTA upload failed');
    } finally {
      setUploading(false);
    }
  };

  const cancelOta = async () => {
    try {
      await api.post(`/audio/devices/${deviceId}/ota/cancel`);
    } catch {
      // best-effort — clear locally regardless
    }
    pushLog('■ cancelled by operator');
    setOta(null);
  };

  const last = status?.lastStatus ?? null;
  const online = status?.status === 'online';
  const otaBusy = !!ota && ota.status !== 'error';

  return (
    <div className="space-y-4">
      <input ref={fileInputRef} type="file" accept=".bin" className="hidden" onChange={handleBinSelected} />

      {/* Header / online */}
      <div className="bryzos-card rounded-3xl px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Cpu className="h-4 w-4 text-surface-400" />
          <div>
            <div className="text-[13px] font-medium text-surface-900 flex items-center gap-2">
              ESP32 Device
              {online ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-500 bg-emerald-500/5 px-1.5 py-0.5 rounded font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Online
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-surface-500 bg-surface-100 px-1.5 py-0.5 rounded font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-surface-300" />
                  Offline
                </span>
              )}
            </div>
            <div className="text-[11px] text-surface-400 mt-0.5">
              {last?.name ? `${last.name} · ` : ''}
              {last?.variant || 'esp32_audio'}
              {last?.fw ? ` · fw ${last.fw}` : ''}
            </div>
          </div>
        </div>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-xl border border-surface-300 card-bg text-[12px] font-medium text-surface-700 hover:bg-surface-50 transition-colors disabled:opacity-50"
        >
          {isFetching ? <Spinner size="sm" /> : <RefreshCcw className="h-3.5 w-3.5" />}
          Refresh
        </button>
      </div>

      {/* Memory / health */}
      <div className="bryzos-card rounded-3xl p-4">
        <h3 className="text-xs font-medium text-surface-500 uppercase tracking-wider mb-3 flex items-center gap-2">
          <MemoryStick className="h-3.5 w-3.5" />
          Memory &amp; Health
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Field label="Variant" value={last?.variant || '—'} />
          <Field label="Firmware" value={last?.fw || '—'} />
          <Field label="Zone name" value={last?.name || '—'} />
          <Field
            label="Uptime"
            value={
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 text-surface-400" />
                {formatUptime(last?.uptime)}
              </span>
            }
          />
          <Field label="Free heap" value={formatBytes(last?.free_heap)} />
          <Field label="Min free heap" value={formatBytes(last?.min_free_heap)} />
          <Field
            label="SD card"
            value={
              last?.sd_ok === undefined
                ? '—'
                : last.sd_ok
                  ? `OK · ${formatBytes(last?.sd_free_bytes)} free`
                  : 'Fault'
            }
          />
          <Field
            label="Ethernet"
            value={
              last?.link_up === undefined ? (
                '—'
              ) : last.link_up ? (
                <span className="inline-flex items-center gap-1 text-emerald-600">
                  <Wifi className="h-3 w-3" />
                  Link up
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-red-500">
                  <WifiOff className="h-3 w-3" />
                  Link down
                </span>
              )
            }
          />
          <Field label="IP" value={<span className="font-mono">{status?.ip_address || last?.ip || '—'}</span>} />
        </div>
        {last?.last_error ? (
          <div className="mt-3 flex items-center gap-2 text-sm text-red-600 bg-red-500/5 rounded-lg px-3 py-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Last error: {last.last_error}
          </div>
        ) : null}
      </div>

      {/* Firmware OTA */}
      <div className="bryzos-card rounded-3xl p-4">
        <h3 className="text-xs font-medium text-surface-500 uppercase tracking-wider mb-3">
          Firmware
        </h3>
        <div className="flex items-center justify-between gap-3">
          <div className="text-[13px] text-surface-700">
            Running <span className="font-medium">{last?.fw || 'unknown'}</span>
            {last?.variant ? <span className="text-surface-400"> · {last.variant}</span> : null}
          </div>
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || otaBusy}
            className="h-8 px-3 inline-flex items-center gap-2 rounded-xl bg-blue-500 text-white text-[12px] font-medium hover:bg-blue-600 transition-colors disabled:opacity-50"
          >
            {uploading ? <Spinner size="sm" /> : <Upload className="h-3.5 w-3.5" />}
            Upload &amp; flash .bin
          </button>
        </div>

        {ota && (
          <div className="mt-3 rounded-xl border border-surface-200 bg-surface-50 px-4 py-3">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-surface-700 truncate">{ota.filename || 'Firmware'}</span>
              <span className={ota.status === 'error' ? 'text-red-600' : 'text-surface-500'}>
                {ota.status === 'error'
                  ? `error: ${ota.error ?? 'unknown'}`
                  : `${ota.status ?? 'pending'}${typeof ota.progress === 'number' ? ` · ${ota.progress}%` : ''}`}
              </span>
            </div>
            {ota.status === 'error' && describeError(ota.error) && (
              <div className="mt-1.5 text-[12px] text-red-600/90">{describeError(ota.error)}</div>
            )}
            {ota.status !== 'error' && (
              <div className="mt-2 h-1.5 w-full rounded-full bg-surface-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-blue-500 transition-all"
                  style={{ width: `${Math.max(2, Math.min(100, ota.progress ?? 0))}%` }}
                />
              </div>
            )}
            <div className="mt-2 flex justify-end">
              <Button variant="ghost" size="sm" onClick={cancelOta}>
                <X className="h-4 w-4" />
                {ota.status === 'error' ? 'Dismiss' : 'Cancel'}
              </Button>
            </div>
          </div>
        )}

        <p className="mt-3 text-[11px] text-surface-400 flex items-center gap-1.5">
          <HardDrive className="h-3 w-3 shrink-0" />
          The .bin is served from <span className="font-mono">/firmware</span>; the device verifies its SHA-256,
          guards the variant, flashes a spare partition, and reboots (auto-rollback on failure). Name the file
          <span className="font-mono"> &lt;variant&gt;-&lt;version&gt;.bin</span>.
        </p>

        {/* Live firmware activity log (newest first) */}
        <div className="mt-4">
          <div className="flex items-center justify-between mb-1.5">
            <h4 className="text-[11px] font-medium text-surface-500 uppercase tracking-wider">Activity log</h4>
            {otaLog.length > 0 && (
              <button
                onClick={() => setOtaLog([])}
                className="text-[11px] text-surface-400 hover:text-surface-600"
              >
                Clear
              </button>
            )}
          </div>
          <div className="h-40 overflow-y-auto rounded-lg border border-surface-200 bg-surface-50 p-2 font-mono text-[11px] leading-relaxed">
            {otaLog.length === 0 ? (
              <div className="text-surface-400">
                No firmware activity yet. Upload a .bin to see live progress here.
              </div>
            ) : (
              [...otaLog].reverse().map((l, i) => (
                <div key={otaLog.length - i} className="text-surface-700">
                  <span className="text-surface-400">{l.t}</span> {l.msg}
                </div>
              ))
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-surface-400">
            Full server-side detail (command sent, firmware pull, every device ack) is in the container logs:
            <span className="font-mono"> docker logs lightman-app -f | grep -E '\[OTA\]|cmd/result'</span>
          </p>
        </div>
      </div>
    </div>
  );
}
