import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { useThemeStore } from '../stores/theme';
import { api } from '../lib/api';
import { useEffect, useState, useRef, useMemo } from 'react';
import type { Site } from '../lib/types';
import { adminWs } from '../lib/ws';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard, Monitor, AppWindow, FileImage, ListMusic, Landmark,
  Clock, Map, Group, Bell, ScrollText, Users, Settings, BookOpen,
  LogOut, Menu, X, Sun, Moon, Search, ChevronsLeft, ChevronsRight, Trash2,
  ChevronDown, MapPin, FileUp,
} from 'lucide-react';
import clsx from 'clsx';

/* ── nav config ── */

interface NavItem { to: string; icon: typeof LayoutDashboard; label: string; roles?: string[]; section?: string }

const navItems: NavItem[] = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard', section: 'Main' },
  { to: '/apps', icon: AppWindow, label: 'Apps', section: 'Main' },
  { to: '/content', icon: FileImage, label: 'Media', section: 'Main' },
  { to: '/playlists', icon: ListMusic, label: 'Playlists', section: 'Main' },
  { to: '/exhibitions', icon: Landmark, label: 'Exhibitions', section: 'Content' },
  { to: '/devices', icon: Monitor, label: 'Devices', section: 'Content' },
  { to: '/schedules', icon: Clock, label: 'Schedules', section: 'Content' },
  { to: '/map', icon: Map, label: 'Floor Map', section: 'Content' },
  { to: '/groups', icon: Group, label: 'Groups', section: 'Content' },
  { to: '/alerts', icon: Bell, label: 'Alerts', section: 'System' },
  { to: '/logs', icon: ScrollText, label: 'Logs', section: 'System' },
  { to: '/users', icon: Users, label: 'Users', roles: ['super_admin'], section: 'System' },
  { to: '/recycle-bin', icon: Trash2, label: 'Recycle Bin', section: 'System' },
  { to: '/settings', icon: Settings, label: 'Settings', roles: ['super_admin', 'site_admin'], section: 'System' },
  { to: '/imports', icon: FileUp, label: 'IP / Patent Import', roles: ['super_admin', 'site_admin'], section: 'System' },
  { to: '/installation-guide', icon: BookOpen, label: 'Setup Guide', roles: ['super_admin', 'site_admin'], section: 'System' },
];

/* ── layout ── */

