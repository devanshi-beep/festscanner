import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ClipboardList,
  DoorOpen,
  FileBarChart2,
  History,
  Home,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  ScanLine,
  Settings,
  ShieldCheck,
  Ticket,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { usePreviewSession } from '../../app/SessionContext';

const ROLE_DOCKS = {
  student: [
    { to: '/student', label: 'My Tickets', icon: Ticket, exact: true },
    { to: '/ticket', label: 'Ticket Details', icon: LayoutDashboard },
    { to: '/student/profile', label: 'Profile', icon: User },
  ],
  volunteer: [
    { to: '/volunteer/scanner', label: 'Scanner', icon: ScanLine },
    { to: '/volunteer/history', label: 'History', icon: History },
    { to: '/volunteer/gate', label: 'Gate Info', icon: DoorOpen },
  ],
  admin: [
    { to: '/admin', label: 'My Events', icon: LayoutDashboard, exact: true },
    { to: '/admin/registrations', label: 'Registrations', icon: ClipboardList },
    { to: '/admin/attendance', label: 'Attendance', icon: UserCheck },
    { to: '/admin/volunteers', label: 'Volunteers', icon: Users },
    { to: '/admin/gates', label: 'Gates', icon: DoorOpen },
    { to: '/admin/reports', label: 'Reports', icon: FileBarChart2 },
    { to: '/admin/settings', label: 'Settings', icon: Settings },
  ],
  public: [
    { to: '/', label: 'Home', icon: Home, exact: true },
    { to: '/register', label: 'Register', icon: UserPlus },
    { to: '/login', label: 'Login', icon: LogIn },
    { to: '/volunteer/login', label: 'Scanner', icon: ScanLine },
    { to: '/admin/login', label: 'Organizer', icon: ShieldCheck },
  ],
};

export function MobileDock() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { role, logout } = usePreviewSession();
  const [adminMoreOpen, setAdminMoreOpen] = useState(false);

  const activeRole = role;
  const items = activeRole ? ROLE_DOCKS[activeRole] : ROLE_DOCKS.public;

  const handleLogout = async () => {
    const returnPath =
      activeRole === 'volunteer'
        ? '/volunteer/login'
        : activeRole === 'admin'
          ? '/admin/login'
          : '/login';
    setAdminMoreOpen(false);
    await logout();
    navigate(returnPath);
  };

  const visibleItems = activeRole === 'admin' ? items.slice(0, 4) : items;
  const overflowItems = activeRole === 'admin' ? items.slice(4) : [];

  return (
    <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 lg:hidden">
      <AnimatePresence>
        {adminMoreOpen && activeRole === 'admin' && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="mb-2 flex flex-col gap-1.5 rounded-3xl border border-[#F4F0E9]/10 bg-[#202328] p-2.5 text-[#F4F0E9] shadow-dock"
          >
            {overflowItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setAdminMoreOpen(false)}
                  className="flex items-center gap-2.5 rounded-2xl px-4 py-2 text-xs font-semibold hover:bg-[#25282D]"
                >
                  <Icon className="h-4 w-4 text-[#42BDB0]" />
                  {item.label}
                </Link>
              );
            })}
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-2.5 rounded-2xl px-4 py-2 text-xs font-semibold text-[#EF4444] hover:bg-[#25282D]"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <nav
        aria-label="Mobile navigation"
        className="flex items-center gap-1 rounded-full border border-[#F4F0E9]/10 bg-[#202328]/95 p-1.5 backdrop-blur-md shadow-dock"
      >
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = item.exact
            ? pathname === item.to
            : pathname === item.to || pathname.startsWith(`${item.to}/`);
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-label={item.label}
              title={item.label}
              className={`relative flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                active ? 'text-[#101114]' : 'text-[#A7A9AE] hover:text-[#F4F0E9]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId={`mobileDockPill-${activeRole || 'public'}`}
                  transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                  className="absolute inset-0 rounded-full bg-[#FF7043]"
                />
              )}
              <Icon className="relative z-10 h-5 w-5" />
            </Link>
          );
        })}

        {activeRole && activeRole !== 'admin' && (
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Logout"
            title="Logout"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#EF4444] hover:bg-[#25282D]"
          >
            <LogOut className="h-5 w-5" />
          </button>
        )}

        {activeRole === 'admin' && (
          <button
            type="button"
            onClick={() => setAdminMoreOpen((v) => !v)}
            aria-label="More organizer pages"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#F4F0E9] hover:bg-[#25282D]"
          >
            {adminMoreOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        )}
      </nav>
    </div>
  );
}
