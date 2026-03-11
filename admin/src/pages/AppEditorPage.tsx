import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { Spinner } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { TemplateConfigPanel } from '../components/TemplateConfigPanel';
import type { App, Device, PlaylistItem } from '../lib/types';
import {
  AppWindow,
  ChevronRight,
  Save,
  Monitor,
  X,
} from 'lucide-react';

// Default appConfig values per template
const TEMPLATE_DEFAULTS: Record<string, Record<string, unknown>> = {
  // Catalog apps
  'app01-monophone-audio': { controllerId: '', audioUrl: '', idleImageUrl: '' },
  'app01-monophone-audio-multi': { controllerId: '' },
  'app02-monophone-video': { controllerId: '', videoUrl: '' },
  'app03-touch-carousel': { _timelineItems: [], defaultDuration: 8, transition: 'fade', transitionDuration: 500, fit: 'cover', shuffle: false, loop: true, idle: null, schedule: null },
  'app04-media-loop': { videoUrl: '', muted: false, volume: 100, fit: 'cover', idle: null, schedule: null },
  'app05-interactive-map': { mapImageUrl: '' },
  'app06-media-browser': { _selectedContentIds: [], inactivityTimeout: 30 },
  // Shared / utility
  'proximity': { controllerId: '', activationDistance: 100, contentUrl: '' },
  'touch-scroll': { contentUrl: '', autoScroll: false, autoScrollSpeed: 1 },
  'multi-screen': { exhibitId: '', screenIndex: 0, totalScreens: 2 },
  'diagnostics': {},
  // Legacy keys (for editing old apps)
  'video-loop': { videoUrl: '', muted: false, volume: 100, fit: 'cover', idle: null, schedule: null },
  'slideshow': { _timelineItems: [], defaultDuration: 8, transition: 'fade', transitionDuration: 500, fit: 'cover', shuffle: false, loop: true, idle: null, schedule: null },
  'media-explorer': { _selectedContentIds: [], inactivityTimeout: 30 },
  'button-audio': { controllerId: '' },
  'monophone-audio': { controllerId: '', audioUrl: '', idleImageUrl: '' },
  'video-sync': { controllerId: '', videoUrl: '' },
  'nav-map': { mapImageUrl: '' },
};

const TEMPLATE_OPTIONS = [
  { group: 'Standard Apps', items: [
    { value: 'app01-monophone-audio', label: 'APP 01 — Monophone Audio' },
    { value: 'app01-monophone-audio-multi', label: 'APP 01 — Monophone Audio (Multi-Button)' },
    { value: 'app02-monophone-video', label: 'APP 02 — Monophone Video' },
    { value: 'app03-touch-carousel', label: 'APP 03 — Touch Carousel' },
    { value: 'app04-media-loop', label: 'APP 04 — Media Loop' },
    { value: 'app05-interactive-map', label: 'APP 05 — Interactive Map' },
    { value: 'app06-media-browser', label: 'APP 06 — Media Browser' },
  ]},
  { group: 'Shared / Utility', items: [
    { value: 'proximity', label: 'Proximity Trigger' },
    { value: 'touch-scroll', label: 'Touch Scroll' },
    { value: 'multi-screen', label: 'Multi-Screen' },
  ]},
  { group: 'System', items: [
    { value: 'diagnostics', label: 'Diagnostics' },
  ]},
];

