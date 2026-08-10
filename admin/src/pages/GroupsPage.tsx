import { useState, useCallback, useMemo } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Plus, Users, Trash2, Power, PowerOff, RotateCcw, X, Pencil } from 'lucide-react';
import { api } from '../lib/api';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Overlay';
import { Field, SearchInput, TableCard } from '../components/ui/Controls';
import { StatusBadge } from '../components/ui/Status';
import type { Device, DeviceGroup } from '../lib/types';

// Types
interface GroupWithCount extends DeviceGroup { member_count: number }
interface GroupDetail extends DeviceGroup { members: Device[] }
interface GroupFormData { name: string; description: string }
type BulkActionType = 'power_on' | 'power_off' | 'restart';

const EMPTY_FORM: GroupFormData = { name: '', description: '' };

const BULK_LABELS: Record<BulkActionType, string> = {
  power_on: 'Power On', power_off: 'Power Off', restart: 'Restart',
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// ---------------------------------------------------------------------------
// Group Form Dialog (Create / Edit)
// ---------------------------------------------------------------------------
function GroupFormDialog({ editGroup, loading, onSubmit, onClose }: {
  editGroup: GroupWithCount | null; loading: boolean;
  onSubmit: (d: GroupFormData) => void; onClose: () => void;
}) {
  // The caller remounts this via `key`, so a lazy initialiser is enough. It used
  // to be seeded by a second useState whose initialiser called setForm — a
  // render-phase update that cost an extra render for the same result.
  const [form, setForm] = useState<GroupFormData>(() =>
    editGroup ? { name: editGroup.name, description: editGroup.description || '' } : { ...EMPTY_FORM });
  const [nameError, setNameError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { setNameError('Name is required'); return; }
    setNameError('');
    onSubmit(form);
  };

  return (
    <Modal onClose={loading ? () => {} : onClose} title={editGroup ? 'Edit group' : 'New group'}>
      <form onSubmit={handleSubmit} className="grid" style={{ gap: 12, minWidth: 300 }}>
        <Field label={<>Name <span style={{ color: 'var(--bad)' }}>*</span></>}>
          <input type="text" className="input" value={form.name} autoFocus
            onChange={(e) => { setForm((p) => ({ ...p, name: e.target.value })); if (nameError) setNameError(''); }}
            style={nameError ? { borderColor: 'var(--bad)' } : undefined}
            placeholder="Group name" />
        </Field>
        {nameError && <div className="sm" role="alert" style={{ color: 'var(--bad)', marginTop: -8 }}>{nameError}</div>}

        <Field label="Description">
          <input type="text" className="input" value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            placeholder="Optional description" />
        </Field>

        <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <Button variant="secondary" onClick={onClose} disabled={loading} type="button">Cancel</Button>
          <Button type="submit" loading={loading}>{editGroup ? 'Save changes' : 'Create group'}</Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Manage Members Dialog
// ---------------------------------------------------------------------------
function ManageMembersDialog({ group, allDevices, loading, onSave, onClose }: {
  group: GroupDetail | null; allDevices: Device[];
  loading: boolean; onSave: (toAdd: string[], toRemove: string[]) => void; onClose: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(() =>
    group ? new Set(group.members.map((m) => m.id)) : new Set());
  const [search, setSearch] = useState('');

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const filtered = useMemo(() => {
    if (!search) return allDevices;
    const q = search.toLowerCase();
    return allDevices.filter((d) => d.display_name.toLowerCase().includes(q));
  }, [allDevices, search]);

  if (!group) return null;

  const currentIds = new Set(group.members.map((m) => m.id));
  const hasChanges = Array.from(selected).some((id) => !currentIds.has(id))
    || Array.from(currentIds).some((id) => !selected.has(id));

  const handleSave = () => {
    const toAdd = Array.from(selected).filter((id) => !currentIds.has(id));
    const toRemove = Array.from(currentIds).filter((id) => !selected.has(id));
    onSave(toAdd, toRemove);
  };

  return (
    <Modal onClose={loading ? () => {} : onClose} title={`Manage members — ${group.name}`}>
      <div className="grid" style={{ gap: 12, width: 460, maxWidth: '100%' }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search devices…" />

        <div style={{ border: '1px solid var(--border)', borderRadius: 4, maxHeight: 280, overflowY: 'auto' }}>
          {filtered.length === 0 && (
            <div className="sm t2" style={{ padding: '24px 0', textAlign: 'center' }}>No devices found</div>
          )}
          {filtered.map((d) => (
            <label key={d.id} className="row" style={{ gap: 10, padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid var(--border)' }}>
              <input type="checkbox" checked={selected.has(d.id)} onChange={() => toggle(d.id)} style={{ cursor: 'pointer' }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.display_name}</div>
                <div className="xs t2">{d.type}</div>
              </div>
              <StatusBadge status={d.status} />
            </label>
          ))}
        </div>

        <div className="xs t2">{selected.size} device(s) selected</div>

        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <Button variant="secondary" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button onClick={handleSave} loading={loading} disabled={!hasChanges}>Save members</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Groups Page
// ---------------------------------------------------------------------------
export function GroupsPage() {
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [editTarget, setEditTarget] = useState<GroupWithCount | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [membersKey, setMembersKey] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState<GroupWithCount | null>(null);
  const [bulkAction, setBulkAction] = useState<{ group: GroupWithCount; action: BulkActionType } | null>(null);

  // Queries
  const { data: groups = [], isLoading } = useQuery({
    queryKey: ['groups', activeSiteId],
    queryFn: () => api.get<GroupWithCount[]>(`/groups?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });
  const { data: groupDetail, isLoading: detailLoading } = useQuery({
    queryKey: ['group-detail', selectedGroupId],
    queryFn: () => api.get<GroupDetail>(`/groups/${selectedGroupId}`),
    enabled: !!selectedGroupId,
  });
  const { data: allDevices = [] } = useQuery({
    queryKey: ['devices', activeSiteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  // Mutations
  const invalidateGroups = () => { qc.invalidateQueries({ queryKey: ['groups'] }); qc.invalidateQueries({ queryKey: ['group-detail'] }); };

  const createGroup = useMutation({
    mutationFn: (d: GroupFormData) => api.post<DeviceGroup>('/groups', { site_id: activeSiteId, name: d.name, description: d.description || null }),
    onSuccess: () => { invalidateGroups(); addToast('success', 'Group created'); closeForm(); },
    onError: (err: Error) => addToast('error', err.message),
  });
  const updateGroup = useMutation({
    mutationFn: ({ id, data }: { id: string; data: GroupFormData }) => api.put<DeviceGroup>(`/groups/${id}`, { name: data.name, description: data.description || null }),
    onSuccess: () => { invalidateGroups(); addToast('success', 'Group updated'); closeForm(); },
    onError: (err: Error) => addToast('error', err.message),
  });
  const deleteGroupMut = useMutation({
    mutationFn: (id: string) => api.delete(`/groups/${id}`),
    onSuccess: () => {
      invalidateGroups();
      addToast('success', 'Group deleted');
      if (confirmDelete && selectedGroupId === confirmDelete.id) setSelectedGroupId(null);
      setConfirmDelete(null);
    },
    onError: (err: Error) => { addToast('error', err.message); setConfirmDelete(null); },
  });
  const addMembersMut = useMutation({
    mutationFn: ({ gid, ids }: { gid: string; ids: string[] }) => api.post(`/groups/${gid}/members`, { device_ids: ids }),
    onSuccess: invalidateGroups,
    onError: (err: Error) => addToast('error', err.message),
  });
  const removeMembersMut = useMutation({
    mutationFn: ({ gid, ids }: { gid: string; ids: string[] }) => api.delete(`/groups/${gid}/members`, { device_ids: ids }),
    onSuccess: invalidateGroups,
    onError: (err: Error) => addToast('error', err.message),
  });
  const groupActionMut = useMutation({
    mutationFn: ({ gid, action }: { gid: string; action: string }) => api.post(`/groups/${gid}/actions`, { action }),
    onSuccess: () => { addToast('success', `${BULK_LABELS[bulkAction?.action ?? 'restart']} sent to group`); setBulkAction(null); },
    onError: (err: Error) => { addToast('error', err.message); setBulkAction(null); },
  });

  // Filter
  const filtered = useMemo(() => {
    if (!search) return groups;
    const q = search.toLowerCase();
    return groups.filter((g) => g.name.toLowerCase().includes(q) || (g.description && g.description.toLowerCase().includes(q)));
  }, [groups, search]);

  // Dialog helpers
  const openCreate = () => { setEditTarget(null); setFormKey((k) => k + 1); setFormOpen(true); };
  const openEdit = (g: GroupWithCount) => { setEditTarget(g); setFormKey((k) => k + 1); setFormOpen(true); };
  const closeForm = () => { setFormOpen(false); setEditTarget(null); };
  const handleFormSubmit = (d: GroupFormData) => {
    if (editTarget) updateGroup.mutate({ id: editTarget.id, data: d });
    else createGroup.mutate(d);
  };
  const openMembers = () => { setMembersKey((k) => k + 1); setMembersOpen(true); };

  const handleMembersSave = async (toAdd: string[], toRemove: string[]) => {
    if (!selectedGroupId) return;
    try {
      if (toRemove.length > 0) await removeMembersMut.mutateAsync({ gid: selectedGroupId, ids: toRemove });
      if (toAdd.length > 0) await addMembersMut.mutateAsync({ gid: selectedGroupId, ids: toAdd });
      addToast('success', 'Members updated');
      setMembersOpen(false);
    } catch { /* mutation onError handles toast */ }
  };

  const handleRemoveMember = useCallback((deviceId: string) => {
    if (!selectedGroupId) return;
    removeMembersMut.mutate({ gid: selectedGroupId, ids: [deviceId] }, { onSuccess: () => addToast('success', 'Device removed from group') });
  }, [selectedGroupId, removeMembersMut, addToast]);

  // No site guard
  if (!activeSiteId) {
    return (
      <div className="grid">
        <h1>Device groups</h1>
        <EmptyState icon={Users} title="No site selected" description="Please select a site from the header to view device groups." />
      </div>
    );
  }

  return (
    <div className="grid">
      {/* Header */}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <h1>Device groups</h1>
        <Button onClick={openCreate}><Plus />New group</Button>
      </div>

      {/* Search */}
      <div className="row" style={{ gap: 8 }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search groups…" style={{ flex: '0 1 320px' }} />
        {search && (
          <button className="btn sm" onClick={() => setSearch('')}><X />Clear</button>
        )}
      </div>

      {/* Loading */}
      {isLoading && <Spinner size="lg" label="Loading groups" />}

      {/* Empty */}
      {!isLoading && filtered.length === 0 && (
        <EmptyState icon={Users}
          title={search ? 'No matching groups' : 'No device groups'}
          description={search ? 'Try adjusting your search.' : 'Create your first device group to organize and control devices together.'}
          action={search ? <button className="btn" onClick={() => setSearch('')}>Clear search</button> : undefined}
        />
      )}

      {/* Table + detail panel */}
      {!isLoading && filtered.length > 0 && (
        <div className="row" style={{ gap: 16, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <TableCard>
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="hidden md:table-cell">Description</th>
                  <th style={{ width: 90 }}>Members</th>
                  <th className="hidden lg:table-cell" style={{ width: 110 }}>Created</th>
                  <th style={{ width: 180, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((g) => (
                  <tr key={g.id} className="click"
                    onClick={() => setSelectedGroupId(selectedGroupId === g.id ? null : g.id)}
                    // Explicit, because .tbl's nth-child zebra would otherwise
                    // win on even rows and the selection would vanish.
                    style={selectedGroupId === g.id ? { background: 'var(--info-bg)' } : undefined}>
                    <td>
                      <span className="row" style={{ gap: 8 }}>
                        <Users style={{ color: 'var(--text-2)', flexShrink: 0 }} />
                        <b>{g.name}</b>
                      </span>
                    </td>
                    <td className="t2 hidden md:table-cell" style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {g.description || '—'}
                    </td>
                    <td><Badge variant="neutral">{g.member_count}</Badge></td>
                    <td className="sm t2 hidden lg:table-cell">{formatDate(g.created_at)}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        <button className="btn sm" onClick={() => openEdit(g)} title="Edit group" aria-label={`Edit ${g.name}`}><Pencil /></button>
                        <button className="btn sm" onClick={() => setBulkAction({ group: g, action: 'power_on' })} title="Power on all" aria-label={`Power on ${g.name}`}><Power /></button>
                        <button className="btn sm" onClick={() => setBulkAction({ group: g, action: 'power_off' })} title="Power off all" aria-label={`Power off ${g.name}`}><PowerOff /></button>
                        <button className="btn sm" onClick={() => setBulkAction({ group: g, action: 'restart' })} title="Restart all" aria-label={`Restart ${g.name}`}><RotateCcw /></button>
                        <button className="btn sm danger" onClick={() => setConfirmDelete(g)} title="Delete group" aria-label={`Delete ${g.name}`}><Trash2 /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableCard>
            <div className="sm t2" style={{ marginTop: 8 }}>Showing {filtered.length} of {groups.length} group(s)</div>
          </div>

          {/* Detail panel */}
          {selectedGroupId && (
            <div className="card" style={{ width: 360, flexShrink: 0, padding: 0 }}>
              {detailLoading && <div style={{ padding: 32 }}><Spinner label="Loading group" /></div>}
              {!detailLoading && groupDetail && (<>
                <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{groupDetail.name}</h2>
                    <button className="btn sm" onClick={() => setSelectedGroupId(null)} aria-label="Close panel"><X /></button>
                  </div>
                  {groupDetail.description && <p className="sm t2" style={{ marginTop: 6 }}>{groupDetail.description}</p>}
                </div>
                <div className="row" style={{ justifyContent: 'space-between', padding: '10px 16px', borderBottom: '1px solid var(--border)' }}>
                  <span className="lbl">Members ({groupDetail.members.length})</span>
                  <button className="btn sm" onClick={openMembers}><Plus />Manage</button>
                </div>
                {groupDetail.members.length === 0 ? (
                  <div style={{ padding: 28, textAlign: 'center' }}>
                    <p className="sm t2">No members yet</p>
                    <button className="btn sm" style={{ marginTop: 10 }} onClick={openMembers}>Add devices</button>
                  </div>
                ) : (
                  <div style={{ maxHeight: 400, overflowY: 'auto' }}>
                    {groupDetail.members.map((d) => (
                      <div key={d.id} className="row" style={{ gap: 8, padding: '8px 16px', borderBottom: '1px solid var(--border)' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.display_name}</div>
                          <div className="xs t2">{d.type}</div>
                        </div>
                        <StatusBadge status={d.status} />
                        <button className="btn sm danger" onClick={() => handleRemoveMember(d.id)}
                          title="Remove from group" aria-label={`Remove ${d.display_name} from group`}>
                          <X />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>)}
            </div>
          )}
        </div>
      )}

      {/* Dialogs */}
      {formOpen && (
        <GroupFormDialog key={formKey} editGroup={editTarget}
          loading={createGroup.isPending || updateGroup.isPending} onSubmit={handleFormSubmit} onClose={closeForm} />
      )}
      {membersOpen && (
        <ManageMembersDialog key={membersKey} group={groupDetail || null} allDevices={allDevices}
          loading={addMembersMut.isPending || removeMembersMut.isPending} onSave={handleMembersSave} onClose={() => setMembersOpen(false)} />
      )}
      <ConfirmDialog open={confirmDelete !== null} title="Delete Group"
        message={`Are you sure you want to delete "${confirmDelete?.name ?? ''}"? This will not delete the devices, only the group.`}
        confirmLabel="Delete" variant="danger" loading={deleteGroupMut.isPending}
        onConfirm={() => { if (confirmDelete) deleteGroupMut.mutate(confirmDelete.id); }}
        onCancel={() => setConfirmDelete(null)} />
      <ConfirmDialog open={bulkAction !== null}
        title={`${BULK_LABELS[bulkAction?.action ?? 'restart']} Group`}
        message={`Send ${BULK_LABELS[bulkAction?.action ?? 'restart'].toLowerCase()} command to all devices in "${bulkAction?.group.name ?? ''}"?`}
        confirmLabel={BULK_LABELS[bulkAction?.action ?? 'restart']}
        variant={bulkAction?.action === 'power_off' ? 'danger' : 'primary'}
        loading={groupActionMut.isPending}
        onConfirm={() => { if (bulkAction) groupActionMut.mutate({ gid: bulkAction.group.id, action: bulkAction.action }); }}
        onCancel={() => setBulkAction(null)} />
    </div>
  );
}
