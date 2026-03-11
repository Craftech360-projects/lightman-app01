import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useSiteStore } from '../stores/site';
import { api } from '../lib/api';
import { Spinner } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import type { App } from '../lib/types';
import {
  Search,
  AppWindow,
  Plus,
  X,
  Monitor,
  CheckCircle,
  XCircle,
} from 'lucide-react';

const TEMPLATE_LABELS: Record<string, string> = {
  // Catalog apps
  'app01-monophone-audio': 'APP 01 — Monophone Audio',
  'app01-monophone-audio-multi': 'APP 01 — Monophone Audio (Multi)',
  'app02-monophone-video': 'APP 02 — Monophone Video',
  'app03-touch-carousel': 'APP 03 — Touch Carousel',
  'app04-media-loop': 'APP 04 — Media Loop',
  'app05-interactive-map': 'APP 05 — Interactive Map',
  'app06-media-browser': 'APP 06 — Media Browser',
  // Shared / utility
  'proximity': 'Proximity Trigger',
  'touch-scroll': 'Touch Scroll',
  'multi-screen': 'Multi-Screen',
  'diagnostics': 'Diagnostics',
  // Legacy (for old records)
  'video-loop': 'Video Loop (legacy)',
  'slideshow': 'Slideshow (legacy)',
  'media-explorer': 'Media Explorer (legacy)',
  'button-audio': 'Button Audio (legacy)',
  'monophone-audio': 'Monophone Audio (legacy)',
  'video-sync': 'Video Sync (legacy)',
  'nav-map': 'Navigation Map (legacy)',
};

function formatDate(ts: string): string {
  return new Date(ts).toLocaleDateString();
}

export function AppListPage() {
  const navigate = useNavigate();
  const activeSiteId = useSiteStore((s) => s.activeSiteId);

  const [search, setSearch] = useState('');
  const [templateFilter, setTemplateFilter] = useState('');

  const { data: apps = [], isLoading } = useQuery({
    queryKey: ['apps', activeSiteId],
    queryFn: () => api.get<App[]>(`/apps?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const templateTypes = useMemo(() => {
    const types = new Set(apps.map((a) => a.template_type));
    return Array.from(types).sort();
  }, [apps]);

  const filtered = useMemo(() => {
    return apps.filter((a) => {
      if (search && !a.name.toLowerCase().includes(search.toLowerCase())) return false;
      if (templateFilter && a.template_type !== templateFilter) return false;
      return true;
    });
  }, [apps, search, templateFilter]);

  const hasActiveFilters = search || templateFilter;

  const clearFilters = () => {
    setSearch('');
    setTemplateFilter('');
  };

  if (!activeSiteId) {
    return (
      <div>
        <h1 className="text-xl font-semibold text-surface-900 mb-4">Apps</h1>
        <EmptyState
          icon={AppWindow}
          title="No Site Selected"
          description="Please select a site from the header to view apps."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-surface-900">Apps</h1>
        <Button
          size="sm"
          onClick={() => navigate('/apps/new')}
          className="h-8 px-3 text-[13px]"
        >
          <Plus className="h-3.5 w-3.5" />
          New App
        </Button>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-surface-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-full pl-8 pr-3 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 placeholder:text-surface-400 focus:outline-none focus:ring-1 focus:ring-primary-500"
            placeholder="Search apps..."
          />
        </div>

        <select
          value={templateFilter}
          onChange={(e) => setTemplateFilter(e.target.value)}
          className="h-8 w-[160px] px-2 rounded-md border border-surface-300 bg-white text-[13px] text-surface-600 focus:outline-none focus:ring-1 focus:ring-primary-500"
        >
          <option value="">Template</option>
          {templateTypes.map((t) => (
            <option key={t} value={t}>{TEMPLATE_LABELS[t] || t}</option>
          ))}
        </select>

        {hasActiveFilters && (
          <button
            onClick={clearFilters}
            className="h-8 px-2 inline-flex items-center gap-1 rounded-md text-[13px] text-surface-500 hover:text-surface-700 hover:bg-surface-100"
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="flex items-center justify-center py-16">
          <Spinner size="lg" className="text-surface-400" />
        </div>
      )}

      {/* Empty state */}
      {!isLoading && filtered.length === 0 && (
        <EmptyState
          icon={AppWindow}
          title={hasActiveFilters ? 'No Matching Apps' : 'No Apps'}
          description={
            hasActiveFilters
              ? 'Try adjusting your search or filters.'
              : 'Apps define what a device shows. Pick a template (video loop, slideshow, etc.), configure it, then assign to devices.'
          }
          action={
            hasActiveFilters ? (
              <button
                onClick={clearFilters}
                className="h-8 px-3 rounded-md border border-surface-300 text-[13px] text-surface-600 hover:bg-surface-50"
              >
                Clear filters
              </button>
            ) : (
              <Button size="sm" onClick={() => navigate('/apps/new')}>
                <Plus className="h-3.5 w-3.5" />
                Create First App
              </Button>
            )
          }
        />
      )}

      {/* Data table */}
      {!isLoading && filtered.length > 0 && (
        <div className="border border-surface-200 rounded-lg overflow-hidden bg-white">
          <table className="w-full">
            <thead className="bg-surface-50 border-b border-surface-200">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Name
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Template
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider w-[100px]">
                  Devices
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider w-[80px]">
                  Status
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider hidden sm:table-cell w-[100px]">
                  Created
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100">
              {filtered.map((app) => (
                <tr
                  key={app.id}
                  onClick={() => navigate(`/apps/${app.id}`)}
                  className="hover:bg-surface-50 transition-colors cursor-pointer"
                >
                  <td className="px-3 py-2">
                    <div className="text-[13px] font-medium text-surface-900">{app.name}</div>
                  </td>
                  <td className="px-3 py-2 text-[13px] text-surface-600">
                    {TEMPLATE_LABELS[app.template_type] || app.template_type}
                  </td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1 text-[13px] text-surface-600">
                      <Monitor className="h-3 w-3 text-surface-400" />
                      {app.device_count || 0}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {app.is_active ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                        <CheckCircle className="h-3 w-3" />
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-surface-500 bg-surface-100 px-1.5 py-0.5 rounded">
                        <XCircle className="h-3 w-3" />
                        Inactive
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-[13px] text-surface-400 hidden sm:table-cell">
                    {formatDate(app.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer count */}
      {!isLoading && filtered.length > 0 && (
        <div className="text-[13px] text-surface-400">
          Showing {filtered.length} of {apps.length} app(s)
        </div>
      )}
    </div>
  );
}
