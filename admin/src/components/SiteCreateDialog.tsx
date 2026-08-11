import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useToastStore } from '../stores/toast';
import { Modal } from './ui/Overlay';
import { Field } from './ui/Controls';
import { Button } from './ui/Button';
import type { Site } from '../lib/types';

/** The common IANA zones we surface. SettingsPage keeps its own copy — hoisting
 *  this into a shared module is a separate tidy-up, and exporting a non-component
 *  from a .tsx file breaks fast refresh. */
const TIMEZONES = [
  'UTC', 'Asia/Kolkata', 'America/New_York', 'America/Chicago',
  'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris',
  'Europe/Berlin', 'Asia/Tokyo', 'Asia/Shanghai', 'Asia/Dubai',
  'Australia/Sydney', 'Pacific/Auckland',
];

/** Slugify a name into a URL-safe, unique-ish site code (letters, digits, dashes). */
function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

/**
 * Create-a-site dialog, opened from the header site switcher.
 *
 * A site is an exhibition: every device, group, schedule and piece of content
 * hangs off whichever one is selected. POSTs to /api/sites (super_admin only)
 * and hands the new site back to the caller, which owns the store and switches
 * to it.
 */
export function SiteCreateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (site: Site) => void;
}) {
  const addToast = useToastStore((s) => s.addToast);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeEdited, setCodeEdited] = useState(false);
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [address, setAddress] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      api.post<Site>('/sites', {
        name: name.trim(),
        code: code.trim(),
        timezone,
        address: address.trim() || undefined,
      }),
    onSuccess: (site) => {
      addToast('success', `Site "${site.name}" created`);
      onCreated(site);
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      addToast('error', 'Site name is required');
      return;
    }
    if (!code.trim()) {
      addToast('error', 'Site code is required');
      return;
    }
    mutation.mutate();
  };

  return (
    <Modal onClose={mutation.isPending ? () => {} : onClose} title="New site">
      <form className="grid" style={{ gap: 12, minWidth: 300 }} onSubmit={handleSubmit}>
        <Field label="Site name">
          <input
            className="input"
            type="text"
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              // The code tracks the name until the operator edits it themselves.
              if (!codeEdited) setCode(slugify(e.target.value));
            }}
            placeholder="e.g. Wipro Heritage Museum"
          />
        </Field>

        <Field label="Site code">
          <input
            className="input mono"
            type="text"
            value={code}
            onChange={(e) => {
              setCodeEdited(true);
              setCode(e.target.value);
            }}
            placeholder="e.g. wipro-heritage"
          />
        </Field>
        <div className="xs t2" style={{ marginTop: -6 }}>
          Unique short identifier — letters, numbers and dashes.
        </div>

        <Field label="Timezone">
          <select className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>{tz}</option>
            ))}
          </select>
        </Field>

        <Field label="Address">
          <input
            className="input"
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Building address (optional)"
          />
        </Field>

        <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <Button type="button" variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            Create site
          </Button>
        </div>
      </form>
    </Modal>
  );
}
