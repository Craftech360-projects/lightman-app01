import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Upload, CheckCircle2, AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { useToastStore } from '../../stores/toast';
import {
  useFieldHelpers,
  ConfigPageLayout,
  ConfigSection,
  LABEL_CLS,
  type ConfigPanelProps,
  type SectionDef,
} from './SharedConfigFields';

// ==========================================
// custom12-ip-portfolio — IP Portfolio Dashboard config
//
// This template renders a fixed patents / IP-assets dashboard whose numbers come
// entirely from CSV imports. The CSVs are uploaded HERE, in the app config, via
// POST /ip-portfolio/import (patents / ipAssets multipart fields, replace-all per
// site). The dashboard reads GET /ip-portfolio/snapshot. So this panel shows the
// current data status, lets an admin (re-)upload the CSVs, and exposes a couple
// of display knobs.
// ==========================================

interface SnapshotSummary {
  patents: { total: number; granted: number; pending: number; families: number };
  ipAssets: { total: number };
  meta: { hasData: boolean };
}

interface ImportResult {
  patents?: { parsed: number; imported: number; families: number };
  ipAssets?: { parsed: number; imported: number; duplicatesMerged: number; testRowsDropped: number };
}

const SECTIONS: SectionDef[] = [
  { id: 'data', title: 'Portfolio Data', color: '#7c3aed' },
  { id: 'display', title: 'Display', color: '#0369a1' },
];

const FILE_INPUT_CLS =
  'block w-full text-sm text-surface-700 file:mr-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-primary-700 hover:file:bg-primary-100 cursor-pointer rounded-xl border border-surface-300 bg-white px-3 py-2';

