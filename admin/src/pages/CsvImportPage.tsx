import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Upload, CheckCircle2, Database } from 'lucide-react';
import { api } from '../lib/api';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';

interface ImportResult {
  patents?: { parsed: number; imported: number; families: number; cleanedCells: number };
  ipAssets?: {
    parsed: number;
    imported: number;
    duplicatesMerged: number;
    testRowsDropped: number;
    cleanedCells: number;
  };
}

interface SnapshotSummary {
  patents: { total: number; granted: number; pending: number; families: number };
  ipAssets: { total: number };
  meta: { hasData: boolean };
}

const inputClass =
  'block w-full text-sm text-surface-700 file:mr-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-primary-700 hover:file:bg-primary-100 cursor-pointer rounded-xl border border-surface-300 card-bg px-3 py-2';

export function CsvImportPage() {
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  const [patentsFile, setPatentsFile] = useState<File | null>(null);
  const [ipAssetsFile, setIpAssetsFile] = useState<File | null>(null);

  const snapshot = useQuery({
    queryKey: ['ip-portfolio-snapshot', activeSiteId],
    queryFn: () =>
      api.get<SnapshotSummary>(
        `/ip-portfolio/snapshot${activeSiteId ? `?site_id=${activeSiteId}` : ''}`,
      ),
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!patentsFile && !ipAssetsFile) throw new Error('Select at least one CSV file');
      const fd = new FormData();
      if (patentsFile) fd.append('patents', patentsFile);
      if (ipAssetsFile) fd.append('ipAssets', ipAssetsFile);
      if (activeSiteId) fd.append('site_id', activeSiteId);
      return api.upload<ImportResult>('/ip-portfolio/import', fd);
    },
    onSuccess: (result) => {
      const parts: string[] = [];
      if (result.patents) parts.push(`${result.patents.imported} patents`);
      if (result.ipAssets) parts.push(`${result.ipAssets.imported} IP assets`);
      addToast('success', `Imported ${parts.join(' and ')}`);
      setPatentsFile(null);
      setIpAssetsFile(null);
      queryClient.invalidateQueries({ queryKey: ['ip-portfolio-snapshot'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-surface-900">IP / Patent Import</h1>
          <p className="text-sm text-surface-500 mt-1">
            Upload the Patents and IP Assets CSVs to refresh the portfolio dashboard. Each import
            replaces the existing data{activeSiteId ? ' for the active site' : ''}.
          </p>
        </div>
        <Button
          loading={importMutation.isPending}
          disabled={!patentsFile && !ipAssetsFile}
          onClick={() => importMutation.mutate()}
        >
          <Upload className="h-4 w-4" /> Import
        </Button>
      </div>

      {/* Live snapshot summary */}
      <div className="bryzos-card rounded-3xl p-5">
        <div className="flex items-center gap-2 mb-4 text-surface-600">
          <Database className="h-4 w-4" />
          <span className="text-sm font-semibold">Current dashboard data</span>
        </div>
        {snapshot.data?.meta.hasData ? (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <Stat label="Patents (total)" value={snapshot.data.patents.total} />
            <Stat label="Granted" value={snapshot.data.patents.granted} />
            <Stat label="Pending" value={snapshot.data.patents.pending} />
            <Stat label="Patent families" value={snapshot.data.patents.families} />
            <Stat label="IP assets" value={snapshot.data.ipAssets.total} />
          </div>
        ) : (
          <p className="text-sm text-surface-500">No data imported yet.</p>
        )}
      </div>

      {/* Upload inputs */}
      <div className="bryzos-card rounded-3xl p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
        <div>
          <label className="block text-sm font-semibold text-surface-700 mb-2">Patents CSV</label>
          <input
            type="file"
            accept=".csv,text/csv"
            className={inputClass}
            onChange={(e) => setPatentsFile(e.target.files?.[0] ?? null)}
          />
          <p className="text-xs text-surface-400 mt-1.5">
            Columns: Patent Reference Number, Title, Status, Technology Area, Country, Filing/Grant date…
          </p>
        </div>
        <div>
          <label className="block text-sm font-semibold text-surface-700 mb-2">IP Assets CSV</label>
          <input
            type="file"
            accept=".csv,text/csv"
            className={inputClass}
            onChange={(e) => setIpAssetsFile(e.target.files?.[0] ?? null)}
          />
          <p className="text-xs text-surface-400 mt-1.5">
            Columns: Asset ID, IP Asset Name, purpose, market segment, GBL.
          </p>
        </div>
      </div>

      {/* Import result */}
      {importMutation.data ? (
        <div className="bryzos-card rounded-3xl p-5">
          <div className="flex items-center gap-2 mb-4 text-emerald-600">
            <CheckCircle2 className="h-5 w-5" />
            <span className="text-sm font-semibold text-surface-800">Last import</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {importMutation.data.patents ? (
              <ResultCard title="Patents">
                <ResultRow label="Rows parsed" value={importMutation.data.patents.parsed} />
                <ResultRow label="Imported" value={importMutation.data.patents.imported} />
                <ResultRow label="Patent families" value={importMutation.data.patents.families} />
                <ResultRow label="Cells cleaned" value={importMutation.data.patents.cleanedCells} />
              </ResultCard>
            ) : null}
            {importMutation.data.ipAssets ? (
              <ResultCard title="IP Assets">
                <ResultRow label="Rows parsed" value={importMutation.data.ipAssets.parsed} />
                <ResultRow label="Imported" value={importMutation.data.ipAssets.imported} />
                <ResultRow label="Duplicates merged" value={importMutation.data.ipAssets.duplicatesMerged} />
                <ResultRow label="Test rows dropped" value={importMutation.data.ipAssets.testRowsDropped} />
                <ResultRow label="Cells cleaned" value={importMutation.data.ipAssets.cleanedCells} />
              </ResultCard>
            ) : null}
          </div>
        </div>
      ) : (
        <EmptyState
          icon={FileUp}
          title="No import run yet"
          description="Choose one or both CSV files and click Import. You'll see a per-dataset summary here, and the dashboard updates automatically."
        />
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl card-bg-solid px-4 py-3">
      <div className="text-2xl font-bold text-surface-900">{value.toLocaleString()}</div>
      <div className="text-xs text-surface-500 mt-0.5">{label}</div>
    </div>
  );
}

function ResultCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-surface-200 p-4">
      <div className="text-sm font-semibold text-surface-800 mb-2">{title}</div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function ResultRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-surface-500">{label}</span>
      <span className="font-semibold text-surface-800">{value.toLocaleString()}</span>
    </div>
  );
}
