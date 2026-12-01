'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiClient, type AuthSession } from '../api/client';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthSession['user'] | null;
  api: ApiClient;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Apply a session returned by an endpoint that rotates it (e.g. change password). */
  applySession: (session: AuthSession) => void;
  /** Ends the local session without calling the API (e.g. after account deletion) and sets where to go next. */
  endSession: (redirectTo?: string) => void;
  /** Where protected pages send the user once signed out. */
  signedOutRedirect: string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children, client }: { children: ReactNode; client?: ApiClient }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthSession['user'] | null>(null);
  const [signedOutRedirect, setSignedOutRedirect] = useState('/login');

  const clearSession = useCallback(() => {
    setUser(null);
    setStatus('unauthenticated');
  }, []);

  // One client per provider for the lifetime of the app.
  const [api] = useState(() => client ?? new ApiClient());

  useEffect(() => api.onUnauthenticated(clearSession), [api, clearSession]);

  const applySession = useCallback(
    (session: AuthSession) => {
      api.setAccessToken(session.accessToken);
      setSignedOutRedirect('/login');
      setUser(session.user);
      setStatus('authenticated');
    },
    [api],
  );

  // Restore the session from the httpOnly refresh cookie on first load.
  useEffect(() => {
    let cancelled = false;
    void api.refresh().then((session) => {
      if (cancelled) return;
      if (session) applySession(session);
      else clearSession();
    });
    return () => {
      cancelled = true;
    };
  }, [api, applySession, clearSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      applySession(await api.post<AuthSession>('/auth/login', { email, password }, { anonymous: true }));
    },
    [api, applySession],
  );

  const register = useCallback(
    async (email: string, password: string) => {
      applySession(await api.post<AuthSession>('/auth/register', { email, password }, { anonymous: true }));
    },
    [api, applySession],
  );

  const endSession = useCallback(
    (redirectTo = '/login') => {
      api.setAccessToken(null);
      setSignedOutRedirect(redirectTo);
      clearSession();
    },
    [api, clearSession],
  );

  const logout = useCallback(async () => {
    try {
      await api.post<void>('/auth/logout', undefined, { anonymous: true });
    } finally {
      api.setAccessToken(null);
      clearSession();
    }
  }, [api, clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, api, login, register, logout, applySession, endSession, signedOutRedirect }),
    [status, user, api, login, register, logout, applySession, endSession, signedOutRedirect],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
