import { useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Search,
  Upload,
  LayoutGrid,
  List,
  Film,
  FileText,
  Image,
  X,
  FileImage,
  Monitor,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { useAuthStore } from '../stores/auth';
import { formatFileSize, formatDate } from '../lib/utils';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { AssignToDeviceDialog } from '../components/AssignToDeviceDialog';
import { TiffImage, isTiffUrl } from '../components/TiffImage';
import type { Content } from '../lib/types';

type ViewMode = 'grid' | 'list';
type ContentTypeFilter = '' | 'video' | 'image' | 'document';

function getTypeBadgeVariant(type: string): 'info' | 'success' | 'neutral' {
  if (type === 'video') return 'info';
  if (type === 'image') return 'success';
  return 'neutral';
}

function mimeToContentType(mime: string): 'video' | 'image' | 'document' {
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('image/')) return 'image';
  return 'document';
}

function ContentIcon({ type }: { type: string }) {
  if (type === 'video') return <Film className="h-4 w-4" />;
  if (type === 'image') return <Image className="h-4 w-4" />;
  return <FileText className="h-4 w-4" />;
}

const CONTENT_UPLOAD_ACCEPT = 'video/*,.mov,image/*,.tif,.tiff,audio/*,.pdf,.zip';
const CONTENT_UPLOAD_HINT = 'Video, MOV, image, TIFF, audio, PDF, or ZIP files';

// ---------------------------------------------------------------------------
// Upload Dialog
// ---------------------------------------------------------------------------

interface UploadDialogProps {
  open: boolean;
  onClose: () => void;
  siteId: string;
  onSuccess: () => void;
}

// Identity for de-duping: the same file dropped twice should not upload twice.
function fileKey(f: File) {
  return `${f.name}|${f.size}|${f.lastModified}`;
}

