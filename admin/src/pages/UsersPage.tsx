import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  UserPlus,
  Pencil,
  Trash2,
  ShieldAlert,
  X,
  Users,
  Power,
  Info,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Overlay';
import { Field, SearchInput, TableCard } from '../components/ui/Controls';
import type { User, Site } from '../lib/types';

// ---------------------------------------------------------------------------
// Role configuration
// ---------------------------------------------------------------------------

type UserRole = User['role'];

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  site_admin: 'Site Admin',
  content_manager: 'Content Manager',
  operator: 'Operator',
};

const ROLE_BADGE_VARIANT: Record<UserRole, 'danger' | 'warning' | 'info' | 'neutral'> = {
  super_admin: 'danger',
  site_admin: 'warning',
  content_manager: 'info',
  operator: 'neutral',
};

const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  super_admin: 'Full system access, user management',
  site_admin: 'Full access within assigned sites',
  content_manager: 'Content upload, scheduling, monitoring',
  operator: 'View-only, can acknowledge alerts',
};

const ALL_ROLES: UserRole[] = ['super_admin', 'site_admin', 'content_manager', 'operator'];

// ---------------------------------------------------------------------------
// Avatar initial helper
// ---------------------------------------------------------------------------

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

// ---------------------------------------------------------------------------
// User Form Dialog (Create / Edit)
// ---------------------------------------------------------------------------

interface UserFormData {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  site_ids: string[];
}

const EMPTY_FORM: UserFormData = {
  name: '',
  email: '',
  password: '',
  role: 'operator',
  site_ids: [],
};

interface UserFormDialogProps {
  editUser: User | null;
  sites: Site[];
  loading: boolean;
  onSubmit: (data: UserFormData) => void;
  onClose: () => void;
}

function UserFormDialog({ editUser, sites, loading, onSubmit, onClose }: UserFormDialogProps) {
  // Seeded once per open — the parent remounts this with a fresh `key`. This
  // replaces a useCallback + a side-effecting useState initialiser + three
  // comments explaining that the reset happens elsewhere.
  const [form, setForm] = useState<UserFormData>(() =>
    editUser
      ? {
          name: editUser.name,
          email: editUser.email,
          password: '',
          role: editUser.role,
          site_ids: editUser.site_ids ? [...editUser.site_ids] : [],
        }
      : { ...EMPTY_FORM });
  const [errors, setErrors] = useState<Partial<Record<keyof UserFormData, string>>>({});

  const updateField = <K extends keyof UserFormData>(key: K, value: UserFormData[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const toggleSite = (siteId: string) => {
    setForm((prev) => {
      const has = prev.site_ids.includes(siteId);
      return {
        ...prev,
        site_ids: has
          ? prev.site_ids.filter((id) => id !== siteId)
          : [...prev.site_ids, siteId],
      };
    });
  };

  const validate = (): boolean => {
    const next: Partial<Record<keyof UserFormData, string>> = {};
    if (!form.name.trim()) next.name = 'Name is required';
    if (!form.email.trim()) next.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) next.email = 'Invalid email';
    if (!editUser && !form.password) next.password = 'Password is required';
    if (form.password && form.password.length < 8) next.password = 'Min 8 characters';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    onSubmit(form);
  };

  const showSites = form.role !== 'super_admin';
  const errStyle = (bad?: string) => (bad ? { borderColor: 'var(--bad)' } : undefined);

  return (
    <Modal onClose={loading ? () => {} : onClose} title={editUser ? 'Edit user' : 'New user'}>
      <form onSubmit={handleSubmit} className="grid" style={{ gap: 12, width: 420, maxWidth: '100%' }}>
        <Field label={<>Name <span style={{ color: 'var(--bad)' }}>*</span></>}>
          <input
            type="text"
            className="input"
            value={form.name}
            onChange={(e) => updateField('name', e.target.value)}
            style={errStyle(errors.name)}
            placeholder="Full name"
          />
        </Field>
        {errors.name && <div className="sm" role="alert" style={{ color: 'var(--bad)', marginTop: -8 }}>{errors.name}</div>}

        <Field label={<>Email <span style={{ color: 'var(--bad)' }}>*</span></>}>
          <input
            type="email"
            className="input"
            value={form.email}
            onChange={(e) => updateField('email', e.target.value)}
            style={errStyle(errors.email)}
            placeholder="user@example.com"
          />
        </Field>
        {errors.email && <div className="sm" role="alert" style={{ color: 'var(--bad)', marginTop: -8 }}>{errors.email}</div>}

        <Field label={<>Password {!editUser && <span style={{ color: 'var(--bad)' }}>*</span>}</>}>
          <input
            type="password"
            className="input"
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => updateField('password', e.target.value)}
            style={errStyle(errors.password)}
            placeholder={editUser ? 'Leave blank to keep unchanged' : 'Min 8 characters'}
          />
        </Field>
        {errors.password && <div className="sm" role="alert" style={{ color: 'var(--bad)', marginTop: -8 }}>{errors.password}</div>}

        <Field label="Role">
          <select
            className="input"
            value={form.role}
            onChange={(e) => updateField('role', e.target.value as UserRole)}
          >
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>{ROLE_LABELS[r]}</option>
            ))}
          </select>
        </Field>
        <div className="row xs t2" style={{ gap: 5, marginTop: -8 }}>
          <Info style={{ width: 13, height: 13, flexShrink: 0 }} />
          {ROLE_DESCRIPTIONS[form.role]}
        </div>

        {/* Sites (only for non-super_admin) */}
        {showSites && (
          <Field label="Sites">
            {sites.length === 0 ? (
              <div className="sm t2">No sites available</div>
            ) : (
              <div style={{ border: '1px solid var(--border)', borderRadius: 4, maxHeight: 140, overflowY: 'auto' }}>
                {sites.map((site) => (
                  <label key={site.id} className="row" style={{ gap: 8, padding: '6px 10px', cursor: 'pointer', borderBottom: '1px solid var(--border)' }}>
                    <input
                      type="checkbox"
                      checked={form.site_ids.includes(site.id)}
                      onChange={() => toggleSite(site.id)}
                      style={{ cursor: 'pointer' }}
                    />
                    <span>{site.name}</span>
                    <span className="xs t2 mono" style={{ marginLeft: 'auto' }}>{site.code}</span>
                  </label>
                ))}
              </div>
            )}
          </Field>
        )}

        <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <Button variant="secondary" onClick={onClose} disabled={loading} type="button">Cancel</Button>
          <Button type="submit" loading={loading}>{editUser ? 'Save changes' : 'Create user'}</Button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Users Page
