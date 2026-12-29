const sales=new Set(['VENDA','REVENDA','VENDA DE MERCADORIA','VENDA DE MERCADORIAS','VENDA DE PRODUTOS','SERVICO PRESTADO','PRESTACAO DE SERVICOS']);
const made=new Set(['INDUSTRIALIZACAO','VENDA DE PRODUCAO']);
// Own production, industrialization done for another company, and sales under tax substitution. Shipments such as 5.901 stay out.
const salesCfop=/^[567](10[1-9]|11\d|12[0-5]|40[1-5])$/;

/** Whether an outgoing operation is a sale or a service. "Industrialização" also names simple shipments, so its CFOP decides. */
export function isRevenue(direction:string,operation?:string|null,cfop?:string|null){
  if(direction!=='Saída')return false;
  const kind=(operation??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[_\s]+/g,' ').trim();
  return sales.has(kind)||made.has(kind)&&salesCfop.test((cfop??'').replace(/\D/g,''));
}
