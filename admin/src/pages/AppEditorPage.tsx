import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { Spinner } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { TemplateConfigPanel } from '../components/TemplateConfigPanel';
import type { App, Device, PlaylistItem } from '../lib/types';
import {
  AppWindow,
  ChevronRight,
  ChevronLeft,
  Save,
  Monitor,
  X,
  Trash2,
  Volume2,
  Video,
  Image,
  PlayCircle,
  Map,
  FolderOpen,
  Radio,
  Layers,
  LayoutGrid,
  Wrench,
  Check,
  Sparkles,
  Settings,
} from 'lucide-react';
import clsx from 'clsx';

// ---------------------------------------------------------------------------
// Template metadata (shared with AppListPage)
// ---------------------------------------------------------------------------

const TEMPLATE_META: Record<string, {
  label: string;
  shortLabel: string;
  icon: typeof AppWindow;
  color: string;
  bgColor: string;
  gradientFrom: string;
  gradientTo: string;
  description: string;
}> = {
  'app01-monophone-audio': {
    label: 'APP 01',
    shortLabel: 'Monophone Audio',
    icon: Volume2,
    color: 'text-violet-600',
    bgColor: 'bg-violet-500/8',
    gradientFrom: 'from-violet-500',
    gradientTo: 'to-purple-600',
    description: 'Handset triggers audio. Single or multi-button.',
  },
  'app01-monophone-audio-multi': {
    label: 'APP 01+',
    shortLabel: 'Audio Multi-Button',
    icon: Volume2,
    color: 'text-violet-600',
    bgColor: 'bg-violet-500/8',
    gradientFrom: 'from-violet-500',
    gradientTo: 'to-purple-600',
    description: 'Multi-button audio with welcome message.',
  },
  'app02-monophone-video': {
    label: 'APP 02',
    shortLabel: 'Monophone Video',
    icon: Video,
    color: 'text-blue-600',
    bgColor: 'bg-blue-500/8',
    gradientFrom: 'from-blue-500',
    gradientTo: 'to-cyan-500',
    description: 'Handset triggers video playback.',
  },
  'app03-touch-carousel': {
    label: 'APP 03',
    shortLabel: 'Touch Carousel',
    icon: Image,
    color: 'text-emerald-600',
    bgColor: 'bg-emerald-500/8',
    gradientFrom: 'from-emerald-500',
    gradientTo: 'to-teal-500',
    description: 'Auto-playing slideshow with touch navigation.',
  },
  'app04-media-loop': {
    label: 'APP 04',
    shortLabel: 'Media Loop',
    icon: PlayCircle,
    color: 'text-amber-600',
    bgColor: 'bg-amber-500/8',
    gradientFrom: 'from-amber-500',
    gradientTo: 'to-orange-500',
    description: 'Zero-interaction looping video or slideshow.',
  },
  'app05-interactive-map': {
    label: 'APP 05',
    shortLabel: 'Interactive Map',
    icon: Map,
    color: 'text-cyan-600',
    bgColor: 'bg-cyan-500/8',
    gradientFrom: 'from-cyan-500',
    gradientTo: 'to-blue-500',
    description: 'Touch-enabled map with POI markers.',
  },
  'app06-media-browser': {
    label: 'APP 06',
    shortLabel: 'Media Browser',
    icon: FolderOpen,
    color: 'text-pink-600',
    bgColor: 'bg-pink-500/8',
    gradientFrom: 'from-pink-500',
    gradientTo: 'to-rose-500',
    description: 'Browsable PDFs, photos, and videos.',
  },
  proximity: {
    label: 'PROX',
    shortLabel: 'Proximity',
    icon: Radio,
    color: 'text-orange-600',
    bgColor: 'bg-orange-500/8',
    gradientFrom: 'from-orange-500',
    gradientTo: 'to-red-500',
    description: 'Sensor-triggered content playback.',
  },
  'touch-scroll': {
    label: 'SCROLL',
    shortLabel: 'Touch Scroll',
    icon: Layers,
    color: 'text-teal-600',
    bgColor: 'bg-teal-500/8',
    gradientFrom: 'from-teal-500',
    gradientTo: 'to-emerald-500',
    description: 'Scrollable touch content with reset.',
  },
  'multi-screen': {
    label: 'MULTI',
    shortLabel: 'Multi-Screen',
    icon: LayoutGrid,
    color: 'text-indigo-600',
    bgColor: 'bg-indigo-500/8',
    gradientFrom: 'from-indigo-500',
    gradientTo: 'to-violet-500',
    description: 'Synced multi-display content.',
  },
  diagnostics: {
    label: 'DIAG',
    shortLabel: 'Diagnostics',
    icon: Wrench,
    color: 'text-surface-600',
    bgColor: 'bg-surface-100',
    gradientFrom: 'from-surface-500',
    gradientTo: 'to-surface-600',
    description: 'Device health monitoring tool.',
  },
};

