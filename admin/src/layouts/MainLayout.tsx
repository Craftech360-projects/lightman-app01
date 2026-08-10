import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useEffect, useState, useRef, useMemo } from 'react';
import type { CSSProperties } from 'react';
import { useAuthStore } from '../stores/auth';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { useThemeStore } from '../stores/theme';
import { api } from '../lib/api';
import type { Site } from '../lib/types';
import { adminWs } from '../lib/ws';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { SiteCreateDialog } from '../components/SiteCreateDialog';
import {
  LayoutDashboard, Monitor, AppWindow, FileImage,
  Clock, Group, Bell, ScrollText, Users, Settings, BookOpen, TrendingUp,
  LogOut, Menu, X, Sun, Moon, Search, Trash2, ChevronDown, MapPin, Plus,
} from 'lucide-react';

/* ── nav ──────────────────────────────────────────────────────────────────
   Grouped so the estate (Exhibition) is separate from what plays on it
   (Content & Apps) and from housekeeping (Maintenance, Admin).

   There is no Exhibitions page: a SITE *is* an exhibition. You switch between
   them with the header switcher, create one from that same popover, and retire
   one in Settings. Everything under the Exhibition section belongs to whichever
   site is currently selected.

   Gating stays plain role checks: `User` carries no permissions array, and
   per-user permissions are out of scope for this port. The `roles` values are
   lifted verbatim from the previous nav, so no user's menu changes. */

interface NavItem {
  to: string;
  icon: typeof LayoutDashboard;
  label: string;
  roles?: string[];
  badge?: boolean;
}

