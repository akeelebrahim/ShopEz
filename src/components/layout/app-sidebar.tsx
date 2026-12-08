import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, ShoppingCart, ListChecks, Users, Clock,
  Bell, User, Shield, LogOut, ShoppingBag
} from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/auth-context';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';

const navItems = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/catalogue', icon: ShoppingCart, label: 'Product Catalogue' },
  { to: '/lists', icon: ListChecks, label: 'My Lists' },
  { to: '/shared', icon: Users, label: 'Shared With Me' },
  { to: '/history', icon: Clock, label: 'History' },
  { to: '/notifications', icon: Bell, label: 'Notifications' },
  { to: '/profile', icon: User, label: 'Profile' },
];

const adminItems = [
  { to: '/admin', icon: Shield, label: 'Administration' },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'group relative flex items-center gap-3 px-4 min-h-11 rounded-full text-sm font-semibold transition-colors',
    isActive ? 'text-white' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
  );

function ActivePill() {
  return (
    <motion.span
      layoutId="sidebar-pill"
      className="absolute inset-0 -z-10 rounded-full bg-foreground"
      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
    />
  );
}

export function AppSidebar() {
  const { user, logout } = useAuth();
  const isAdmin = user?.role === 'admin';

  return (
    <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-3 lg:left-3 rounded-3xl bg-background shadow-card">
      <div className="flex items-center gap-3 px-5 h-20">
        <motion.div
          whileHover={{ rotate: [0, -12, 10, 0], scale: 1.08 }}
          transition={{ duration: 0.5 }}
          className="flex items-center justify-center w-10 h-10 rounded-2xl bg-primary-600 text-white shadow-pop"
        >
          <ShoppingBag className="w-5 h-5" aria-hidden="true" />
        </motion.div>
        <div className="leading-tight">
          <p className="font-display text-base font-semibold tracking-tight text-foreground">Smart Shopping</p>
          <p className="text-xs text-muted-foreground">Bahrain</p>
        </div>
      </div>

      <nav aria-label="Main" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className={linkClass}>
            {({ isActive }) => (
              <>
                {isActive && <ActivePill />}
                <item.icon className="w-5 h-5 shrink-0 transition-transform group-hover:-rotate-6 group-hover:scale-110" aria-hidden="true" />
                <span>{item.label}</span>
                {item.to === '/notifications' && (
                  <span className="ml-auto flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-primary-600 text-white text-xs font-bold">
                    2
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}

        {isAdmin && (
          <>
            <Separator className="my-3" />
            <p className="px-3 py-1 text-xs font-medium text-muted-foreground">Admin</p>
            {adminItems.map((item) => (
              <NavLink key={item.to} to={item.to} className={linkClass}>
                {({ isActive }) => (
                  <>
                    {isActive && <ActivePill />}
                    <item.icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </>
        )}
      </nav>

      <div className="p-3 mx-2 mb-2 rounded-2xl bg-muted">
        <div className="flex items-center gap-3 px-2 py-2">
          <Avatar className="w-9 h-9">
            <AvatarFallback name={user?.display_name} />
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold truncate">{user?.display_name}</p>
            <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
          </div>
          <button
            onClick={logout}
            className="flex items-center justify-center w-11 h-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            aria-label="Log out"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}
