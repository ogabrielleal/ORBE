// Measures the legal search against questions with a known answer. Deterministic: no model takes part.
const label=text=>text.split(' ·')[0];
/** search: (question,state)=>passages already filtered by the abstention rule. */
export async function evaluate(golden,search){
  const misses=[],samples=[];
  let first=0,third=0,reciprocal=0,asked=0,refused=0,off=0,isolated=0,states=0;
  for(const g of golden){
    const found=await search(g.question,g.state),names=found.map(f=>f.source.replace(/^T-/,'')+' '+label(f.label));
    const miss=()=>misses.push(g.question+' -> '+(names.join(', ')||'nada'));
    if(g.absent){states++;if(names.some(n=>g.absent.some(a=>n.startsWith(a))))miss();else isolated++;continue;}
    if(!g.expect.length){off++;if(found.length)miss();else refused++;continue;}
    const rank=names.findIndex(n=>g.expect.includes(n));
    asked++;first+=rank===0;third+=rank>=0&&rank<3;reciprocal+=rank>=0?1/(rank+1):0;
    if(rank<0||rank>2)miss();
    samples.push({user_input:g.question,retrieved_contexts:found.map(f=>f.content),retrieved_context_ids:names,reference_context_ids:g.expect});
  }
  const part=(n,total)=>+(n/total).toFixed(3);
  return {report:{perguntas:asked,acerto1:part(first,asked),acerto3:part(third,asked),mrr:part(reciprocal,asked),recusasCorretas:refused+'/'+off,isolamentoPorEstado:isolated+'/'+states},
    ok:third/asked>=.9&&refused>=off*.9&&isolated===states,misses,samples};
}
