import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { Spinner } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import type { App } from '../lib/types';
import {
  Search, AppWindow, Plus, X, Monitor, Volume2, Video, Image, PlayCircle,
  Map, FolderOpen, Radio, Layers, LayoutGrid, Wrench, ChevronDown,
  Trash2, Clock, Sparkles,
} from 'lucide-react';
import clsx from 'clsx';

/* ── template metadata ── */

const TPL: Record<string, { name: string; icon: typeof AppWindow; bg: string; gradient: string; desc: string }> = {
  'app01-monophone-audio':       { name: 'Monophone Audio',    icon: Volume2,   bg: 'bg-violet-600',  gradient: 'from-violet-500 to-purple-600',  desc: 'Handset triggers audio' },
  'app01-monophone-audio-multi': { name: 'Audio Multi-Button', icon: Volume2,   bg: 'bg-violet-600',  gradient: 'from-violet-500 to-purple-600',  desc: 'Multi-button audio' },
  'app02-monophone-video':       { name: 'Monophone Video',    icon: Video,     bg: 'bg-blue-600',    gradient: 'from-blue-500 to-cyan-500',      desc: 'Handset triggers video' },
  'app03-touch-carousel':        { name: 'Touch Carousel',     icon: Image,     bg: 'bg-emerald-600', gradient: 'from-emerald-500 to-teal-500',   desc: 'Slideshow with touch nav' },
  'app04-media-loop':            { name: 'Media Loop',         icon: PlayCircle,bg: 'bg-amber-600',   gradient: 'from-amber-500 to-orange-500',   desc: 'Looping video/slideshow' },
  'app05-interactive-map':       { name: 'Interactive Map',    icon: Map,       bg: 'bg-cyan-600',    gradient: 'from-cyan-500 to-blue-500',      desc: 'Touch map with POI' },
  'app06-media-browser':         { name: 'Media Browser',      icon: FolderOpen,bg: 'bg-pink-600',    gradient: 'from-pink-500 to-rose-500',      desc: 'Browse PDFs, photos, video' },
  proximity:                     { name: 'Proximity',          icon: Radio,     bg: 'bg-orange-600',  gradient: 'from-orange-500 to-red-500',     desc: 'Sensor-triggered content' },
  'touch-scroll':                { name: 'Touch Scroll',       icon: Layers,    bg: 'bg-teal-600',    gradient: 'from-teal-500 to-emerald-500',   desc: 'Scrollable content' },
  'multi-screen':                { name: 'Multi-Screen',       icon: LayoutGrid,bg: 'bg-indigo-600',  gradient: 'from-indigo-500 to-violet-500',  desc: 'Synced displays' },
  diagnostics:                   { name: 'Diagnostics',        icon: Wrench,    bg: 'bg-gray-600',    gradient: 'from-gray-500 to-gray-600',      desc: 'Device health check' },
};

function tpl(type: string) {
  return TPL[type] || { name: type, icon: AppWindow, bg: 'bg-gray-600', gradient: 'from-gray-500 to-gray-600', desc: '' };
}

function groupKey(t: string) { return t === 'app01-monophone-audio-multi' ? 'app01-monophone-audio' : t; }

const GROUP_ORDER = [
  'app01-monophone-audio','app02-monophone-video','app03-touch-carousel','app04-media-loop',
  'app05-interactive-map','app06-media-browser','proximity','touch-scroll','multi-screen','diagnostics',
];

