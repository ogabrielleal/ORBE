import type { ActionKey } from './department-actions';
import type { Choice } from './choices';

export type CorporateCase={id:string;establishmentId:string;caseCode:string;caseType:string;status:string;checklist?:{requirementCode:string;description?:string;validated?:boolean}[]|null};
export type LinkedDocument={documentId:string;fileName:string|null;requirementCode:string;status:string};
type Company={id:string;legalName:string;cnpj:string;status?:string};
type File={id:string;fileName:string;status:string;departmentCode?:string;uploadedAt?:string};
type Pack={code:string;name:string;departmentCode:string;versionStatus?:string|null};

// Same stages the API accepts for each action.
const receiving=['intake','pending_documents','ready_review'],finished=['closed','cancelled'];
const accepts=(key:ActionKey,status:string)=>key==='corporateReview'||key==='corporateDocument'?receiving.includes(status):key==='corporateTransition'?!finished.includes(status):true;

export const caseChoices=(key:ActionKey,cases:readonly CorporateCase[],companies:readonly Company[],label:(status:string)=>string):Choice[]=>cases.filter(c=>accepts(key,c.status)).map(c=>({value:c.id,
  text:[c.caseCode,companies.find(e=>e.id===c.establishmentId)?.legalName].filter(Boolean).join(' · '),hint:c.caseType.replaceAll('_',' ')+' · '+label(c.status)}));

export const requirementChoices=(item?:CorporateCase):Choice[]=>(item?.checklist??[]).map(r=>({value:r.requirementCode,text:r.description||r.requirementCode,hint:r.requirementCode+(r.validated?' · já validada':'')}));

/** Documents still waiting for review come first. A restricted name is not sent by the server. */
export const linkedChoices=(rows:readonly LinkedDocument[],item:CorporateCase|undefined,label:(status:string)=>string):Choice[]=>[...rows].sort((a,b)=>Number(b.status==='received')-Number(a.status==='received')).map(d=>({value:d.documentId,
  text:d.fileName??'Documento restrito · '+d.documentId.slice(0,8),
  hint:(item?.checklist?.find(r=>r.requirementCode===d.requirementCode)?.description||d.requirementCode)+' · '+label(d.status)}));

export const fileChoices=(rows:readonly File[]):Choice[]=>rows.filter(f=>f.status==='active'&&['GENERAL','CORPORATE'].includes(f.departmentCode??'GENERAL'))
  .map(f=>({value:f.id,text:f.fileName,...(f.uploadedAt?{hint:new Date(f.uploadedAt).toLocaleDateString('pt-BR')}:{})}));

export const companyChoices=(rows:readonly Company[]):Choice[]=>rows.filter(e=>(e.status??'active')==='active').map(e=>({value:e.id,text:e.legalName,hint:e.cnpj}));
export const corporatePacks=(rows:readonly Pack[]):Choice[]=>rows.filter(p=>p.departmentCode==='CORPORATE'&&p.versionStatus==='active').map(p=>({value:p.code,text:p.name,hint:p.code}));
