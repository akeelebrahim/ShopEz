import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import { AuthProvider, useAuth } from '@/contexts/auth-context';
import { MainLayout } from '@/components/layout/main-layout';
import { DashboardPage } from '@/pages/dashboard';
import { CataloguePage } from '@/pages/catalogue';
import { ShoppingListsPage, ShoppingListDetailPage, CreateListPage } from '@/pages/shopping-lists';
import { ShopperModePage } from '@/pages/shopper-mode';
import { AdminPage } from '@/pages/admin';
import { AdminSourcesPage } from '@/pages/admin-sources';
import { NotificationsPage } from '@/pages/notifications';
import { ProfilePage } from '@/pages/profile';
import { SharedWithMePage, HistoryPage } from '@/pages/shared-history';
import { LoginPage, RegisterPage, ForgotPasswordPage } from '@/pages/auth';

function AccessStatusScreen({ message }: { message: string }) {
  const { logout } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="max-w-sm text-center space-y-4">
        <p className="text-sm text-muted-foreground" role="status">{message}</p>
        <button type="button" className="btn-ghost" onClick={() => void logout()}>
          Sign out
        </button>
      </div>
    </div>
  );
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { isAdmin } = useAuth();
  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { access, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-primary-600 flex items-center justify-center text-white animate-pulse">
            <ShoppingBag className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-sm text-muted-foreground" role="status">Loading…</p>
        </div>
      </div>
    );
  }
  
  if (access === 'anonymous') {
    return <Navigate to="/login" replace />;
  }
  if (access === 'unconfirmed') {
    return <AccessStatusScreen message="Confirm your email address using the link we sent, then sign in again." />;
  }
  if (access === 'pending') {
    return <AccessStatusScreen message="Your account is waiting for administrator approval." />;
  }
  if (access === 'rejected') {
    return <AccessStatusScreen message="Your account request was not approved. Contact the administrator." />;
  }
  if (access === 'inactive') {
    return <AccessStatusScreen message="This account is deactivated. Contact the administrator." />;
  }

  return <>{children}</>;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-11 h-11 rounded-xl bg-primary-600 flex items-center justify-center text-white animate-pulse">
          <ShoppingBag className="w-5 h-5" aria-label="Loading" />
        </div>
      </div>
    );
  }
  
  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }
  
  return <>{children}</>;
}

function AppRoutes() {
  return (
    <Routes>
      {/* Public Auth Routes */}
      <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
      <Route path="/register" element={<PublicRoute><RegisterPage /></PublicRoute>} />
      <Route path="/forgot-password" element={<PublicRoute><ForgotPasswordPage /></PublicRoute>} />

      {/* Protected Routes with Layout */}
      <Route element={<ProtectedRoute><MainLayout /></ProtectedRoute>}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/catalogue" element={<CataloguePage />} />
        <Route path="/lists" element={<ShoppingListsPage />} />
        <Route path="/lists/new" element={<CreateListPage />} />
        <Route path="/lists/:id" element={<ShoppingListDetailPage />} />
        <Route path="/shared" element={<SharedWithMePage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/admin" element={<AdminRoute><AdminPage /></AdminRoute>} />
        <Route path="/admin/sources" element={<AdminRoute><AdminSourcesPage /></AdminRoute>} />
      </Route>

      {/* Shopper Mode - Full screen, separate layout */}
      <Route
        path="/shopper/:id"
        element={
          <ProtectedRoute>
            <ShopperModePage />
          </ProtectedRoute>
        }
      />

      {/* Catch all */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
