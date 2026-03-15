import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { useThemeStore } from '../stores/theme';
import { api } from '../lib/api';
import { useEffect, useState } from 'react';
import type { Site } from '../lib/types';
import { adminWs } from '../lib/ws';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  Monitor,
  AppWindow,
  FileImage,
  ListMusic,
  Landmark,
  Clock,
  Map,
  Group,
  Bell,
  ScrollText,
  Users,
  Settings,
  BookOpen,
  LogOut,
  Menu,
  X,
  ChevronDown,
  Sun,
  Moon,
  Search,
} from 'lucide-react';
import clsx from 'clsx';

interface NavItem {
  to: string;
  icon: typeof LayoutDashboard;
  label: string;
  roles?: string[];
}

const navItems: NavItem[] = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/apps', icon: AppWindow, label: 'Apps' },
  { to: '/content', icon: FileImage, label: 'Media' },
  { to: '/playlists', icon: ListMusic, label: 'Playlists' },
  { to: '/exhibitions', icon: Landmark, label: 'Exhibitions' },
  { to: '/devices', icon: Monitor, label: 'Devices' },
  { to: '/schedules', icon: Clock, label: 'Schedules' },
  { to: '/map', icon: Map, label: 'Floor Map' },
  { to: '/groups', icon: Group, label: 'Groups' },
  { to: '/alerts', icon: Bell, label: 'Alerts' },
  { to: '/logs', icon: ScrollText, label: 'Logs' },
  { to: '/users', icon: Users, label: 'Users', roles: ['super_admin'] },
  { to: '/settings', icon: Settings, label: 'Settings', roles: ['super_admin', 'site_admin'] },
  { to: '/installation-guide', icon: BookOpen, label: 'Setup Guide', roles: ['super_admin', 'site_admin'] },
];

