import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { LogOut, QrCode } from 'lucide-react';
import { usePreviewSession } from '../../app/SessionContext';

const PUBLIC_LINKS = [
  { to: '/', label: 'Home', exact: true },
  { to: '/register', label: 'Register' },
  { to: '/login', label: 'Attendee Login' },
  { to: '/volunteer/login', label: 'Volunteer' },
  { to: '/admin/login', label: 'Organizer' },
];

export const ROLE_NAV_LINKS = {
  student: [
    { to: '/student', label: 'My Tickets', exact: true },
    { to: '/ticket', label: 'Ticket Details' },
    { to: '/student/profile', label: 'Profile' },
  ],
  volunteer: [
    { to: '/volunteer/scanner', label: 'Scanner' },
    { to: '/volunteer/history', label: 'Scan History' },
    { to: '/volunteer/gate', label: 'Gate Info' },
  ],
  admin: [
    { to: '/admin', label: 'My Events', exact: true },
    { to: '/admin/registrations', label: 'Registrations' },
    { to: '/admin/attendance', label: 'Attendance' },
    { to: '/admin/volunteers', label: 'Volunteers' },
    { to: '/admin/gates', label: 'Gates' },
    { to: '/admin/reports', label: 'Reports' },
    { to: '/admin/settings', label: 'Settings' },
  ],
};

const ROLE_LABELS = {
  student: 'Attendee',
  volunteer: 'Volunteer',
  admin: 'Organizer',
};

export function Navbar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { role, user, logout } = usePreviewSession();

  const activeRole = role;
  const links = activeRole ? ROLE_NAV_LINKS[activeRole] : PUBLIC_LINKS;

  const handleLogout = async () => {
    const returnPath =
      activeRole === 'volunteer'
        ? '/volunteer/login'
        : activeRole === 'admin'
          ? '/admin/login'
          : '/login';
    await logout();
    navigate(returnPath);
  };

  return (
    <header className="sticky top-0 z-40 px-4 pt-3 sm:px-6 lg:px-10">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 rounded-full border border-[#F4F0E9]/10 bg-[#202328]/90 px-4 py-2.5 backdrop-blur-md shadow-card">
        <Link
          to={activeRole ? links[0].to : '/'}
          className="flex items-center gap-2.5 shrink-0 group"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FF7043] text-[#101114] transition-transform duration-200 group-hover:scale-105">
            <QrCode className="h-4 w-4" />
          </div>
          <div className="leading-tight whitespace-nowrap">
            <span className="font-heading text-sm font-extrabold tracking-tight text-[#F4F0E9] sm:text-base">
              FEST CHECK-IN
            </span>
            <span className="hidden text-[11px] font-medium text-[#A7A9AE] xl:block">
              {activeRole ? `${ROLE_LABELS[activeRole]} Workspace` : 'Event Entry OS'}
            </span>
          </div>
        </Link>

        <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Primary navigation">
          {links.map((item) => {
            const active = item.exact
              ? pathname === item.to
              : pathname === item.to || pathname.startsWith(`${item.to}/`);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`relative whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active ? 'text-[#101114]' : 'text-[#A7A9AE] hover:text-[#F4F0E9]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`desktopNavPill-${activeRole || 'public'}`}
                    transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    className="absolute inset-0 rounded-full bg-[#FF7043]"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {activeRole ? (
            <>
              <span className="hidden sm:inline-flex rounded-full bg-[#42BDB0]/15 px-3 py-1 text-xs font-bold text-[#42BDB0]">
                {user?.name?.split(' ')[0] || ROLE_LABELS[activeRole]}
              </span>
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#25282D] border border-[#F4F0E9]/10 px-3.5 py-2 text-xs font-semibold text-[#F4F0E9] transition-colors hover:bg-[#EF4444] hover:border-[#EF4444]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Logout
              </motion.button>
            </>
          ) : (
            <Link
              to="/register"
              className="inline-flex items-center whitespace-nowrap rounded-full bg-[#FF7043] px-4 py-2 text-xs font-bold text-[#101114] transition-transform hover:scale-[1.02] hover:bg-[#FF835B]"
            >
              Get Started
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
