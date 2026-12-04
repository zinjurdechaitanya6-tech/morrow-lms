'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  clearStoredSession,
  getStoredSession,
  saveStoredSession,
  saveStoredUser,
} from '../lib/api';
import { AuthUser } from '../lib/types';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (input: {
    name: string;
    email: string;
    password: string;
    role: 'STUDENT' | 'INSTRUCTOR';
    interests?: string[];
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    const session = getStoredSession();
    if (!session.accessToken) {
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const me = await apiFetch<AuthUser>('/auth/me');
      setUser(me);
      saveStoredUser(me);
    } catch {
      clearStoredSession();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const session = getStoredSession();
    if (session.user) {
      setUser(session.user);
    }
    void refreshProfile();
  }, [refreshProfile]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiFetch<{
      user: AuthUser;
      accessToken: string;
      refreshToken: string;
    }>('/auth/login', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify({ email, password }),
    });
    saveStoredSession(data.accessToken, data.refreshToken, data.user);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(
    async (input: {
      name: string;
      email: string;
      password: string;
      role: 'STUDENT' | 'INSTRUCTOR';
      interests?: string[];
    }) => {
      const data = await apiFetch<{
        user: AuthUser;
        accessToken: string;
        refreshToken: string;
      }>('/auth/register', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(input),
      });
      saveStoredSession(data.accessToken, data.refreshToken, data.user);
      setUser(data.user);
      return data.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    const session = getStoredSession();
    if (session.refreshToken && session.accessToken) {
      try {
        await apiFetch<void>('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken: session.refreshToken }),
        });
      } catch {
        // Ignore network errors during logout
      }
    }
    clearStoredSession();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
