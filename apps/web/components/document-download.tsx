'use client';

import { useEffect, useRef, useState } from 'react';
import { documentBlob } from '../lib/api';
import { useAuth } from './auth-provider';

interface DocumentDownloadProps {
  tenant: string;
  id: string;
  fileName: string;
  archived?: boolean;
}

export function DocumentDownload({ tenant, id, fileName, archived }: DocumentDownloadProps) {
  const auth = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), [tenant, id]);

  async function download() {
    const controller = new AbortController();
    current.current = controller;
    setError('');
    setBusy(true);
    try {
      const blob = await documentBlob(id, await auth.getAccessToken(), tenant, controller.signal);
      if (controller.signal.aborted) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : 'Falha ao baixar o documento.');
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="document-download">
    <strong>{fileName}</strong>
    <details><summary>ID do documento</summary><small>{id}</small></details>
    {archived ? <span>Arquivado</span> : (
      <button type="button" onClick={download} disabled={busy} aria-label={`Baixar ${fileName}`}>
        {busy ? 'Baixando…' : 'Baixar'}
      </button>
    )}
    {error && <span className="production-error" role="alert">{error}</span>}
  </div>;
}
