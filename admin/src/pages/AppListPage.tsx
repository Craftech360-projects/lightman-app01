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
import { AnimatePresence, motion } from 'framer-motion';
import {
  Search, AppWindow, Plus, X, Image, PlayCircle,
  Radio, Layers, Sparkles,
  ChevronDown, Trash2, Monitor, ArrowRight, Clock, Navigation, Quote, Film, Globe, Gamepad2, BarChart3, Frame, Phone,
} from 'lucide-react';
import clsx from 'clsx';

/* ── template metadata ──
 * Icon only, no per-template hue. The design system is monochrome chrome with
 * colour reserved for status/data (lightman.css header), and the hardcoded hex
 * palette this used to carry broke outright in dark mode: the tints were laid
 * down at 7-8% alpha, so a dark brand colour (art-explorer was #111114) came
 * out as an invisible smudge on a black page. Differentiation is the glyph. */

const TPL: Record<string, { name: string; icon: typeof AppWindow }> = {
  'app03-touch-carousel':        { name: 'Touch Carousel',      icon: Image      },
  'app04-media-loop':            { name: 'Media Loop',          icon: PlayCircle },
  'app08-quote-scroll':          { name: 'Quote Scroll',        icon: Quote      },
  'touch-scroll':                { name: 'Touch Scroll',        icon: Layers     },
  'custom06-reception-program':  { name: 'Reception Program',   icon: Sparkles   },
  'custom07-osc':                { name: 'OSC Trigger',         icon: Radio      },
  'custom09-multi-trigger':      { name: 'Multi-Video Trigger', icon: Film       },
  'app01-monophone-audio':       { name: 'Monophone Audio',     icon: Phone      },
  'custom01-wipro-timeline':     { name: 'Wipro Timeline',      icon: Clock      },
  'custom08-museum-kiosk':       { name: 'Museum Kiosk',        icon: Navigation },
  'custom10-wipro-global-map':   { name: 'Wipro Global Map',    icon: Globe      },
  'custom11-computers':          { name: 'Computers Banner',    icon: Monitor    },
  'custom12-ip-portfolio':       { name: 'IP Portfolio',        icon: BarChart3  },
  'custom13-art-explorer':       { name: 'Art Explorer',        icon: Frame      },
  'unity-webgl':                 { name: 'WebGL App',           icon: Gamepad2   },
};

function tpl(type: string) {
  return TPL[type] || { name: type, icon: AppWindow };
}

function groupKey(t: string) {
  return t;
}

// Standard apps first, then the site-specific custom builds, then WebGL.
// Order here drives the section order on the Apps list page.
const GROUP_ORDER = [
  // Standard
  'app03-touch-carousel', 'app04-media-loop', 'app08-quote-scroll', 'touch-scroll',
  'custom07-osc', 'custom09-multi-trigger', 'app01-monophone-audio',
  // Custom
  'custom01-wipro-timeline', 'custom06-reception-program', 'custom08-museum-kiosk',
  'custom10-wipro-global-map', 'custom11-computers', 'custom12-ip-portfolio',
  'custom13-art-explorer',
  // WebGL
  'unity-webgl',
];

