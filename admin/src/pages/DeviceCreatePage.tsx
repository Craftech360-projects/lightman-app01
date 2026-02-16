import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { Button } from '../components/ui/Button';
import type { Device } from '../lib/types';
import {
  ChevronRight,
  Link2,
  Monitor,
  Save,
} from 'lucide-react';

/** Convert a display name into a URL-safe slug */
function toSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Validate slug format: lowercase alphanumeric + hyphens, no leading/trailing hyphens */
function validateSlug(slug: string): string | null {
  if (!slug) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug)) {
    if (/^-/.test(slug) || /-$/.test(slug)) {
      return 'Slug must not start or end with a hyphen';
    }
    return 'Slug may only contain lowercase letters, numbers, and hyphens';
  }
  return null;
}

export function DeviceCreatePage() {
  const navigate = useNavigate();
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  // Form state
  const [displayName, setDisplayName] = useState('');
  const [slug, setSlug] = useState('');
  const [type, setType] = useState('display');
  const [macAddress, setMacAddress] = useState('');

  // Track whether user has manually edited the slug
  const slugManuallyEdited = useRef(false);

  const slugError = slug ? validateSlug(slug) : null;
  const displayUrl = slug ? `${window.location.origin}/display/${slug}` : '';

  const handleNameChange = (value: string) => {
    setDisplayName(value);
    if (!slugManuallyEdited.current) {
      setSlug(toSlug(value));
    }
  };

  const handleSlugChange = (value: string) => {
    slugManuallyEdited.current = true;
    // Normalize: only allow valid slug characters as the user types
    setSlug(value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
  };

  // Create device mutation
  const createMutation = useMutation({
    mutationFn: () =>
      api.post<Device>('/devices', {
        site_id: activeSiteId,
        display_name: displayName.trim(),
        slug: slug || undefined,
        type,
        mac_address: macAddress.trim() || undefined,
      }),
    onSuccess: (device) => {
      addToast('success', 'Device created');
      queryClient.invalidateQueries({ queryKey: ['devices', activeSiteId] });
      navigate(`/devices/${device.id}`, { replace: true });
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Failed to create device');
    },
  });

  const canSave = displayName.trim() && !slugError;

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-[13px]">
        <button onClick={() => navigate('/devices')} className="text-surface-500 hover:text-surface-700">
          Devices
        </button>
        <ChevronRight className="h-3.5 w-3.5 text-surface-400" />
        <span className="text-surface-900">New Device</span>
      </nav>

      {/* Device Info card */}
      <div className="border border-surface-200 rounded-lg bg-white">
        <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
          <h2 className="text-sm font-medium text-surface-900 flex items-center gap-1.5">
            <Monitor className="h-3.5 w-3.5 text-surface-400" />
            New Device
          </h2>
          <Button
            size="sm"
            onClick={() => createMutation.mutate()}
            loading={createMutation.isPending}
            disabled={!canSave}
            className="h-7 px-2.5 text-[13px]"
          >
            <Save className="h-3.5 w-3.5" />
            Create
          </Button>
        </div>
        <div className="p-4 space-y-3">
          {/* Display Name */}
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="e.g. Lobby Screen 1"
              className="h-8 w-full max-w-sm px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 placeholder:text-surface-400 focus:outline-none focus:ring-1 focus:ring-primary-500"
            />
          </div>

          {/* Slug */}
          <div>
            <label className="block text-xs font-medium text-surface-500 mb-1">Slug</label>
            <input
              type="text"
              value={slug}
              onChange={(e) => handleSlugChange(e.target.value)}
              placeholder="e.g. lobby-screen-1"
              className={`h-8 w-full max-w-sm px-2.5 rounded-md border bg-white text-[13px] text-surface-700 placeholder:text-surface-400 font-mono focus:outline-none focus:ring-1 ${
                slugError
                  ? 'border-red-300 focus:ring-red-500'
                  : 'border-surface-300 focus:ring-primary-500'
              }`}
            />
            {slugError && (
              <p className="text-[11px] text-red-600 mt-1">{slugError}</p>
            )}
            {!slugError && slug && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-surface-500">
                <Link2 className="h-3 w-3 text-surface-400" />
                <span className="font-mono truncate">{displayUrl}</span>
              </div>
            )}
            {!slug && (
              <p className="text-[11px] text-surface-400 mt-1">
                Auto-generated from display name. Used in the device display URL.
              </p>
            )}
          </div>

          {/* Type and MAC in a row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-sm sm:max-w-none">
            <div>
              <label className="block text-xs font-medium text-surface-500 mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="h-8 w-full px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 focus:outline-none focus:ring-1 focus:ring-primary-500"
              >
                <option value="display">Display</option>
                <option value="kiosk">Kiosk</option>
                <option value="projector">Projector</option>
                <option value="audio">Audio</option>
                <option value="lighting">Lighting</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-surface-500 mb-1">MAC Address</label>
              <input
                type="text"
                value={macAddress}
                onChange={(e) => setMacAddress(e.target.value)}
                placeholder="e.g. AA:BB:CC:DD:EE:FF"
                className="h-8 w-full px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 placeholder:text-surface-400 font-mono focus:outline-none focus:ring-1 focus:ring-primary-500"
              />
              <p className="text-[11px] text-surface-400 mt-1">
                Required for Wake-on-LAN. Leave blank if unknown.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
