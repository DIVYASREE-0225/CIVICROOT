import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  ChevronRight,
  ClipboardList,
  GitBranch,
  LayoutDashboard,
  MapPin,
  Menu,
  MessageSquareWarning,
  Search,
  Settings,
  ShieldCheck,
  UserCircle,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type { DashboardData } from '../types/civicroot';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/complaints', label: 'Complaints', icon: MessageSquareWarning },
  { to: '/investigations', label: 'Investigations', icon: ShieldCheck },
  { to: '/graph', label: 'Infrastructure Graph', icon: GitBranch },
  { to: '/map', label: 'Geographic Map', icon: MapPin },
  { to: '/work-orders', label: 'Work Orders', icon: ClipboardList },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Executive Overview',
  '/complaints': 'Complaint Management',
  '/investigations': 'Root-Cause Investigations',
  '/graph': 'Infrastructure Graph Explorer',
  '/map': 'Geographic Intelligence',
  '/work-orders': 'Work Orders & Maintenance',
  '/analytics': 'Reports & Analytics',
  '/settings': 'System Settings',
};

export function WorkspaceLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [alerts, setAlerts] = useState<DashboardData['critical_unresolved']>([]);
  const [alertsError, setAlertsError] = useState<string | null>(null);

  const loadAlerts = React.useCallback(() => {
    setAlertsError(null);
    api
      .getDashboard()
      .then((d) => setAlerts(d.critical_unresolved || []))
      .catch((err) => {
        setAlerts([]);
        setAlertsError(err instanceof Error ? err.message : 'Unable to fetch alerts');
      });
  }, []);

  useEffect(() => {
    loadAlerts();
  }, [location.pathname, loadAlerts]);

  const pageTitle = ROUTE_TITLES[location.pathname] || 'CIVICROOT';

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchTerm.trim()) {
      navigate(`/complaints?search=${encodeURIComponent(searchTerm.trim())}`);
      setSidebarOpen(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Persistent Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0f2238] text-slate-100 flex flex-col border-r border-slate-800 transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80">
          <NavLink
            to="/"
            onClick={() => setSidebarOpen(false)}
            className="flex items-center gap-2.5 text-white font-display font-bold text-lg tracking-tight whitespace-nowrap shrink-0"
          >
            <span className="w-7 h-7 rounded-md bg-teal-600 flex items-center justify-center text-white text-xs font-mono">
              CR
            </span>
            CIVICROOT
          </NavLink>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-700/90 text-white'
                      : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 text-xs text-slate-400 space-y-1">
          <p className="font-medium text-slate-300">Municipal Intelligence Demo</p>
          <p>Synthetic Hyderabad-inspired records backed by persistent Relate graph storage.</p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navigation */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500">
                <span>CIVICROOT</span>
                <ChevronRight className="w-3.5 h-3.5" />
                <span className="truncate">{pageTitle}</span>
              </div>
              <h1 className="text-base sm:text-lg font-display font-semibold text-slate-900 truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <form onSubmit={handleSearchSubmit} className="hidden md:block relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search complaints, IDs, areas..."
                aria-label="Search complaints"
                className="w-60 lg:w-72 pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </form>

            {/* Real Notification Panel */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                aria-label="Open critical issue notifications"
              >
                <Bell className="w-5 h-5" />
                {alerts.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-mono flex items-center justify-center">
                    {alerts.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-lg shadow-lg z-50">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">
                      Critical & High Unresolved
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-500 hover:text-slate-900"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {alertsError ? (
                      <div className="p-4 text-xs text-red-700 space-y-2">
                        <p>{alertsError}</p>
                        <button
                          type="button"
                          onClick={loadAlerts}
                          className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded"
                        >
                          Retry
                        </button>
                      </div>
                    ) : alerts.length === 0 ? (
                      <p className="p-4 text-sm text-slate-500">No critical unresolved alerts.</p>
                    ) : (
                      alerts.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            navigate(`/complaints?selected=${encodeURIComponent(a.id)}`);
                          }}
                          className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors"
                        >
                          <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                            <span>{a.id}</span>
                            <span className="text-red-700 font-sans font-medium">{a.severity}</span>
                          </div>
                          <p className="text-sm font-medium text-slate-900 mt-0.5 line-clamp-1">
                            {a.title}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {a.neighbourhood} · {a.status}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 transition-colors text-sm text-slate-700 whitespace-nowrap"
                aria-label="User menu"
              >
                <UserCircle className="w-5 h-5 text-slate-600" />
                <span className="hidden sm:inline font-medium">Ops Desk</span>
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-2 w-60 bg-white border border-slate-200 rounded-lg shadow-lg p-3 z-50 text-sm">
                  <p className="font-semibold text-slate-900">Municipal Operations Lead</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Civic Infrastructure Intelligence Cell (Demo)
                  </p>
                  <div className="border-t border-slate-100 mt-3 pt-2 flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate('/settings');
                      }}
                      className="text-left px-2 py-1.5 text-slate-700 hover:bg-slate-50 rounded"
                    >
                      Database & Scoring Settings
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate('/analytics');
                      }}
                      className="text-left px-2 py-1.5 text-slate-700 hover:bg-slate-50 rounded"
                    >
                      Export Reports (CSV)
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