export function AppEditorPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const navigate = useNavigate();
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  // Form state
  const [name, setName] = useState('');
  const [templateType, setTemplateType] = useState('');
  const [appConfig, setAppConfig] = useState<Record<string, unknown>>({});

  // Fetch existing app for edit mode
  const { data: app, isLoading: appLoading } = useQuery({
    queryKey: ['app', id],
    queryFn: () => api.get<App & { device_count: number }>(`/apps/${id}`),
    enabled: !!id,
  });

  // Fetch devices assigned to this app
  const { data: allDevices = [] } = useQuery({
    queryKey: ['devices', activeSiteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${activeSiteId}`),
    enabled: !!activeSiteId && !!id,
  });

  const assignedDevices = allDevices.filter((d) => d.app_id === id);

  // Seed form from loaded app (including timeline reconstruction for slideshow)
  useEffect(() => {
    if (!app) return;
    setName(app.name);
    setTemplateType(app.template_type);
    const defaults = TEMPLATE_DEFAULTS[app.template_type] || {};
    const merged = { ...defaults, ...app.config };

    // For slideshow apps with a playlistId, fetch playlist items and build _timelineItems
    if ((app.template_type === 'slideshow' || app.template_type === 'app03-touch-carousel') && app.config.playlistId) {
      api.get<{ items: PlaylistItem[] }>(`/playlists/${app.config.playlistId}`)
        .then((playlist) => {
          const items = (playlist.items || [])
            .sort((a: PlaylistItem, b: PlaylistItem) => a.position - b.position)
            .map((pi: PlaylistItem) => ({
              contentId: pi.contentId,
              contentName: pi.content?.name || 'Unknown',
              contentType: pi.content?.type || 'image',
              thumbnailUrl: pi.url || undefined,
              duration: pi.duration || (merged.defaultDuration as number) || 8,
              transition: pi.transition || (merged.transition as string) || 'fade',
            }));
          setAppConfig({ ...merged, _timelineItems: items });
        })
        .catch(() => {
          setAppConfig(merged);
        });
    } else {
      setAppConfig(merged);
    }
  }, [app?.id, app?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save mutation
  const saveMutation = useMutation({
    mutationFn: async () => {
      let finalConfig = { ...appConfig };

      // --- Slideshow: use timeline items for playlist ---
      interface TimelineItem {
        contentId: string;
        duration: number;
        transition: string;
      }
      const timelineItems = finalConfig._timelineItems as TimelineItem[] | undefined;

      if ((templateType === 'slideshow' || templateType === 'app03-touch-carousel') && timelineItems && timelineItems.length > 0) {
        const existingPlaylistId = finalConfig.playlistId as string | undefined;
        let playlistId: string;

        if (existingPlaylistId) {
          try {
            const existing = await api.get<{ items: Array<{ id: string }> }>(`/playlists/${existingPlaylistId}`);
            for (const item of existing.items) {
              await api.delete(`/playlists/${existingPlaylistId}/items/${item.id}`);
            }
            playlistId = existingPlaylistId;
          } catch {
            const newPlaylist = await api.post<{ id: string }>('/playlists', {
              site_id: activeSiteId,
              name: `${name} - slideshow`,
            });
            playlistId = newPlaylist.id;
          }
        } else {
          const newPlaylist = await api.post<{ id: string }>('/playlists', {
            site_id: activeSiteId,
            name: `${name} - slideshow`,
          });
          playlistId = newPlaylist.id;
        }

        for (let i = 0; i < timelineItems.length; i++) {
          const item = timelineItems[i];
          await api.post(`/playlists/${playlistId}/items`, {
            content_id: item.contentId,
            position: i,
            duration_sec: item.duration,
            transition: item.transition,
          });
        }

        finalConfig = { ...finalConfig, playlistId };
        delete (finalConfig as Record<string, unknown>)._timelineItems;
      }

      // --- Media Explorer: use _selectedContentIds for playlist ---
      const selectedContentIds = finalConfig._selectedContentIds as string[] | undefined;

      if ((templateType === 'media-explorer' || templateType === 'app06-media-browser') && selectedContentIds && selectedContentIds.length > 0) {
        const existingPlaylistId = finalConfig.playlistId as string | undefined;
        let playlistId: string;

        if (existingPlaylistId) {
          try {
            const existing = await api.get<{ items: Array<{ id: string }> }>(`/playlists/${existingPlaylistId}`);
            for (const item of existing.items) {
              await api.delete(`/playlists/${existingPlaylistId}/items/${item.id}`);
            }
            playlistId = existingPlaylistId;
          } catch {
            const newPlaylist = await api.post<{ id: string }>('/playlists', {
              site_id: activeSiteId,
              name: `${name} - media-explorer`,
            });
            playlistId = newPlaylist.id;
          }
        } else {
          const newPlaylist = await api.post<{ id: string }>('/playlists', {
            site_id: activeSiteId,
            name: `${name} - media-explorer`,
          });
          playlistId = newPlaylist.id;
        }

        const duration = (finalConfig.defaultDuration as number) || 8;
        const transition = (finalConfig.transition as string) || 'fade';
        for (let i = 0; i < selectedContentIds.length; i++) {
          await api.post(`/playlists/${playlistId}/items`, {
            content_id: selectedContentIds[i],
            position: i,
            duration_sec: duration,
            transition,
          });
        }

        finalConfig = { ...finalConfig, playlistId };
        delete (finalConfig as Record<string, unknown>)._selectedContentIds;
      }

      // Clean up null idle/schedule before sending
      if (finalConfig.idle === null) {
        delete (finalConfig as Record<string, unknown>).idle;
      }
      if (finalConfig.schedule === null) {
        delete (finalConfig as Record<string, unknown>).schedule;
      }

      if (isNew) {
        return api.post<App>('/apps', {
          site_id: activeSiteId,
          name,
          template_type: templateType,
          config: finalConfig,
        });
      }
      return api.put<App>(`/apps/${id}`, {
        name,
        config: finalConfig,
      });
    },
    onSuccess: (savedApp) => {
      addToast('success', isNew ? 'App created' : 'App saved');
      queryClient.invalidateQueries({ queryKey: ['apps', activeSiteId] });
      queryClient.invalidateQueries({ queryKey: ['app', id] });
      if (isNew) {
        navigate(`/apps/${savedApp.id}`, { replace: true });
      }
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Failed to save app');
    },
  });

  // Unassign device mutation
  const unassignMutation = useMutation({
    mutationFn: (deviceId: string) =>
      api.put(`/devices/${deviceId}`, { app_id: null }),
    onSuccess: () => {
      addToast('success', 'Device unassigned');
      queryClient.invalidateQueries({ queryKey: ['devices', activeSiteId] });
      queryClient.invalidateQueries({ queryKey: ['app', id] });
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Failed to unassign');
    },
  });

  // Loading state
  if (!isNew && appLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner size="lg" className="text-surface-400" />
      </div>
    );
  }

  // Not found
  if (!isNew && !app && !appLoading) {
    return (
      <div className="space-y-4">
        <nav className="flex items-center gap-1.5 text-[13px]">
          <button onClick={() => navigate('/apps')} className="text-surface-500 hover:text-surface-700">
            Apps
          </button>
          <ChevronRight className="h-3.5 w-3.5 text-surface-400" />
          <span className="text-surface-900">Not Found</span>
        </nav>
        <div className="border border-surface-200 rounded-lg bg-white p-8 text-center">
          <AppWindow className="h-8 w-8 text-surface-300 mx-auto mb-2" />
          <p className="text-[13px] text-surface-500">App not found or no longer available.</p>
          <button
            onClick={() => navigate('/apps')}
            className="mt-3 text-[13px] text-primary-600 hover:text-primary-700"
          >
            Back to Apps
          </button>
        </div>
      </div>
    );
  }

  const canSave = name.trim() && templateType;

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-[13px]">
        <button onClick={() => navigate('/apps')} className="text-surface-500 hover:text-surface-700">
          Apps
        </button>
        <ChevronRight className="h-3.5 w-3.5 text-surface-400" />
        <span className="text-surface-900">{isNew ? 'New App' : name}</span>
      </nav>

      {/* App Info card */}
      <div className="border border-surface-200 rounded-lg bg-white">
        <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
          <h2 className="text-sm font-medium text-surface-900 flex items-center gap-1.5">
            <AppWindow className="h-3.5 w-3.5 text-surface-400" />
            {isNew ? 'New App' : 'App Info'}
          </h2>
          <Button
            size="sm"
            onClick={() => saveMutation.mutate()}
            loading={saveMutation.isPending}
            disabled={!canSave}
            className="h-7 px-2.5 text-[13px]"
          >
            <Save className="h-3.5 w-3.5" />
            {isNew ? 'Create' : 'Save'}
          </Button>
        </div>
        <div className="p-4 space-y-3">
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Lobby Video Loop"
              className="h-8 w-full max-w-sm px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 placeholder:text-surface-400 focus:outline-none focus:ring-1 focus:ring-primary-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">Template Type</label>
            <select
              value={templateType}
              onChange={(e) => {
                const val = e.target.value;
                setTemplateType(val);
                setAppConfig(val ? { ...(TEMPLATE_DEFAULTS[val] || {}) } : {});
              }}
              disabled={!isNew}
              className="h-8 w-full max-w-sm px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 focus:outline-none focus:ring-1 focus:ring-primary-500 disabled:bg-surface-50 disabled:text-surface-500"
            >
              <option value="">Choose a display mode...</option>
              {TEMPLATE_OPTIONS.map((group) => (
                <optgroup key={group.group} label={group.group}>
                  {group.items.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            {!isNew && (
              <p className="text-[11px] text-surface-400 mt-1">Template type cannot be changed after creation.</p>
            )}
          </div>
        </div>
      </div>

      {/* Template Config card */}
      {templateType && TEMPLATE_DEFAULTS[templateType] !== undefined && (
        <div className="border border-surface-200 rounded-lg bg-white">
          <div className="px-4 py-3 border-b border-surface-200">
            <h2 className="text-sm font-medium text-surface-900">Template Configuration</h2>
          </div>
          <div className="p-4">
            <TemplateConfigPanel
              template={templateType}
              config={appConfig}
              onChange={setAppConfig}
              siteId={activeSiteId || ''}
            />
          </div>
        </div>
      )}

      {/* Assigned Devices card (edit mode only) */}
      {!isNew && (
        <div className="border border-surface-200 rounded-lg bg-white">
          <div className="px-4 py-3 border-b border-surface-200">
            <h2 className="text-sm font-medium text-surface-900 flex items-center gap-1.5">
              <Monitor className="h-3.5 w-3.5 text-surface-400" />
              Assigned Devices
              {assignedDevices.length > 0 && (
                <span className="ml-1.5 bg-surface-100 text-surface-600 text-[11px] font-medium px-1.5 py-0.5 rounded-full">
                  {assignedDevices.length}
                </span>
              )}
            </h2>
          </div>
          <div>
            {assignedDevices.length === 0 && (
              <div className="py-8 text-center text-[13px] text-surface-400">
                No devices assigned to this app yet.
              </div>
            )}
            {assignedDevices.length > 0 && (
              <div className="divide-y divide-surface-100">
                {assignedDevices.map((device) => (
                  <div
                    key={device.id}
                    className="px-4 py-2.5 flex items-center justify-between hover:bg-surface-50 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Monitor className="h-3.5 w-3.5 text-surface-400 shrink-0" />
                      <button
                        onClick={() => navigate(`/devices/${device.id}`)}
                        className="text-[13px] font-medium text-primary-600 hover:text-primary-700 truncate"
                      >
                        {device.display_name}
                      </button>
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium ${
                        device.status === 'online'
                          ? 'bg-emerald-50 text-emerald-700'
                          : device.status === 'error'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-surface-100 text-surface-500'
                      }`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${
                          device.status === 'online'
                            ? 'bg-emerald-400'
                            : device.status === 'error'
                              ? 'bg-red-400'
                              : 'bg-surface-300'
                        }`} />
                        {device.status}
                      </span>
                    </div>
                    <button
                      onClick={() => unassignMutation.mutate(device.id)}
                      disabled={unassignMutation.isPending}
                      className="p-1 text-surface-400 hover:text-red-500 transition-colors disabled:opacity-50"
                      title="Unassign device"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
