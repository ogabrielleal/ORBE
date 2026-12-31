'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { apiRequest } from '../lib/api';
import { useAuth } from './auth-provider';
import { noteMemberships } from '../lib/client-mode';

export type Membership = { tenantId:string; legalName:string; client?:boolean };

/** `quiet` hides the office when there is only one, and `empty` replaces the message shown without any office. */
export function ProductionWorkspace({children, switchDisabled=false, confirmSwitch, quiet, empty}: {children:(tenant:string)=>ReactNode;switchDisabled?:boolean;confirmSwitch?:()=>boolean;quiet?:boolean;empty?:ReactNode}) {
  const auth = useAuth();
  const [members, setMembers] = useState<Membership[] | null>(null);
  const [tenant, setTenant] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const me = await apiRequest<{memberships:Membership[]}>('/me', await auth.getAccessToken());
        if (active) {
          noteMemberships(me.memberships);
          setMembers(me.memberships);
          const saved = localStorage.getItem('orbe.activeTenant');
          setTenant(me.memberships.find(m => m.tenantId === saved)?.tenantId ?? me.memberships[0]?.tenantId ?? '');
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Falha ao consultar escritórios.');
      }
    }
    void load();
    return () => { active = false; };
  }, [auth]);

  if (error) return <p className="production-error" role="alert">{error}</p>;
  if (!members) return <p role="status">Carregando escritórios…</p>;
  if (!members.length) return <>{empty ?? <p>Nenhum escritório vinculado ao usuário.</p>}</>;

  return <>
    {(!quiet || members.length > 1) && <section className="production-toolbar">
      <label>Escritório
        <select value={tenant} disabled={switchDisabled} onChange={event => {
          if (switchDisabled || (confirmSwitch && !confirmSwitch())) return;
          localStorage.setItem('orbe.activeTenant', event.target.value);
          setTenant(event.target.value);
        }}>
          {members.map(member => <option key={member.tenantId} value={member.tenantId}>{member.legalName}</option>)}
        </select>
      </label>
    </section>}
    {/* A new office must start with clean forms, results and file inputs. */}
    <Fragment key={tenant}>{children(tenant)}</Fragment>
  </>;
}