function fmtDate(ts: string) {
  const d = new Date(ts), now = new Date(), days = Math.floor((now.getTime() - d.getTime()) / 864e5);
  if (days === 0) return 'Today'; if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/* ── page ── */

export function AppListPage() {
  const nav = useNavigate();
  const siteId = useSiteStore((s) => s.activeSiteId);
  const toast = useToastStore((s) => s.addToast);
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [delTarget, setDelTarget] = useState<App | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggle = (k: string) => setCollapsed(p => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });

  const delMut = useMutation({
    mutationFn: (id: string) => api.delete(`/apps/${id}`),
    onSuccess: () => { toast('success', 'Deleted'); qc.invalidateQueries({ queryKey: ['apps', siteId] }); setDelTarget(null); },
    onError: (e) => toast('error', e instanceof Error ? e.message : 'Failed'),
  });

  const { data: apps = [], isLoading } = useQuery({
    queryKey: ['apps', siteId],
    queryFn: () => api.get<App[]>(`/apps?site_id=${siteId}`),
    enabled: !!siteId,
  });

  const filtered = useMemo(() => {
    if (!q) return apps;
    const s = q.toLowerCase();
    return apps.filter(a => a.name.toLowerCase().includes(s) || tpl(a.template_type).name.toLowerCase().includes(s));
  }, [apps, q]);

  const groups = useMemo(() => {
    const m: Record<string, App[]> = {};
    filtered.forEach(a => { const k = groupKey(a.template_type); (m[k] ||= []).push(a); });
    const out: [string, App[]][] = [];
    for (const k of GROUP_ORDER) if (m[k]) { out.push([k, m[k]]); delete m[k]; }
    for (const [k, v] of Object.entries(m)) out.push([k, v]);
    return out;
  }, [filtered]);

  // When searching, all groups are expanded
  const isOpen = (k: string) => q ? true : !collapsed.has(k);

  const active = apps.filter(a => a.is_active).length;
  const devices = apps.reduce((s, a) => s + (a.device_count || 0), 0);

  if (!siteId) return <EmptyState icon={AppWindow} title="No Site Selected" description="Select a site to view installations." />;

  return (
    <div className="space-y-6">
      {/* header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-surface-900 leading-tight">Installations</h1>
          {!isLoading && apps.length > 0 && (
            <p className="text-base text-surface-500 mt-1">{apps.length} total &middot; {active} active &middot; {devices} devices</p>
          )}
        </div>
        <Button onClick={() => nav('/apps/new')} className="h-11 px-6 rounded-xl text-base font-semibold">
          <Plus className="h-5 w-5" /> New Installation
        </Button>
      </div>

      {/* search + controls */}
      {!isLoading && apps.length > 0 && (
        <div className="flex items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-surface-400" />
            <input
              value={q} onChange={e => setQ(e.target.value)}
              className="h-11 w-full pl-11 pr-10 rounded-xl border border-surface-200 bg-white text-base text-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-400 transition-all"
              placeholder="Search installations..."
            />
            {q && <button onClick={() => setQ('')} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-surface-400 hover:text-surface-600"><X className="h-4 w-4" /></button>}
          </div>
          {!q && (
            <div className="ml-auto hidden sm:flex items-center gap-1.5 text-sm">
              <button onClick={() => setCollapsed(new Set())} className="px-3 py-1.5 text-surface-400 hover:text-surface-700 rounded-md hover:bg-surface-100 transition-all">Expand all</button>
              <button onClick={() => setCollapsed(new Set(GROUP_ORDER))} className="px-3 py-1.5 text-surface-400 hover:text-surface-700 rounded-md hover:bg-surface-100 transition-all">Collapse all</button>
            </div>
          )}
        </div>
      )}

      {isLoading && <div className="flex justify-center py-20"><Spinner size="lg" className="text-surface-400" /></div>}

      {!isLoading && apps.length === 0 && (
        <div className="rounded-2xl bg-white border border-surface-200 p-14 text-center">
          <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-primary-500 to-primary-600 flex items-center justify-center mx-auto mb-5 shadow-lg shadow-primary-500/20">
            <Sparkles className="h-8 w-8 text-white" />
          </div>
          <h3 className="text-xl font-bold text-surface-900 mb-2">No Installations Yet</h3>
          <p className="text-base text-surface-500 max-w-sm mx-auto mb-6">Pick a template, configure it, then assign devices.</p>
          <Button onClick={() => nav('/apps/new')} className="h-11 px-6 rounded-xl text-base font-semibold">
            <Plus className="h-5 w-5" /> Create First Installation
          </Button>
        </div>
      )}

      {!isLoading && apps.length > 0 && filtered.length === 0 && (
        <EmptyState icon={Search} title="No results" description="Try a different search." action={
          <button onClick={() => setQ('')} className="h-10 px-5 rounded-lg border border-surface-200 text-sm text-surface-600 hover:bg-surface-50">Clear</button>
        } />
      )}

      {/* ── Category groups with card grids ── */}
      {!isLoading && filtered.length > 0 && (
        <div className="space-y-5">
          {groups.map(([gk, gApps]) => {
            const t = tpl(gk);
            const Icon = t.icon;
            const open = isOpen(gk);
            const ac = gApps.filter(a => a.is_active).length;
            const dc = gApps.reduce((s, a) => s + (a.device_count || 0), 0);

            return (
              <div key={gk}>
                {/* Category header */}
                <button
                  onClick={() => toggle(gk)}
                  className="w-full flex items-center gap-3 mb-3 group"
                >
                  <div className={clsx('h-9 w-9 rounded-lg flex items-center justify-center text-white shrink-0 shadow-sm', t.bg)}>
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <div className="flex-1 text-left min-w-0">
                    <span className="text-lg font-bold text-surface-800 group-hover:text-surface-900 transition-colors">{t.name}</span>
                    <span className="text-sm text-surface-400 ml-2">{t.desc}</span>
                  </div>
                  <div className="hidden sm:flex items-center gap-3 text-sm text-surface-400 shrink-0 mr-1">
                    <span>{gApps.length} app{gApps.length !== 1 ? 's' : ''}</span>
                    <span className="text-surface-200">|</span>
                    <span className="text-emerald-500">{ac} active</span>
                    <span className="text-surface-200">|</span>
                    <span>{dc} device{dc !== 1 ? 's' : ''}</span>
                  </div>
                  <ChevronDown className={clsx('h-5 w-5 text-surface-300 shrink-0 transition-transform duration-200', open && 'rotate-180')} />
                </button>

                {/* Card grid inside group */}
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25 }}
                      className="overflow-hidden"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 pb-2">
                        {gApps.map((app) => (
                          <AppCard
                            key={app.id}
                            app={app}
                            templateBg={tpl(app.template_type).bg}
                            onEdit={() => nav(`/apps/${app.id}`)}
                            onDelete={() => setDelTarget(app)}
                          />
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={!!delTarget} title="Delete Installation?"
        message={`Permanently delete "${delTarget?.name || ''}"? Assigned devices will be unassigned.`}
        confirmLabel="Delete" variant="danger" loading={delMut.isPending}
        onConfirm={() => { if (delTarget) delMut.mutate(delTarget.id); }}
        onCancel={() => setDelTarget(null)}
      />
    </div>
  );
}

/* ── Installation card ── */

function AppCard({ app, templateBg, onEdit, onDelete }: {
  app: App;
  templateBg: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const t = tpl(app.template_type);
  const multi = app.template_type === 'app01-monophone-audio-multi';
  const borderColor = templateBg.replace('bg-', 'border-l-');

  return (
    <div
      onClick={onEdit}
      className={clsx(
        'group relative rounded-lg bg-white border border-surface-200 border-l-[3px] hover:shadow-md hover:border-surface-300 cursor-pointer transition-all duration-150',
        borderColor,
      )}
    >
      <div className="px-3 py-2.5">
        {/* Name + status */}
        <div className="flex items-center gap-2 mb-1">
          <div className={clsx(
            'h-2 w-2 rounded-full shrink-0',
            app.is_active ? 'bg-emerald-500' : 'bg-surface-300'
          )} />
          <h3 className="text-sm font-semibold text-surface-800 group-hover:text-primary-600 transition-colors truncate flex-1">
            {app.name}
          </h3>
        </div>

        {/* Template type label */}
        <div className="flex items-center gap-1.5 mb-2 pl-4">
          <span className="text-xs text-surface-400">{t.name}</span>
          {multi && <span className="text-[10px] font-bold text-violet-600 bg-violet-50 px-1.5 py-px rounded">Multi-Button</span>}
        </div>

        {/* Bottom: devices + date + actions */}
        <div className="flex items-center gap-2 text-xs text-surface-400">
          <span className="flex items-center gap-1">
            <Monitor className="h-3 w-3" />{app.device_count || 0}
          </span>
          <span className="flex items-center gap-1">
            <Clock className="h-3 w-3" />{fmtDate(app.created_at)}
          </span>
          <div className="ml-auto flex items-center gap-px opacity-0 group-hover:opacity-100 transition-opacity">
            <button onClick={e => { e.stopPropagation(); onDelete(); }} className="h-6 w-6 rounded flex items-center justify-center text-surface-300 hover:text-red-500 hover:bg-red-50 transition-all" title="Delete">
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
