import {z} from 'zod';
import type {FiscalRulePack} from './fiscal.engine.js';
import {publicSources} from './document-review.js';
import {validateSelector} from './select-rule.js';

const entry=z.object({
  establishmentId:z.string().uuid().optional(),
  description:z.string().trim().min(3).max(300),
  legalBasis:z.string().trim().min(3).max(300),
  sourceUrl:z.string().max(1200),
  match:z.object({
    ncm:z.string().regex(/^\d{8}$/).optional(),cfop:z.string().regex(/^[123567]\d{3}$/).optional(),
    cest:z.string().regex(/^\d{7}$/).optional(),cst:z.string().regex(/^\d{2,3}$/).optional(),
    csosn:z.string().regex(/^\d{3}$/).optional(),serviceCode:z.string().regex(/^[\d.]{2,15}$/).optional(),
    taxClass:z.string().regex(/^\d{6}$/).optional(),reformCst:z.string().regex(/^\d{3}$/).optional()
  }).strict()
}).strict();
export const catalogDraft=z.object({
  establishmentId:z.string().uuid(),competence:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  baseVersion:z.number().int().positive(),pack:z.string().min(1).max(80),
  products:z.array(entry.omit({establishmentId:true}).extend({rule:z.string().min(1).max(120)}).strict()).min(1).max(500)
}).strict();

type Hint={code:string;tax:string;description:string;match:Record<string,string>;legalBasis?:string;sourceUrl?:string;unitOnly?:boolean};

// Classification entries are editorial guidance. Keep the original selectors for the engine.
export function classificationRules(pack:FiscalRulePack,sources:unknown,company?:string){
  const references=new Set(publicSources(sources).map(s=>s.url));
  const out:Hint[]=[];
  for(const rule of pack.rules){
    const {taxCode:tax,code,match}=rule;
    const unitOnly=rule.method==='SELECTIVE'&&rule.unitCents!==undefined&&rule.rateBps===undefined;
    if(rule.classifications===undefined){
      if(tax&&match)out.push({code,tax,match,unitOnly,description:typeof rule.description==='string'?rule.description.slice(0,300):''});
      continue;
    }
    const list=z.array(entry).min(1).max(5000).safeParse(rule.classifications);
    if(!list.success||!tax||!match?.operation)throw Error('Confira os campos de classificação, tributo e operação em '+code+'.');
    let visible=false;
    for(const {establishmentId,...ref} of list.data){
      if(company&&establishmentId&&establishmentId!==company)continue;
      visible=true;
      if(!references.has(ref.sourceUrl))throw Error('A fonte de classificação deve constar nas referências da versão de '+code+'.');
      if(!Object.keys(ref.match).length||Object.entries(ref.match).some(([key,value])=>{
        const required=match[key as keyof typeof match];
        return required!==undefined&&required!==value;
      }))throw Error('Classificação vazia ou divergente da regra '+code+'.');
      const fields={...match,...ref.match};
      validateSelector({code,match:fields});
      if((fields.cst&&fields.csosn)||(fields.ncm&&fields.serviceCode)||
        (tax!=='IS'&&fields.reformCst&&fields.taxClass&&!fields.taxClass.startsWith(fields.reformCst)))
        throw Error('Classificações incompatíveis na regra '+code+'.');
      out.push({code,tax,unitOnly,...ref,match:fields});
    }
    if(!visible||rule.description)out.push({code,tax,unitOnly,match,description:rule.description?.slice(0,300)??''});
  }
  return out;
}
