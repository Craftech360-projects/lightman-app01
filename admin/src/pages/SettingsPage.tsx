import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Settings, Globe, Link2, Server, Shield, Copy, Check } from 'lucide-react';
import { api } from '../lib/api';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { formatDateTime } from '../lib/utils';
import type { Site } from '../lib/types';

const TIMEZONES = [
  'UTC', 'Asia/Kolkata', 'America/New_York', 'America/Chicago',
  'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris',
  'Europe/Berlin', 'Asia/Tokyo', 'Asia/Shanghai', 'Asia/Dubai',
  'Australia/Sydney', 'Pacific/Auckland',
];

const INPUT_CLASS =
  'h-8 w-full px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 focus:outline-none focus:ring-1 focus:ring-primary-500';

// -- Section wrapper --------------------------------------------------------

interface SectionProps {
  icon: React.ElementType;
  title: string;
  action?: React.ReactNode;
  danger?: boolean;
  children: React.ReactNode;
}

function Section({ icon: Icon, title, action, danger, children }: SectionProps) {
  return (
    <div
      className={
        danger
          ? 'border border-red-200 rounded-lg bg-red-50/50'
          : 'border border-surface-200 rounded-lg bg-white'
      }
    >
      <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
        <h2 className="text-sm font-medium text-surface-900 flex items-center gap-1.5">
          <Icon className="h-4 w-4 text-surface-400" />
          {title}
        </h2>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

// -- Site Info Form ---------------------------------------------------------

function SiteInfoForm({ site }: { site: Site }) {
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  const [name, setName] = useState(site.name);
  const [timezone, setTimezone] = useState(site.timezone);
  const [address, setAddress] = useState(site.address || '');

  useEffect(() => {
    setName(site.name);
    setTimezone(site.timezone);
    setAddress(site.address || '');
  }, [site.name, site.timezone, site.address]);

  const mutation = useMutation({
    mutationFn: () =>
      api.put<Site>(`/sites/${site.id}`, {
        name: name.trim(),
        timezone,
        address: address.trim() || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sites'] });
      queryClient.invalidateQueries({ queryKey: ['site', site.id] });
      addToast('success', 'Site information updated');
    },
    onError: (err: Error) => {
      addToast('error', err.message);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { addToast('error', 'Site name is required'); return; }
    mutation.mutate();
  };

  return (
    <Section icon={Globe} title="Site Information">
      <form onSubmit={handleSubmit} className="space-y-3 max-w-lg">
        <div>
          <label className="block text-xs font-medium text-surface-500 mb-1">Site Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={INPUT_CLASS}
            placeholder="Museum name"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">Timezone</label>
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className={INPUT_CLASS}
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">Address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className={INPUT_CLASS}
              placeholder="Building address"
            />
          </div>
        </div>

        <div className="pt-1">
          <Button size="sm" type="submit" loading={mutation.isPending}>
            Save Site Info
          </Button>
        </div>
      </form>
    </Section>
  );
}

// -- Integration Settings Form ----------------------------------------------

interface IntegrationConfig {
  mqttBrokerUrl: string;
  pjlinkPassword: string;
  daliGatewayHost: string;
  daliGatewayPort: number;
}

function parseConfig(config: Record<string, unknown> | null): IntegrationConfig {
  return {
    mqttBrokerUrl: typeof config?.mqttBrokerUrl === 'string' ? config.mqttBrokerUrl : '',
    pjlinkPassword: typeof config?.pjlinkPassword === 'string' ? config.pjlinkPassword : '',
    daliGatewayHost: typeof config?.daliGatewayHost === 'string' ? config.daliGatewayHost : '',
    daliGatewayPort: typeof config?.daliGatewayPort === 'number' ? config.daliGatewayPort : 8080,
  };
}

function IntegrationForm({ site }: { site: Site }) {
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  const [form, setForm] = useState<IntegrationConfig>(() => parseConfig(site.config));

  useEffect(() => {
    setForm(parseConfig(site.config));
  }, [site.config]);

  const updateField = <K extends keyof IntegrationConfig>(key: K, value: IntegrationConfig[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const mutation = useMutation({
    mutationFn: () => {
      const mergedConfig: Record<string, unknown> = {
        ...(site.config || {}),
        mqttBrokerUrl: form.mqttBrokerUrl.trim() || undefined,
        pjlinkPassword: form.pjlinkPassword.trim() || undefined,
        daliGatewayHost: form.daliGatewayHost.trim() || undefined,
        daliGatewayPort: form.daliGatewayPort,
      };
      return api.put<Site>(`/sites/${site.id}`, { config: mergedConfig });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sites'] });
      queryClient.invalidateQueries({ queryKey: ['site', site.id] });
      addToast('success', 'Integration settings updated');
    },
    onError: (err: Error) => {
      addToast('error', err.message);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    mutation.mutate();
  };

  return (
    <Section icon={Link2} title="Integration Settings">
      <form onSubmit={handleSubmit} className="space-y-3 max-w-lg">
        <div>
          <label className="block text-xs font-medium text-surface-500 mb-1">MQTT Broker</label>
          <input
            type="text"
            value={form.mqttBrokerUrl}
            onChange={(e) => updateField('mqttBrokerUrl', e.target.value)}
            className={INPUT_CLASS}
            placeholder="mqtt://localhost:1883"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-surface-500 mb-1">
            PJLink Default Password
          </label>
          <input
            type="text"
            value={form.pjlinkPassword}
            onChange={(e) => updateField('pjlinkPassword', e.target.value)}
            className={INPUT_CLASS}
            placeholder="PJLink password for projectors"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">
              DALI Gateway Host
            </label>
            <input
              type="text"
              value={form.daliGatewayHost}
              onChange={(e) => updateField('daliGatewayHost', e.target.value)}
              className={INPUT_CLASS}
              placeholder="192.168.1.100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">
              DALI Gateway Port
            </label>
            <input
              type="number"
              value={form.daliGatewayPort}
              onChange={(e) => updateField('daliGatewayPort', Number(e.target.value) || 0)}
              className={INPUT_CLASS}
              placeholder="8080"
            />
          </div>
        </div>

        <div className="pt-1">
          <Button size="sm" type="submit" loading={mutation.isPending}>
            Save Integration Settings
          </Button>
        </div>
      </form>
    </Section>
  );
}

// -- System Information (read-only) -----------------------------------------

function SystemInfo({ site }: { site: Site }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try { await navigator.clipboard.writeText(site.id); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { /* clipboard may not be available */ }
  };

  return (
    <Section icon={Server} title="System Information">
      <div className="space-y-3 max-w-lg">
        {/* Site ID */}
        <div>
          <label className="block text-xs font-medium text-surface-500 mb-1">Site ID</label>
          <div className="flex items-center gap-2">
            <span className="text-[13px] text-surface-600 font-mono select-all">{site.id}</span>
            <button
              type="button"
              onClick={handleCopy}
              title="Copy Site ID"
              className="h-6 w-6 inline-flex items-center justify-center rounded text-surface-400 hover:text-surface-600 hover:bg-surface-100"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {/* Created date */}
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">Created</label>
            <span className="text-[13px] text-surface-600">
              {formatDateTime(site.created_at)}
            </span>
          </div>

          {/* Status */}
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">Status</label>
            <Badge variant={site.is_active ? 'success' : 'neutral'}>
              {site.is_active ? 'Active' : 'Inactive'}
            </Badge>
          </div>
        </div>

        {/* Server version */}
        <div>
          <label className="block text-xs font-medium text-surface-500 mb-1">
            Server Version
          </label>
          <span className="text-[13px] text-surface-600 font-mono">v1.0.0</span>
        </div>
      </div>
    </Section>
  );
}

// -- Danger Zone ------------------------------------------------------------

function DangerZone() {
  return (
    <Section icon={Shield} title="Danger Zone" danger>
      <p className="text-[13px] text-red-600">
        This site cannot be deleted from the UI. Contact system administrator.
      </p>
    </Section>
  );
}

// -- Settings Page ----------------------------------------------------------

export function SettingsPage() {
  const activeSiteId = useSiteStore((s) => s.activeSiteId);

  const { data: site, isLoading, isError, error } = useQuery({
    queryKey: ['site', activeSiteId],
    queryFn: () => api.get<Site>(`/sites/${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  // No site selected
  if (!activeSiteId) {
    return (
      <EmptyState
        icon={Settings}
        title="No Site Selected"
        description="Select a site from the header to view its settings."
      />
    );
  }

  // Loading
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner size="lg" className="text-surface-400" />
      </div>
    );
  }

  // Error
  if (isError || !site) {
    return (
      <EmptyState
        icon={Settings}
        title="Failed to Load"
        description={(error as Error)?.message || 'Could not load site settings.'}
      />
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-surface-900">Settings</h1>
      <SiteInfoForm site={site} />
      <IntegrationForm site={site} />
      <SystemInfo site={site} />
      <DangerZone />
    </div>
  );
}
