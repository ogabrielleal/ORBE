'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AuthProvider } from '../components/auth-provider';

export function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <AuthProvider>
      {pathname !== '/' && (
        <nav className="workspace-nav" aria-label="Navegação principal">
          <Link href="/">← Visão geral</Link>
        </nav>
      )}
      {children}
    </AuthProvider>
  );
}
export { useAuth } from '../components/auth-provider';
