'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { apiRequest } from '@/lib/api';
import type { Choice } from '@/lib/choices';
import { corporateDocumentsAction, type ActionKey } from '@/lib/department-actions';
import { displayValue } from '@/lib/display-labels';
import { caseChoices, companyChoices, corporatePacks, fileChoices, linkedChoices, requirementChoices } from '@/lib/corporate-lists';

type Loaded={cases:Parameters<typeof caseChoices>[1];companies:Parameters<typeof companyChoices>[0];files:Parameters<typeof fileChoices>[0];packs:Parameters<typeof corporatePacks>[0]};
const label=(status:string)=>displayValue('status',status);
const none:Loaded={cases:[],companies:[],files:[],packs:[]};
const paths:Record<keyof Loaded,string>={cases:'engines/corporate/cases?limit=200',companies:'establishments',files:'documents?limit=100',packs:'engines/rules/packs'};
const uses=(key:ActionKey):(keyof Loaded)[]=>key==='corporateValidate'?['companies','packs','files']:key==='corporateCases'?[]:key==='corporateDocument'?['cases','companies','files']:['cases','companies'];

/** Lists of the corporate forms. A list that cannot be read stays empty and its field accepts the identifier. */
export function useCorporateLists(tenant:string,key:ActionKey,caseId:string,revision:number){
  const {getAccessToken}=useAuth();
  const [data,setData]=useState<Loaded>(none),[linked,setLinked]=useState<{id:string;rows:Parameters<typeof linkedChoices>[0]}>();
  const on=!!tenant&&key.startsWith('corporate');
  useEffect(()=>{
    setData(none);
    if(!on)return;
    let alive=true;
    for(const name of uses(key))void getAccessToken().then(token=>apiRequest<never[]>('/tenants/current/'+paths[name],token,{tenantId:tenant}))
      .then(rows=>{if(alive)setData(old=>({...old,[name]:rows}));}).catch(()=>{});
    return ()=>{alive=false;};
  },[on,tenant,key,revision,getAccessToken]);
  const known=data.cases.find(c=>c.id===caseId);
  const reviewing=on&&key==='corporateReview'&&/^[0-9a-f-]{36}$/i.test(caseId);
  useEffect(()=>{
    setLinked(undefined);
    if(!reviewing)return;
    let alive=true;
    void getAccessToken().then(token=>apiRequest<never[]>(corporateDocumentsAction.path.replace(':id',caseId),token,{tenantId:tenant}))
      .then(rows=>{if(alive)setLinked({id:caseId,rows});}).catch(()=>{});
    return ()=>{alive=false;};
  },[reviewing,tenant,caseId,revision,getAccessToken]);
  const rows=linked?.id===caseId?linked.rows:undefined;
  const fields:Record<string,readonly Choice[]>=!on?{}:key==='corporateValidate'?{establishmentId:companyChoices(data.companies),rulePackCode:corporatePacks(data.packs),documentId:fileChoices(data.files)}
    :key==='corporateDocument'?{requirementCode:requirementChoices(known),documentId:fileChoices(data.files)}:{};
  return {fields,cases:caseChoices(key,data.cases,data.companies,label),documents:linkedChoices(rows??[],known,label),empty:!!rows&&!rows.length};
}