export function MainLayout() {
  const { user, logout } = useAuthStore();
  const { sites, activeSiteId, setSites, setActiveSite } = useSiteStore();
  const addToast = useToastStore((s) => s.addToast);
  const { theme, toggleTheme } = useThemeStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [alertCount, setAlertCount] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();

  // Fetch sites
  useEffect(() => {
    api.get<Site[]>('/sites').then(setSites).catch(() => {
      addToast('error', 'Failed to load sites');
    });
  }, []);

  // Fetch unacknowledged alert count
  useEffect(() => {
    if (!activeSiteId) return;
    api
      .get<{ high: number; medium: number; low: number; critical: number }>(
        `/alerts/summary?site_id=${activeSiteId}`
      )
      .then((summary) => {
        setAlertCount(summary.high + summary.critical);
      })
      .catch(() => {});
  }, [activeSiteId]);

  // Listen for new alerts
  useEffect(() => {
    const unsub = adminWs.on('alert:created', () => {
      setAlertCount((c) => c + 1);
    });
    return unsub;
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const filteredNavItems = navItems.filter((item) => {
    if (!item.roles) return true;
    return user && item.roles.includes(user.role);
  });

  return (
    <div className="min-h-screen page-bg">
      {/* ========== TOP NAV BAR — Bryzos style ========== */}
      <header className="sticky top-0 z-50">
        <div className="mx-auto max-w-[1600px] px-4 lg:px-6 pt-3">
          <div
            className="flex items-center h-14 px-4 lg:px-6 rounded-2xl"
            style={{
              background: 'var(--header-bg)',
              backdropFilter: 'blur(24px)',
              WebkitBackdropFilter: 'blur(24px)',
              border: '1px solid var(--header-border)',
              boxShadow: '0 2px 16px rgba(0,0,0,0.06)',
            }}
          >
            {/* Left: Logo + Role */}
            <div className="flex items-center gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-primary-500 to-primary-400 flex items-center justify-center shadow-lg shadow-primary-500/20">
                  <span className="text-white text-sm font-bold">L</span>
                </div>
                <span className="text-base font-bold tracking-wider text-surface-900 hidden sm:block">
                  LIGHTMAN
                </span>
              </div>

              {/* Site selector pill */}
              {sites.length > 0 && (
                <div className="relative ml-2">
                  <select
                    value={activeSiteId || ''}
                    onChange={(e) => setActiveSite(e.target.value)}
                    className="appearance-none bg-surface-900 text-white text-xs font-semibold uppercase tracking-wider rounded-full px-4 py-1.5 pr-7 focus:outline-none focus:ring-2 focus:ring-primary-500/30 cursor-pointer"
                  >
                    {sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-3 w-3 text-white/60 pointer-events-none" />
                </div>
              )}
            </div>

            {/* Center: Icon navigation — Bryzos style with labels */}
            <nav className="hidden lg:flex items-center mx-auto">
              <div
                className="flex items-center gap-0.5 px-2 py-1.5 rounded-2xl"
                style={{
                  background: 'var(--nav-pill-bg)',
                  border: '1px solid var(--nav-pill-border)',
                }}
              >
                {filteredNavItems.map((item) => {
                  const isActive =
                    item.to === '/'
                      ? location.pathname === '/'
                      : location.pathname.startsWith(item.to);
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className="relative"
                    >
                      <div
                        className={clsx(
                          'flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-xl transition-all duration-200 min-w-[52px]',
                          isActive
                            ? 'bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shadow-md'
                            : 'text-[var(--nav-inactive-text)] hover:text-surface-900 hover:bg-surface-200/50'
                        )}
                      >
                        <item.icon className="h-5 w-5" />
                        <span className="text-[8px] font-semibold uppercase tracking-wider leading-none whitespace-nowrap">
                          {item.label}
                        </span>
                        {item.to === '/alerts' && alertCount > 0 && (
                          <span className="absolute -top-1 -right-1 h-4 w-4 bg-red-500 text-white text-[8px] rounded-full flex items-center justify-center font-bold">
                            {alertCount > 9 ? '9+' : alertCount}
                          </span>
                        )}
                      </div>
                    </NavLink>
                  );
                })}
              </div>
            </nav>

            {/* Right: User section */}
            <div className="flex items-center gap-2 shrink-0 ml-auto lg:ml-0">
              {/* Theme toggle */}
              <button
                onClick={toggleTheme}
                className="h-9 w-9 rounded-xl flex items-center justify-center text-surface-400 hover:text-surface-700 hover:bg-surface-200/50 transition-all"
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              {/* User name */}
              <span className="text-sm font-medium text-surface-700 hidden md:block">
                {user?.name?.split(' ').map(n => n[0]).join('').toUpperCase() || ''}
                <span className="ml-1 text-surface-400 font-normal">
                  {user?.name?.split(' ')[0] || ''}
                </span>
              </span>

              {/* Avatar */}
              <div className="h-9 w-9 rounded-full bg-gradient-to-br from-primary-400 to-primary-600 flex items-center justify-center text-sm font-semibold text-white shadow-md shadow-primary-500/20 cursor-pointer">
                {user?.name?.charAt(0)?.toUpperCase() || '?'}
              </div>

              {/* Logout / Settings gear */}
              <button
                onClick={handleLogout}
                className="h-9 w-9 rounded-xl flex items-center justify-center text-surface-400 hover:text-surface-700 hover:bg-surface-200/50 transition-all"
                title="Logout"
              >
                <LogOut className="h-4 w-4" />
              </button>

              {/* Mobile menu toggle */}
              <button
                className="lg:hidden h-9 w-9 rounded-xl flex items-center justify-center text-surface-500 hover:text-surface-700 hover:bg-surface-200/50 transition-all"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              >
                {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Search bar below nav */}
        <div className="mx-auto max-w-[1600px] px-4 lg:px-6 mt-3">
          <div
            className="flex items-center gap-3 h-12 px-5 rounded-2xl"
            style={{
              background: 'var(--glass-bg)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              border: '1px solid var(--glass-border)',
            }}
          >
            <Search className="h-4 w-4 text-surface-400 shrink-0" />
            <input
              type="text"
              placeholder="Search for devices, content, apps..."
              className="flex-1 bg-transparent text-sm text-surface-700 placeholder:text-surface-400 focus:outline-none"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const val = (e.target as HTMLInputElement).value.trim().toLowerCase();
                  if (val) {
                    // Simple navigation based on search keywords
                    if (val.includes('device')) navigate('/devices');
                    else if (val.includes('app')) navigate('/apps');
                    else if (val.includes('content') || val.includes('media')) navigate('/content');
                    else if (val.includes('playlist')) navigate('/playlists');
                    else if (val.includes('schedule')) navigate('/schedules');
                    else if (val.includes('alert')) navigate('/alerts');
                    else if (val.includes('user')) navigate('/users');
                    else if (val.includes('setting')) navigate('/settings');
                    else if (val.includes('log')) navigate('/logs');
                    else if (val.includes('map')) navigate('/map');
                    else if (val.includes('group')) navigate('/groups');
                    else if (val.includes('exhibit')) navigate('/exhibitions');
                  }
                }
              }}
            />
            <kbd className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-200/50 text-surface-400 text-[10px] font-medium border border-surface-200">
              ⌘K
            </kbd>
          </div>
        </div>
      </header>

      {/* ========== MOBILE NAV DRAWER ========== */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/30 backdrop-blur-sm z-40 lg:hidden"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="fixed top-20 left-4 right-4 z-50 lg:hidden rounded-2xl p-4 max-h-[70vh] overflow-auto"
              style={{
                background: 'var(--card-bg-solid)',
                border: '1px solid var(--glass-border)',
                boxShadow: '0 16px 48px rgba(0,0,0,0.12)',
              }}
            >
              <div className="grid grid-cols-3 gap-2">
                {filteredNavItems.map((item) => {
                  const isActive =
                    item.to === '/'
                      ? location.pathname === '/'
                      : location.pathname.startsWith(item.to);
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className={clsx(
                        'flex flex-col items-center gap-1.5 px-3 py-3 rounded-xl text-xs font-medium transition-all',
                        isActive
                          ? 'bg-primary-500/10 text-primary-600'
                          : 'text-surface-500 hover:bg-surface-100 hover:text-surface-700'
                      )}
                    >
                      <item.icon className="h-5 w-5" />
                      {item.label}
                    </NavLink>
                  );
                })}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ========== PAGE CONTENT ========== */}
      <main className="mx-auto max-w-[1600px] px-4 lg:px-6 py-6">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        >
          <Outlet />
        </motion.div>
      </main>
    </div>
  );
}
