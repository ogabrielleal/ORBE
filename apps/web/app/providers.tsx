'use client';

import type { ReactNode } from 'react';
import { Workspace } from '../components/workspace';
import { usePathname } from 'next/navigation';
import { AuthProvider } from '../components/auth-provider';

export function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if(pathname==='/'||pathname==='/servicos')return <>{children}</>;
  return <AuthProvider><Workspace>{children}</Workspace></AuthProvider>;
}
export { useAuth } from '../components/auth-provider';
