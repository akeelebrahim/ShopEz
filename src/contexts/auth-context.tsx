import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { Profile } from '@/types';
import { mockCurrentUser } from '@/lib/mock-data';

interface AuthContextType {
  user: Profile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // In development, auto-login with mock user
    // In production, this would check Supabase auth state
    const checkAuth = async () => {
      try {
        // Simulate auth check
        const stored = localStorage.getItem('smartshop_user');
        if (stored) {
          setUser(JSON.parse(stored));
        } else {
          // Auto-login for development
          setUser(mockCurrentUser);
          localStorage.setItem('smartshop_user', JSON.stringify(mockCurrentUser));
        }
      } catch {
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    };
    checkAuth();
  }, []);

  const login = async (email: string, _password: string) => {
    // Mock login - in production, use Supabase auth
    setIsLoading(true);
    await new Promise(resolve => setTimeout(resolve, 500));
    const loggedInUser = { ...mockCurrentUser, email };
    setUser(loggedInUser);
    localStorage.setItem('smartshop_user', JSON.stringify(loggedInUser));
    setIsLoading(false);
  };

  const register = async (email: string, _password: string, displayName: string) => {
    setIsLoading(true);
    await new Promise(resolve => setTimeout(resolve, 500));
    const newUser: Profile = {
      ...mockCurrentUser,
      email,
      display_name: displayName,
      username: email.split('@')[0],
    };
    setUser(newUser);
    localStorage.setItem('smartshop_user', JSON.stringify(newUser));
    setIsLoading(false);
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem('smartshop_user');
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, isAuthenticated: !!user, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
