import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { adminWs } from '../lib/ws';
import { useToastStore } from '../stores/toast';
import { Button } from './ui/Button';
import {
  RefreshCcw,
  Upload,
  HardDrive,
  Music,
  Wifi,
  WifiOff,
  AlertTriangle,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';

interface AudioFile {
  path: string;
  size?: number;
  sha256?: string;
  mtime?: number;
}

interface CurrentTransfer {
  transferId?: string;
  path?: string;
  filename?: string;
  status?: string;
  progress?: number;
  error?: string | null;
}

interface FilesResponse {
  files: AudioFile[];
  currentTransfer: CurrentTransfer | null;
  scanRequested: boolean;
  mqttConnected: boolean;
}

interface LastStatus {
  ip?: string;
  name?: string;
  variant?: string;
  fw?: string;
  sd_free_bytes?: number;
  sd_total_bytes?: number;
  online?: boolean;
}

interface StatusResponse {
  id: string;
  status: string;
  last_seen: string | null;
  ip_address: string | null;
  lastStatus: LastStatus | null;
  currentTransfer: CurrentTransfer | null;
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

export function AudioDevicePanel({ deviceId }: { deviceId: string }) {
  const queryClient = useQueryClient();
  const addToast = useToastStore((s) => s.addToast);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replacePathRef = useRef<string | null>(null);
  const [transfer, setTransfer] = useState<CurrentTransfer | null>(null);
  const [uploading, setUploading] = useState(false);

  const filesKey = useMemo(() => ['audio-files', deviceId], [deviceId]);
  const statusKey = useMemo(() => ['audio-status', deviceId], [deviceId]);

  const {
    data: filesData,
    isFetching: filesFetching,
    refetch: refetchFiles,
  } = useQuery({
    queryKey: filesKey,
    queryFn: () => api.get<FilesResponse>(`/audio/devices/${deviceId}/files`),
  });

  const { data: statusData } = useQuery({
    queryKey: statusKey,
    queryFn: () => api.get<StatusResponse>(`/audio/devices/${deviceId}/status`),
    refetchInterval: 30000,
  });

  // Seed the in-flight transfer from whatever the server last knew about.
  useEffect(() => {
    setTransfer(filesData?.currentTransfer ?? statusData?.currentTransfer ?? null);
  }, [filesData?.currentTransfer, statusData?.currentTransfer]);

  // Live MQTT-driven updates pushed over the admin WebSocket.
  useEffect(() => {
    const unsubInventory = adminWs.on('audio:inventory', (_e, data) => {
      const d = data as { deviceId: string; files: AudioFile[] };
      if (d.deviceId !== deviceId) return;
      queryClient.setQueryData<FilesResponse>(filesKey, (old) =>
        old ? { ...old, files: d.files } : old,
      );
    });
    const unsubStatus = adminWs.on('audio:status', (_e, data) => {
      const d = data as { deviceId: string };
      if (d.deviceId !== deviceId) return;
      queryClient.invalidateQueries({ queryKey: statusKey });
    });
    const unsubTransfer = adminWs.on('audio:transfer', (_e, data) => {
      const d = data as {
        deviceId: string;
        status?: string;
        progress?: number;
        error?: string | null;
      };
      if (d.deviceId !== deviceId) return;
      if (d.status === 'done') {
        setTransfer(null);
        addToast('success', 'File replaced on the device');
        queryClient.invalidateQueries({ queryKey: filesKey });
      } else if (d.status === 'error') {
        setTransfer((t) => ({ ...(t || {}), status: 'error', error: d.error ?? 'error' }));
        addToast('error', `Replace failed: ${d.error ?? 'unknown error'}`);
      } else {
        setTransfer((t) => ({ ...(t || {}), status: d.status, progress: d.progress }));
      }
    });
    return () => {
      unsubInventory();
      unsubStatus();
      unsubTransfer();
    };
  }, [deviceId, queryClient, addToast, filesKey, statusKey]);

  const openFilePicker = (existingPath: string | null) => {
    replacePathRef.current = existingPath;
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file later
    if (!file) return;

    // Replacing a listed file keeps its exact SD path. For a brand-new file, let
    // the operator confirm/edit the destination — the target folder must already
    // exist on the device (canonical layout is /audio/1.mp3 … /audio/6.mp3, but
    // some SD cards keep files at the root).
    let sdPath: string;
    if (replacePathRef.current) {
      sdPath = replacePathRef.current;
    } else {
      const chosen = window.prompt(
        'Destination path on the SD card (the folder must already exist on the device):',
        `/audio/${file.name}`,
      );
      if (!chosen || !chosen.trim()) return; // cancelled
      sdPath = chosen.trim();
    }
    const formData = new FormData();
    formData.append('file', file);
    formData.append('path', sdPath);

    setUploading(true);
    try {
      await api.upload(`/audio/devices/${deviceId}/upload`, formData);
      setTransfer({ path: sdPath, filename: file.name, status: 'pending', progress: 0 });
      addToast('info', 'Upload stored — the device is downloading it…');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      replacePathRef.current = null;
    }
  };

  const retry = async () => {
    try {
      await api.post(`/audio/devices/${deviceId}/retry`);
      setTransfer((t) => (t ? { ...t, status: 'pending', progress: 0, error: null } : t));
      addToast('info', 'Retrying — the device is downloading again…');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Retry failed');
    }
  };

  const dismiss = async () => {
    try {
      await api.post(`/audio/devices/${deviceId}/transfer/dismiss`);
    } catch {
      // best-effort — clear locally regardless
    }
    setTransfer(null);
  };

  const deleteFile = async (path: string) => {
    if (!window.confirm(`Delete ${path} from the device?`)) return;
    try {
      await api.post(`/audio/devices/${deviceId}/command`, { action: 'delete_file', path });
      addToast('info', 'Delete requested — the device will update its list.');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const files = filesData?.files ?? [];
  const status = statusData;
  const last = status?.lastStatus ?? null;
  const online = status?.status === 'online';
  const mqttDown = filesData ? filesData.mqttConnected === false : false;
  const busy = !!transfer && transfer.status !== 'error';

  return (
    <div className="bryzos-card rounded-2xl overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.wav,.ogg,.oga,.aac,.m4a,audio/*"
        className="hidden"
        onChange={handleFileSelected}
      />

      {/* Header */}
      <div className="px-5 py-4 border-b border-[var(--glass-border)] flex items-center gap-3">
        <div className="h-10 w-10 rounded-lg bg-primary-100 flex items-center justify-center shrink-0">
          <Music className="h-5 w-5 text-primary-600" />
        </div>
        <div className="flex-1">
          <h2 className="text-lg font-bold text-surface-900">Audio Files (SD card)</h2>
          <p className="text-sm text-surface-500">Inventory and replace tracks on the ESP32</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => refetchFiles()}
          loading={filesFetching}
        >
          <RefreshCcw className="h-4 w-4" />
          Fetch
        </Button>
      </div>

      <div className="p-5 space-y-4">
        {/* Status row */}
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="inline-flex items-center gap-1.5">
            {online ? (
              <Wifi className="h-4 w-4 text-emerald-500" />
            ) : (
              <WifiOff className="h-4 w-4 text-surface-400" />
            )}
            <span className={online ? 'text-emerald-600 font-medium' : 'text-surface-500'}>
              {online ? 'Online' : 'Offline'}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-surface-600">
            <HardDrive className="h-4 w-4 text-surface-400" />
            SD free: {formatBytes(last?.sd_free_bytes)}
            {last?.sd_total_bytes ? ` / ${formatBytes(last.sd_total_bytes)}` : ''}
          </span>
          {last?.name && <span className="font-medium text-surface-700">{last.name}</span>}
          {last?.variant && <span className="text-surface-500">{last.variant}</span>}
          {last?.fw && <span className="text-surface-500">fw {last.fw}</span>}
          {status?.ip_address && (
            <span className="font-mono text-surface-500">{status.ip_address}</span>
          )}
        </div>

        {mqttDown && (
          <div className="flex items-center gap-2 text-sm text-amber-600 bg-amber-500/5 rounded-lg px-3 py-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            MQTT broker is not connected — status and replace are unavailable until it comes online.
          </div>
        )}

        {/* In-flight transfer */}
        {transfer && (
          <div className="rounded-xl border border-surface-200 bg-surface-50 px-4 py-3">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-surface-700 truncate">
                {transfer.filename || transfer.path || 'Transfer'}
              </span>
              <span
                className={
                  transfer.status === 'error' ? 'text-red-600' : 'text-surface-500'
                }
              >
                {transfer.status === 'error'
                  ? `error: ${transfer.error ?? 'unknown'}`
                  : `${transfer.status ?? 'pending'}${
                      typeof transfer.progress === 'number' ? ` · ${transfer.progress}%` : ''
                    }`}
              </span>
            </div>
            {transfer.status !== 'error' && (
              <div className="mt-2 h-1.5 w-full rounded-full bg-surface-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary-500 transition-all"
                  style={{ width: `${Math.max(2, Math.min(100, transfer.progress ?? 0))}%` }}
                />
              </div>
            )}
            {transfer.status === 'error' && (
              <div className="mt-2 flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={retry}>
                  <RotateCcw className="h-4 w-4" />
                  Retry
                </Button>
                <Button variant="ghost" size="sm" onClick={dismiss}>
                  <X className="h-4 w-4" />
                  Dismiss
                </Button>
              </div>
            )}
          </div>
        )}

        {/* File list */}
        {files.length === 0 ? (
          <div className="text-sm text-surface-500 py-6 text-center">
            No files reported yet. Click <span className="font-medium">Fetch</span> to ask the
            device to scan its SD card.
          </div>
        ) : (
          <div className="divide-y divide-surface-100 border border-surface-200 rounded-xl overflow-hidden">
            {files.map((f) => (
              <div
                key={f.path}
                className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-50"
              >
                <Music className="h-4 w-4 text-surface-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-sm text-surface-800 truncate">{f.path}</div>
                  <div className="text-xs text-surface-400">{formatBytes(f.size)}</div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || uploading}
                  onClick={() => openFilePicker(f.path)}
                >
                  <Upload className="h-4 w-4" />
                  Replace
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || uploading}
                  onClick={() => deleteFile(f.path)}
                  title="Delete from device"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Add new */}
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || uploading}
            loading={uploading}
            onClick={() => openFilePicker(null)}
          >
            <Upload className="h-4 w-4" />
            Upload new file
          </Button>
        </div>
      </div>
    </div>
  );
}
