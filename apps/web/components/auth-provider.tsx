'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import type Keycloak from 'keycloak-js';
import { createKeycloakClient } from '../lib/keycloak';
import { forgetClientOnly } from '../lib/client-mode';

type AuthStatus = 'initializing' | 'authenticated' | 'anonymous' | 'error';

interface AuthContextValue {
  status: AuthStatus;
  authenticated: boolean;
  error: string | null;
  login: () => Promise<void>;
  register: () => Promise<void>;
  logout: () => Promise<void>;
  getAccessToken: () => Promise<string>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useRef<Keycloak | null>(null);
  const initialization = useRef<Promise<boolean> | null>(null);
  const [status, setStatus] = useState<AuthStatus>('initializing');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    // The page of the candidate has no sign-in, and its address must not go to the sign-in service.
    if (window.location.pathname === '/admissao') { setStatus('anonymous'); return; }

    // Keycloak depends on the browser and only allows one init per instance.
    // Strict Mode runs setup twice with the same refs in development.
    let keycloak: Keycloak;
    try {
      keycloak = client.current ??= createKeycloakClient();
      initialization.current ??= keycloak.init({
        onLoad: window.location.pathname==='/inicio'
          ? 'login-required' : 'check-sso',
        pkceMethod: 'S256',
        checkLoginIframe: false,
        responseMode: 'query'
      });
    } catch {
      setError('Confira a configuração do Keycloak no ambiente do ORBE.');
      setStatus('error');
      return;
    }
    keycloak.onAuthLogout = () => {
      if (mounted) setStatus('anonymous');
    };
    keycloak.onTokenExpired = () => {
      // A network failure keeps the session: the next request tries again. Keycloak clears it when the session really ended.
      void keycloak.updateToken(30).catch(() => {
        if (mounted && !keycloak.authenticated) setStatus('anonymous');
      });
    };

    initialization.current.then((authenticated) => {
      if (mounted) setStatus(authenticated ? 'authenticated' : 'anonymous');
    }).catch(() => {
      if (mounted) {
        setError('Não foi possível conectar ao serviço de autenticação.');
        setStatus('error');
      }
    });

    return () => {
      mounted = false;
    };
  }, []);

  const login = useCallback(async () => {
    try {
      await client.current?.login({ redirectUri: window.location.href });
    } catch {
      setError('Não foi possível iniciar o login.');
      setStatus('error');
    }
  }, []);

  const register = useCallback(async () => {
    try {
      await client.current?.register({redirectUri:window.location.href});
    } catch {
      setError('Não foi possível iniciar o cadastro.');
      setStatus('error');
    }
  }, []);

  const logout = useCallback(async () => {
    forgetClientOnly();
    try {
      await client.current?.logout({ redirectUri: window.location.origin + (['/portal','/billing'].includes(window.location.pathname)?'/portal':'/') });
    } catch {
      setError('Falha ao encerrar a sessão. Tente novamente.');
      setStatus('error');
    }
  }, []);

  const getAccessToken = useCallback(async () => {
    const keycloak = client.current;
    if (!keycloak?.authenticated) throw new Error('Entre para acessar o sistema.');
    await keycloak.updateToken(30);
    if (!keycloak.token) throw new Error('Sua sessão expirou. Entre novamente.');
    return keycloak.token;
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    status,
    authenticated: status === 'authenticated',
    error,
    login, register,
    logout,
    getAccessToken
  }), [status, error, login, register, logout, getAccessToken]);

  if (status === 'initializing') {
    return <main className="production-shell" role="status">Conectando ao ORBE…</main>;
  }
  if (status === 'error') {
    return <main className="production-shell"><p role="alert">{error}</p>
      <button onClick={() => window.location.reload()}>Tentar novamente</button>
    </main>;
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
