import { isRealIsoDate } from '../money.js';

export interface CorporateRequirement {code:string;description:string;required:boolean;dueOffsetDays?:number}
export interface CorporateCaseInput {caseType:string;openedAt:string;requirements:CorporateRequirement[];documents:Array<{requirementCode:string;documentId:string;validated:boolean}>}
export function validateCorporateCase(input:CorporateCaseInput){
  if(!isRealIsoDate(input.openedAt))throw new Error('openedAt must be a real calendar date in YYYY-MM-DD.');const opened=Date.parse(`${input.openedAt}T00:00:00Z`);if(!Number.isFinite(opened))throw new Error('openedAt must use YYYY-MM-DD.');
  const codes=new Set<string>();for(const requirement of input.requirements){if(!requirement.code||!requirement.description)throw new Error('Every corporate requirement requires code and description.');if(requirement.dueOffsetDays!==undefined&&(!Number.isSafeInteger(requirement.dueOffsetDays)||requirement.dueOffsetDays<0))throw new Error(`Requirement ${requirement.code} has an invalid dueOffsetDays.`);if(codes.has(requirement.code))throw new Error(`Duplicate requirement ${requirement.code}.`);codes.add(requirement.code);}
  const byCode=new Map<string,typeof input.documents>();for(const doc of input.documents){if(!codes.has(doc.requirementCode))throw new Error(`Document refers to unknown requirement ${doc.requirementCode}.`);const list=byCode.get(doc.requirementCode)??[];list.push(doc);byCode.set(doc.requirementCode,list);}
  const checklist=input.requirements.map(req=>{const docs=byCode.get(req.code)??[];const valid=docs.some(d=>d.validated);const missing=req.required&&!valid;const due=req.dueOffsetDays===undefined?null:new Date(opened+req.dueOffsetDays*86400000).toISOString().slice(0,10);return {requirementCode:req.code,description:req.description,required:req.required,documentCount:docs.length,validated:valid,missing,dueDate:due};});
  const blockers=checklist.filter(x=>x.missing).map(x=>x.requirementCode);
  return {engineCode:'ORBE-CORPORATE-1',caseType:input.caseType,checklist,blockers,readyForSubmission:blockers.length===0,status:blockers.length?'PENDING_DOCUMENTS' as const:'READY_FOR_TECHNICAL_REVIEW' as const,automaticSubmissionAllowed:false};
}