const NAV: Array<{ sec: string; items: NavItem[] }> = [
  { sec: '', items: [
    { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
  ]},
  { sec: 'Exhibition', items: [
    { to: '/devices', icon: Monitor, label: 'Devices' },
    { to: '/groups', icon: Group, label: 'Groups' },
    { to: '/schedules', icon: Clock, label: 'Schedules' },
  ]},
  { sec: 'Content & Apps', items: [
    { to: '/apps', icon: AppWindow, label: 'Apps' },
    { to: '/content', icon: FileImage, label: 'Media' },
  ]},
  { sec: 'Analytics', items: [
    { to: '/analytics', icon: TrendingUp, label: 'Analytics', roles: ['super_admin', 'site_admin', 'content_manager'] },
  ]},
  { sec: 'Maintenance', items: [
    { to: '/alerts', icon: Bell, label: 'Alerts', badge: true },
  ]},
  { sec: 'Admin', items: [
    { to: '/logs', icon: ScrollText, label: 'Logs' },
    { to: '/users', icon: Users, label: 'Users', roles: ['super_admin'] },
    { to: '/settings', icon: Settings, label: 'Settings', roles: ['super_admin', 'site_admin'] },
    { to: '/recycle-bin', icon: Trash2, label: 'Recycle Bin' },
    { to: '/installation-guide', icon: BookOpen, label: 'Setup Guide', roles: ['super_admin', 'site_admin'] },
  ]},
];

/** Keywords the Ctrl+K search matches on, beyond the label itself. */
const SEARCH_KEYWORDS: Record<string, string[]> = {
  '/': ['dashboard', 'home', 'overview'],
  '/apps': ['apps', 'installations'],
  '/content': ['media', 'upload', 'images', 'videos'],
  '/devices': ['devices', 'screens', 'monitors'],
  '/schedules': ['schedules', 'timing'],
  '/groups': ['groups', 'collections'],
  '/analytics': ['analytics', 'engagement', 'visitors', 'dwell', 'reports'],
  '/alerts': ['alerts', 'notifications'],
  '/logs': ['logs', 'audit'],
  '/users': ['users', 'team'],
  '/recycle-bin': ['recycle', 'deleted', 'trash', 'restore'],
  '/settings': ['settings', 'config'],
  '/installation-guide': ['setup', 'guide', 'docs'],
};

/**
 * Longest-prefix match, so detail routes (/devices/:id, /apps/:id) inherit the
 * list's title rather than falling through to the product name.
 */
const TITLES: Array<[string, string]> = [
  ['/devices', 'Devices'],
  ['/groups', 'Groups'],
  ['/schedules', 'Schedules'],
  ['/apps', 'Apps'],
  ['/content', 'Media'],
  ['/analytics', 'Analytics'],
  ['/alerts', 'Alerts'],
  ['/logs', 'Logs'],
  ['/users', 'Users'],
  ['/settings', 'Settings'],
  ['/recycle-bin', 'Recycle Bin'],
  ['/installation-guide', 'Setup Guide'],
];

function titleFor(pathname: string): string {
  if (pathname === '/') return 'Dashboard';
  const hit = TITLES.filter(([p]) => pathname === p || pathname.startsWith(p + '/')).sort(
    (a, b) => b[0].length - a[0].length
  )[0];
  return hit ? hit[1] : 'Wipro Museum';
}

/** The one sanctioned shadow in this system — popovers only. */
const POPOVER: CSSProperties = {
  position: 'absolute',
  zIndex: 41,
  padding: 6,
  boxShadow: '0 8px 30px rgba(0,0,0,.18)',
};

const QUICK_LINKS = [
  { icon: Monitor, label: 'Devices', desc: 'Screens & monitors', to: '/devices' },
  { icon: FileImage, label: 'Media', desc: 'Files & uploads', to: '/content' },
  { icon: AppWindow, label: 'Apps', desc: 'Installations', to: '/apps' },
  { icon: Bell, label: 'Alerts', desc: 'Notifications', to: '/alerts' },
];

/* ── layout ─────────────────────────────────────────────────────────────── */

export function MainLayout() {
  const { user, logout } = useAuthStore();
  const { sites, activeSiteId, setSites, setActiveSite } = useSiteStore();
  const addToast = useToastStore((s) => s.addToast);
  const { theme, toggleTheme } = useThemeStore();

  const [navOpen, setNavOpen] = useState(false);
  const [alertCount, setAlertCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [siteOpen, setSiteOpen] = useState(false);
  const [siteCreateOpen, setSiteCreateOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const siteRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const preSearchPath = useRef<string | null>(null);

  const navigate = useNavigate();
  const loc = useLocation();

  useEffect(() => {
    api.get<Site[]>('/sites')
      .then((all) => {
        // Deleting a site is a soft delete (is_active=false) — a retired site
        // must not keep appearing in the switcher.
        const active = all.filter((s) => s.is_active !== false);
        setSites(active);
        if (active.length > 0 && !activeSiteId) setActiveSite(active[0].id);
      })
      .catch(() => addToast('error', 'Failed to load sites'));
  }, []);

  useEffect(() => {
    if (!activeSiteId) return;
    api.get<{ high: number; medium: number; low: number; critical: number }>(`/alerts/summary?site_id=${activeSiteId}`)
      .then((s) => setAlertCount(s.high + s.critical))
      .catch(() => {});
  }, [activeSiteId]);

  useEffect(() => adminWs.on('alert:created', () => setAlertCount((c) => c + 1)), []);

  // Click-outside for both popovers.
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setSearchOpen(false);
      if (siteRef.current && !siteRef.current.contains(e.target as Node)) setSiteOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        searchInputRef.current?.blur();
      }
    };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, []);

  const signOut = () => {
    logout();
    navigate('/login');
  };

  const allowed = useMemo(
    () =>
      NAV.map((g) => ({
        ...g,
        items: g.items.filter((i) => !i.roles || (user && i.roles.includes(user.role))),
      })).filter((g) => g.items.length > 0),
    [user]
  );

  const flatNav = useMemo(() => allowed.flatMap((g) => g.items), [allowed]);

  const searchResults = useMemo(() => {
    const s = searchQuery.trim().toLowerCase();
    if (!s) return [];
    return flatNav.filter(
      (i) => i.label.toLowerCase().includes(s) || (SEARCH_KEYWORDS[i.to] || []).some((k) => k.includes(s))
    );
  }, [searchQuery, flatNav]);

  /** Bold, not tinted: the old version used text-white on a white dropdown,
   *  which made the match invisible. */
  const highlightMatch = (text: string, query: string) => {
    if (!query.trim()) return text;
    const idx = text.toLowerCase().indexOf(query.toLowerCase());
    if (idx === -1) return text;
    return (
      <>
        {text.slice(0, idx)}
        <span style={{ fontWeight: 600, color: 'var(--text)' }}>{text.slice(idx, idx + query.length)}</span>
        {text.slice(idx + query.length)}
      </>
    );
  };

  const closeSearch = (restore: boolean) => {
    if (restore && preSearchPath.current && loc.pathname !== preSearchPath.current) {
      navigate(preSearchPath.current);
    }
    setSearchQuery('');
    setSearchOpen(false);
    searchInputRef.current?.blur();
    preSearchPath.current = null;
  };

  const goto = (to: string) => {
    navigate(to);
    setSearchQuery('');
    setSearchOpen(false);
    preSearchPath.current = null;
  };

  const activeSite = sites.find((s) => s.id === activeSiteId);
  const initial = user?.name?.charAt(0)?.toUpperCase() || '?';
  const canCreateSite = user?.role === 'super_admin';

  /** Push the new site into the store and switch to it, so it is usable at once. */
  const handleSiteCreated = (site: Site) => {
    setSites([site, ...sites]);
    setActiveSite(site.id);
    setSiteCreateOpen(false);
    setSiteOpen(false);
  };

  return (
    <div className="shell">
      <aside className={`sidebar ${navOpen ? 'open' : ''}`} onClick={() => setNavOpen(false)}>
        <div className="logo">
          <div className="row" style={{ gap: 10 }}>
            {/* Plate, not a filter — see .logo-plate in lightman.css. The mark
                is dark-inked and would vanish on the dark sidebar. */}
            <span className="logo-plate">
              <img src="/wipro-logo.png" alt="Wipro" style={{ height: 22, width: 'auto' }} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.2 }}>Wipro Museum</div>
              <div className="xs t2" style={{ lineHeight: 1.2 }}>Content Management</div>
            </div>
          </div>
        </div>

        {allowed.map((g) => (
          <div key={g.sec || 'root'}>
            {g.sec && <div className="nav-sec lbl">{g.sec}</div>}
            {g.items.map((it) => {
              const Icon = it.icon;
              return (
                <NavLink
                  key={it.to}
                  to={it.to}
                  end={it.to === '/'}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                >
                  <Icon />
                  <span>{it.label}</span>
                  {it.badge && alertCount > 0 && (
                    <span className="nb">{alertCount > 99 ? '99+' : alertCount}</span>
                  )}
                </NavLink>
              );
            })}
          </div>
        ))}

        <div className="xs t2" style={{ marginTop: 'auto', padding: '16px 20px 4px' }}>
          {activeSite?.name ?? '—'}
          <br />
          HiLight v{__APP_VERSION__} ({__GIT_HASH__})
        </div>
      </aside>

      {navOpen && <div className="nav-scrim" onClick={() => setNavOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <button className="btn sm mobile-menu-btn" onClick={() => setNavOpen(true)} aria-label="Menu">
            <Menu />
          </button>

          <h2 style={{ marginRight: 8, flexShrink: 0 }}>{titleFor(loc.pathname)}</h2>

          {/* search */}
          <div ref={searchRef} style={{ position: 'relative', flex: '1 1 240px', maxWidth: 420, minWidth: 0 }}>
            <Search
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-2)', pointerEvents: 'none' }}
            />
            <input
              ref={searchInputRef}
              className="input"
              style={{ paddingLeft: 32, paddingRight: 34 }}
              value={searchQuery}
              placeholder="Search…"
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => {
                setSearchOpen(true);
                if (!preSearchPath.current) preSearchPath.current = loc.pathname;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchResults.length > 0) goto(searchResults[0].to);
                if (e.key === 'Escape') closeSearch(true);
              }}
            />
            {searchQuery ? (
              <button
                onClick={() => closeSearch(true)}
                aria-label="Clear search"
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-2)', display: 'flex' }}
              >
                <X />
              </button>
            ) : (
              <kbd
                className="xs t2"
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', border: '1px solid var(--border)', borderRadius: 3, padding: '1px 5px' }}
              >
                ⌘K
              </kbd>
            )}

            {searchOpen && (
              <div className="card" style={{ ...POPOVER, top: '100%', left: 0, right: 0, marginTop: 4 }}>
                {!searchQuery.trim() ? (
                  <>
                    <div className="lbl" style={{ padding: '6px 8px' }}>Quick links</div>
                    {QUICK_LINKS.map((h) => (
                      <button key={h.to} className="nav-item" style={{ width: '100%', padding: '7px 8px', border: 'none', background: 'none', textAlign: 'left' }} onClick={() => goto(h.to)}>
                        <h.icon />
                        <span>
                          {h.label}
                          <span className="xs t2" style={{ display: 'block' }}>{h.desc}</span>
                        </span>
                      </button>
                    ))}
                  </>
                ) : searchResults.length > 0 ? (
                  searchResults.map((it) => (
                    <button key={it.to} className="nav-item" style={{ width: '100%', padding: '7px 8px', border: 'none', background: 'none', textAlign: 'left' }} onClick={() => goto(it.to)}>
                      <it.icon />
                      <span>{highlightMatch(it.label, searchQuery.trim())}</span>
                      {loc.pathname === it.to && <span className="xs t2" style={{ marginLeft: 'auto' }}>Current</span>}
                    </button>
                  ))
                ) : (
                  <div className="sm t2" style={{ padding: '16px 8px', textAlign: 'center' }}>
                    No results for “{searchQuery}”
                  </div>
                )}
              </div>
            )}
          </div>

          {/* site switcher */}
          {sites.length > 0 && (
            <div ref={siteRef} style={{ position: 'relative', flexShrink: 0 }}>
              <button className="btn sm" onClick={() => setSiteOpen((o) => !o)} style={{ maxWidth: 220 }} aria-haspopup="true" aria-expanded={siteOpen}>
                <MapPin />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {activeSite?.name ?? 'Select site'}
                </span>
                <ChevronDown />
              </button>
              {siteOpen && (
                <div className="card" style={{ ...POPOVER, top: '100%', right: 0, marginTop: 4, minWidth: 240 }}>
                  <div className="lbl" style={{ padding: '6px 8px' }}>Site</div>
                  <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                    {sites.map((s) => (
                      <button
                        key={s.id}
                        className="nav-item"
                        style={{ width: '100%', padding: '7px 8px', border: 'none', textAlign: 'left', background: s.id === activeSiteId ? 'var(--surface-1)' : 'none' }}
                        onClick={() => {
                          setActiveSite(s.id);
                          setSiteOpen(false);
                        }}
                      >
                        <MapPin />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</span>
                        {s.id === activeSiteId && <span className="xs t2" style={{ marginLeft: 'auto' }}>Active</span>}
                      </button>
                    ))}
                  </div>
                  {canCreateSite && (
                    <>
                      <div style={{ borderTop: '1px solid var(--border)', margin: '6px 0' }} />
                      <button
                        className="nav-item"
                        style={{ width: '100%', padding: '7px 8px', border: 'none', background: 'none', textAlign: 'left', color: 'var(--info)' }}
                        onClick={() => setSiteCreateOpen(true)}
                      >
                        <Plus />
                        <span>New site</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="row" style={{ marginLeft: 'auto', gap: 8, flexShrink: 0 }}>
            <button
              className="btn sm"
              onClick={() => navigate('/alerts')}
              title="Alerts"
              aria-label="Alerts"
              style={{ position: 'relative' }}
            >
              <Bell />
              {alertCount > 0 && <span className="nb" style={{ marginLeft: 2 }}>{alertCount > 99 ? '99+' : alertCount}</span>}
            </button>

            <button
              className="btn sm"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun /> : <Moon />}
            </button>

            <div className="avatar" title={`${user?.name ?? 'User'} · ${user?.role?.replace('_', ' ') ?? ''}`}>
              {initial}
            </div>

            <button className="btn sm" onClick={signOut} title="Sign out" aria-label="Sign out">
              <LogOut />
            </button>
          </div>
        </header>

        {/* Remounts on site switch so page-local state never carries across
            exhibitions — a filter set for one site is meaningless in another. */}
        <main className="content" key={activeSiteId ?? 'none'}>
          {/* resetKey clears a caught error as soon as you navigate away, so a
              broken page never strands the whole shell. */}
          <ErrorBoundary variant="route" resetKey={loc.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>

        {siteCreateOpen && (
          <SiteCreateDialog onClose={() => setSiteCreateOpen(false)} onCreated={handleSiteCreated} />
        )}
      </div>
    </div>
  );
}
