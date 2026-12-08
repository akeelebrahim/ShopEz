import React, { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion, type Variants } from 'framer-motion';
import { X, LayoutDashboard, ShoppingCart, ListChecks, Users, Clock, Bell, User, Shield, LogOut, ShoppingBag } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/auth-context';
import { AppSidebar } from './app-sidebar';
import { MobileNavigation, AppHeader } from './mobile-navigation';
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

/** Going deeper (list to its detail) slides in from the right, going back from the left, siblings fade up. */
const pageVariants: Variants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction * 28,
    y: direction === 0 ? 14 : 0,
  }),
  center: { opacity: 1, x: 0, y: 0 },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction * -18,
    y: direction === 0 ? -8 : 0,
  }),
};

function routeDepth(pathname: string) {
  return pathname.split('/').filter(Boolean).length;
}

export function MainLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, logout } = useAuth();
  const location = useLocation();
  const isAdmin = user?.role === 'admin';

  const depth = routeDepth(location.pathname);
  const previousDepth = useRef(depth);
  const direction = Math.sign(depth - previousDepth.current);
  useEffect(() => {
    previousDepth.current = depth;
  }, [depth]);

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-paper">
      {/* Desktop Sidebar */}
      <AppSidebar />

      {/* Mobile Header */}
      <AppHeader
        onMenuClick={() => setMobileMenuOpen(true)}
        unreadNotifications={2}
      />

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="absolute inset-0 bg-foreground/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="absolute left-0 top-0 bottom-0 w-72 bg-background shadow-xl rounded-r-3xl animate-slide-in">
            <div className="flex items-center justify-between px-4 h-14 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-primary-600 text-white">
                  <ShoppingBag className="w-5 h-5" aria-hidden="true" />
                </div>
                <span className="font-display font-semibold tracking-tight">Smart Shopping</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="flex items-center justify-center w-11 h-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 px-3 min-h-11 rounded-full text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-foreground text-background'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    )
                  }
                >
                  <item.icon className="w-5 h-5" aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              ))}
              {isAdmin && (
                <>
                  <Separator className="my-3" />
                  <NavLink
                    to="/admin"
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 px-3 min-h-11 rounded-full text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-foreground text-background'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      )
                    }
                  >
                    <Shield className="w-5 h-5" />
                    <span>Administration</span>
                  </NavLink>
                </>
              )}
            </nav>
            <div className="absolute bottom-0 left-0 right-0 p-3 bg-background rounded-br-3xl">
              <div className="flex items-center gap-3 px-3 py-2">
                <Avatar className="w-8 h-8">
                  <AvatarFallback name={user?.display_name} />
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{user?.display_name}</p>
                  <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
                </div>
                <button
                  onClick={logout}
                  aria-label="Log out"
                  className="flex items-center justify-center w-11 h-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="lg:ml-72 min-h-screen pb-28 lg:pb-0">
        <div className="p-4 md:p-6 lg:p-8 lg:pl-5 max-w-7xl mx-auto">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={location.pathname}
              custom={direction}
              variants={pageVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <MobileNavigation
        onMenuClick={() => setMobileMenuOpen(true)}
        unreadNotifications={2}
      />
    </div>
    </MotionConfig>
  );
}