function getTemplateMeta(type: string) {
  return TEMPLATE_META[type] || {
    label: type,
    shortLabel: type,
    icon: AppWindow,
    color: 'text-surface-600',
    bgColor: 'bg-surface-100',
    gradientFrom: 'from-surface-500',
    gradientTo: 'to-surface-600',
    description: '',
  };
}

// Template groups for the visual picker
const TEMPLATE_GROUPS = [
  {
    group: 'Standard Apps',
    items: [
      'app01-monophone-audio',
      'app01-monophone-audio-multi',
      'app02-monophone-video',
      'app03-touch-carousel',
      'app04-media-loop',
      'app05-interactive-map',
      'app06-media-browser',
    ],
  },
  {
    group: 'Utility',
    items: ['proximity', 'touch-scroll', 'multi-screen'],
  },
  {
    group: 'System',
    items: ['diagnostics'],
  },
];

// Default appConfig values per template
const TEMPLATE_DEFAULTS: Record<string, Record<string, unknown>> = {
  'app01-monophone-audio': { mode: 'single', controllerId: '', audioUrl: '', idleImageUrl: '', idleVideoUrl: '', delay: 1, loop: false, fadeOutDuration: 1000, audioOutput: 'monophone', resetDelay: 0 },
  'app01-monophone-audio-multi': { mode: 'multi', controllerId: '', buttons: [], welcomeMessage: '', delay: 1, loop: false, fadeOutDuration: 1000, silenceGap: 3, audioOutput: 'monophone', resetDelay: 0 },
  'app02-monophone-video': { controllerId: '', videoUrl: '', idleType: 'image', idleImageUrl: '', idleVideoUrl: '', transition: 'fade-black', transitionDuration: 600, fadeOutDuration: 1000, delay: 1, fit: 'cover', backgroundColor: '#000000', triggerMode: 'touch', titleText: '', audioOutput: 'monophone', resetDelay: 0 },
  'app03-touch-carousel': { _timelineItems: [], defaultDuration: 8, transition: 'dissolve', transitionDuration: 500, fit: 'cover', backgroundColor: '#000000', shuffle: false, loop: true, displayMode: 'carousel', carouselTimeout: 5, inactivityTimeout: 30, carouselHeight: 100, showCaptions: false, captionPosition: 'bottom', audioOutput: 'none', controllerId: '', idle: null, schedule: null },
  'app04-media-loop': { videoUrl: '', mode: 'video-loop', muted: false, volume: 100, fit: 'cover', backgroundColor: '#000000', fadeType: 'fade-black', pauseDuration: 0, slideInterval: 8, audioOutput: 'screen', subtitlesEnabled: false, subtitlesUrl: '', idle: null, schedule: null },
  'app05-interactive-map': { mapImageUrl: '', inactivityTimeout: 60, hotspots: [], sections: [], showYouAreHere: true, youAreHereLabel: 'You Are Here', youAreHereX: 50, youAreHereY: 50, showTimeEstimates: true, showAnimatedPathways: false, idle: null },
  'app06-media-browser': { _selectedContentIds: [], inactivityTimeout: 30, layout: 'grid', searchEnabled: false, audioEnabled: false, pdfEnabled: false, videoEnabled: true, audioOutput: 'none', controllerId: '', idle: null },
  'proximity': { controllerId: '', activationDistance: 100, deactivationDelay: 3000, contentType: 'video', videoUrl: '', imageUrl: '', fit: 'cover', backgroundColor: '#000000', triggerMode: 'touch', idle: null },
  'touch-scroll': { _timelineItems: [], autoScroll: true, autoScrollSpeed: 30, inactivityTimeout: 30, fit: 'contain', backgroundColor: '#000000', idle: null },
  'multi-screen': { exhibitId: '', screenIndex: 0, totalScreens: 2, contentType: 'video', videoUrl: '', fit: 'cover', backgroundColor: '#000000' },
  'diagnostics': {},
};

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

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

  // Seed form from loaded app
  useEffect(() => {
    if (!app) return;
    setName(app.name);
    setTemplateType(app.template_type);
    const defaults = TEMPLATE_DEFAULTS[app.template_type] || {};
    const merged = { ...defaults, ...app.config };

    if ((app.template_type === 'slideshow' || app.template_type === 'app03-touch-carousel' || app.template_type === 'touch-scroll') && app.config.playlistId) {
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
        .catch(() => setAppConfig(merged));
    } else {
      setAppConfig(merged);
    }
  }, [app?.id, app?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save mutation
  const saveMutation = useMutation({
    mutationFn: async () => {
      let finalConfig = { ...appConfig };

      interface TimelineItem { contentId: string; duration: number; transition: string; }
      const timelineItems = finalConfig._timelineItems as TimelineItem[] | undefined;

      if ((templateType === 'slideshow' || templateType === 'app03-touch-carousel' || templateType === 'touch-scroll') && timelineItems && timelineItems.length > 0) {
        const existingPlaylistId = finalConfig.playlistId as string | undefined;
        let playlistId: string;
        if (existingPlaylistId) {
          try {
            const existing = await api.get<{ items: Array<{ id: string }> }>(`/playlists/${existingPlaylistId}`);
            for (const item of existing.items) await api.delete(`/playlists/${existingPlaylistId}/items/${item.id}`);
            playlistId = existingPlaylistId;
          } catch {
            const newPlaylist = await api.post<{ id: string }>('/playlists', { site_id: activeSiteId, name: `${name} - slideshow` });
            playlistId = newPlaylist.id;
          }
        } else {
          const newPlaylist = await api.post<{ id: string }>('/playlists', { site_id: activeSiteId, name: `${name} - slideshow` });
          playlistId = newPlaylist.id;
        }
        for (let i = 0; i < timelineItems.length; i++) {
          const item = timelineItems[i];
          await api.post(`/playlists/${playlistId}/items`, { content_id: item.contentId, position: i, duration_sec: item.duration, transition: item.transition });
        }
        finalConfig = { ...finalConfig, playlistId };
        delete (finalConfig as Record<string, unknown>)._timelineItems;
      }

      const selectedContentIds = finalConfig._selectedContentIds as string[] | undefined;
      if ((templateType === 'media-explorer' || templateType === 'app06-media-browser') && selectedContentIds && selectedContentIds.length > 0) {
        const existingPlaylistId = finalConfig.playlistId as string | undefined;
        let playlistId: string;
        if (existingPlaylistId) {
          try {
            const existing = await api.get<{ items: Array<{ id: string }> }>(`/playlists/${existingPlaylistId}`);
            for (const item of existing.items) await api.delete(`/playlists/${existingPlaylistId}/items/${item.id}`);
            playlistId = existingPlaylistId;
          } catch {
            const newPlaylist = await api.post<{ id: string }>('/playlists', { site_id: activeSiteId, name: `${name} - media-explorer` });
            playlistId = newPlaylist.id;
          }
        } else {
          const newPlaylist = await api.post<{ id: string }>('/playlists', { site_id: activeSiteId, name: `${name} - media-explorer` });
          playlistId = newPlaylist.id;
        }
        const duration = (finalConfig.defaultDuration as number) || 8;
        const transition = (finalConfig.transition as string) || 'fade';
        for (let i = 0; i < selectedContentIds.length; i++) {
          await api.post(`/playlists/${playlistId}/items`, { content_id: selectedContentIds[i], position: i, duration_sec: duration, transition });
        }
        finalConfig = { ...finalConfig, playlistId };
        delete (finalConfig as Record<string, unknown>)._selectedContentIds;
      }

      delete (finalConfig as Record<string, unknown>)._appName;
      if (finalConfig.idle === null) delete (finalConfig as Record<string, unknown>).idle;
      if (finalConfig.schedule === null) delete (finalConfig as Record<string, unknown>).schedule;

      if (isNew) {
        return api.post<App>('/apps', { site_id: activeSiteId, name, template_type: templateType, config: finalConfig });
      }
      return api.put<App>(`/apps/${id}`, { name, config: finalConfig });
    },
    onSuccess: () => {
      addToast('success', isNew ? 'App created' : 'App saved');
      queryClient.invalidateQueries({ queryKey: ['apps', activeSiteId] });
      queryClient.invalidateQueries({ queryKey: ['app', id] });
      if (isNew) navigate('/apps', { replace: true });
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Failed to save app');
    },
  });

  // Delete
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/apps/${id}`),
    onSuccess: () => {
      addToast('success', 'Installation deleted');
      queryClient.invalidateQueries({ queryKey: ['apps', activeSiteId] });
      navigate('/apps', { replace: true });
    },
    onError: (err) => addToast('error', err instanceof Error ? err.message : 'Failed to delete'),
  });

  // Unassign device
  const unassignMutation = useMutation({
    mutationFn: (deviceId: string) => api.put(`/devices/${deviceId}`, { app_id: null }),
    onSuccess: () => {
      addToast('success', 'Device unassigned');
      queryClient.invalidateQueries({ queryKey: ['devices', activeSiteId] });
      queryClient.invalidateQueries({ queryKey: ['app', id] });
    },
    onError: (err) => addToast('error', err instanceof Error ? err.message : 'Failed to unassign'),
  });

  // Loading / Not found
  if (!isNew && appLoading) {
    return <div className="flex items-center justify-center py-16"><Spinner size="lg" className="text-surface-400" /></div>;
  }
  if (!isNew && !app && !appLoading) {
    return (
      <div className="space-y-4">
        <nav className="flex items-center gap-1.5 text-[13px]">
          <button onClick={() => navigate('/apps')} className="text-surface-500 hover:text-surface-700">Apps</button>
          <ChevronRight className="h-3.5 w-3.5 text-surface-400" />
          <span className="text-surface-900">Not Found</span>
        </nav>
        <div className="bryzos-card rounded-3xl p-12 text-center">
          <AppWindow className="h-10 w-10 text-surface-300 mx-auto mb-3" />
          <p className="text-surface-500">App not found or no longer available.</p>
          <button onClick={() => navigate('/apps')} className="mt-4 text-sm font-medium text-primary-600 hover:text-primary-700">Back to Apps</button>
        </div>
      </div>
    );
  }

  const canSave = name.trim() && templateType;
  const selectedMeta = templateType ? getTemplateMeta(templateType) : null;

  // In create mode: step 1 = pick template, step 2 = name + config
  const showTemplatePicker = isNew && !templateType;
  const showConfigView = templateType && TEMPLATE_DEFAULTS[templateType] !== undefined;

  return (
    <div className="space-y-5 max-w-[1400px] mx-auto">
      {/* ========== Top bar: breadcrumb + actions ========== */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              if (isNew && templateType) {
                // Go back to template picker
                setTemplateType('');
                setAppConfig({});
              } else {
                navigate('/apps');
              }
            }}
            className="h-9 w-9 rounded-xl flex items-center justify-center text-surface-400 hover:text-surface-700 hover:bg-surface-200/50 transition-all"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div>
            <nav className="flex items-center gap-1.5 text-xs text-surface-400">
              <button onClick={() => navigate('/apps')} className="hover:text-surface-600 transition-colors">
                Installations
              </button>
              <ChevronRight className="h-3 w-3" />
              {isNew && templateType ? (
                <>
                  <button onClick={() => { setTemplateType(''); setAppConfig({}); }} className="hover:text-surface-600 transition-colors">
                    Choose Template
                  </button>
                  <ChevronRight className="h-3 w-3" />
                  <span className="text-surface-600">Configure</span>
                </>
              ) : (
                <span className="text-surface-600">{isNew ? 'Choose Template' : 'Edit'}</span>
              )}
            </nav>
            <h1 className="text-lg font-bold text-surface-900 tracking-tight mt-0.5">
              {showTemplatePicker ? 'Choose a Template' : isNew ? 'Configure Installation' : name || 'Untitled'}
            </h1>
          </div>
        </div>

        {/* Actions — only show when in config view */}
        {showConfigView && (
          <div className="flex items-center gap-2">
            {!isNew && (
              <button
                onClick={() => setDeleteConfirmOpen(true)}
                className="h-9 px-4 inline-flex items-center gap-1.5 rounded-xl border border-red-200 text-sm font-medium text-red-500 hover:bg-red-50 hover:border-red-300 transition-all"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
            )}
            <Button
              onClick={() => saveMutation.mutate()}
              loading={saveMutation.isPending}
              disabled={!canSave}
              className="h-9 px-5 rounded-xl"
            >
              <Save className="h-4 w-4" />
              {isNew ? 'Create App' : 'Save Changes'}
            </Button>
          </div>
        )}
      </div>

      {/* ========== STEP 1: Template Picker (create mode, no template yet) ========== */}
      <AnimatePresence mode="wait">
        {showTemplatePicker && (
          <motion.div
            key="template-picker"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-5"
          >
            {/* Intro prompt */}
            <div className="bryzos-card rounded-3xl p-6 text-center">
              <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-primary-400 to-primary-600 flex items-center justify-center mx-auto mb-3 shadow-lg shadow-primary-500/20">
                <Sparkles className="h-6 w-6 text-white" />
              </div>
              <p className="text-surface-600 text-sm max-w-md mx-auto">
                Pick a template to get started. Each template is designed for a specific type of museum exhibit interaction.
              </p>
            </div>

            {TEMPLATE_GROUPS.map((group) => (
              <div key={group.group}>
                <p className="text-[10px] font-bold text-surface-400 uppercase tracking-widest mb-3 ml-1">
                  {group.group}
                </p>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                  {group.items.map((tplKey) => {
                    const meta = getTemplateMeta(tplKey);
                    const Icon = meta.icon;

                    return (
                      <motion.button
                        key={tplKey}
                        whileHover={{ y: -3, scale: 1.01 }}
                        whileTap={{ scale: 0.97 }}
                        onClick={() => {
                          setTemplateType(tplKey);
                          setAppConfig({ ...(TEMPLATE_DEFAULTS[tplKey] || {}) });
                        }}
                        className="relative text-left p-4 rounded-2xl border-2 border-transparent bryzos-card hover:border-primary-300 hover:shadow-lg hover:shadow-primary-500/5 transition-all duration-200 group"
                      >
                        <div className={clsx(
                          'h-11 w-11 rounded-xl flex items-center justify-center mb-3 bg-gradient-to-br text-white shadow-md',
                          meta.gradientFrom, meta.gradientTo
                        )}>
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="text-[10px] font-bold text-surface-400 uppercase tracking-wider">
                          {meta.label}
                        </div>
                        <div className="text-sm font-semibold text-surface-900 mt-0.5 leading-tight group-hover:text-primary-600 transition-colors">
                          {meta.shortLabel}
                        </div>
                        <p className="text-xs text-surface-400 mt-1.5 leading-relaxed line-clamp-2">
                          {meta.description}
                        </p>
                        {/* Hover arrow */}
                        <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity">
                          <ChevronRight className="h-4 w-4 text-primary-400" />
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            ))}
          </motion.div>
        )}

        {/* ========== STEP 2: Name + Config (after template selected, or edit mode) ========== */}
        {showConfigView && (
          <motion.div
            key="config-view"
            initial={isNew ? { opacity: 0, y: 12 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-5"
          >
            {/* Selected template badge + Name input — compact row */}
            <div className="bryzos-card rounded-3xl overflow-hidden">
              <div className="flex flex-col sm:flex-row items-stretch">
                {/* Selected template indicator */}
                {selectedMeta && (
                  <div className="flex items-center gap-3 px-5 py-4 sm:border-r border-b sm:border-b-0 border-[var(--glass-border)] shrink-0">
                    <div className={clsx(
                      'h-10 w-10 rounded-xl flex items-center justify-center bg-gradient-to-br text-white shadow-md shrink-0',
                      selectedMeta.gradientFrom, selectedMeta.gradientTo
                    )}>
                      <selectedMeta.icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold text-surface-400 uppercase tracking-wider">{selectedMeta.label}</div>
                      <div className="text-sm font-semibold text-surface-800 truncate">{selectedMeta.shortLabel}</div>
                    </div>
                    {isNew && (
                      <button
                        onClick={() => { setTemplateType(''); setAppConfig({}); }}
                        className="ml-2 text-[11px] font-medium text-primary-500 hover:text-primary-700 transition-colors whitespace-nowrap"
                      >
                        Change
                      </button>
                    )}
                  </div>
                )}

                {/* Name input — compact inline */}
                <div className="flex-1 flex items-center px-5 py-4">
                  <div className="w-full">
                    <label className="block text-[10px] font-bold text-surface-400 uppercase tracking-widest mb-1.5">
                      Installation Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. F-AV01 Reception Video Loop"
                      autoFocus={isNew}
                      className="w-full bg-transparent text-[15px] font-medium text-surface-900 placeholder:text-surface-300 focus:outline-none border-b border-surface-200 focus:border-primary-400 pb-1 transition-colors"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Config + Sidebar */}
            <div className="flex flex-col lg:flex-row gap-5 items-start">
              {/* Left: Template Configuration */}
              <div className="flex-1 min-w-0 bryzos-card rounded-3xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[var(--glass-border)] flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-primary-100 flex items-center justify-center shrink-0">
                    <Settings className="h-4 w-4 text-primary-600" />
                  </div>
                  <h2 className="text-sm font-bold text-surface-900 uppercase tracking-wider">
                    Configuration
                  </h2>
                </div>
                <div className="p-6">
                  <TemplateConfigPanel
                    template={templateType}
                    config={{ ...appConfig, _appName: name }}
                    onChange={setAppConfig}
                    siteId={activeSiteId || ''}
                  />
                </div>
              </div>

              {/* Right sidebar: Devices (edit mode) */}
              {!isNew && (
                <div className="w-full lg:w-80 shrink-0">
                  <div className="bryzos-card rounded-3xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--glass-border)]">
                      <h2 className="text-xs font-bold text-surface-400 uppercase tracking-widest flex items-center gap-2">
                        <Monitor className="h-4 w-4" />
                        Assigned Devices
                        {assignedDevices.length > 0 && (
                          <span className="ml-auto bg-primary-100 text-primary-600 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            {assignedDevices.length}
                          </span>
                        )}
                      </h2>
                    </div>

                    {assignedDevices.length === 0 ? (
                      <div className="py-10 px-5 text-center">
                        <Monitor className="h-8 w-8 text-surface-200 mx-auto mb-2" />
                        <p className="text-sm text-surface-400">No devices assigned</p>
                        <p className="text-xs text-surface-300 mt-1">
                          Assign devices from the Devices page
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--glass-border)]">
                        {assignedDevices.map((device) => (
                          <div
                            key={device.id}
                            className="px-5 py-3 flex items-center justify-between hover:bg-[var(--glass-bg-hover)] transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className={clsx(
                                'h-2 w-2 rounded-full shrink-0',
                                device.status === 'online' ? 'bg-emerald-400' : device.status === 'error' ? 'bg-red-400' : 'bg-surface-300'
                              )} />
                              <button
                                onClick={() => navigate(`/devices/${device.id}`)}
                                className="text-sm font-medium text-surface-800 hover:text-primary-600 truncate transition-colors"
                              >
                                {device.display_name}
                              </button>
                            </div>
                            <button
                              onClick={() => unassignMutation.mutate(device.id)}
                              disabled={unassignMutation.isPending}
                              className="h-7 w-7 rounded-lg flex items-center justify-center text-surface-300 hover:text-red-500 hover:bg-red-50 transition-all disabled:opacity-50 shrink-0"
                              title="Unassign"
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
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Delete Installation?"
        message={`This will permanently delete "${name}". Any devices assigned to this installation will be unassigned. This action cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        loading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
    </div>
  );
}
