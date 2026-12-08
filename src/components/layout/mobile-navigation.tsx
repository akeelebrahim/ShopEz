import React from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, ShoppingCart, ListChecks, User, Menu, Bell } from 'lucide-react';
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
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur border-t border-border safe-area-bottom"
    >
      <div className="flex items-center justify-around h-16 px-2">
        {mobileNavItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center gap-1 px-3 min-h-11 min-w-16 rounded-lg transition-colors',
                isActive ? 'text-primary-700' : 'text-muted-foreground'
              )
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    'flex items-center justify-center h-7 w-12 rounded-full transition-colors',
                    isActive && 'bg-primary-100'
                  )}
                >
                  <item.icon className="w-5 h-5" aria-hidden="true" />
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
    <header className="lg:hidden sticky top-0 z-30 flex items-center h-14 px-3 bg-background/95 backdrop-blur border-b border-border">
      <button
        onClick={onMenuClick}
        className="flex items-center justify-center w-11 h-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
        aria-label="Open menu"
      >
        <Menu className="w-5 h-5" aria-hidden="true" />
      </button>

      {title ? (
        <h1 className="ml-2 text-lg font-semibold">{title}</h1>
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
            <span className="absolute top-1.5 right-1.5 flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-accent text-white text-[10px] font-bold">
              {unreadNotifications}
            </span>
          )}
        </NavLink>
      </div>
    </header>
  );
}