export function Custom12IpPortfolioConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField } = useFieldHelpers(config, onChange);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  const [patentsFile, setPatentsFile] = useState<File | null>(null);
  const [ipAssetsFile, setIpAssetsFile] = useState<File | null>(null);

  const { data: snapshot, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['ip-portfolio-snapshot', siteId],
    queryFn: () =>
      api.get<SnapshotSummary>(
        `/ip-portfolio/snapshot${siteId ? `?site_id=${siteId}` : ''}`,
      ),
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!patentsFile && !ipAssetsFile) throw new Error('Select at least one CSV file');
      const fd = new FormData();
      if (patentsFile) fd.append('patents', patentsFile);
      if (ipAssetsFile) fd.append('ipAssets', ipAssetsFile);
      if (siteId) fd.append('site_id', siteId);
      return api.upload<ImportResult>('/ip-portfolio/import', fd);
    },
    onSuccess: (result) => {
      const parts: string[] = [];
      if (result.patents) parts.push(`${result.patents.imported} patents`);
      if (result.ipAssets) parts.push(`${result.ipAssets.imported} IP assets`);
      addToast('success', `Imported ${parts.join(' and ') || 'data'}. Click Save to push it to the screens.`);
      setPatentsFile(null);
      setIpAssetsFile(null);
      queryClient.invalidateQueries({ queryKey: ['ip-portfolio-snapshot'] });
      // Stamp the config so the editor detects an unsaved change and enables
      // Save. Saving bumps the app revision, which remounts the dashboard on any
      // assigned display and makes it re-fetch the freshly-imported snapshot.
      onChange({ ...config, lastImportedAt: Date.now() });
    },
    onError: (err) => addToast('error', err instanceof Error ? err.message : 'Import failed'),
  });

  const hasData = Boolean(snapshot?.meta?.hasData);
  const importing = importMutation.isPending;
  const canImport = Boolean(patentsFile || ipAssetsFile) && !importing;

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* Portfolio Data */}
      <ConfigSection id="data" title="Portfolio Data" accentColor="#7c3aed"
        description="Upload the Patents & IP-Assets CSVs — every number on the dashboard is derived from them.">
        <div className="space-y-5">

          {/* Current status */}
          <div className="flex items-start gap-3">
            <div className="flex-1">
              {isLoading ? (
                <div className="rounded-xl bg-surface-50 border border-surface-100 p-3 text-sm text-surface-500">
                  Checking imported data…
                </div>
              ) : hasData ? (
                <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-4 flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
                  <div className="text-sm text-emerald-800">
                    <div className="font-semibold">Portfolio data is loaded</div>
                    <div className="mt-1 text-emerald-700">
                      {snapshot?.patents.total.toLocaleString()} patents
                      {' '}({snapshot?.patents.granted.toLocaleString()} granted,{' '}
                      {snapshot?.patents.pending.toLocaleString()} pending,{' '}
                      {snapshot?.patents.families.toLocaleString()} families) ·{' '}
                      {snapshot?.ipAssets.total.toLocaleString()} IP assets.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-amber-50 border border-amber-100 p-4 flex items-start gap-3">
                  <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                  <div className="text-sm text-amber-800">
                    <div className="font-semibold">No portfolio data imported yet</div>
                    <div className="mt-1 text-amber-700">
                      The dashboard stays empty on the kiosk until you upload the CSVs below.
                    </div>
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              title="Refresh data status"
              className="mt-0.5 h-9 w-9 shrink-0 rounded-lg border border-surface-200 flex items-center justify-center text-surface-400 hover:text-surface-700 hover:border-surface-300 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Upload CSVs */}
          <div className="rounded-2xl border border-surface-200 bg-surface-50/60 p-4 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-surface-800">
              <FileUp className="h-4 w-4 text-primary-500" />
              Upload CSVs
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={LABEL_CLS}>Patents CSV</label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => setPatentsFile(e.target.files?.[0] ?? null)}
                  className={FILE_INPUT_CLS}
                />
                {patentsFile && (
                  <p className="mt-1 text-xs text-surface-500 truncate">{patentsFile.name}</p>
                )}
              </div>
              <div>
                <label className={LABEL_CLS}>IP Assets CSV</label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => setIpAssetsFile(e.target.files?.[0] ?? null)}
                  className={FILE_INPUT_CLS}
                />
                {ipAssetsFile && (
                  <p className="mt-1 text-xs text-surface-500 truncate">{ipAssetsFile.name}</p>
                )}
              </div>
            </div>

            <p className="text-xs text-surface-500 leading-relaxed">
              Either file is optional — upload one to refresh just that dataset. Each import
              <strong> replaces</strong> the existing data{siteId ? ' for the active site' : ''}. After
              importing, click <strong>Save</strong> to push the new data to assigned screens.
            </p>

            <button
              type="button"
              onClick={() => importMutation.mutate()}
              disabled={!canImport}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-600 text-white text-sm font-semibold hover:bg-primary-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {importing ? (
                <><Loader2 className="h-4 w-4 animate-spin" /> Importing…</>
              ) : (
                <><Upload className="h-4 w-4" /> Import CSV data</>
              )}
            </button>
          </div>
        </div>
      </ConfigSection>

      {/* Display */}
      <ConfigSection id="display" title="Display" accentColor="#0369a1"
        description="Fine-tune how much of the portfolio the dashboard shows, and how often it re-animates.">
        {numberField('maxTechnologyBars', 'Technology-area bars to show', { min: 1, max: 18 })}
        <p className="mt-1.5 text-xs text-surface-500">Top areas by patent count (your data has 60 in total). Capped at 18 so the dashboard fits a 16:9 screen without clipping.</p>

        <div className="mt-5">
          {numberField('animationGapSeconds', 'Pause between animation passes (seconds)', { min: 0, max: 60 })}
          <p className="mt-1.5 text-xs text-surface-500">
            The charts take about 5s to draw, then hold the finished board for this long before
            redrawing. <strong>0 means no pause</strong> — one pass runs straight into the next
            (the original behaviour). The trend arrow and the dot riding the growth line keep
            moving during the pause, so the screen never looks frozen.
          </p>
        </div>
      </ConfigSection>

    </ConfigPageLayout>
  );
}