export function MainLayout() {
  const { user, logout } = useAuthStore();
  const { sites, activeSiteId, setSites, setActiveSite } = useSiteStore();
  const addToast = useToastStore((s) => s.addToast);
  const { theme, toggleTheme } = useThemeStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [alertCount, setAlertCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [siteDropOpen, setSiteDropOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const siteDropRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const preSearchPath = useRef<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  // fetch sites
  useEffect(() => {
    api.get<Site[]>('/sites').then((s) => {
      setSites(s);
      if (s.length > 0 && !activeSiteId) setActiveSite(s[0].id);
    }).catch(() => addToast('error', 'Failed to load sites'));
  }, []);

  // alert count
  useEffect(() => {
    if (!activeSiteId) return;
    api.get<{ high: number; medium: number; low: number; critical: number }>(`/alerts/summary?site_id=${activeSiteId}`)
      .then((s) => setAlertCount(s.high + s.critical)).catch(() => {});
  }, [activeSiteId]);

  useEffect(() => { const u = adminWs.on('alert:created', () => setAlertCount(c => c + 1)); return u; }, []);

  // search click-outside
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setSearchOpen(false);
      if (siteDropRef.current && !siteDropRef.current.contains(e.target as Node)) setSiteDropOpen(false);
    };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, []);

  // ctrl+k
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); searchInputRef.current?.focus(); setSearchOpen(true); }
      if (e.key === 'Escape') { setSearchOpen(false); searchInputRef.current?.blur(); }
    };
    document.addEventListener('keydown', h); return () => document.removeEventListener('keydown', h);
  }, []);

  const handleLogout = () => { logout(); navigate('/login'); };

  const filtered = navItems.filter(i => !i.roles || (user && i.roles.includes(user.role)));

  // search
  const searchKeywords: Record<string, string[]> = {
    '/': ['dashboard','home','overview'], '/apps': ['apps','installations'], '/content': ['media','upload','images','videos'],
    '/playlists': ['playlists','queue'], '/exhibitions': ['exhibitions','gallery'], '/devices': ['devices','screens','monitors'],
    '/schedules': ['schedules','timing'], '/map': ['floor map','layout'], '/groups': ['groups','collections'],
    '/alerts': ['alerts','notifications'], '/logs': ['logs','audit'], '/users': ['users','team'],
    '/settings': ['settings','config'], '/installation-guide': ['setup','guide','docs'],
    '/imports': ['import','csv','patents','ip assets','portfolio','dashboard'],
  };

  const searchResults = useMemo(() => {
    const s = searchQuery.trim().toLowerCase();
    if (!s) return [];
    return filtered.filter(i => i.label.toLowerCase().includes(s) || (searchKeywords[i.to] || []).some(k => k.includes(s)));
  }, [searchQuery, filtered]);

  const highlightMatch = (text: string, query: string) => {
    if (!query.trim()) return text;
    const idx = text.toLowerCase().indexOf(query.toLowerCase());
    if (idx === -1) return text;
    return <>{text.slice(0, idx)}<span className="text-white font-semibold">{text.slice(idx, idx + query.length)}</span>{text.slice(idx + query.length)}</>;
  };

  // group nav items by section
  const sections = useMemo(() => {
    const map: Record<string, NavItem[]> = {};
    filtered.forEach(i => { const s = i.section || 'Other'; (map[s] ||= []).push(i); });
    return Object.entries(map);
  }, [filtered]);

  const activeSite = sites.find(s => s.id === activeSiteId);

  const sideW = collapsed ? 'w-[68px]' : 'w-[240px]';
  const mlVal = collapsed ? 'lg:ml-[68px]' : 'lg:ml-[240px]';

  return (
    <div className="min-h-screen page-bg flex">

      {/* ══════ SIDEBAR ══════ */}
      <aside className={clsx(
        'hidden lg:flex flex-col fixed top-0 left-0 h-screen z-40 transition-all duration-200',
        sideW,
      )} style={{ background: 'linear-gradient(180deg, #2a1f1a 0%, #1a1210 100%)' }}>

        {/* logo */}
        <div className={clsx('flex items-center shrink-0 h-[64px] px-4', collapsed ? 'justify-center' : 'gap-3')}>
          <div className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'linear-gradient(135deg, #c2185b, #9c27b0)', boxShadow: '0 4px 12px rgba(194, 24, 91, 0.3)' }}>
            <span className="text-white text-[15px] font-bold">W</span>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-[16px] font-semibold text-white leading-tight truncate">Wipro Museum</div>
              <div className="text-[11px] font-medium leading-tight truncate" style={{ color: '#c9a84c' }}>Content Management</div>
            </div>
          )}
        </div>

        {/* nav */}
        <nav className="flex-1 overflow-y-auto px-2 py-2">
          {sections.map(([section, items], si) => (
            <div key={section}>
              {!collapsed && si > 0 && (
                <div className="px-3 pt-5 pb-2">
                  <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: 'rgba(201, 168, 76, 0.7)' }}>{section}</span>
                </div>
              )}
              {collapsed && si > 0 && <div className="my-2 mx-2 border-t border-white/5" />}
              {items.map(item => {
                const active = item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to);
                return (
                  <NavLink key={item.to} to={item.to} title={collapsed ? item.label : undefined}>
                    <div className={clsx(
                      'flex items-center gap-2.5 rounded-xl transition-all duration-150 mb-0.5',
                      collapsed ? 'justify-center h-11 w-11 mx-auto' : 'px-3 h-10',
                      active
                        ? 'text-white'
                        : 'text-white/50 hover:text-white/80 hover:bg-white/5',
                    )} style={active ? { background: 'linear-gradient(135deg, rgba(194, 24, 91, 0.25), rgba(156, 39, 176, 0.15))', boxShadow: '0 2px 8px rgba(194, 24, 91, 0.15)' } : undefined}>
                      <item.icon className="h-[18px] w-[18px] shrink-0" />
                      {!collapsed && <span className="text-[14px] font-medium truncate">{item.label}</span>}
                      {item.to === '/alerts' && alertCount > 0 && (
                        <span className={clsx(
                          'bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center',
                          collapsed ? 'absolute -top-0.5 -right-0.5 h-4 w-4' : 'ml-auto h-5 min-w-5 px-1',
                        )}>{alertCount > 9 ? '9+' : alertCount}</span>
                      )}
                    </div>
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        {/* footer */}
        <div className="shrink-0 px-2 py-3 border-t border-white/[0.06]">
          <button
            onClick={() => setCollapsed(!collapsed)}
            className={clsx(
              'flex items-center gap-2.5 w-full rounded-xl h-9 text-white/40 hover:text-white/70 hover:bg-white/5 transition-all',
              collapsed ? 'justify-center' : 'px-3',
            )}
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
            {!collapsed && <span className="text-sm">Collapse</span>}
          </button>

          {!collapsed && (
            <div className="flex items-center gap-2.5 px-3 py-2.5 mt-1 rounded-xl" style={{ background: 'rgba(201, 168, 76, 0.08)', border: '1px solid rgba(201, 168, 76, 0.1)' }}>
              <div className="h-9 w-9 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0" style={{ background: 'linear-gradient(135deg, #c2185b, #9c27b0)' }}>
                {user?.name?.charAt(0)?.toUpperCase() || '?'}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-white/80 truncate">{user?.name || 'User'}</div>
                <div className="text-xs text-white/35 truncate">{user?.email || ''}</div>
              </div>
            </div>
          )}

          {!collapsed && (
            <div className="px-3 pt-1 pb-0.5 text-center">
              <span className="text-[10px] text-white/20 font-mono">LIGHTMAN v{__APP_VERSION__} ({__GIT_HASH__})</span>
            </div>
          )}
        </div>
      </aside>

      {/* ══════ MAIN ══════ */}
      <div className={clsx('flex-1 flex flex-col min-h-screen transition-all duration-200', mlVal)}>

        {/* ── header ── */}
        <header className="sticky top-0 z-30 h-[60px] flex items-center px-4 lg:px-6 border-b" style={{ background: 'var(--header-bg)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', borderColor: 'var(--header-border)' }}>

          {/* mobile toggle */}
          <button className="lg:hidden h-9 w-9 rounded-xl flex items-center justify-center text-surface-500 hover:bg-surface-100 mr-2" onClick={() => setMobileOpen(!mobileOpen)}>
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          {/* mobile logo */}
          <div className="flex lg:hidden items-center gap-2 mr-3">
            <div className="h-8 w-8 rounded-lg flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #c2185b, #9c27b0)' }}>
              <span className="text-white text-[13px] font-bold">W</span>
            </div>
            <span className="text-base font-semibold text-surface-900">Wipro Museum</span>
          </div>

          {/* search */}
          <div className="flex-1 max-w-md relative" ref={searchRef}>
            <div className={clsx(
              'flex items-center gap-2.5 h-10 px-3.5 rounded-xl border transition-colors text-sm',
              searchOpen ? 'border-primary-400 ring-1 ring-primary-400/20 bg-white' : 'border-surface-200 bg-surface-100 hover:bg-surface-200',
            )}>
              <Search className="h-4 w-4 text-surface-400 shrink-0" />
              <input
                ref={searchInputRef} value={searchQuery}
                onChange={e => { setSearchQuery(e.target.value); setSearchOpen(true); }}
                onFocus={() => { setSearchOpen(true); if (!preSearchPath.current) preSearchPath.current = location.pathname; }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && searchResults.length > 0) { navigate(searchResults[0].to); setSearchQuery(''); setSearchOpen(false); searchInputRef.current?.blur(); preSearchPath.current = null; }
                  if (e.key === 'Escape') { if (searchQuery && preSearchPath.current && location.pathname !== preSearchPath.current) navigate(preSearchPath.current); setSearchQuery(''); setSearchOpen(false); searchInputRef.current?.blur(); preSearchPath.current = null; }
                }}
                placeholder="Search... (Ctrl+K)" className="flex-1 bg-transparent text-surface-800 placeholder:text-surface-400 focus:outline-none"
              />
              {searchQuery ? (
                <button onClick={() => { setSearchQuery(''); setSearchOpen(false); searchInputRef.current?.blur(); if (preSearchPath.current && location.pathname !== preSearchPath.current) navigate(preSearchPath.current); preSearchPath.current = null; }} className="text-surface-400 hover:text-surface-600"><X className="h-3.5 w-3.5" /></button>
              ) : (
                <kbd className="hidden sm:inline text-[11px] text-surface-400 bg-surface-100 border border-surface-200 px-1.5 py-0.5 rounded">⌘K</kbd>
              )}
            </div>

            {/* dropdown */}
            <AnimatePresence>
              {searchOpen && (
                <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.12 }}
                  className="absolute top-full left-0 right-0 mt-1 rounded-2xl bg-white border border-surface-200 shadow-lg shadow-black/8 overflow-hidden z-50"
                >
                  {!searchQuery.trim() ? (
                    <div className="py-1.5">
                      <div className="px-3 py-2 text-xs font-semibold text-surface-400 uppercase tracking-wider">Quick links</div>
                      {[
                        { icon: Monitor, label: 'Devices', desc: 'Screens & monitors', to: '/devices' },
                        { icon: FileImage, label: 'Media', desc: 'Files & uploads', to: '/content' },
                        { icon: AppWindow, label: 'Apps', desc: 'Installations', to: '/apps' },
                        { icon: Bell, label: 'Alerts', desc: 'Notifications', to: '/alerts' },
                      ].map(h => (
                        <button key={h.to} onClick={() => { navigate(h.to); setSearchQuery(''); setSearchOpen(false); }} className="flex items-center gap-2.5 w-full px-3 py-2.5 text-left hover:bg-surface-100 transition-colors">
                          <h.icon className="h-4.5 w-4.5 text-surface-400" />
                          <div><div className="text-sm text-surface-700">{h.label}</div><div className="text-xs text-surface-400">{h.desc}</div></div>
                        </button>
                      ))}
                    </div>
                  ) : searchResults.length > 0 ? (
                    <div className="py-1.5">
                      {searchResults.map(item => (
                        <button key={item.to} onClick={() => { navigate(item.to); setSearchQuery(''); setSearchOpen(false); }} className="flex items-center gap-2.5 w-full px-3 py-2.5 text-left hover:bg-surface-100 transition-colors">
                          <item.icon className="h-4.5 w-4.5 text-surface-400" />
                          <span className="text-sm text-surface-600">{highlightMatch(item.label, searchQuery.trim())}</span>
                          {location.pathname === item.to && <span className="ml-auto text-xs text-primary-500 font-medium">Current</span>}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="py-6 text-center">
                      <div className="text-sm text-surface-400">No results for "<span className="text-surface-600">{searchQuery}</span>"</div>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* site selector */}
          {sites.length > 0 && (
            <div className="relative ml-3" ref={siteDropRef}>
              <button
                onClick={() => setSiteDropOpen(!siteDropOpen)}
                className={clsx(
                  'flex items-center gap-2 h-8 px-3 rounded-lg border text-[13px] font-medium transition-colors',
                  siteDropOpen
                    ? 'border-primary-400 ring-1 ring-primary-400/20 bg-white text-surface-800'
                    : 'border-surface-200 bg-surface-50 hover:bg-surface-100 text-surface-700',
                )}
              >
                <MapPin className="h-3.5 w-3.5 text-surface-400 shrink-0" />
                <span className="truncate max-w-[140px]">{activeSite?.name || 'Select site'}</span>
                <ChevronDown className={clsx('h-3.5 w-3.5 text-surface-400 transition-transform', siteDropOpen && 'rotate-180')} />
              </button>
              <AnimatePresence>
                {siteDropOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.12 }}
                    className="absolute top-full right-0 mt-1 min-w-[200px] rounded-xl bg-white border border-surface-200 shadow-lg shadow-black/8 overflow-hidden z-50"
                  >
                    <div className="px-3 py-2 border-b border-surface-100">
                      <span className="text-xs font-medium text-surface-400 uppercase tracking-wider">Sites</span>
                    </div>
                    <div className="py-1 max-h-[240px] overflow-y-auto">
                      {sites.map(s => (
                        <button
                          key={s.id}
                          onClick={() => { setActiveSite(s.id); setSiteDropOpen(false); }}
                          className={clsx(
                            'flex items-center gap-2.5 w-full px-3 py-2 text-left text-[13px] transition-colors',
                            s.id === activeSiteId
                              ? 'bg-primary-50 text-primary-700 font-medium'
                              : 'text-surface-600 hover:bg-surface-50',
                          )}
                        >
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{s.name}</span>
                          {s.id === activeSiteId && (
                            <span className="ml-auto text-[11px] text-primary-500 font-medium">Active</span>
                          )}
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* right */}
          <div className="flex items-center gap-1 ml-auto pl-3">
            <button onClick={toggleTheme} className="h-9 w-9 rounded-xl flex items-center justify-center text-surface-400 hover:text-surface-700 hover:bg-surface-100 transition-all" title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
              {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
            <button onClick={() => navigate('/alerts')} className="relative h-9 w-9 rounded-xl flex items-center justify-center text-surface-400 hover:text-surface-700 hover:bg-surface-100 transition-all" title="Alerts">
              <Bell className="h-[18px] w-[18px]" />
              {alertCount > 0 && <span className="absolute top-1 right-1 h-2 w-2 bg-red-500 rounded-full ring-2 ring-white" />}
            </button>
            <div className="w-px h-5 bg-surface-200 mx-1.5 hidden sm:block" />
            <div className="hidden sm:flex items-center gap-2.5">
              <div className="text-right">
                <div className="text-sm font-semibold text-surface-800 leading-tight">{user?.name || 'User'}</div>
                <div className="text-[11px] text-surface-400 leading-tight capitalize">{user?.role?.replace('_', ' ') || ''}</div>
              </div>
              <div className="h-9 w-9 rounded-full flex items-center justify-center text-sm font-bold text-white" style={{ background: 'linear-gradient(135deg, #c2185b, #9c27b0)' }}>
                {user?.name?.charAt(0)?.toUpperCase() || '?'}
              </div>
            </div>
            <button onClick={handleLogout} className="h-9 w-9 rounded-xl flex items-center justify-center text-surface-400 hover:text-red-500 hover:bg-red-50 transition-all ml-1" title="Logout">
              <LogOut className="h-[18px] w-[18px]" />
            </button>
          </div>
        </header>

        {/* ── mobile drawer ── */}
        <AnimatePresence>
          {mobileOpen && (
            <>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/40 z-40 lg:hidden" onClick={() => setMobileOpen(false)} />
              <motion.div initial={{ x: -260 }} animate={{ x: 0 }} exit={{ x: -260 }} transition={{ duration: 0.2 }} className="fixed top-0 left-0 bottom-0 w-[260px] z-50 lg:hidden overflow-y-auto" style={{ background: 'linear-gradient(180deg, #2a1f1a 0%, #1a1210 100%)' }}>
                <div className="flex items-center gap-3 h-[60px] px-4 border-b border-white/[0.06]">
                  <div className="h-9 w-9 rounded-xl flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #c2185b, #9c27b0)' }}><span className="text-white text-[15px] font-bold">W</span></div>
                  <div><div className="text-base font-semibold text-white">Wipro Museum</div><div className="text-[11px] font-medium" style={{ color: '#c9a84c' }}>Content Management</div></div>
                  <button onClick={() => setMobileOpen(false)} className="ml-auto h-8 w-8 rounded-lg flex items-center justify-center text-white/40 hover:text-white/70 hover:bg-white/5"><X className="h-4 w-4" /></button>
                </div>
                <nav className="px-2 py-3">
                  {sections.map(([section, items], si) => (
                    <div key={section}>
                      {si > 0 && <div className="px-3 pt-5 pb-2"><span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: 'rgba(201, 168, 76, 0.7)' }}>{section}</span></div>}
                      {items.map(item => {
                        const active = item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to);
                        return (
                          <NavLink key={item.to} to={item.to} onClick={() => setMobileOpen(false)}>
                            <div className={clsx('flex items-center gap-2.5 px-3 h-10 rounded-xl mb-0.5 transition-all', active ? 'text-white' : 'text-white/50 hover:text-white/80 hover:bg-white/5')} style={active ? { background: 'linear-gradient(135deg, rgba(194, 24, 91, 0.25), rgba(156, 39, 176, 0.15))' } : undefined}>
                              <item.icon className="h-5 w-5" />
                              <span className="text-[15px] font-medium">{item.label}</span>
                              {item.to === '/alerts' && alertCount > 0 && <span className="ml-auto h-5 min-w-5 px-1 bg-red-500 text-white text-[11px] font-bold rounded-full flex items-center justify-center">{alertCount > 9 ? '9+' : alertCount}</span>}
                            </div>
                          </NavLink>
                        );
                      })}
                    </div>
                  ))}
                </nav>
                <div className="border-t border-white/[0.06] px-3 py-3 mt-auto">
                  <div className="flex items-center gap-2.5 mb-2">
                    <div className="h-9 w-9 rounded-full flex items-center justify-center text-sm font-bold text-white" style={{ background: 'linear-gradient(135deg, #c2185b, #9c27b0)' }}>{user?.name?.charAt(0)?.toUpperCase() || '?'}</div>
                    <div><div className="text-sm font-medium text-white/80 truncate">{user?.name || 'User'}</div><div className="text-xs text-white/35 truncate capitalize">{user?.role?.replace('_', ' ') || ''}</div></div>
                  </div>
                  <button onClick={handleLogout} className="flex items-center gap-2.5 w-full px-3 py-2 rounded-lg text-red-400 hover:bg-white/5 text-sm font-medium transition-all">
                    <LogOut className="h-4 w-4" /> Logout
                  </button>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* ── page content ── */}
        <main className="flex-1 p-4 lg:p-6 lg:p-8">
          <motion.div key={location.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
            <Outlet />
          </motion.div>
        </main>
      </div>
    </div>
  );
}
