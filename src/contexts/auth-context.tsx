import React, { createContext, useContext, useEffect, useCallback, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Profile } from '@/types';
import { supabase } from '@/lib/supabase/client';

// Client state is for routing and display only. Every protected read or write is
// enforced by Row Level Security and the approval functions in the database.
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type AccessState =
  | 'loading'
  | 'anonymous'
  | 'unconfirmed'
  | 'pending'
  | 'rejected'
  | 'inactive'
  | 'approved';

type ProfileRow = Profile & { approval_status: ApprovalStatus };

interface AuthContextType {
  /** Set only when the account is approved and active. */
  user: Profile | null;
  access: AccessState;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<{ needsEmailConfirmation: boolean }>;
  requestPasswordReset: (email: string) => Promise<void>;
  refreshAccess: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function deriveAccess(session: Session | null, profile: ProfileRow | null): AccessState {
  if (!session) return 'anonymous';
  if (!session.user.email_confirmed_at) return 'unconfirmed';
  if (!profile) return 'pending';
  if (profile.approval_status === 'rejected') return 'rejected';
  if (profile.approval_status !== 'approved') return 'pending';
  if (!profile.is_active) return 'inactive';
  return 'approved';
}

async function fetchOwnProfile(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return (data as ProfileRow | null) ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [access, setAccess] = useState<AccessState>('loading');
  const sessionRef = useRef<Session | null>(null);

  const applySession = useCallback(async (nextSession: Session | null) => {
    sessionRef.current = nextSession;
    setSession(nextSession);
    if (!nextSession) {
      setProfile(null);
      setAccess('anonymous');
      return;
    }
    try {
      const row = nextSession.user.email_confirmed_at ? await fetchOwnProfile(nextSession.user.id) : null;
      if (sessionRef.current?.user.id !== nextSession.user.id) return; // stale response
      setProfile(row);
      setAccess(deriveAccess(nextSession, row));
    } catch {
      if (sessionRef.current?.user.id !== nextSession.user.id) return;
      setProfile(null);
      setAccess('pending');
    }
  }, []);

  const refreshAccess = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await applySession(data.session);
  }, [applySession]);

  useEffect(() => {
    // Remove the prototype profile cache so no stale local identity is trusted.
    try {
      localStorage.removeItem('smartshop_user');
    } catch {
      /* storage unavailable */
    }

    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) void applySession(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      void applySession(nextSession);
    });

    // Re-check approval and active state when the tab regains focus, so revocation
    // takes effect without waiting for a full reload.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && sessionRef.current) void refreshAccess();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      listener.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [applySession, refreshAccess]);

  const login = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  };

  const register = async (email: string, password: string, displayName: string) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
    if (error) throw error;
    // With email confirmation enabled, no session is returned until the link is opened.
    return { needsEmailConfirmation: !data.session };
  };

  const requestPasswordReset = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    });
    if (error) throw error;
  };

  const logout = async () => {
    await supabase.auth.signOut();
    await applySession(null);
  };

  const user = access === 'approved' && profile ? (profile as Profile) : null;
  const isAdmin = user?.role === 'admin';

  return (
    <AuthContext.Provider
      value={{
        user,
        access,
        isLoading: access === 'loading',
        isAuthenticated: access === 'approved',
        isAdmin,
        login,
        register,
        requestPasswordReset,
        refreshAccess,
        logout,
      }}
    >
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
