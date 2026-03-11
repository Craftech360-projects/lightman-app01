import { useQuery } from '@tanstack/react-query';
import { useState, useEffect, useRef } from 'react';
import { api } from '../lib/api';
import { formatFileSize } from '../lib/utils';
import { ContentPickerModal } from './ContentPickerModal';
import type { Content, Exhibition } from '../lib/types';

const INPUT_CLS =
  'h-8 w-full px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 focus:outline-none focus:ring-1 focus:ring-primary-500';
const LABEL_CLS = 'block text-xs font-medium text-surface-500 mb-1';

interface TemplateConfigPanelProps {
  template: string;
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
  siteId: string;
}

export function TemplateConfigPanel({ template, config, onChange, siteId }: TemplateConfigPanelProps) {
  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

  // Content picker modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerInsertIndex, setPickerInsertIndex] = useState(-1);

  // --- Data fetching ---

  const { data: contentItems = [] } = useQuery({
    queryKey: ['content', siteId],
    queryFn: () => api.get<Content[]>(`/content?site_id=${siteId}`),
    enabled: !!siteId,
  });

  // Fetch existing playlist items to pre-populate checklist
  const existingPlaylistId = (config.playlistId as string) || '';
  const { data: playlistDetail } = useQuery({
    queryKey: ['playlist-detail', existingPlaylistId],
    queryFn: () => api.get<{ items: Array<{ contentId: string }> }>(`/playlists/${existingPlaylistId}`),
    enabled: !!existingPlaylistId && ['media-explorer', 'app06-media-browser'].includes(template),
  });

  // One-time sync: when playlist detail loads, seed _selectedContentIds from it
  const seededRef = useRef(false);
  useEffect(() => {
    if (playlistDetail && !seededRef.current && !(config._selectedContentIds as string[] | undefined)?.length) {
      const ids = playlistDetail.items.map((item: { contentId: string }) => item.contentId);
      if (ids.length > 0) {
        onChange({ ...config, _selectedContentIds: ids });
        seededRef.current = true;
      }
    }
  }, [playlistDetail]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset seed flag when template changes
  useEffect(() => {
    seededRef.current = false;
  }, [template]);

  const { data: exhibitions = [] } = useQuery({
    queryKey: ['exhibitions', siteId],
    queryFn: () => api.get<Exhibition[]>(`/exhibitions?site_id=${siteId}`),
    enabled: !!siteId,
  });

  // --- Filtered content lists ---

  const videos = contentItems.filter((c) => c.type === 'video');
  const images = contentItems.filter((c) => c.type === 'image');
  const allContent = contentItems;

  // --- Helper renderers ---

  const textField = (key: string, label: string, opts?: { mono?: boolean; placeholder?: string }) => (
    <div key={key}>
      <label className={LABEL_CLS}>{label}</label>
      <input
        type="text"
        value={(config[key] as string) || ''}
        onChange={(e) => set(key, e.target.value)}
        placeholder={opts?.placeholder}
        className={`${INPUT_CLS} max-w-sm ${opts?.mono ? 'font-mono' : ''}`}
      />
    </div>
  );

  const numberField = (key: string, label: string, opts?: { min?: number; max?: number }) => (
    <div key={key}>
      <label className={LABEL_CLS}>{label}</label>
      <input
        type="number"
        value={config[key] as number ?? ''}
        onChange={(e) => set(key, e.target.value === '' ? '' : Number(e.target.value))}
        min={opts?.min}
        max={opts?.max}
        className={`${INPUT_CLS} max-w-[160px]`}
      />
    </div>
  );

  const selectField = (key: string, label: string, options: { value: string; label: string }[]) => (
    <div key={key}>
      <label className={LABEL_CLS}>{label}</label>
      <select
        value={(config[key] as string) || ''}
        onChange={(e) => set(key, e.target.value)}
        className={`${INPUT_CLS} max-w-[200px]`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );

  const checkboxField = (key: string, label: string) => (
    <label key={key} className="flex items-center gap-2 cursor-pointer">
      <input
        type="checkbox"
        checked={!!config[key]}
        onChange={(e) => set(key, e.target.checked)}
        className="rounded border-surface-300"
      />
      <span className="text-[13px] text-surface-700">{label}</span>
    </label>
  );

  const note = (text: string) => (
    <p className="text-xs text-surface-400 italic">{text}</p>
  );

  // --- Picker helpers ---

  const contentPicker = (key: string, label: string, items: Content[], emptyLabel: string) => (
    <div>
      <label className={LABEL_CLS}>{label}</label>
      <select
        value={(config[key] as string) || ''}
        onChange={(e) => set(key, e.target.value)}
        className={`${INPUT_CLS} max-w-sm`}
      >
        <option value="">{emptyLabel}</option>
        {items.map((item) => (
          <option key={item.id} value={item.url}>
            {item.name} ({formatFileSize(item.file_size)})
          </option>
        ))}
      </select>
      {items.length === 0 && (
        <p className="text-[11px] text-surface-400 mt-1">No matching content uploaded yet.</p>
      )}
    </div>
  );

  const contentMultiSelect = (label: string) => {
    const selectedIds = (config._selectedContentIds as string[]) || [];

    const toggleItem = (contentId: string) => {
      const newIds = selectedIds.includes(contentId)
        ? selectedIds.filter((id) => id !== contentId)
        : [...selectedIds, contentId];
      onChange({ ...config, _selectedContentIds: newIds });
    };

    return (
      <div>
        <label className={LABEL_CLS}>{label}</label>
        <div className="max-w-sm border border-surface-200 rounded-md max-h-[240px] overflow-y-auto">
          {contentItems.length === 0 && (
            <div className="px-3 py-6 text-center text-[13px] text-surface-400">
              No media uploaded yet.
            </div>
          )}
          {contentItems.map((item) => (
            <label
              key={item.id}
              className="flex items-center gap-2.5 px-3 py-2 hover:bg-surface-50 cursor-pointer border-b border-surface-100 last:border-b-0"
            >
              <input
                type="checkbox"
                checked={selectedIds.includes(item.id)}
                onChange={() => toggleItem(item.id)}
                className="rounded border-surface-300 text-primary-600 focus:ring-primary-500"
              />
              <span className="text-[13px] text-surface-700 truncate flex-1">{item.name}</span>
              <span className="text-[11px] text-surface-400 shrink-0">{item.type}</span>
            </label>
          ))}
        </div>
        {selectedIds.length > 0 && (
          <p className="text-[11px] text-surface-400 mt-1">
            {selectedIds.length} item{selectedIds.length === 1 ? '' : 's'} selected
          </p>
        )}
      </div>
    );
  };

  const exhibitionPicker = (key: string, label: string) => (
    <div>
      <label className={LABEL_CLS}>{label}</label>
      <select
        value={(config[key] as string) || ''}
        onChange={(e) => set(key, e.target.value)}
        className={`${INPUT_CLS} max-w-sm`}
      >
        <option value="">Select an exhibition...</option>
        {exhibitions.map((ex) => (
          <option key={ex.id} value={ex.id}>
            {ex.name}
          </option>
        ))}
      </select>
      {exhibitions.length === 0 && (
        <p className="text-[11px] text-surface-400 mt-1">No exhibitions created yet.</p>
      )}
    </div>
  );

  // --- Idle screen picker (for -idle templates) ---

  const idleScreenPicker = () => {
    const idleConfig = (config.idle as { type?: string; url?: string } | undefined) || {};
    const idleUrl = idleConfig.url || '';

    const setIdle = (url: string) => {
      const type = url.endsWith('.mp4') || url.endsWith('.webm') ? 'video' : 'image';
      onChange({ ...config, idle: { type, url, transitionDuration: 1000 } });
    };

    return (
      <div className="border-t border-surface-200 pt-3 mt-1">
        <label className={LABEL_CLS}>Idle / Attract Screen</label>
        <p className="text-[11px] text-surface-400 mb-2">
          Shown when nobody is interacting. Click or touch to dismiss.
        </p>
        <select
          value={idleUrl}
          onChange={(e) => setIdle(e.target.value)}
          className={`${INPUT_CLS} max-w-sm`}
        >
          <option value="">Select an attract image or video...</option>
          <optgroup label="Images">
            {images.map((item) => (
              <option key={item.id} value={item.url}>
                {item.name} ({formatFileSize(item.file_size)})
              </option>
            ))}
          </optgroup>
          <optgroup label="Videos">
            {videos.map((item) => (
              <option key={item.id} value={item.url}>
                {item.name} ({formatFileSize(item.file_size)})
              </option>
            ))}
          </optgroup>
        </select>
        {idleUrl && (
          <p className="text-[11px] text-surface-400 mt-1">
            Type: {idleUrl.endsWith('.mp4') || idleUrl.endsWith('.webm') ? 'Video' : 'Image'}
          </p>
        )}
      </div>
    );
  };

  // --- Idle screen toggle (collapsible section) ---

  const idleScreenToggle = () => {
    const hasIdleEnabled = config.idle !== null && config.idle !== undefined;

    const toggleIdle = (enabled: boolean) => {
      if (enabled) {
        onChange({ ...config, idle: { type: 'image', url: '', transitionDuration: 1000 } });
      } else {
        onChange({ ...config, idle: null });
      }
    };

    return (
      <div className="border-t border-surface-200 pt-3 mt-1">
        <label className="flex items-center gap-2 cursor-pointer mb-2">
          <input
            type="checkbox"
            checked={hasIdleEnabled}
            onChange={(e) => toggleIdle(e.target.checked)}
            className="rounded border-surface-300 text-primary-600 focus:ring-primary-500"
          />
          <span className="text-xs font-medium text-surface-500">Enable Idle / Attract Screen</span>
        </label>
        {hasIdleEnabled && idleScreenPicker()}
      </div>
    );
  };

  // --- Slideshow timeline editor ---

  const slideshowTimeline = () => {
    interface TimelineItem {
      contentId: string;
      contentName: string;
      contentType: 'image' | 'video';
      thumbnailUrl?: string;
      duration: number;
      transition: string;
    }

    const items: TimelineItem[] = (config._timelineItems as TimelineItem[]) || [];
    const defaultDur = (config.defaultDuration as number) || 8;
    const defaultTrans = (config.transition as string) || 'fade';

    const setItems = (newItems: TimelineItem[]) => {
      onChange({ ...config, _timelineItems: newItems });
    };

    const addItems = (contentIds: string[]) => {
      const newItems = contentIds.map((cId) => {
        const content = contentItems.find((c) => c.id === cId);
        return {
          contentId: cId,
          contentName: content ? content.name : 'Unknown',
          contentType: (content ? content.type : 'image') as 'image' | 'video',
          thumbnailUrl: content ? content.url : undefined,
          duration: defaultDur,
          transition: defaultTrans,
        };
      });
      setItems([...items, ...newItems]);
    };

    const removeItem = (index: number) => {
      setItems(items.filter((_, i) => i !== index));
    };

    const updateItem = (index: number, field: string, value: unknown) => {
      setItems(items.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
    };

    const moveItem = (from: number, to: number) => {
      if (to < 0 || to >= items.length) return;
      const newItems = [...items];
      const [moved] = newItems.splice(from, 1);
      newItems.splice(to, 0, moved);
      setItems(newItems);
    };

    const insertAt = (index: number) => {
      setPickerInsertIndex(index);
      setPickerOpen(true);
    };

    const transOpts = [
      { value: 'fade', label: 'Fade' },
      { value: 'slide-left', label: 'Slide Left' },
      { value: 'slide-right', label: 'Slide Right' },
      { value: 'dissolve', label: 'Dissolve' },
      { value: 'none', label: 'None' },
    ];

    return (
      <div>
        <label className={LABEL_CLS}>Timeline</label>
        <div className="border border-surface-200 rounded-md">
          {items.length === 0 && (
            <div className="px-3 py-6 text-center text-[13px] text-surface-400">
              No items in timeline. Click "Add Content" to start.
            </div>
          )}
          {items.map((item, idx) => (
            <div key={idx}>
              {idx > 0 && (
                <div className="flex justify-center py-0.5 border-t border-surface-100">
                  <button
                    type="button"
                    onClick={() => insertAt(idx)}
                    className="text-[11px] text-surface-400 hover:text-primary-600 px-2 py-0.5"
                    title="Insert item here"
                  >
                    + insert
                  </button>
                </div>
              )}
              <div className={`flex items-center gap-2 px-3 py-2 ${idx > 0 && !true ? '' : ''} hover:bg-surface-50 border-t border-surface-100 first:border-t-0`}>
                {/* Drag/reorder buttons */}
                <div className="flex flex-col gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveItem(idx, idx - 1)}
                    disabled={idx === 0}
                    className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-[10px] leading-none"
                    title="Move up"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(idx, idx + 1)}
                    disabled={idx === items.length - 1}
                    className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-[10px] leading-none"
                    title="Move down"
                  >
                    ▼
                  </button>
                </div>

                {/* Position number */}
                <span className="text-[11px] text-surface-400 w-4 text-center shrink-0">{idx + 1}</span>

                {/* Content name + type badge */}
                <div className="flex-1 min-w-0">
                  <span className="text-[13px] text-surface-700 truncate block">{item.contentName}</span>
                </div>
                <span className="text-[11px] text-surface-400 shrink-0">{item.contentType}</span>

                {/* Duration */}
                <input
                  type="number"
                  value={item.duration}
                  onChange={(e) => updateItem(idx, 'duration', Number(e.target.value) || 1)}
                  min={1}
                  max={300}
                  className="h-7 w-16 px-1.5 rounded border border-surface-300 bg-white text-[12px] text-surface-700 text-center focus:outline-none focus:ring-1 focus:ring-primary-500"
                  title="Duration (sec)"
                />
                <span className="text-[11px] text-surface-400 shrink-0">sec</span>

                {/* Transition */}
                <select
                  value={item.transition}
                  onChange={(e) => updateItem(idx, 'transition', e.target.value)}
                  className="h-7 w-24 px-1 rounded border border-surface-300 bg-white text-[12px] text-surface-600 focus:outline-none focus:ring-1 focus:ring-primary-500"
                  title="Transition"
                >
                  {transOpts.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>

                {/* Remove */}
                <button
                  type="button"
                  onClick={() => removeItem(idx)}
                  className="p-1 text-surface-400 hover:text-red-500 transition-colors shrink-0"
                  title="Remove"
                >
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Add button */}
        <button
          type="button"
          onClick={() => { setPickerInsertIndex(-1); setPickerOpen(true); }}
          className="mt-2 h-7 px-3 rounded-md border border-surface-300 text-[13px] text-surface-600 hover:bg-surface-50 inline-flex items-center gap-1"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
          Add Content
        </button>

        {items.length > 0 && (
          <p className="text-[11px] text-surface-400 mt-1">
            {items.length} item{items.length === 1 ? '' : 's'} — total {items.reduce((s, i) => s + i.duration, 0)}s
          </p>
        )}

        {/* Content Picker Modal */}
        {pickerOpen && (
          <ContentPickerModal
            contentItems={contentItems}
            onConfirm={(ids) => {
              if (pickerInsertIndex >= 0) {
                const newItems = ids.map((cId) => {
                  const content = contentItems.find((c) => c.id === cId);
                  return {
                    contentId: cId,
                    contentName: content ? content.name : 'Unknown',
                    contentType: (content ? content.type : 'image') as 'image' | 'video',
                    thumbnailUrl: content ? content.url : undefined,
                    duration: defaultDur,
                    transition: defaultTrans,
                  };
                });
                const arr = [...items];
                arr.splice(pickerInsertIndex, 0, ...newItems);
                setItems(arr);
              } else {
                addItems(ids);
              }
              setPickerOpen(false);
            }}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </div>
    );
  };

  // --- Reusable option sets ---

  const fitOptions = [
    { value: 'contain', label: 'Contain' },
    { value: 'cover', label: 'Cover' },
    { value: 'fill', label: 'Fill' },
  ];

  const transitionOptions = [
    { value: 'fade', label: 'Fade' },
    { value: 'slide', label: 'Slide' },
    { value: 'none', label: 'None' },
  ];

  // --- Template switch ---

  switch (template) {
    case 'video-loop':
    case 'app04-media-loop':
      return (
        <div className="space-y-3">
          {contentPicker('videoUrl', 'Video', videos, 'Select a video...')}
          <div className="grid grid-cols-2 gap-3 max-w-sm">
            {selectField('fit', 'Fit', fitOptions)}
            <div>
              {checkboxField('muted', 'Muted')}
              {!config.muted && (
                <div className="mt-2">
                  {numberField('volume', 'Volume (0-100)', { min: 0, max: 100 })}
                </div>
              )}
            </div>
          </div>
          {idleScreenToggle()}
        </div>
      );

    case 'slideshow':
    case 'app03-touch-carousel':
      return (
        <div className="space-y-3">
          {slideshowTimeline()}
          <div className="grid grid-cols-2 gap-3 max-w-sm">
            {numberField('defaultDuration', 'Default Duration (sec)')}
            {selectField('transition', 'Default Transition', transitionOptions)}
          </div>
          <div className="grid grid-cols-2 gap-3 max-w-sm">
            {numberField('transitionDuration', 'Transition (ms)')}
            {selectField('fit', 'Fit', fitOptions)}
          </div>
          <div className="flex gap-4">
            {checkboxField('shuffle', 'Shuffle')}
            {checkboxField('loop', 'Loop')}
          </div>
          {idleScreenToggle()}
        </div>
      );

    case 'media-explorer':
    case 'app06-media-browser':
      return (
        <div className="space-y-3">
          {contentMultiSelect('Content')}
          {numberField('inactivityTimeout', 'Idle Timeout (sec)')}
        </div>
      );

    case 'button-audio':
    case 'app01-monophone-audio-multi':
      return (
        <div className="space-y-3">
          {textField('controllerId', 'Hardware Controller ID')}
          {note('Audio button mappings can be configured via Advanced Configuration JSON.')}
        </div>
      );

    case 'monophone-audio':
    case 'app01-monophone-audio':
      return (
        <div className="space-y-3">
          {textField('controllerId', 'Controller ID')}
          {contentPicker('audioUrl', 'Audio File', allContent, 'Select audio...')}
          {contentPicker('idleImageUrl', 'Idle Image', images, 'Select an image...')}
        </div>
      );

    case 'video-sync':
    case 'app02-monophone-video':
      return (
        <div className="space-y-3">
          {textField('controllerId', 'Controller ID')}
          {contentPicker('videoUrl', 'Video', videos, 'Select a video...')}
        </div>
      );

    case 'proximity':
      return (
        <div className="space-y-3">
          {textField('controllerId', 'Controller ID')}
          {numberField('activationDistance', 'Activation Distance (cm)')}
          {contentPicker('contentUrl', 'Content', allContent, 'Select content...')}
        </div>
      );

    case 'touch-scroll':
      return (
        <div className="space-y-3">
          {contentPicker('contentUrl', 'Content', allContent, 'Select content...')}
          {checkboxField('autoScroll', 'Auto Scroll')}
          {!!config.autoScroll && numberField('autoScrollSpeed', 'Scroll Speed')}
        </div>
      );

    case 'nav-map':
    case 'app05-interactive-map':
      return (
        <div className="space-y-3">
          {contentPicker('mapImageUrl', 'Map Image', images, 'Select a map image...')}
          {note('Configure hotspots via Advanced Configuration JSON.')}
        </div>
      );

    case 'multi-screen':
      return (
        <div className="space-y-3">
          {exhibitionPicker('exhibitId', 'Exhibition')}
          <div className="grid grid-cols-2 gap-3 max-w-sm">
            {numberField('screenIndex', 'Screen Index')}
            {numberField('totalScreens', 'Total Screens')}
          </div>
        </div>
      );

    case 'diagnostics':
      return (
        <div className="space-y-3">
          {note('Diagnostics mode — no additional config required.')}
        </div>
      );

    default:
      return null;
  }
}
