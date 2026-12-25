import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { authApi, setAccessToken, setOnAuthExpired } from '../api';
import { ApiError } from '../types/api';
import type { UserRole, UserSummary } from '../types/entities';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  user: UserSummary | null;
  status: AuthStatus;
  apiOffline: boolean;
  login: (email: string, password: string) => Promise<UserSummary>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<UserSummary | null>;
  applyAuthenticatedUser: (user: UserSummary, token: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case 'admin':
      return '/admin';
    case 'teacher':
      return '/contact-book/teacher';
    case 'parent':
    default:
      return '/contact-book/parent';
  }
}

const SESSION_HINT_KEY = 'sfk_session_hint';

function hasSessionHint(): boolean {
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function setSessionHint(): void {
  try {
    window.localStorage.setItem(SESSION_HINT_KEY, '1');
  } catch {
    // Ignore storage errors (e.g., restricted browsing context)
  }
}

function clearSessionHint(): void {
  try {
    window.localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSummary | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [apiOffline, setApiOffline] = useState(false);

  const bootstrap = useCallback(async () => {
    if (!hasSessionHint()) {
      setUser(null);
      setApiOffline(false);
      setStatus('unauthenticated');
      return;
    }

    setStatus('loading');
    try {
      const tokenRes = await authApi.refresh();
      if (!tokenRes?.access_token) {
        clearSessionHint();
        setUser(null);
        setApiOffline(false);
        setStatus('unauthenticated');
        return;
      }
      setSessionHint();
      setApiOffline(false);
      // Enrich user profile with classrooms / bound students from /auth/me
      try {
        const me = await authApi.me();
        setUser(me);
      } catch {
        setUser(tokenRes.user);
      }
      setStatus('authenticated');
    } catch (err) {
      const isOffline = err instanceof ApiError && err.isOffline;
      if (!isOffline) {
        clearSessionHint();
      }
      setUser(null);
      setApiOffline(isOffline);
      setStatus('unauthenticated');
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    setOnAuthExpired(() => {
      clearSessionHint();
      setUser(null);
      setStatus('unauthenticated');
    });
    return () => setOnAuthExpired(null);
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<UserSummary> => {
    const res = await authApi.login(email, password);
    setSessionHint();
    setApiOffline(false);
    let profile: UserSummary = res.user;
    try {
      profile = await authApi.me();
    } catch {
      // Fall back to user object from login response
    }
    setUser(profile);
    setStatus('authenticated');
    return profile;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Always clear client session even if offline
    } finally {
      clearSessionHint();
      setAccessToken(null);
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  const refreshProfile = useCallback(async (): Promise<UserSummary | null> => {
    try {
      const me = await authApi.me();
      setSessionHint();
      setUser(me);
      setStatus('authenticated');
      setApiOffline(false);
      return me;
    } catch (err) {
      if (err instanceof ApiError && err.isOffline) {
        setApiOffline(true);
      }
      return null;
    }
  }, []);

  const applyAuthenticatedUser = useCallback((nextUser: UserSummary, token: string) => {
    setAccessToken(token);
    setSessionHint();
    setUser(nextUser);
    setApiOffline(false);
    setStatus('authenticated');
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        status,
        apiOffline,
        login,
        logout,
        refreshProfile,
        applyAuthenticatedUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
