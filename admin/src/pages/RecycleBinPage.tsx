import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import type { App } from '../lib/types';
import {
  Trash2, RotateCcw, Search, X, AppWindow, Image,
  PlayCircle, Layers, Quote,
} from 'lucide-react';
import clsx from 'clsx';

/* ── template metadata ── */

// Icon only — see the note on AppListPage's TPL for why the hex palette went.
const TPL: Record<string, { name: string; icon: typeof AppWindow }> = {
  'app03-touch-carousel':        { name: 'Touch Carousel',     icon: Image      },
  'app04-media-loop':            { name: 'Media Loop',         icon: PlayCircle },
  'app08-quote-scroll':          { name: 'Quote Scroll',       icon: Quote      },
  'touch-scroll':                { name: 'Touch Scroll',       icon: Layers     },
};

function tpl(type: string) {
  return TPL[type] || { name: type, icon: AppWindow };
}

function daysLeft(deletedAt: string): number {
  const deleted = new Date(deletedAt).getTime();
  const now = Date.now();
  const elapsed = Math.floor((now - deleted) / 86400000);
  return Math.max(0, 30 - elapsed);
}

function fmtDeletedDate(ts: string) {
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/* ── page ── */

export function RecycleBinPage() {
  const siteId = useSiteStore((s) => s.activeSiteId);
  const toast = useToastStore((s) => s.addToast);
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [permDelTarget, setPermDelTarget] = useState<App | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<App | null>(null);

  const { data: trashedApps = [], isLoading } = useQuery({
    queryKey: ['apps', siteId, 'trash'],
    queryFn: () => api.get<App[]>(`/apps?site_id=${siteId}&include_deleted=true`),
    enabled: !!siteId,
  });

  const restoreMut = useMutation({
    mutationFn: (id: string) => api.post(`/apps/${id}/restore`),
    onSuccess: () => {
      toast('success', 'App restored');
      qc.invalidateQueries({ queryKey: ['apps', siteId] });
      setRestoreTarget(null);
    },
    onError: (e) => toast('error', e instanceof Error ? e.message : 'Restore failed'),
  });

  const permDeleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/apps/${id}/permanent`),
    onSuccess: () => {
      toast('success', 'Permanently deleted');
      qc.invalidateQueries({ queryKey: ['apps', siteId] });
      setPermDelTarget(null);
    },
    onError: (e) => toast('error', e instanceof Error ? e.message : 'Delete failed'),
  });

  const filtered = useMemo(() => {
    if (!q) return trashedApps;
    const s = q.toLowerCase();
    return trashedApps.filter(a => a.name.toLowerCase().includes(s) || tpl(a.template_type).name.toLowerCase().includes(s));
  }, [trashedApps, q]);

  if (!siteId) return <EmptyState icon={Trash2} title="No Site Selected" description="Select a site to view recycle bin." />;

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto">
      {/* header */}
      <div>
        <h1>Recycle Bin</h1>
        <p className="text-surface-400 mt-0.5 text-[12px]">
          Deleted apps are kept for 30 days before being permanently removed
        </p>
      </div>

      {/* search */}
      {!isLoading && trashedApps.length > 0 && (
        <div className="flex items-center gap-3 bg-white rounded border border-surface-200 px-3 py-2">
          <Search className="h-4 w-4 text-surface-400 shrink-0" />
          <input
            value={q} onChange={e => setQ(e.target.value)}
            className="flex-1 bg-transparent text-sm text-surface-800 placeholder:text-surface-400 focus:outline-none"
            placeholder="Search deleted apps..."
          />
          {q && <button onClick={() => setQ('')} className="text-surface-400 hover:text-surface-600"><X className="h-4 w-4" /></button>}
        </div>
      )}

      {isLoading && <div className="flex justify-center py-20"><Spinner size="lg" className="text-surface-400" /></div>}

      {!isLoading && trashedApps.length === 0 && (
        <div className="rounded bg-white border border-surface-200 p-14 text-center">
          <div className="h-12 w-12 rounded bg-surface-100 flex items-center justify-center mx-auto mb-4">
            <Trash2 className="h-5 w-5 text-surface-400" />
          </div>
          <h3 className="font-semibold text-surface-900 mb-1.5 text-[15px]">Recycle Bin is Empty</h3>
          <p className="text-surface-400 text-[13px]">Deleted apps will appear here for 30 days.</p>
        </div>
      )}

      {!isLoading && trashedApps.length > 0 && filtered.length === 0 && (
        <EmptyState icon={Search} title="No results" description="Try a different search." action={
          <button onClick={() => setQ('')} className="btn sm">Clear</button>
        } />
      )}

      {/* Card grid */}
      {!isLoading && filtered.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
          {filtered.map((app) => {
            const t = tpl(app.template_type);
            const Icon = t.icon;
            const remaining = daysLeft((app as any).deleted_at || app.updated_at);

            return (
              <div key={app.id} className="bg-white rounded border border-surface-200 p-4 hover:border-surface-300 transition-colors">
                {/* Top: Icon + name */}
                <div className="flex items-start gap-2.5 mb-3">
                  <div className="h-8 w-8 rounded bg-surface-100 flex items-center justify-center shrink-0 text-surface-500">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-surface-900 truncate text-[14px] leading-snug">{app.name}</h3>
                    <p className="text-surface-400 text-[12px] mt-px">{t.name}</p>
                  </div>
                </div>

                {/* Info */}
                <div className="space-y-1.5 mb-4 text-[12px]">
                  <div className="flex items-center justify-between">
                    <span className="text-surface-400">Deleted</span>
                    <span className="font-medium text-surface-600">{fmtDeletedDate((app as any).deleted_at || app.updated_at)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-surface-400">Auto-delete in</span>
                    {/* Colour here is functional — it's a countdown to data loss. */}
                    <span className={clsx(
                      'font-semibold',
                      remaining <= 7 ? 'text-red-500' : remaining <= 14 ? 'text-amber-500' : 'text-surface-600',
                    )}>
                      {remaining} day{remaining !== 1 ? 's' : ''}
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2">
                  <button onClick={() => setRestoreTarget(app)} className="btn sm flex-1 justify-center">
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore
                  </button>
                  <button onClick={() => setPermDelTarget(app)} className="btn sm danger flex-1 justify-center">
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Forever
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Restore confirmation */}
      <ConfirmDialog
        open={!!restoreTarget}
        title="Restore App?"
        message={`Restore "${restoreTarget?.name || ''}" back to your active apps?`}
        confirmLabel="Restore"
        variant="primary"
        loading={restoreMut.isPending}
        onConfirm={() => { if (restoreTarget) restoreMut.mutate(restoreTarget.id); }}
        onCancel={() => setRestoreTarget(null)}
      />

      {/* Permanent delete confirmation */}
      <ConfirmDialog
        open={!!permDelTarget}
        title="Delete Permanently?"
        message={`This will permanently delete "${permDelTarget?.name || ''}". This action cannot be undone.`}
        confirmLabel="Delete Forever"
        variant="danger"
        loading={permDeleteMut.isPending}
        onConfirm={() => { if (permDelTarget) permDeleteMut.mutate(permDelTarget.id); }}
        onCancel={() => setPermDelTarget(null)}
      />
    </div>
  );
}
