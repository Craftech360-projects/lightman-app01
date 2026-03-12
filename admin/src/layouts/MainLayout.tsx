import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { useEffect, useState } from 'react';
import type { Site } from '../lib/types';
import { adminWs } from '../lib/ws';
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
  LogOut,
  Menu,
  X,
  ChevronDown,
} from 'lucide-react';
import clsx from 'clsx';

interface NavItem {
  to: string;
  icon: typeof LayoutDashboard;
  label: string;
  roles?: string[];
}

interface NavSection {
  title?: string;
  items: NavItem[];
}

const navSections: NavSection[] = [
  {
    items: [
      { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
    ],
  },
  {
    title: 'Content',
    items: [
      { to: '/apps', icon: AppWindow, label: 'Apps' },
      { to: '/content', icon: FileImage, label: 'Media' },
      { to: '/playlists', icon: ListMusic, label: 'Playlists' },
      { to: '/exhibitions', icon: Landmark, label: 'Exhibitions' },
    ],
  },
  {
    title: 'Operations',
    items: [
      { to: '/devices', icon: Monitor, label: 'Devices' },
      { to: '/schedules', icon: Clock, label: 'Schedules' },
      { to: '/map', icon: Map, label: 'Floor Map' },
      { to: '/groups', icon: Group, label: 'Groups' },
    ],
  },
  {
    title: 'Monitoring',
    items: [
      { to: '/alerts', icon: Bell, label: 'Alerts' },
      { to: '/logs', icon: ScrollText, label: 'Audit Logs' },
    ],
  },
  {
    title: 'Admin',
    items: [
      { to: '/users', icon: Users, label: 'Users', roles: ['super_admin'] },
      { to: '/settings', icon: Settings, label: 'Settings', roles: ['super_admin', 'site_admin'] },
    ],
  },
];

export function MainLayout() {
  const { user, logout } = useAuthStore();
  const { sites, activeSiteId, setSites, setActiveSite } = useSiteStore();
  const addToast = useToastStore((s) => s.addToast);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [alertCount, setAlertCount] = useState(0);
  const navigate = useNavigate();

  // Fetch sites on mount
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

  // Listen for new alerts via WebSocket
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

  const filteredSections = navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (!item.roles) return true;
        return user && item.roles.includes(user.role);
      }),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <div className="flex h-screen bg-surface-50">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/30 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={clsx(
          'fixed inset-y-0 left-0 z-50 w-64 bg-surface-900 text-white transform transition-transform lg:translate-x-0 lg:static lg:z-auto',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex items-center justify-between h-16 px-6 border-b border-surface-700">
          <span className="text-lg font-bold tracking-wide">LIGHTMAN</span>
          <button className="lg:hidden" onClick={() => setSidebarOpen(false)}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 overflow-y-auto">
          {filteredSections.map((section, idx) => (
            <div key={section.title ?? idx} className={idx > 0 ? 'mt-4' : ''}>
              {section.title && (
                <p className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-widest text-surface-500">
                  {section.title}
                </p>
              )}
              <div className="space-y-0.5">
                {section.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setSidebarOpen(false)}
                    className={({ isActive }) =>
                      clsx(
                        'flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors',
                        isActive
                          ? 'bg-primary-600 text-white'
                          : 'text-surface-300 hover:bg-surface-800 hover:text-white'
                      )
                    }
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    {item.label}
                    {item.to === '/alerts' && alertCount > 0 && (
                      <span className="ml-auto bg-red-500 text-white text-[10px] rounded-full px-1.5 py-0.5 leading-none">
                        {alertCount}
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="px-3 py-4 border-t border-surface-700">
          <div className="flex items-center gap-3 px-3 py-2">
            <div className="h-8 w-8 rounded-full bg-primary-600 flex items-center justify-center text-sm font-medium">
              {user?.name?.charAt(0) || '?'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{user?.name}</p>
              <p className="text-xs text-surface-400 truncate">{user?.role?.replace('_', ' ')}</p>
            </div>
            <button
              onClick={handleLogout}
              className="text-surface-400 hover:text-white transition-colors"
              title="Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="h-16 bg-white border-b border-surface-200 flex items-center px-4 lg:px-6 gap-4">
          <button className="lg:hidden" onClick={() => setSidebarOpen(true)}>
            <Menu className="h-5 w-5 text-surface-600" />
          </button>

          {/* Site selector */}
          {sites.length > 0 && (
            <div className="relative">
              <select
                value={activeSiteId || ''}
                onChange={(e) => setActiveSite(e.target.value)}
                className="appearance-none bg-surface-50 border border-surface-200 rounded-lg px-3 py-1.5 pr-8 text-sm font-medium text-surface-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-surface-400 pointer-events-none" />
            </div>
          )}

          <div className="flex-1" />

          {/* Alert bell */}
          <button
            onClick={() => navigate('/alerts')}
            className="relative p-2 text-surface-500 hover:text-surface-700 transition-colors"
          >
            <Bell className="h-5 w-5" />
            {alertCount > 0 && (
              <span className="absolute top-1 right-1 h-4 w-4 bg-red-500 text-white text-[10px] rounded-full flex items-center justify-center">
                {alertCount > 9 ? '9+' : alertCount}
              </span>
            )}
          </button>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-auto p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
