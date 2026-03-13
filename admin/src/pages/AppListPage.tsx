import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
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
  ChevronDown,
  ChevronRight,
  CheckCircle,
  MapPin,
  Trash2,
  Pencil,
} from 'lucide-react';

// ==========================================
// Template metadata
// ==========================================

const TEMPLATE_META: Record<string, {
  label: string;
  shortLabel: string;
  icon: typeof AppWindow;
  color: string;
  bgColor: string;
  accentBorder: string;
  description: string;
}> = {
  'app01-monophone-audio': {
    label: 'APP 01 — Monophone Audio',
    shortLabel: 'Monophone Audio',
    icon: Volume2,
    color: 'text-violet-600',
    bgColor: 'bg-violet-50',
    accentBorder: 'border-l-violet-500',
    description: 'Handset pickup triggers audio playback. Single story or multi-button selection.',
  },
  'app01-monophone-audio-multi': {
    label: 'APP 01 — Monophone Audio (Multi)',
    shortLabel: 'Audio Multi-Button',
    icon: Volume2,
    color: 'text-violet-600',
    bgColor: 'bg-violet-50',
    accentBorder: 'border-l-violet-500',
    description: 'Multi-button audio with welcome message. Each button plays a different story.',
  },
  'app02-monophone-video': {
    label: 'APP 02 — Monophone Video',
    shortLabel: 'Monophone Video',
    icon: Video,
    color: 'text-blue-600',
    bgColor: 'bg-blue-50',
    accentBorder: 'border-l-blue-500',
    description: 'Handset pickup triggers video with audio routed to handset speaker.',
  },
  'app03-touch-carousel': {
    label: 'APP 03 — Touch Carousel',
    shortLabel: 'Touch Carousel',
    icon: Image,
    color: 'text-emerald-600',
    bgColor: 'bg-emerald-50',
    accentBorder: 'border-l-emerald-500',
    description: 'Auto-playing slideshow with touch carousel strip for navigation.',
  },
  'app04-media-loop': {
    label: 'APP 04 — Media Loop',
    shortLabel: 'Media Loop',
    icon: PlayCircle,
    color: 'text-amber-600',
    bgColor: 'bg-amber-50',
    accentBorder: 'border-l-amber-500',
    description: 'Zero-interaction looping content — video, slideshow, or ambient audio.',
  },
  'app05-interactive-map': {
    label: 'APP 05 — Interactive Map',
    shortLabel: 'Interactive Map',
    icon: Map,
    color: 'text-cyan-600',
    bgColor: 'bg-cyan-50',
    accentBorder: 'border-l-cyan-500',
    description: 'Touch-enabled facility map with section highlights and POI markers.',
  },
  'app06-media-browser': {
    label: 'APP 06 — Media Browser',
    shortLabel: 'Media Browser',
    icon: FolderOpen,
    color: 'text-pink-600',
    bgColor: 'bg-pink-50',
    accentBorder: 'border-l-pink-500',
    description: 'Browsable interface for PDFs, photos, videos, and infographics.',
  },
  proximity: {
    label: 'Proximity Trigger',
    shortLabel: 'Proximity',
    icon: Radio,
    color: 'text-orange-600',
    bgColor: 'bg-orange-50',
    accentBorder: 'border-l-orange-500',
    description: 'Sensor-triggered content playback on proximity detection.',
  },
  'touch-scroll': {
    label: 'Touch Scroll',
    shortLabel: 'Touch Scroll',
    icon: Layers,
    color: 'text-teal-600',
    bgColor: 'bg-teal-50',
    accentBorder: 'border-l-teal-500',
    description: 'Scrollable touch content with inactivity reset.',
  },
  'multi-screen': {
    label: 'Multi-Screen',
    shortLabel: 'Multi-Screen',
    icon: LayoutGrid,
    color: 'text-indigo-600',
    bgColor: 'bg-indigo-50',
    accentBorder: 'border-l-indigo-500',
    description: 'Synchronized multi-display content across screen arrays.',
  },
  diagnostics: {
    label: 'Diagnostics',
    shortLabel: 'Diagnostics',
    icon: Wrench,
    color: 'text-surface-600',
    bgColor: 'bg-surface-100',
    accentBorder: 'border-l-surface-400',
    description: 'Device diagnostic and health monitoring tool.',
  },
};

