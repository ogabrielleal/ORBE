// Credit of one month that reduces the tax of the next ones.
// ICMS: LC 87/1996, art. 24, III. IPI: Decreto 7.212/2010, art. 256, § 1º. IBS and CBS: LC 214/2025, art. 53, III.
export const balanceTaxes=['ICMS','IPI','PIS','COFINS','IBS','CBS'];
/** Nothing is due before March 2027, so test amounts never become a balance. */
const starts:Record<string,string>={IBS:'2027-03',CBS:'2027-03'};

export type Movement={competence:string;code:string;debits:string;credits:string};
export type Balance={code:string;opening:string;debits:string;credits:string;due:string;closing:string;
  /** Earlier months that are still open and can change the opening balance. */
  waiting:string[]};

const positive=(value:bigint)=>value>0n?value:0n;

/**
 * Balance of each tax in `month`, carried from every earlier month.
 * `settings` may bring the balance that the company had when it started here (openingCreditMonth and openingCredit<TAX>Cents).
 * `closed` has the months already closed. What was stated at the closing never changes: a later difference goes to the next open month.
 */
export function taxBalances(month:string,movements:Movement[],settings:Record<string,string>={},closed:Map<string,Balance[]|null>=new Map()):Balance[]{
  return balanceTaxes.flatMap(code=>{
    const start=starts[code]??'';
    if(month<start)return [];
    const informed=settings.openingCreditMonth&&settings.openingCreditMonth<=month?settings.openingCreditMonth:'';
    const first=informed>start?informed:start;
    const own=movements.filter(m=>m.code===code&&m.competence>=first&&m.competence<=month);
    let carry=informed?BigInt(settings['openingCredit'+code+'Cents']||0):0n;
    let current:Balance|undefined;
    const waiting:string[]=[];
    for(const period of [...new Set([...own.map(m=>m.competence),month])].sort()){
      const rows=own.filter(m=>m.competence===period);
      const debits=rows.reduce((n,m)=>n+BigInt(m.debits),0n),credits=rows.reduce((n,m)=>n+BigInt(m.credits),0n);
      const kept=closed.get(period)?.find(b=>b.code===code);
      const net=carry+credits-debits;
      current=kept??{code,opening:String(carry),debits:String(debits),credits:String(credits),due:String(positive(-net)),closing:String(positive(net)),
        waiting:carry>0n?[...waiting]:[]};
      carry=kept?positive(BigInt(kept.closing)+carry-BigInt(kept.opening)):positive(net);
      if(!closed.has(period))waiting.push(period);
    }
    return current&&[current.opening,current.debits,current.credits].some(v=>v!=='0')?[current]:[];
  });
}
