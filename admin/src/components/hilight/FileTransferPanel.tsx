import { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, RefreshCw, Trash2, Upload } from 'lucide-react';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import { pushHilightFile } from '../../lib/hilightApi';
import { useToastStore } from '../../stores/toast';
import type { DownloadState, RemoteFile } from '../../hooks/useHilightSession';

interface Props {
  deviceId: string;
  files: RemoteFile[] | null;
  /** The folder on the device, straight from the agent — so nobody has to
   *  guess where a file went. */
  filesRoot: string | null;
  download: DownloadState | null;
  onRefresh: () => void;
  onFetch: (name: string) => void;
  onDelete: (name: string) => void;
  disabled: boolean;
}

const MAX_BYTES = 100 * 1024 * 1024;

/**
 * Move files to and from the root of the kiosk's system drive (C:\).
 *
 * Both directions are confined to that one folder, and the admin never supplies
 * a path — only a name within it. To retrieve something that isn't there yet,
 * copy it in using the remote desktop you are already driving: the control you
 * already hold is the authorisation, rather than a path field that would also
 * reach the agent's own program directory.
 */
export function FileTransferPanel({
  deviceId,
  files,
  filesRoot,
  download,
  onRefresh,
  onFetch,
  onDelete,
  disabled,
}: Props) {
  const toast = useToastStore((s) => s.addToast);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const requested = useRef(false);

  // Ask once when the panel first becomes usable, rather than polling — the
  // agent pushes an updated list after every change anyway.
  useEffect(() => {
    if (disabled || requested.current) return;
    requested.current = true;
    onRefresh();
  }, [disabled, onRefresh]);

  const handleUpload = async (file: File) => {
    if (file.size > MAX_BYTES) {
      toast('error', `${file.name} is larger than the 100 MB limit`);
      return;
    }
    setUploading(true);
    try {
      await pushHilightFile(deviceId, file);
      toast('success', `Sent ${file.name} to the device`);
      onRefresh();
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'The transfer failed');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="card" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>Files</div>
          {filesRoot && (
            <div
              title={filesRoot}
              style={{
                fontSize: 10,
                color: 'var(--text-2)',
                fontFamily: 'ui-monospace, monospace',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {filesRoot}
            </div>
          )}
        </div>
        <button
          className="btn sm"
          onClick={onRefresh}
          disabled={disabled}
          title="Refresh the list"
          style={{ padding: '2px 6px' }}
        >
          <RefreshCw size={12} />
        </button>
      </div>

      <input
        ref={inputRef}
        type="file"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleUpload(file);
        }}
      />

      <Button
        variant="secondary"
        size="sm"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? <Spinner /> : <Upload size={13} />} Send a file
      </Button>

      {download && (
        <div style={{ display: 'grid', gap: 4, fontSize: 11 }}>
          <div
            title={download.name}
            style={{
              color: 'var(--text-2)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            Receiving {download.name} — {formatBytes(download.received)}
            {download.total ? ` / ${formatBytes(download.total)}` : ''}
          </div>
          <div style={{ height: 3, background: 'var(--border)', borderRadius: 2 }}>
            <div
              style={{
                height: '100%',
                borderRadius: 2,
                background: 'var(--accent, #4c8bf5)',
                width: download.total
                  ? `${Math.min(100, Math.round((download.received / download.total) * 100))}%`
                  : '30%',
                transition: 'width 120ms linear',
              }}
            />
          </div>
        </div>
      )}

      {files === null ? (
        <div style={{ fontSize: 11, color: 'var(--text-2)' }}>Loading…</div>
      ) : files.length === 0 ? (
        <div
          className="row"
          style={{
            gap: 6,
            fontSize: 11,
            color: 'var(--text-2)',
            lineHeight: 1.5,
            alignItems: 'flex-start',
            minWidth: 0,
          }}
        >
          <FolderOpen size={13} style={{ flexShrink: 0 }} />
          <span style={{ minWidth: 0 }}>
            Nothing here yet. Anything you send lands in the root of the device's system drive
            (C:\) — and to pull a file back, copy it there on the remote screen first.
          </span>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 4 }}>
          {files.map((file) => (
            <div
              key={file.name}
              className="row"
              style={{ gap: 6, justifyContent: 'space-between', fontSize: 11, minWidth: 0 }}
            >
              <span
                title={`${file.name} — ${formatBytes(file.size)}`}
                style={{
                  // Without minWidth:0 a flex item refuses to shrink below its
                  // content, so one long name widens the whole sidebar instead
                  // of ellipsising.
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {file.name}
              </span>
              <span className="row" style={{ gap: 2, flexShrink: 0 }}>
                <span style={{ color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>
                  {formatBytes(file.size)}
                </span>
                <button
                  className="btn sm"
                  style={{ padding: '2px 5px' }}
                  disabled={disabled || !!download}
                  title="Download to this computer"
                  onClick={() => onFetch(file.name)}
                >
                  <Download size={12} />
                </button>
                <button
                  className="btn sm"
                  style={{ padding: '2px 5px' }}
                  disabled={disabled}
                  title="Delete from the device"
                  onClick={() => onDelete(file.name)}
                >
                  <Trash2 size={12} />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
