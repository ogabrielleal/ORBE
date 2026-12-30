type Bag=Record<string,unknown>;
export type SupplierRegime='NORMAL'|'SIMPLES'|'MEI';
const text=(value:unknown)=>typeof value==='string'||typeof value==='number'?String(value).trim():'';

/**
 * How the supplier owes IBS or CBS in this purchase, from what the invoice says.
 * NF-e: CRT and tpRegimeIBSCBS (NT 2026.005). NFS-e: opSimpNac. Undefined means the invoice does not settle it.
 */
export function supplierRegime(payload:Bag,item:Bag,tax:'IBS'|'CBS'):SupplierRegime|undefined{
  const crt=text(payload.crt),option=text(payload.reformRegime),service=text(payload.simplesOption);
  if(crt==='4'||service==='2')return 'MEI';
  // The supplier chose to pay IBS and CBS outside the DAS.
  if(option==='1'||option==='4')return 'NORMAL';
  // The option for the Simples is still pending, and the invoice brings both ways of paying.
  if(option==='2'||option==='3')return undefined;
  if(text(item[tax==='IBS'?'ibsSimplesCents':'cbsSimplesCents']))return 'SIMPLES';
  if(crt==='3'||service==='1')return 'NORMAL';
  // Above the sublimit, IBS leaves the DAS and CBS stays.
  if(crt==='2')return tax==='IBS'?'NORMAL':'SIMPLES';
  if(crt==='1'||service==='3')return 'SIMPLES';
  return undefined;
}