function UploadDialog({ open, onClose, siteId, onSuccess }: UploadDialogProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [progress, setProgress] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addToast = useToastStore((s) => s.addToast);
  const token = useAuthStore((s) => s.token);

  const single = files.length === 1;

  const reset = useCallback(() => {
    setFiles([]);
    setName('');
    setDescription('');
    setProgress(0);
    setCurrentIndex(0);
    setErrors({});
    setUploading(false);
    setDragOver(false);
  }, []);

  const handleClose = useCallback(() => {
    if (uploading) return;
    reset();
    onClose();
  }, [uploading, reset, onClose]);

  // Selecting again appends rather than replaces, so files can be gathered from
  // several folders in one go.
  const handleFilesSelect = useCallback((incoming: FileList | File[]) => {
    const list = Array.from(incoming);
    if (list.length === 0) return;

    setFiles((prev) => {
      const seen = new Set(prev.map(fileKey));
      const merged = [...prev];
      for (const f of list) {
        if (!seen.has(fileKey(f))) {
          seen.add(fileKey(f));
          merged.push(f);
        }
      }
      // Only the single-file case gets an editable name, prefilled from the file.
      if (merged.length === 1) {
        setName((n) => n || merged[0].name.replace(/\.[^.]+$/, ''));
      }
      return merged;
    });
  }, []);

  const removeFile = useCallback((key: string) => {
    setFiles((prev) => prev.filter((f) => fileKey(f) !== key));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (e.dataTransfer.files.length) handleFilesSelect(e.dataTransfer.files);
    },
    [handleFilesSelect]
  );

  const handleUpload = useCallback(async () => {
    if (files.length === 0) return;

    setUploading(true);
    setProgress(0);
    setErrors({});

    // Weight the bar by bytes so one large video among small files does not
    // look stalled at "1/5".
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0) || 1;
    let doneBytes = 0;

    const uploadOne = (f: File) =>
      new Promise<void>((resolve, reject) => {
        const formData = new FormData();
        formData.append('file', f);
        formData.append(
          'name',
          files.length === 1 ? name || f.name : f.name.replace(/\.[^.]+$/, '')
        );
        formData.append('description', description);
        formData.append('site_id', siteId);

        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/content');

        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }

        xhr.upload.addEventListener('progress', (e) => {
          if (e.lengthComputable) {
            setProgress(Math.round(((doneBytes + e.loaded) / totalBytes) * 100));
          }
        });

        xhr.addEventListener('load', () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            try {
              const json = JSON.parse(xhr.responseText);
              reject(new Error(json.error || 'Upload failed'));
            } catch {
              reject(new Error('Upload failed'));
            }
          }
        });

        xhr.addEventListener('error', () => reject(new Error('Network error')));
        xhr.addEventListener('abort', () => reject(new Error('Upload cancelled')));
        xhr.send(formData);
      });

    // A failure never aborts the batch — every file gets its turn, and what
    // failed is reported at the end.
    const failed: File[] = [];
    const nextErrors: Record<string, string> = {};
    let succeeded = 0;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setCurrentIndex(i);
      try {
        await uploadOne(f);
        succeeded++;
      } catch (err) {
        failed.push(f);
        nextErrors[fileKey(f)] = err instanceof Error ? err.message : 'Upload failed';
      }
      // Advance past this file either way, keeping the bar monotonic.
      doneBytes += f.size;
      setProgress(Math.round((doneBytes / totalBytes) * 100));
    }

    if (failed.length === 0) {
      addToast(
        'success',
        succeeded === 1
          ? `"${name || files[0].name}" uploaded successfully`
          : `${succeeded} files uploaded successfully`
      );
      reset();
      onClose();
      onSuccess();
      return;
    }

    if (succeeded === 0) {
      addToast(
        'error',
        failed.length === 1
          ? nextErrors[fileKey(failed[0])] || 'Upload failed'
          : `All ${failed.length} uploads failed`
      );
    } else {
      addToast('warning', `${succeeded} uploaded, ${failed.length} failed`);
      onSuccess();
    }

    // Keep the dialog open holding only what still needs to go up.
    setFiles(failed);
    setErrors(nextErrors);
    setProgress(0);
    setCurrentIndex(0);
    setUploading(false);
  }, [files, name, description, siteId, token, addToast, reset, onClose, onSuccess]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/30" onClick={handleClose} />

      {/* Modal */}
      <div className="relative bryzos-card rounded-3xl shadow-xl w-full max-w-md mx-4">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200">
          <h2 className="text-lg font-bold text-surface-900">Upload Content</h2>
          <button
            onClick={handleClose}
            disabled={uploading}
            aria-label="Close upload dialog"
            className="h-7 w-7 inline-flex items-center justify-center rounded-md text-surface-400 hover:text-surface-600 hover:bg-surface-100 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3">
          {/* Drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border-2 border-dashed transition-colors ${
              files.length > 0 ? 'p-3' : 'flex flex-col items-center justify-center p-6'
            } ${
              dragOver
                ? 'border-primary-400 bg-primary-50'
                : files.length > 0
                ? 'border-surface-300 bg-surface-50'
                : 'border-surface-300 hover:border-surface-400'
            }`}
          >
            {files.length > 0 ? (
              <>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-semibold text-surface-600">
                    {files.length} file{files.length === 1 ? '' : 's'} selected
                  </p>
                  {!uploading && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-xs text-primary-600 hover:text-primary-700 font-medium"
                    >
                      + Add more
                    </button>
                  )}
                </div>
                <ul className="max-h-44 overflow-y-auto space-y-1">
                  {files.map((f, i) => {
                    const key = fileKey(f);
                    const err = errors[key];
                    return (
                      <li
                        key={key}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded-lg ${
                          err
                            ? 'bg-red-50'
                            : uploading && i === currentIndex
                            ? 'bg-primary-50'
                            : 'bg-white/60'
                        }`}
                      >
                        <div className="text-surface-400 shrink-0">
                          <ContentIcon type={mimeToContentType(f.type)} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-surface-900 truncate">
                            {f.name}
                          </p>
                          <p className={`text-xs ${err ? 'text-red-600' : 'text-surface-500'}`}>
                            {err || `${formatFileSize(f.size)} · ${f.type || 'unknown'}`}
                          </p>
                        </div>
                        {!uploading && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeFile(key);
                            }}
                            aria-label={`Remove ${f.name}`}
                            className="h-6 w-6 shrink-0 inline-flex items-center justify-center rounded-md text-surface-400 hover:text-red-600 hover:bg-red-500/5"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <>
                <Upload className="h-6 w-6 text-surface-400 mb-2" />
                <p className="text-base text-surface-600">
                  Drag &amp; drop files or{' '}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-primary-600 hover:text-primary-700 font-medium"
                  >
                    browse
                  </button>
                </p>
                <p className="text-xs text-surface-400 mt-1">
                  {CONTENT_UPLOAD_HINT}
                </p>
              </>
            )}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              accept={CONTENT_UPLOAD_ACCEPT}
              onChange={(e) => {
                if (e.target.files?.length) handleFilesSelect(e.target.files);
                // Allow re-picking the same file after it was removed.
                e.target.value = '';
              }}
            />
          </div>

          {/* Name field — only meaningful for a single file; a batch is named
              from each file's own name. */}
          {single ? (
            <div>
              <label className="block text-sm font-semibold text-surface-600 mb-1.5">
                Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Content name"
                className="h-10 w-full px-3 rounded-xl border border-surface-300 text-base text-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
              />
            </div>
          ) : files.length > 1 ? (
            <p className="text-xs text-surface-400">
              Each item is named after its file.
            </p>
          ) : null}

          {/* Description field */}
          <div>
            <label className="block text-sm font-semibold text-surface-600 mb-1.5">
              Description
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                files.length > 1
                  ? 'Optional description, applied to all items'
                  : 'Optional description'
              }
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-surface-300 text-base text-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 resize-none"
            />
          </div>

          {/* Progress bar */}
          {uploading && (
            <div>
              <div className="flex items-center justify-between text-xs text-surface-600 mb-1">
                <span className="truncate pr-2">
                  {files.length > 1
                    ? `Uploading ${currentIndex + 1} of ${files.length} — ${files[currentIndex]?.name ?? ''}`
                    : 'Uploading...'}
                </span>
                <span className="shrink-0">{progress}%</span>
              </div>
              <div className="h-1.5 bg-surface-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary-600 rounded-full transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-surface-200">
          <Button variant="secondary" size="sm" onClick={handleClose} disabled={uploading}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleUpload}
            disabled={files.length === 0 || uploading}
            loading={uploading}
          >
            {files.length > 1 ? `Upload ${files.length} files` : 'Upload'}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Content Grid Card
// ---------------------------------------------------------------------------

function ContentGridCard({
  item,
  onClick,
  onDisplay,
  onDelete,
  selected,
  onSelect,
}: {
  item: Content;
  onClick: () => void;
  onDisplay?: () => void;
  onDelete: () => void;
  selected: boolean;
  onSelect: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-left bryzos-card rounded-3xl overflow-hidden group ${
        selected ? 'ring-2 ring-primary-200' : ''
      }`}
    >
      {/* Thumbnail area */}
      <div className="aspect-video bg-surface-100 flex items-center justify-center relative overflow-hidden">
        {item.type === 'image' ? (
          isTiffUrl(item.url) ? (
            <TiffImage
              url={item.url}
              alt={item.name}
              className="w-full h-full object-cover"
              maxSize={480}
            />
          ) : (
            <img
              src={item.url}
              alt={item.name}
              className="w-full h-full object-cover"
              loading="lazy"
            />
          )
        ) : item.type === 'video' ? (
          <Film className="h-8 w-8 text-surface-400" />
        ) : (
          <FileText className="h-8 w-8 text-surface-400" />
        )}

        {/* Checkbox */}
        <div
          className={`absolute top-1.5 left-1.5 ${selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} transition-opacity`}
          onClick={onSelect}
          onKeyDown={(e) => { if (e.key === 'Enter') onSelect(e as any); }}
          role="checkbox"
          aria-checked={selected}
          tabIndex={0}
        >
          <div className={`h-5 w-5 rounded border-2 flex items-center justify-center transition-colors ${
            selected ? 'bg-primary-600 border-primary-600 text-white' : 'bg-white/90 border-surface-300 hover:border-surface-400'
          }`}>
            {selected && (
              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            )}
          </div>
        </div>

        <div className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          {/* Display on device button (video only) */}
          {item.type === 'video' && onDisplay && (
            <div
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onDisplay();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.stopPropagation();
                  onDisplay();
                }
              }}
              className="h-7 w-7 inline-flex items-center justify-center rounded-md bg-white/90 text-surface-400 hover:text-surface-600 hover:bg-white shadow-sm"
              title="Display on device"
              aria-label="Display on device"
            >
              <Monitor className="h-3.5 w-3.5" />
            </div>
          )}
          {/* Delete button */}
          <div
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.stopPropagation();
                onDelete();
              }
            }}
            className="h-7 w-7 inline-flex items-center justify-center rounded-md bg-white/90 text-red-400 hover:text-red-600 hover:bg-white shadow-sm"
            title="Delete"
            aria-label="Delete"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </div>
        </div>
      </div>

      {/* Card body */}
      <div className="p-3">
        <p className="text-base font-medium text-surface-900 truncate">{item.name}</p>
        <div className="flex items-center gap-2 mt-1.5">
          <Badge variant={getTypeBadgeVariant(item.type)}>{item.type}</Badge>
          <span className="text-xs text-surface-400">v{item.current_version}</span>
          <span className="text-xs text-surface-400">{formatFileSize(item.file_size)}</span>
        </div>
      </div>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Main Content List Page
// ---------------------------------------------------------------------------

export function ContentListPage() {
  const navigate = useNavigate();
  const activeSiteId = useSiteStore((s) => s.activeSiteId);

  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<ContentTypeFilter>('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [displayTarget, setDisplayTarget] = useState<{ url: string; name: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const addToast = useToastStore((s) => s.addToast);

  const queryKey = ['content', activeSiteId, typeFilter, search];

  const { data, isLoading, refetch } = useQuery({
    queryKey,
    queryFn: async () => {
      if (!activeSiteId) return [] as Content[];

      const params = new URLSearchParams();
      params.set('site_id', activeSiteId);
      if (typeFilter) params.set('type', typeFilter);
      if (search) params.set('search', search);

      return api.get<Content[]>(`/content?${params.toString()}`);
    },
    enabled: !!activeSiteId,
  });

  const items = data ?? [];

  const toggleSelect = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  }, [items, selectedIds.size]);

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/content/${deleteTarget.id}`);
      addToast('success', `"${deleteTarget.name}" deleted successfully`);
      setDeleteTarget(null);
      setSelectedIds((prev) => { const next = new Set(prev); next.delete(deleteTarget.id); return next; });
      refetch();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, addToast, refetch]);

  const handleBulkDelete = useCallback(async () => {
    setDeleting(true);
    try {
      const ids = Array.from(selectedIds);
      await Promise.all(ids.map((id) => api.delete(`/content/${id}`)));
      addToast('success', `${ids.length} item(s) deleted successfully`);
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
      refetch();
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Bulk delete failed');
    } finally {
      setDeleting(false);
    }
  }, [selectedIds, addToast, refetch]);

  const hasActiveFilters = search || typeFilter;

  const clearFilters = () => {
    setSearch('');
    setTypeFilter('');
  };

  if (!activeSiteId) {
    return (
      <EmptyState
        icon={FileImage}
        title="No site selected"
        description="Select a site from the header to manage content."
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-surface-900 leading-tight">Media</h1>
        <Button size="sm" onClick={() => setUploadOpen(true)}>
          <Upload className="h-3.5 w-3.5" />
          Upload
        </Button>
      </div>

      {/* Selection toolbar */}
      {selectedIds.size > 0 && (
        <div className="flex items-center gap-3 px-3 py-2 bryzos-card rounded-3xl">
          <span className="text-base font-medium text-primary-700">
            {selectedIds.size} selected
          </span>
          <button
            onClick={toggleSelectAll}
            className="text-base text-primary-600 hover:text-primary-700 font-medium"
          >
            {selectedIds.size === items.length ? 'Deselect all' : 'Select all'}
          </button>
          <div className="flex-1" />
          <Button
            size="sm"
            onClick={() => setBulkDeleteOpen(true)}
            className="bg-red-600 hover:bg-red-700 text-white"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete ({selectedIds.size})
          </Button>
          <button
            onClick={() => setSelectedIds(new Set())}
            className="h-7 w-7 inline-flex items-center justify-center rounded-md text-surface-400 hover:text-surface-600 hover:bg-surface-100"
            title="Clear selection"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filter bar */}
      <div className="bryzos-card rounded-3xl p-4 flex flex-wrap items-center gap-2">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-surface-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
            className="h-10 w-full pl-8 pr-3 rounded-xl border border-surface-300 card-bg text-base text-surface-900 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
            placeholder="Search content..."
          />
        </div>

        {/* Type filter */}
        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value as ContentTypeFilter);
          }}
          className="h-10 w-[130px] px-2 rounded-xl border border-surface-300 card-bg text-base text-surface-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          <option value="">All types</option>
          <option value="video">Video</option>
          <option value="image">Image</option>
          <option value="document">Document</option>
        </select>

        {/* Clear filters */}
        {hasActiveFilters && (
          <button
            onClick={clearFilters}
            className="h-10 px-2 inline-flex items-center gap-1 rounded-md text-base text-surface-500 hover:text-surface-700 hover:bg-surface-100"
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}

        <div className="flex-1" />

        {/* View toggle */}
        <div className="flex items-center border border-surface-200 rounded-xl overflow-hidden">
          <button
            onClick={() => setViewMode('grid')}
            className={`h-8 w-8 inline-flex items-center justify-center transition-colors ${
              viewMode === 'grid'
                ? 'bg-surface-100 text-surface-900'
                : 'text-surface-400 hover:text-surface-600'
            }`}
            title="Grid view"
            aria-label="Grid view"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setViewMode('list')}
            className={`h-8 w-8 inline-flex items-center justify-center transition-colors ${
              viewMode === 'list'
                ? 'bg-surface-100 text-surface-900'
                : 'text-surface-400 hover:text-surface-600'
            }`}
            title="List view"
            aria-label="List view"
          >
            <List className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Loading state */}
      {isLoading && (
        <div className="flex items-center justify-center py-16">
          <Spinner />
        </div>
      )}

      {/* Empty state */}
      {!isLoading && items.length === 0 && (
        <EmptyState
          icon={FileImage}
          title="No content found"
          description={
            hasActiveFilters
              ? 'Try adjusting your search or filters.'
              : 'Upload one or more videos, MOVs, images, audio, PDFs, or ZIPs to use in apps and playlists.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button size="sm" onClick={() => setUploadOpen(true)}>
                <Upload className="h-3.5 w-3.5" />
                Upload
              </Button>
            )
          }
        />
      )}

      {/* Grid view */}
      {!isLoading && items.length > 0 && viewMode === 'grid' && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {items.map((item) => (
            <ContentGridCard
              key={item.id}
              item={item}
              onClick={() => navigate(`/content/${item.id}`)}
              onDisplay={
                item.type === 'video'
                  ? () => setDisplayTarget({ url: item.url, name: item.name })
                  : undefined
              }
              onDelete={() => setDeleteTarget({ id: item.id, name: item.name })}
              selected={selectedIds.has(item.id)}
              onSelect={(e) => toggleSelect(item.id, e)}
            />
          ))}
        </div>
      )}

      {/* List view */}
      {!isLoading && items.length > 0 && viewMode === 'list' && (
        <div className="bryzos-card rounded-3xl overflow-hidden">
          <table className="w-full">
            <thead className="bg-surface-50 border-b border-surface-200">
              <tr>
                <th className="px-3 py-2 w-10">
                  <input
                    type="checkbox"
                    checked={items.length > 0 && selectedIds.size === items.length}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-surface-300 text-primary-600 focus:ring-primary-500"
                  />
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Name
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Type
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Version
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Size
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Created By
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Date
                </th>
                <th className="px-3 py-2 w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100">
              {items.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => navigate(`/content/${item.id}`)}
                  className={`cursor-pointer transition-colors ${
                    selectedIds.has(item.id) ? 'bg-primary-50 hover:bg-primary-100' : 'hover:bg-surface-50'
                  }`}
                >
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedIds.has(item.id)}
                      onChange={(e) => toggleSelect(item.id, e as any)}
                      className="h-4 w-4 rounded border-surface-300 text-primary-600 focus:ring-primary-500"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-7 w-7 rounded bg-surface-100 flex items-center justify-center shrink-0">
                        <ContentIcon type={item.type} />
                      </div>
                      <span className="text-base font-medium text-surface-900 truncate max-w-[200px]">
                        {item.name}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={getTypeBadgeVariant(item.type)}>{item.type}</Badge>
                  </td>
                  <td className="px-3 py-2 text-base text-surface-600">v{item.current_version}</td>
                  <td className="px-3 py-2 text-base text-surface-600">
                    {formatFileSize(item.file_size)}
                  </td>
                  <td className="px-3 py-2 text-base text-surface-600">{item.created_by}</td>
                  <td className="px-3 py-2 text-base text-surface-500">
                    {formatDate(item.created_at)}
                  </td>
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-1">
                      {item.type === 'video' && (
                        <button
                          onClick={() =>
                            setDisplayTarget({ url: item.url, name: item.name })
                          }
                          className="h-7 w-7 inline-flex items-center justify-center rounded-md text-surface-400 hover:text-surface-600 hover:bg-surface-100 transition-colors"
                          title="Display on device"
                          aria-label="Display on device"
                        >
                          <Monitor className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => setDeleteTarget({ id: item.id, name: item.name })}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-md text-surface-400 hover:text-red-600 hover:bg-red-500/5 transition-colors"
                        title="Delete"
                        aria-label="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Upload dialog */}
      <UploadDialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        siteId={activeSiteId}
        onSuccess={() => {
          refetch();
        }}
      />

      {/* Assign to device dialog */}
      <AssignToDeviceDialog
        open={displayTarget !== null}
        onClose={() => setDisplayTarget(null)}
        siteId={activeSiteId}
        contentUrl={displayTarget?.url}
        contentName={displayTarget?.name}
      />

      {/* Delete confirmation dialog */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/30" onClick={() => !deleting && setDeleteTarget(null)} />
          <div className="relative bryzos-card rounded-3xl shadow-xl w-full max-w-sm mx-4">
            <div className="p-4">
              <h3 className="text-lg font-bold text-surface-900">Delete Content</h3>
              <p className="mt-2 text-base text-surface-600">
                Are you sure you want to delete <strong>"{deleteTarget.name}"</strong>? This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-surface-200">
              <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleDelete}
                disabled={deleting}
                loading={deleting}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk delete confirmation dialog */}
      {bulkDeleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/30" onClick={() => !deleting && setBulkDeleteOpen(false)} />
          <div className="relative bryzos-card rounded-3xl shadow-xl w-full max-w-sm mx-4">
            <div className="p-4">
              <h3 className="text-lg font-bold text-surface-900">Delete {selectedIds.size} Items</h3>
              <p className="mt-2 text-base text-surface-600">
                Are you sure you want to delete <strong>{selectedIds.size} selected item(s)</strong>? This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-surface-200">
              <Button variant="secondary" size="sm" onClick={() => setBulkDeleteOpen(false)} disabled={deleting}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleBulkDelete}
                disabled={deleting}
                loading={deleting}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                Delete {selectedIds.size} Items
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
