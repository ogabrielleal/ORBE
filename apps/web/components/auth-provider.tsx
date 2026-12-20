'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import type Keycloak from 'keycloak-js';
import { createKeycloakClient } from '../lib/keycloak';

type AuthStatus = 'initializing' | 'authenticated' | 'anonymous' | 'error';

interface AuthContextValue {
  status: AuthStatus;
  authenticated: boolean;
  error: string | null;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  getAccessToken: () => Promise<string>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [keycloak] = useState<Keycloak>(() => createKeycloakClient());
  const [status, setStatus] = useState<AuthStatus>('initializing');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    keycloak.onAuthSuccess = () => {
      if (mounted) setStatus('authenticated');
    };
    keycloak.onAuthLogout = () => {
      if (mounted) setStatus('anonymous');
    };
    keycloak.onTokenExpired = () => {
      void keycloak.updateToken(30).catch(() => {
        if (mounted) setStatus('anonymous');
      });
    };

    keycloak.init({
      onLoad: 'check-sso',
      pkceMethod: 'S256',
      checkLoginIframe: false,
      responseMode: 'query'
    }).then((authenticated) => {
      if (mounted) setStatus(authenticated ? 'authenticated' : 'anonymous');
    }).catch((initError: unknown) => {
      if (mounted) {
        setError(initError instanceof Error ? initError.message : 'Keycloak initialization failed.');
        setStatus('error');
      }
    });

    return () => {
      mounted = false;
    };
  }, [keycloak]);

  const login = useCallback(async () => {
    await keycloak.login({ redirectUri: window.location.origin });
  }, [keycloak]);

  const logout = useCallback(async () => {
    await keycloak.logout({ redirectUri: window.location.origin });
  }, [keycloak]);

  const getAccessToken = useCallback(async () => {
    if (!keycloak.authenticated) throw new Error('User is not authenticated.');
    await keycloak.updateToken(30);
    if (!keycloak.token) throw new Error('Keycloak did not return an access token.');
    return keycloak.token;
  }, [keycloak]);

  const value = useMemo<AuthContextValue>(() => ({
    status,
    authenticated: status === 'authenticated',
    error,
    login,
    logout,
    getAccessToken
  }), [status, error, login, logout, getAccessToken]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
