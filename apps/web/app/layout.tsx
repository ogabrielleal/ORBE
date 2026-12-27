import type { Metadata } from 'next';
import './globals.css';
import './controls.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'ORBE ERP',
  description: 'Plataforma de operacoes contabeis B2B da ORBE.'
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
