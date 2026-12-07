'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError, getAccessToken, setAccessToken, type AdminUser } from '@/lib/api';

interface AuthState {
  user: AdminUser | null;
  loading: boolean;
  signIn: (phone: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AdminUser | null>(null);
  const [loading, setLoading] = React.useState(true);
  const router = useRouter();

  React.useEffect(() => {
    let cancelled = false;

    async function restore() {
      if (!getAccessToken()) {
        setLoading(false);
        return;
      }
      try {
        const data = await apiFetch<{ user: AdminUser }>('/auth/me');
        if (!cancelled) setUser(data.user);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) setAccessToken(null);
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = React.useCallback(async (phone: string, password: string) => {
    const data = await apiFetch<{ token: string; user: AdminUser }>('/auth/admin/login', {
      method: 'POST',
      body: { phone, password },
      auth: false,
    });
    setAccessToken(data.token);
    setUser(data.user);
  }, []);

  const signOut = React.useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST', body: {} });
    } catch {
      /* the session is cleared locally regardless */
    }
    setAccessToken(null);
    setUser(null);
    router.push('/admin/login');
  }, [router]);

  const value = React.useMemo(
    () => ({ user, loading, signIn, signOut }),
    [user, loading, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = React.useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