function getTemplateMeta(type: string) {
  return TEMPLATE_META[type] || {
    label: type,
    shortLabel: type,
    icon: AppWindow,
    color: 'text-surface-600',
    bgColor: 'bg-surface-100',
    accentBorder: 'border-l-surface-400',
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

// Canonical order for groups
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

/** Extract zone from app name heuristic: "F-AV01 ..." → zone prefix */
function guessZone(name: string): string {
  const m = name.match(/^([A-Z])-AV/);
  if (!m) return 'Other';
  const ZONE_MAP: Record<string, string> = {
    A: 'Reception',
    B: 'Wipro Experiences',
    C: 'Prologue',
    D: 'Ambition',
    E: 'Factory Experience',
    F: 'Consumer Care',
    G: 'WIN',
    H: 'IT',
    I: 'Spirit of Wipro',
    J: 'Azim Premji Foundation',
    K: 'Community & Environment',
  };
  return ZONE_MAP[m[1]] || m[1];
}

// ==========================================
// Main Page
// ==========================================

export function AppListPage() {
  const navigate = useNavigate();
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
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

  // Filter by search
  const filtered = useMemo(() => {
    if (!search) return apps;
    const q = search.toLowerCase();
    return apps.filter((a) => a.name.toLowerCase().includes(q));
  }, [apps, search]);

  // Group by template type (merge audio single+multi)
  const groups = useMemo(() => {
    const map: Record<string, App[]> = {};
    filtered.forEach((app) => {
      const key = getGroupKey(app.template_type);
      if (!map[key]) map[key] = [];
      map[key].push(app);
    });
    // Return in canonical order, then any remaining
    const ordered: [string, App[]][] = [];
    for (const k of GROUP_ORDER) {
      if (map[k]) {
        ordered.push([k, map[k]]);
        delete map[k];
      }
    }
    for (const [k, v] of Object.entries(map)) {
      ordered.push([k, v]);
    }
    return ordered;
  }, [filtered]);

  // Toggle accordion
  const toggle = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandAll = () => setExpandedGroups(new Set(groups.map(([k]) => k)));
  const collapseAll = () => setExpandedGroups(new Set());

  // Stats
  const totalDevices = apps.reduce((s, a) => s + (a.device_count || 0), 0);
  const activeApps = apps.filter((a) => a.is_active).length;

  if (!activeSiteId) {
    return (
      <div>
        <h1 className="text-xl font-semibold text-surface-900 mb-4">Installations</h1>
        <EmptyState
          icon={AppWindow}
          title="No Site Selected"
          description="Please select a site from the header to view installations."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-surface-900">Installations</h1>
          {!isLoading && apps.length > 0 && (
            <p className="text-[13px] text-surface-400 mt-0.5">
              {apps.length} installation{apps.length !== 1 ? 's' : ''} across {groups.length} app type{groups.length !== 1 ? 's' : ''}
            </p>
          )}
        </div>
        <Button
          size="sm"
          onClick={() => navigate('/apps/new')}
          className="h-8 px-3 text-[13px]"
        >
          <Plus className="h-3.5 w-3.5" />
          New Installation
        </Button>
      </div>

      {/* Stats bar */}
      {!isLoading && apps.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Total" value={apps.length} icon={AppWindow} color="text-surface-600" bg="bg-surface-50" />
          <StatCard label="Active" value={activeApps} icon={CheckCircle} color="text-emerald-600" bg="bg-emerald-50" />
          <StatCard label="App Types" value={groups.length} icon={Layers} color="text-violet-600" bg="bg-violet-50" />
          <StatCard label="Devices" value={totalDevices} icon={Monitor} color="text-blue-600" bg="bg-blue-50" />
        </div>
      )}

      {/* Search + controls */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-surface-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-full pl-8 pr-3 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 placeholder:text-surface-400 focus:outline-none focus:ring-1 focus:ring-primary-500"
            placeholder="Search installations..."
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-surface-400 hover:text-surface-600">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={expandAll}
            className="h-7 px-2.5 rounded-md text-[11px] font-medium text-surface-500 hover:bg-surface-100 transition-colors"
          >
            Expand all
          </button>
          <button
            onClick={collapseAll}
            className="h-7 px-2.5 rounded-md text-[11px] font-medium text-surface-500 hover:bg-surface-100 transition-colors"
          >
            Collapse all
          </button>
        </div>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="flex items-center justify-center py-16">
          <Spinner size="lg" className="text-surface-400" />
        </div>
      )}

      {/* Empty */}
      {!isLoading && apps.length === 0 && (
        <EmptyState
          icon={AppWindow}
          title="No Installations"
          description="Installations define what each device displays. Create one by picking a template, configuring it, then assigning devices."
          action={
            <Button size="sm" onClick={() => navigate('/apps/new')}>
              <Plus className="h-3.5 w-3.5" />
              Create First Installation
            </Button>
          }
        />
      )}

      {/* Search empty */}
      {!isLoading && apps.length > 0 && filtered.length === 0 && (
        <EmptyState
          icon={Search}
          title="No Matching Installations"
          description="Try adjusting your search."
          action={
            <button
              onClick={() => setSearch('')}
              className="h-8 px-3 rounded-md border border-surface-300 text-[13px] text-surface-600 hover:bg-surface-50"
            >
              Clear search
            </button>
          }
        />
      )}

      {/* Accordion groups */}
      {!isLoading && filtered.length > 0 && (
        <div className="space-y-3">
          {groups.map(([groupKey, groupApps]) => (
            <AccordionGroup
              key={groupKey}
              groupKey={groupKey}
              apps={groupApps}
              isExpanded={expandedGroups.has(groupKey)}
              onToggle={() => toggle(groupKey)}
              onAppClick={(id) => navigate(`/apps/${id}`)}
              onAppDelete={(app) => setDeleteTarget(app)}
            />
          ))}
        </div>
      )}

      {/* Footer */}
      {!isLoading && search && filtered.length > 0 && filtered.length !== apps.length && (
        <p className="text-[12px] text-surface-400">
          Showing {filtered.length} of {apps.length} installation{apps.length !== 1 ? 's' : ''}
        </p>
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
// Stat Card
// ==========================================

function StatCard({ label, value, icon: Icon, color, bg }: {
  label: string;
  value: number;
  icon: typeof AppWindow;
  color: string;
  bg: string;
}) {
  return (
    <div className={`${bg} rounded-lg px-3 py-2.5 flex items-center gap-3`}>
      <div className={`h-8 w-8 rounded-md bg-white/70 flex items-center justify-center`}>
        <Icon className={`h-4 w-4 ${color}`} />
      </div>
      <div>
        <p className="text-[18px] font-bold text-surface-900 leading-tight">{value}</p>
        <p className="text-[11px] text-surface-500">{label}</p>
      </div>
    </div>
  );
}

// ==========================================
// Accordion Group
// ==========================================

function AccordionGroup({ groupKey, apps, isExpanded, onToggle, onAppClick, onAppDelete }: {
  groupKey: string;
  apps: App[];
  isExpanded: boolean;
  onToggle: () => void;
  onAppClick: (id: string) => void;
  onAppDelete: (app: App) => void;
}) {
  const meta = getTemplateMeta(groupKey);
  const Icon = meta.icon;
  const activeCount = apps.filter((a) => a.is_active).length;
  const deviceCount = apps.reduce((s, a) => s + (a.device_count || 0), 0);

  // Sub-group by zone for expanded view
  const zoneGroups = useMemo(() => {
    const map: Record<string, App[]> = {};
    apps.forEach((app) => {
      const zone = guessZone(app.name);
      if (!map[zone]) map[zone] = [];
      map[zone].push(app);
    });
    // Sort zones alphabetically, but put "Other" last
    return Object.entries(map).sort(([a], [b]) => {
      if (a === 'Other') return 1;
      if (b === 'Other') return -1;
      return a.localeCompare(b);
    });
  }, [apps]);

  const hasMultipleZones = zoneGroups.length > 1;

  return (
    <div className={`border border-surface-200 rounded-xl bg-white overflow-hidden transition-shadow ${isExpanded ? 'shadow-sm' : 'hover:shadow-sm'}`}>
      {/* Accordion header */}
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-surface-50/50 transition-colors"
      >
        {/* Expand icon */}
        <div className="text-surface-400 shrink-0">
          {isExpanded
            ? <ChevronDown className="h-4 w-4" />
            : <ChevronRight className="h-4 w-4" />
          }
        </div>

        {/* Template icon */}
        <div className={`h-10 w-10 rounded-lg ${meta.bgColor} flex items-center justify-center shrink-0`}>
          <Icon className={`h-5 w-5 ${meta.color}`} />
        </div>

        {/* Label + description */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-[14px] font-semibold text-surface-900 truncate">{meta.label}</h3>
            <span className={`text-[11px] font-bold ${meta.color} ${meta.bgColor} px-2 py-0.5 rounded-full`}>
              {apps.length}
            </span>
          </div>
          <p className="text-[12px] text-surface-400 mt-0.5 truncate">{meta.description}</p>
        </div>

        {/* Right-side stats */}
        <div className="hidden sm:flex items-center gap-4 shrink-0">
          <div className="text-right">
            <span className="flex items-center gap-1 text-[12px] text-emerald-600">
              <CheckCircle className="h-3 w-3" />
              {activeCount} active
            </span>
          </div>
          <div className="text-right">
            <span className="flex items-center gap-1 text-[12px] text-surface-500">
              <Monitor className="h-3 w-3" />
              {deviceCount} device{deviceCount !== 1 ? 's' : ''}
            </span>
          </div>
        </div>
      </button>

      {/* Expanded content */}
      {isExpanded && (
        <div className={`border-t border-surface-100 bg-surface-50/30`}>
          {/* Mobile stats */}
          <div className="sm:hidden flex items-center gap-4 px-4 py-2 border-b border-surface-100">
            <span className="flex items-center gap-1 text-[12px] text-emerald-600">
              <CheckCircle className="h-3 w-3" />
              {activeCount} active
            </span>
            <span className="flex items-center gap-1 text-[12px] text-surface-500">
              <Monitor className="h-3 w-3" />
              {deviceCount} device{deviceCount !== 1 ? 's' : ''}
            </span>
          </div>

          <div className="p-3">
            {hasMultipleZones ? (
              // Sub-grouped by zone
              <div className="space-y-4">
                {zoneGroups.map(([zone, zoneApps]) => (
                  <div key={zone}>
                    <div className="flex items-center gap-1.5 mb-2 px-1">
                      <MapPin className="h-3 w-3 text-surface-400" />
                      <span className="text-[11px] font-semibold text-surface-500 uppercase tracking-wider">{zone}</span>
                      <span className="text-[10px] text-surface-400">({zoneApps.length})</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                      {zoneApps.map((app) => (
                        <InstallationCard key={app.id} app={app} groupKey={groupKey} onClick={() => onAppClick(app.id)} onDelete={() => onAppDelete(app)} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              // Flat grid (single zone or "Other")
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                {apps.map((app) => (
                  <InstallationCard key={app.id} app={app} groupKey={groupKey} onClick={() => onAppClick(app.id)} onDelete={() => onAppDelete(app)} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// Installation Card (compact)
// ==========================================

function InstallationCard({ app, groupKey, onClick, onDelete }: { app: App; groupKey: string; onClick: () => void; onDelete: () => void }) {
  const meta = getTemplateMeta(groupKey);

  // Determine sub-type badge for audio single vs multi
  const isMulti = app.template_type === 'app01-monophone-audio-multi';
  const subBadge = groupKey === 'app01-monophone-audio' && isMulti ? 'Multi' : null;

  return (
    <div
      onClick={onClick}
      className={`group border border-surface-200 rounded-lg bg-white hover:border-surface-300 hover:shadow-sm transition-all cursor-pointer overflow-hidden border-l-[3px] ${meta.accentBorder}`}
    >
      <div className="px-3 py-2.5">
        {/* Name + badges */}
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <h4 className="text-[13px] font-medium text-surface-900 group-hover:text-primary-600 transition-colors leading-snug line-clamp-2">
            {app.name}
          </h4>
          <div className="flex items-center gap-1 shrink-0">
            {subBadge && (
              <span className="text-[9px] font-bold text-violet-600 bg-violet-100 px-1.5 py-0.5 rounded">
                {subBadge}
              </span>
            )}
            {app.is_active ? (
              <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" title="Active" />
            ) : (
              <span className="h-2 w-2 rounded-full bg-surface-300 shrink-0" title="Inactive" />
            )}
          </div>
        </div>

        {/* Footer: devices + date + edit/delete */}
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-[11px] text-surface-400">
            <Monitor className="h-3 w-3" />
            {app.device_count || 0}
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-surface-400">
              {formatDate(app.created_at)}
            </span>
            <button
              onClick={(e) => { e.stopPropagation(); onClick(); }}
              className="p-1 text-surface-300 hover:text-primary-600 opacity-0 group-hover:opacity-100 transition-all"
              title="Edit installation"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(); }}
              className="p-1 text-surface-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
              title="Delete installation"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