// ---------------------------------------------------------------------------

export function UsersPage() {
  const currentUser = useAuthStore((s) => s.user);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  // Local state
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [editTarget, setEditTarget] = useState<User | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<User | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<User | null>(null);

  // Every hook must run on every render. The access guard used to sit ABOVE
  // these queries and return early, so a role change mid-session would change
  // the hook count and crash React. The guard now lives below, and `enabled`
  // keeps a non-admin from firing requests the server would 403 anyway.
  const isSuperAdmin = currentUser?.role === 'super_admin';

  // ---- Queries ----
  const { data: users = [], isLoading: usersLoading } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get<User[]>('/users'),
    enabled: isSuperAdmin,
  });

  const { data: sites = [] } = useQuery({
    queryKey: ['sites'],
    queryFn: () => api.get<Site[]>('/sites'),
    enabled: isSuperAdmin,
  });

  // ---- Mutations ----
  const createUser = useMutation({
    mutationFn: (data: UserFormData) => {
      const body: Record<string, unknown> = {
        name: data.name,
        email: data.email,
        password: data.password,
        role: data.role,
        site_ids: data.role === 'super_admin' ? [] : data.site_ids,
      };
      return api.post<User>('/users', body);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      addToast('success', 'User created successfully');
      closeForm();
    },
    onError: (err: Error) => {
      addToast('error', err.message);
    },
  });

  const updateUser = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<UserFormData> & { is_active?: boolean } }) => {
      const body: Record<string, unknown> = { ...data };
      if (data.password === '') {
        delete body.password;
      }
      if (data.role === 'super_admin') {
        body.site_ids = [];
      }
      return api.put<User>(`/users/${id}`, body);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err: Error) => {
      addToast('error', err.message);
    },
  });

  const deleteUser = useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      addToast('success', 'User deleted');
      setConfirmDelete(null);
    },
    onError: (err: Error) => {
      addToast('error', err.message);
      setConfirmDelete(null);
    },
  });

  // ---- Filtering ----
  const filtered = useMemo(() => {
    return users.filter((u) => {
      if (search) {
        const q = search.toLowerCase();
        if (!u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) return false;
      }
      if (roleFilter && u.role !== roleFilter) return false;
      if (statusFilter === 'active' && !u.is_active) return false;
      if (statusFilter === 'inactive' && u.is_active) return false;
      return true;
    });
  }, [users, search, roleFilter, statusFilter]);

  const hasActiveFilters = search || roleFilter || statusFilter;

  const clearFilters = () => {
    setSearch('');
    setRoleFilter('');
    setStatusFilter('');
  };

  // ---- Dialog helpers ----
  const openCreate = () => {
    setEditTarget(null);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };

  const openEdit = (user: User) => {
    setEditTarget(user);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditTarget(null);
  };

  const handleFormSubmit = (data: UserFormData) => {
    if (editTarget) {
      updateUser.mutate(
        { id: editTarget.id, data },
        {
          onSuccess: () => {
            addToast('success', 'User updated');
            closeForm();
          },
        }
      );
    } else {
      createUser.mutate(data);
    }
  };

  const handleToggleActive = () => {
    if (!confirmToggle) return;
    const nextActive = !confirmToggle.is_active;
    updateUser.mutate(
      { id: confirmToggle.id, data: { is_active: nextActive } },
      {
        onSuccess: () => {
          addToast('success', nextActive ? 'User activated' : 'User deactivated');
          setConfirmToggle(null);
        },
        onError: () => {
          setConfirmToggle(null);
        },
      }
    );
  };

  // ---- Site name lookup ----
  const siteMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sites) {
      map.set(s.id, s.name);
    }
    return map;
  }, [sites]);

  const getSiteNames = (siteIds: string[] | null): string => {
    if (!siteIds || siteIds.length === 0) return '--';
    return siteIds
      .map((id) => siteMap.get(id) || id)
      .join(', ');
  };

  // ---- Access guard (below every hook — see the note on isSuperAdmin) ----
  if (!isSuperAdmin) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Access denied"
        description="Only Super Admins can manage users."
      />
    );
  }

  // ---- Render ----
  return (
    <div className="grid">
      {/* Header */}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <h1>Users</h1>
        <Button onClick={openCreate}>
          <UserPlus />
          New user
        </Button>
      </div>

      {/* Filter bar */}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search by name or email…"
          style={{ flex: '0 1 320px' }}
        />

        <select className="input" style={{ width: 'auto' }} value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)} aria-label="Filter by role">
          <option value="">All roles</option>
          {ALL_ROLES.map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
        </select>

        <select className="input" style={{ width: 'auto' }} value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>

        {hasActiveFilters && (
          <button className="btn sm" onClick={clearFilters}>
            <X />
            Clear
          </button>
        )}
      </div>

      {/* Loading */}
      {usersLoading && <Spinner size="lg" label="Loading users" />}

      {/* Empty */}
      {!usersLoading && filtered.length === 0 && (
        <EmptyState
          icon={Users}
          title={hasActiveFilters ? 'No matching users' : 'No users'}
          description={
            hasActiveFilters
              ? 'Try adjusting your search or filters.'
              : 'Create your first user to get started.'
          }
          action={
            hasActiveFilters ? (
              <button className="btn" onClick={clearFilters}>Clear filters</button>
            ) : undefined
          }
        />
      )}

      {/* Table */}
      {!usersLoading && filtered.length > 0 && (
        <TableCard>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th className="hidden lg:table-cell">Sites</th>
              <th style={{ width: 90 }}>Status</th>
              <th style={{ width: 140, textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((user) => (
              <tr key={user.id}>
                <td>
                  <span className="row" style={{ gap: 8 }}>
                    <span className="avatar">{getInitials(user.name)}</span>
                    <b style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {user.name}
                    </b>
                  </span>
                </td>

                <td className="t3" style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {user.email}
                </td>

                <td>
                  <Badge variant={ROLE_BADGE_VARIANT[user.role]}>
                    {ROLE_LABELS[user.role]}
                  </Badge>
                </td>

                <td className="t2 hidden lg:table-cell" style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {user.role === 'super_admin' ? (
                    <span style={{ fontStyle: 'italic' }}>All sites</span>
                  ) : (
                    getSiteNames(user.site_ids)
                  )}
                </td>

                <td>
                  <Badge variant={user.is_active ? 'success' : 'neutral'}>
                    <span className={`dot ${user.is_active ? 'online' : 'unavailable'}`} />
                    {user.is_active ? 'Active' : 'Inactive'}
                  </Badge>
                </td>

                <td>
                  <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                    <button className="btn sm" onClick={() => openEdit(user)}
                      title="Edit user" aria-label={`Edit ${user.name}`}>
                      <Pencil />
                    </button>

                    <button
                      className="btn sm"
                      onClick={() => {
                        if (user.is_active) {
                          setConfirmToggle(user);
                        } else {
                          updateUser.mutate(
                            { id: user.id, data: { is_active: true } },
                            { onSuccess: () => addToast('success', 'User activated') }
                          );
                        }
                      }}
                      title={user.is_active ? 'Deactivate user' : 'Activate user'}
                      aria-label={`${user.is_active ? 'Deactivate' : 'Activate'} ${user.name}`}
                    >
                      <Power />
                    </button>

                    <button className="btn sm danger" onClick={() => setConfirmDelete(user)}
                      title="Delete user" aria-label={`Delete ${user.name}`}>
                      <Trash2 />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}

      {/* Footer count */}
      {!usersLoading && filtered.length > 0 && (
        <div className="sm t2">
          Showing {filtered.length} of {users.length} user(s)
        </div>
      )}

      {/* Create / Edit dialog */}
      {formOpen && (
        <UserFormDialog
          key={formKey}
          editUser={editTarget}
          sites={sites}
          loading={createUser.isPending || updateUser.isPending}
          onSubmit={handleFormSubmit}
          onClose={closeForm}
        />
      )}

      {/* Delete confirmation */}
      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete user"
        message={`Are you sure you want to delete "${confirmDelete?.name ?? ''}"? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        loading={deleteUser.isPending}
        onConfirm={() => {
          if (confirmDelete) deleteUser.mutate(confirmDelete.id);
        }}
        onCancel={() => setConfirmDelete(null)}
      />

      {/* Deactivate confirmation */}
      <ConfirmDialog
        open={confirmToggle !== null}
        title="Deactivate user"
        message={`Are you sure you want to deactivate "${confirmToggle?.name ?? ''}"? They will no longer be able to log in.`}
        confirmLabel="Deactivate"
        variant="danger"
        loading={updateUser.isPending}
        onConfirm={handleToggleActive}
        onCancel={() => setConfirmToggle(null)}
      />
    </div>
  );
}
