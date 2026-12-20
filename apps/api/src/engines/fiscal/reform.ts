import { asCents, assertNonNegative, roundRatio, toBigIntCents, type Cents } from '../money.js';
import type { FiscalItemInput, FiscalRule } from './fiscal.engine.js';

export interface ReformParameters {
  stateRateBps?:number;
  municipalRateBps?:number;
  reductionBps?:number;
  deferralBps?:number;
  unitCents?:Cents;
  unit?:string;
}

function rate(value:number|undefined,field:string,max=100000){
  if(!Number.isSafeInteger(value)||Number(value)<0||Number(value)>max)throw new Error('Alíquota inválida em '+field);
  return value!;
}

export function validateReform(rule:FiscalRule){
  if(!['IBS','CBS','SELECTIVE'].includes(rule.method))return;
  const code=rule.method==='SELECTIVE'?'IS':rule.method;
  if(rule.taxCode!==code || !rule.match?.taxClass || !/^\d{6}$/.test(rule.match.taxClass))
    throw new Error('Confirme taxCode e a classificação tributária da regra de '+code+'.');
  if(rule.balanceTreatment && rule.balanceTreatment!=='LIABILITY')throw new Error('Use uma regra de crédito separada.');
  if(rule.method==='IBS'){
    rate(rule.stateRateBps,'stateRateBps');
    rate(rule.municipalRateBps,'municipalRateBps');
    if(rule.rateBps!==undefined) throw new Error('Informe as parcelas estadual e municipal do IBS separadamente.');
  }else if(rule.method==='CBS'||rule.unitCents===undefined||rule.rateBps!==undefined)rate(rule.rateBps,'rateBps');
  if(rule.unitCents!==undefined){
    if(rule.method!=='SELECTIVE'||!rule.unit?.trim()||toBigIntCents(rule.unitCents)<=0n)
      throw new Error('Parcela específica exige IS, unidade e valor unitário positivo.');
  }
  if(rule.method==='SELECTIVE' && (rule.reductionBps!==undefined||rule.deferralBps!==undefined))throw new Error('Redução ou diferimento incompatível com esta modalidade do IS.');
  if(rule.reductionBps!==undefined)rate(rule.reductionBps,'reductionBps',10000);
  if(rule.deferralBps!==undefined)rate(rule.deferralBps,'deferralBps',10000);
}

export function reformTax(rule:FiscalRule,item:FiscalItemInput,base:bigint,components:Record<string,string|number>){
  validateReform(rule);
  components.taxClass=rule.match!.taxClass!;
  const reduction=rule.reductionBps??0;
  const deferral=rule.deferralBps??0;
  components.reductionBps=reduction;
  components.deferralBps=deferral;
  function part(key:string,bps:number){
    const gross=roundRatio(base*BigInt(bps)*BigInt(10000-reduction),100000000n);
    const deferred=roundRatio(gross*BigInt(deferral),10000n);
    components[key+'RateBps']=bps;
    components[key+'DeferredCents']=asCents(deferred);
    components[key+'Cents']=asCents(gross-deferred);
    return gross-deferred;
  }
  if(rule.method==='IBS')return part('state',rule.stateRateBps!)+part('municipal',rule.municipalRateBps!);
  let tax=part('federal',rule.rateBps??0);
  if(rule.unitCents!==undefined){
    const quantity=toBigIntCents(item.quantityMilli!,'quantityMilli');
    assertNonNegative(quantity,'quantityMilli');
    if(!quantity||item.unit!==rule.unit)throw new Error('Informe quantidade positiva e unidade da regra de IS.');
    const specific=roundRatio(quantity*toBigIntCents(rule.unitCents),1000n);
    components.specificCents=asCents(specific);
    components.unit=rule.unit!;
    components.quantityMilli=asCents(quantity);
    tax+=specific;
  }
  return tax;
}
