import React from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, ShoppingCart, ListChecks, User, Menu, Bell } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

const mobileNavItems = [
  { to: '/', icon: LayoutDashboard, label: 'Home' },
  { to: '/catalogue', icon: ShoppingCart, label: 'Catalogue' },
  { to: '/lists', icon: ListChecks, label: 'Lists' },
  { to: '/profile', icon: User, label: 'Profile' },
];

interface MobileNavigationProps {
  onMenuClick: () => void;
  unreadNotifications: number;
}

export function MobileNavigation({ onMenuClick, unreadNotifications }: MobileNavigationProps) {
  return (
    <nav
      aria-label="Primary"
      className="lg:hidden fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-md rounded-full bg-foreground text-background shadow-dock"
    >
      <div className="flex items-center justify-around h-16 px-2">
        {mobileNavItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center gap-0.5 px-2 min-h-11 min-w-16 rounded-full transition-colors',
                isActive ? 'text-background' : 'text-background/60'
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className="relative flex items-center justify-center h-8 w-14 rounded-full">
                  {isActive && (
                    <motion.span
                      layoutId="dock-pill"
                      className="absolute inset-0 rounded-full bg-primary-600"
                      transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                    />
                  )}
                  <motion.span
                    className="relative flex"
                    animate={isActive ? { y: [0, -4, 0], scale: [1, 1.2, 1] } : { y: 0, scale: 1 }}
                    transition={{ duration: 0.45 }}
                  >
                    <item.icon className={cn('w-5 h-5', isActive && 'text-white')} aria-hidden="true" />
                  </motion.span>
                </span>
                <span className="text-xs font-medium">{item.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

interface AppHeaderProps {
  onMenuClick: () => void;
  title?: string;
  unreadNotifications: number;
}

export function AppHeader({ onMenuClick, title, unreadNotifications }: AppHeaderProps) {
  return (
    <header className="lg:hidden sticky top-0 z-30 flex items-center h-14 px-3 bg-muted/80 backdrop-blur">
      <button
        onClick={onMenuClick}
        className="flex items-center justify-center w-11 h-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
        aria-label="Open menu"
      >
        <Menu className="w-5 h-5" aria-hidden="true" />
      </button>

      {title ? (
        <h1 className="ml-2 text-base font-semibold">{title}</h1>
      ) : (
        <span className="ml-2 font-display text-base font-semibold tracking-tight">Smart Shopping</span>
      )}

      <div className="ml-auto flex items-center">
        <NavLink
          to="/notifications"
          className="relative flex items-center justify-center w-11 h-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
          aria-label={unreadNotifications > 0 ? `Notifications, ${unreadNotifications} unread` : 'Notifications'}
        >
          <Bell className="w-5 h-5" aria-hidden="true" />
          {unreadNotifications > 0 && (
            <span className="absolute top-1.5 right-1.5 flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-accent text-white text-xs font-bold">
              {unreadNotifications}
            </span>
          )}
        </NavLink>
      </div>
    </header>
  );
}