function fmtDate(ts: string) {
  const d = new Date(ts), now = new Date(), days = Math.floor((now.getTime() - d.getTime()) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

/* ── page ── */

export function AppListPage() {
  const nav = useNavigate();
  const siteId = useSiteStore((s) => s.activeSiteId);
  const toast = useToastStore((s) => s.addToast);
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [delTarget, setDelTarget] = useState<App | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggle = (k: string) =>
    setCollapsed((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });

  const delMut = useMutation({
    mutationFn: (id: string) => api.delete(`/apps/${id}`),
    onSuccess: () => {
      toast('success', 'Deleted');
      qc.invalidateQueries({ queryKey: ['apps', siteId] });
      setDelTarget(null);
    },
    onError: (e) => toast('error', e instanceof Error ? e.message : 'Failed'),
  });

  const { data: apps = [], isLoading } = useQuery({
    queryKey: ['apps', siteId],
    queryFn: () => api.get<App[]>(`/apps?site_id=${siteId}`),
    enabled: !!siteId,
  });

  const filtered = useMemo(() => {
    let list = apps;
    if (q) {
      const s = q.toLowerCase();
      list = list.filter(
        (a) => a.name.toLowerCase().includes(s) || tpl(a.template_type).name.toLowerCase().includes(s)
      );
    }
    if (statusFilter === 'active') list = list.filter((a) => a.is_active);
    if (statusFilter === 'inactive') list = list.filter((a) => !a.is_active);
    return list;
  }, [apps, q, statusFilter]);

  const groups = useMemo(() => {
    const m: Record<string, App[]> = {};
    filtered.forEach((a) => { const k = groupKey(a.template_type); (m[k] ||= []).push(a); });
    const out: [string, App[]][] = [];
    for (const k of GROUP_ORDER) if (m[k]) { out.push([k, m[k]]); delete m[k]; }
    for (const [k, v] of Object.entries(m)) out.push([k, v]);
    return out;
  }, [filtered]);

  const templateCount = useMemo(
    () => new Set(apps.map((a) => a.template_type)).size,
    [apps]
  );

  const isOpen = (k: string) => (q ? true : !collapsed.has(k));

  if (!siteId) return <EmptyState icon={AppWindow} title="No Site Selected" description="Select a site to view apps." />;

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto">

      {/* ── Page header ── */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1>Apps</h1>
          {/* Counts the whole site, not `groups` — that one is post-filter and
              would tick down as you type into the search box. */}
          <p className="text-[12px] text-surface-400 mt-0.5">
            {apps.length} app{apps.length !== 1 ? 's' : ''} · {templateCount} template
            {templateCount !== 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => nav('/recycle-bin')}
            className="btn"
            title="Recycle Bin"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <Button onClick={() => nav('/apps/new')}>
            <Plus className="h-4 w-4" />
            Add App
          </Button>
        </div>
      </div>

      {/* ── Search + filter ── */}
      {!isLoading && apps.length > 0 && (
        <div className="flex items-center gap-3 bg-white rounded border border-surface-200 px-3 py-2">
          <Search className="h-4 w-4 text-surface-400 shrink-0" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="flex-1 bg-transparent text-sm text-surface-800 placeholder:text-surface-400 focus:outline-none"
            placeholder="Search apps..."
          />
          {q && (
            <button onClick={() => setQ('')} className="text-surface-400 hover:text-surface-600 transition-colors">
              <X className="h-4 w-4" />
            </button>
          )}
          <div className="w-px h-5 bg-surface-200 mx-1" />
          <div className="relative">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="appearance-none bg-transparent text-sm text-surface-600 font-medium pr-6 pl-2 py-1 rounded hover:bg-surface-50 cursor-pointer focus:outline-none"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <ChevronDown className="absolute right-1 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-surface-400 pointer-events-none" />
          </div>
        </div>
      )}

      {/* ── Loading ── */}
      {isLoading && (
        <div className="flex justify-center py-20">
          <Spinner size="lg" className="text-surface-400" />
        </div>
      )}

      {/* ── Empty: no apps ── */}
      {!isLoading && apps.length === 0 && (
        <div className="rounded bg-white border border-surface-200 p-14 text-center">
          <div className="h-12 w-12 rounded bg-surface-100 flex items-center justify-center mx-auto mb-4 text-surface-400">
            <Sparkles className="h-5 w-5" />
          </div>
          <h3 className="text-[15px] font-semibold text-surface-900 mb-1.5">No Apps Yet</h3>
          <p className="text-[13px] text-surface-400 max-w-sm mx-auto mb-5">
            Pick a template, configure it, then assign devices.
          </p>
          <Button onClick={() => nav('/apps/new')}>
            <Plus className="h-4 w-4" /> Create First App
          </Button>
        </div>
      )}

      {/* ── Empty: no results ── */}
      {!isLoading && apps.length > 0 && filtered.length === 0 && (
        <EmptyState
          icon={Search}
          title="No results"
          description="Try a different search or filter."
          action={
            <button
              onClick={() => { setQ(''); setStatusFilter('all'); }}
              className="btn sm"
            >
              Clear filters
            </button>
          }
        />
      )}

      {/* ── Grouped card grid ── */}
      {!isLoading && filtered.length > 0 && (
        <div className="space-y-6">
          {groups.map(([gk, gApps]) => {
            const t = tpl(gk);
            const Icon = t.icon;
            const open = isOpen(gk);

            return (
              <div key={gk}>
                {/* Group header — a labelled rule, not a coloured chip. */}
                <button
                  onClick={() => toggle(gk)}
                  className="flex items-center gap-2 mb-3 group w-full text-left"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-surface-400 group-hover:text-surface-800 transition-colors" />
                  <span className="text-[13px] font-semibold text-surface-800 tracking-tight">
                    {t.name}
                  </span>
                  <span className="text-[11px] font-medium text-surface-400 tabular-nums">
                    {gApps.length}
                  </span>
                  {/* Rule eats the leftover width so every section reads as one band. */}
                  <span className="flex-1 h-px bg-surface-200 ml-1" />
                  <motion.span
                    animate={{ rotate: open ? 0 : -90 }}
                    transition={{ duration: 0.2 }}
                    className="shrink-0"
                  >
                    <ChevronDown className="h-3.5 w-3.5 text-surface-300 group-hover:text-surface-500 transition-colors" />
                  </motion.span>
                </button>

                {/* Card grid */}
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3 pb-1">
                        {gApps.map((app) => (
                          <AppCard
                            key={app.id}
                            app={app}
                            onConfigure={() => nav(`/apps/${app.id}`)}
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
        open={!!delTarget}
        title="Delete App?"
        message={`Permanently delete "${delTarget?.name || ''}"? Assigned devices will be unassigned.`}
        confirmLabel="Delete"
        variant="danger"
        loading={delMut.isPending}
        onConfirm={() => { if (delTarget) delMut.mutate(delTarget.id); }}
        onCancel={() => setDelTarget(null)}
      />
    </div>
  );
}

/* ── App card ── */

function AppCard({
  app,
  onConfigure,
  onDelete,
}: {
  app: App;
  onConfigure: () => void;
  onDelete: () => void;
}) {
  const t = tpl(app.template_type);
  const Icon = t.icon;

  return (
    <div
      onClick={onConfigure}
      className="bg-white rounded overflow-hidden border border-surface-200 hover:border-surface-300 transition-colors duration-150 cursor-pointer flex flex-col group"
    >
      {/* Header: icon + name + status */}
      <div className="px-3.5 pt-3.5 pb-2.5 flex items-start gap-2.5">
        <div className="h-8 w-8 rounded bg-surface-100 flex items-center justify-center shrink-0 text-surface-500 group-hover:text-surface-800 transition-colors">
          <Icon className="h-4 w-4" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-surface-900 truncate text-[14px] leading-snug">
            {app.name}
          </h3>
          <p className="text-[12px] text-surface-400 mt-px leading-tight truncate">{t.name}</p>
        </div>
        {/* .badge is token-driven, so Active/Inactive stay legible in both themes. */}
        <span className={clsx('badge shrink-0', app.is_active ? 'ok' : 'muted')}>
          {app.is_active ? 'Active' : 'Inactive'}
        </span>
      </div>

      {/* Compact info row */}
      <div className="px-3.5 pb-3.5 flex items-center gap-1.5 text-[12px] text-surface-400">
        <Monitor className="h-3 w-3 shrink-0 text-surface-300" />
        <span className="font-medium text-surface-600 tabular-nums">{app.device_count || 0}</span>
        <span>device{(app.device_count || 0) !== 1 ? 's' : ''}</span>
        <span className="mx-0.5 text-surface-200">·</span>
        <span>{fmtDate(app.updated_at)}</span>
      </div>

      {/* Spacer pushes action bar to bottom */}
      <div className="flex-1" />

      {/* Action bar */}
      <div className="flex border-t border-surface-200 mt-auto">
        <button
          onClick={(e) => { e.stopPropagation(); onConfigure(); }}
          className="flex-1 py-2 flex items-center justify-center gap-1.5 text-[12px] font-medium text-surface-500 hover:text-surface-900 hover:bg-surface-50 transition-colors"
        >
          Configure
          <ArrowRight className="h-3 w-3 opacity-60" />
        </button>
        <div className="w-px bg-surface-200" />
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(); }}
          className="w-10 flex items-center justify-center text-surface-300 hover:text-red-500 hover:bg-red-50 transition-colors"
          title="Delete"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
