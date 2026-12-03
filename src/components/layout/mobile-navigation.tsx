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
    <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-border safe-area-bottom">
      <div className="flex items-center justify-around h-16 px-2">
        {mobileNavItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center gap-0.5 px-3 py-2 rounded-lg min-w-[60px] transition-colors',
                isActive
                  ? 'text-primary-600'
                  : 'text-muted-foreground'
              )
            }
          >
            <item.icon className="w-5 h-5" />
            <span className="text-xs font-medium">{item.label}</span>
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
    <header className="lg:hidden sticky top-0 z-30 flex items-center h-14 px-4 bg-white border-b border-border">
      <button
        onClick={onMenuClick}
        className="p-2 -ml-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
      >
        <Menu className="w-5 h-5" />
      </button>
      
      {title && (
        <h1 className="ml-3 text-lg font-semibold">{title}</h1>
      )}
      
      <div className="ml-auto flex items-center gap-2">
        <NavLink
          to="/notifications"
          className="relative p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
        >
          <Bell className="w-5 h-5" />
          {unreadNotifications > 0 && (
            <span className="absolute top-1 right-1 flex items-center justify-center w-4 h-4 rounded-full bg-red-500 text-white text-[10px] font-bold">
              {unreadNotifications}
            </span>
          )}
        </NavLink>
      </div>
    </header>
  );
}
