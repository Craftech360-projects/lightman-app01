import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { Spinner } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import type { App } from '../lib/types';
import {
  Search,
  AppWindow,
  Plus,
  X,
  Monitor,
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
  ChevronRight,
  CheckCircle,
  MapPin,
  Trash2,
  Pencil,
  ArrowUpRight,
  Clock,
  Sparkles,
} from 'lucide-react';
import clsx from 'clsx';

// ==========================================
// Template metadata
// ==========================================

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
    description: 'Handset pickup triggers audio playback.',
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
    description: 'Handset pickup triggers video playback.',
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

// ==========================================
// Merge single+multi audio into one group
// ==========================================

function getGroupKey(templateType: string): string {
  if (templateType === 'app01-monophone-audio-multi') return 'app01-monophone-audio';
  return templateType;
}

const GROUP_ORDER = [
  'app01-monophone-audio',
  'app02-monophone-video',
  'app03-touch-carousel',
  'app04-media-loop',
  'app05-interactive-map',
  'app06-media-browser',
  'proximity',
  'touch-scroll',
  'multi-screen',
  'diagnostics',
];

// ==========================================
// Helpers
// ==========================================

function formatDate(ts: string): string {
  const d = new Date(ts);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function guessZone(name: string): string {
  const m = name.match(/^([A-Z])-AV/);
  if (!m) return 'Other';
  const ZONE_MAP: Record<string, string> = {
    A: 'Reception', B: 'Wipro Experiences', C: 'Prologue', D: 'Ambition',
    E: 'Factory Experience', F: 'Consumer Care', G: 'WIN', H: 'IT',
    I: 'Spirit of Wipro', J: 'Azim Premji Foundation', K: 'Community & Environment',
  };
  return ZONE_MAP[m[1]] || m[1];
}

// ==========================================
// View modes
// ==========================================
type ViewMode = 'grouped' | 'flat';

// ==========================================
// Main Page
// ==========================================

export function AppListPage() {
  const navigate = useNavigate();
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('grouped');
  const [deleteTarget, setDeleteTarget] = useState<App | null>(null);

  const deleteMutation = useMutation({
    mutationFn: (appId: string) => api.delete(`/apps/${appId}`),
    onSuccess: () => {
      addToast('success', 'Installation deleted');
      queryClient.invalidateQueries({ queryKey: ['apps', activeSiteId] });
      setDeleteTarget(null);
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Failed to delete');
    },
  });

  const { data: apps = [], isLoading } = useQuery({
    queryKey: ['apps', activeSiteId],
    queryFn: () => api.get<App[]>(`/apps?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const filtered = useMemo(() => {
    if (!search) return apps;
    const q = search.toLowerCase();
    return apps.filter((a) => a.name.toLowerCase().includes(q) || getTemplateMeta(a.template_type).shortLabel.toLowerCase().includes(q));
  }, [apps, search]);

  // Group by template type
  const groups = useMemo(() => {
    const map: Record<string, App[]> = {};
    filtered.forEach((app) => {
      const key = getGroupKey(app.template_type);
      if (!map[key]) map[key] = [];
      map[key].push(app);
    });
    const ordered: [string, App[]][] = [];
    for (const k of GROUP_ORDER) {
      if (map[k]) { ordered.push([k, map[k]]); delete map[k]; }
    }
    for (const [k, v] of Object.entries(map)) ordered.push([k, v]);
    return ordered;
  }, [filtered]);

  // Stats
  const totalDevices = apps.reduce((s, a) => s + (a.device_count || 0), 0);
  const activeApps = apps.filter((a) => a.is_active).length;
  const templateTypes = new Set(apps.map((a) => getGroupKey(a.template_type))).size;

  if (!activeSiteId) {
    return (
      <div>
        <h1 className="text-sm font-bold text-surface-900 uppercase tracking-wider mb-4">Installations</h1>
        <EmptyState icon={AppWindow} title="No Site Selected" description="Select a site from the header to view installations." />
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-[1400px] mx-auto">
      {/* ===== Header ===== */}
      <div className="flex items-center justify-between">
        <div>
          <nav className="flex items-center gap-1.5 text-xs text-surface-400 mb-1">
            <span>Admin</span>
            <ChevronRight className="h-3 w-3" />
            <span className="text-surface-600">Installations</span>
          </nav>
          <h1 className="text-lg font-bold text-surface-900 tracking-tight">Installations</h1>
          {!isLoading && apps.length > 0 && (
            <p className="text-sm text-surface-400 mt-0.5">
              Manage all app installations across your devices
            </p>
          )}
        </div>
        <Button onClick={() => navigate('/apps/new')} className="h-10 px-5 rounded-xl">
          <Plus className="h-4 w-4" />
          New Installation
        </Button>
      </div>

      {/* ===== Stats ===== */}
      {!isLoading && apps.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Total Installations" value={apps.length} icon={AppWindow} gradient="from-primary-500 to-primary-600" />
          <StatCard label="Active" value={activeApps} icon={CheckCircle} gradient="from-emerald-500 to-teal-500" />
          <StatCard label="App Types" value={templateTypes} icon={Layers} gradient="from-violet-500 to-purple-600" />
          <StatCard label="Devices Assigned" value={totalDevices} icon={Monitor} gradient="from-blue-500 to-cyan-500" />
        </div>
      )}

      {/* ===== Search + View Toggle ===== */}
      {!isLoading && apps.length > 0 && (
        <div className="bryzos-card rounded-2xl px-4 py-3 flex items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-surface-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full pl-9 pr-8 rounded-xl border border-surface-200 bg-surface-50 text-sm text-surface-700 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-400 transition-all"
              placeholder="Search by name or type..."
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-surface-400 hover:text-surface-600">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="ml-auto flex items-center rounded-xl border border-surface-200 overflow-hidden">
            <button
              onClick={() => setViewMode('grouped')}
              className={clsx(
                'h-9 px-3 text-xs font-medium transition-all',
                viewMode === 'grouped' ? 'bg-surface-900 text-white' : 'text-surface-500 hover:bg-surface-100'
              )}
            >
              Grouped
            </button>
            <button
              onClick={() => setViewMode('flat')}
              className={clsx(
                'h-9 px-3 text-xs font-medium transition-all',
                viewMode === 'flat' ? 'bg-surface-900 text-white' : 'text-surface-500 hover:bg-surface-100'
              )}
            >
              All
            </button>
          </div>

          {search && filtered.length !== apps.length && (
            <span className="text-xs text-surface-400 shrink-0">
              {filtered.length} of {apps.length}
            </span>
          )}
        </div>
      )}

      {/* ===== Loading ===== */}
      {isLoading && (
        <div className="flex items-center justify-center py-16">
          <Spinner size="lg" className="text-surface-400" />
        </div>
      )}

      {/* ===== Empty ===== */}
      {!isLoading && apps.length === 0 && (
        <div className="bryzos-card rounded-3xl p-12 text-center">
          <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-primary-400 to-primary-600 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-primary-500/20">
            <Sparkles className="h-7 w-7 text-white" />
          </div>
          <h3 className="text-lg font-bold text-surface-900 mb-1">No Installations Yet</h3>
          <p className="text-sm text-surface-400 max-w-sm mx-auto mb-5">
            Installations define what each device displays. Create one by picking a template, configuring it, then assigning devices.
          </p>
          <Button onClick={() => navigate('/apps/new')} className="h-10 px-5 rounded-xl">
            <Plus className="h-4 w-4" />
            Create First Installation
          </Button>
        </div>
      )}

      {/* ===== No results ===== */}
      {!isLoading && apps.length > 0 && filtered.length === 0 && (
        <EmptyState
          icon={Search}
          title="No Matching Installations"
          description="Try adjusting your search."
          action={
            <button onClick={() => setSearch('')} className="h-9 px-4 rounded-xl border border-surface-200 text-sm text-surface-600 hover:bg-surface-50 transition-all">
              Clear search
            </button>
          }
        />
      )}

      {/* ===== Grouped View ===== */}
      {!isLoading && filtered.length > 0 && viewMode === 'grouped' && (
        <div className="space-y-4">
          {groups.map(([groupKey, groupApps], idx) => (
            <GroupSection
              key={groupKey}
              groupKey={groupKey}
              apps={groupApps}
              index={idx}
              onAppClick={(id) => navigate(`/apps/${id}`)}
              onAppDelete={(app) => setDeleteTarget(app)}
            />
          ))}
        </div>
      )}

      {/* ===== Flat View ===== */}
      {!isLoading && filtered.length > 0 && viewMode === 'flat' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filtered.map((app, idx) => (
            <AppCard
              key={app.id}
              app={app}
              index={idx}
              onClick={() => navigate(`/apps/${app.id}`)}
              onDelete={() => setDeleteTarget(app)}
            />
          ))}
        </div>
      )}

      {/* Delete confirmation */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Installation?"
        message={`This will permanently delete "${deleteTarget?.name || ''}". Any devices assigned to it will be unassigned.`}
        confirmLabel="Delete"
        variant="danger"
        loading={deleteMutation.isPending}
        onConfirm={() => { if (deleteTarget) deleteMutation.mutate(deleteTarget.id); }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

// ==========================================
// Stat Card — with gradient icon
// ==========================================

function StatCard({ label, value, icon: Icon, gradient }: {
  label: string;
  value: number;
  icon: typeof AppWindow;
  gradient: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="bryzos-card rounded-2xl p-4 flex items-center gap-3"
    >
      <div className={clsx('h-10 w-10 rounded-xl flex items-center justify-center bg-gradient-to-br text-white shadow-md shrink-0', gradient)}>
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <p className="text-xl font-bold text-surface-900 leading-tight">{value}</p>
        <p className="text-[11px] text-surface-400 font-medium">{label}</p>
      </div>
    </motion.div>
  );
}

// ==========================================
// Group Section — template type header + cards
// ==========================================

function GroupSection({ groupKey, apps, index, onAppClick, onAppDelete }: {
  groupKey: string;
  apps: App[];
  index: number;
  onAppClick: (id: string) => void;
  onAppDelete: (app: App) => void;
}) {
  const meta = getTemplateMeta(groupKey);
  const Icon = meta.icon;
  const activeCount = apps.filter((a) => a.is_active).length;
  const deviceCount = apps.reduce((s, a) => s + (a.device_count || 0), 0);

  // Sub-group by zone
  const zoneGroups = useMemo(() => {
    const map: Record<string, App[]> = {};
    apps.forEach((app) => {
      const zone = guessZone(app.name);
      if (!map[zone]) map[zone] = [];
      map[zone].push(app);
    });
    return Object.entries(map).sort(([a], [b]) => {
      if (a === 'Other') return 1;
      if (b === 'Other') return -1;
      return a.localeCompare(b);
    });
  }, [apps]);

  const hasMultipleZones = zoneGroups.length > 1;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.05 }}
      className="bryzos-card rounded-3xl overflow-hidden"
    >
      {/* Group header */}
      <div className="px-5 py-4 border-b border-[var(--glass-border)] flex items-center gap-3">
        <div className={clsx(
          'h-10 w-10 rounded-xl flex items-center justify-center bg-gradient-to-br text-white shadow-md shrink-0',
          meta.gradientFrom, meta.gradientTo
        )}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-surface-900 truncate">{meta.shortLabel}</h3>
            <span className="text-[10px] font-bold text-surface-400 bg-surface-100 px-2 py-0.5 rounded-full">
              {apps.length}
            </span>
          </div>
          <p className="text-xs text-surface-400 mt-0.5">{meta.description}</p>
        </div>
        <div className="hidden sm:flex items-center gap-4 shrink-0">
          <span className="flex items-center gap-1.5 text-xs text-emerald-600 font-medium">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {activeCount} active
          </span>
          <span className="flex items-center gap-1.5 text-xs text-surface-400">
            <Monitor className="h-3 w-3" />
            {deviceCount}
          </span>
        </div>
      </div>

      {/* Cards */}
      <div className="p-4">
        {hasMultipleZones ? (
          <div className="space-y-4">
            {zoneGroups.map(([zone, zoneApps]) => (
              <div key={zone}>
                <div className="flex items-center gap-1.5 mb-2 px-1">
                  <MapPin className="h-3 w-3 text-surface-400" />
                  <span className="text-[10px] font-bold text-surface-400 uppercase tracking-widest">{zone}</span>
                  <span className="text-[10px] text-surface-300">({zoneApps.length})</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  {zoneApps.map((app, i) => (
                    <AppCard key={app.id} app={app} index={i} onClick={() => onAppClick(app.id)} onDelete={() => onAppDelete(app)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {apps.map((app, i) => (
              <AppCard key={app.id} app={app} index={i} onClick={() => onAppClick(app.id)} onDelete={() => onAppDelete(app)} />
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ==========================================
// App Card — richer design
// ==========================================

function AppCard({ app, index, onClick, onDelete }: {
  app: App;
  index: number;
  onClick: () => void;
  onDelete: () => void;
}) {
  const meta = getTemplateMeta(app.template_type);
  const Icon = meta.icon;
  const isMulti = app.template_type === 'app01-monophone-audio-multi';

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.2, delay: index * 0.02 }}
      onClick={onClick}
      className="group relative rounded-2xl border border-surface-200 bg-surface-50/60 hover:bg-white hover:border-primary-200 hover:shadow-lg hover:shadow-primary-500/5 transition-all duration-200 cursor-pointer overflow-hidden"
    >
      {/* Top gradient accent bar */}
      <div className={clsx('h-1 w-full bg-gradient-to-r', meta.gradientFrom, meta.gradientTo)} />

      <div className="p-3.5">
        {/* Icon + Name row */}
        <div className="flex items-start gap-2.5 mb-3">
          <div className={clsx(
            'h-9 w-9 rounded-lg flex items-center justify-center bg-gradient-to-br text-white shadow-sm shrink-0',
            meta.gradientFrom, meta.gradientTo
          )}>
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="text-[13px] font-semibold text-surface-900 group-hover:text-primary-600 transition-colors leading-snug line-clamp-2">
              {app.name}
            </h4>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-[10px] font-medium text-surface-400">{meta.shortLabel}</span>
              {isMulti && (
                <span className="text-[9px] font-bold text-violet-500 bg-violet-500/10 px-1.5 py-0.5 rounded">
                  Multi
                </span>
              )}
            </div>
          </div>
          {/* Status dot */}
          <div className={clsx(
            'h-2.5 w-2.5 rounded-full shrink-0 mt-1',
            app.is_active ? 'bg-emerald-400 shadow-sm shadow-emerald-400/50' : 'bg-surface-300'
          )} />
        </div>

        {/* Stats row */}
        <div className="flex items-center justify-between pt-2.5 border-t border-surface-100">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 text-[11px] text-surface-400">
              <Monitor className="h-3 w-3" />
              {app.device_count || 0} device{(app.device_count || 0) !== 1 ? 's' : ''}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-surface-400">
              <Clock className="h-3 w-3" />
              {formatDate(app.created_at)}
            </span>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              onClick={(e) => { e.stopPropagation(); onClick(); }}
              className="h-6 w-6 rounded-md flex items-center justify-center text-surface-400 hover:text-primary-600 hover:bg-primary-50 transition-all"
              title="Edit"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(); }}
              className="h-6 w-6 rounded-md flex items-center justify-center text-surface-400 hover:text-red-500 hover:bg-red-50 transition-all"
              title="Delete"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Hover arrow indicator */}
      <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
        <ArrowUpRight className="h-3.5 w-3.5 text-primary-400" />
      </div>
    </motion.div>
  );
}
