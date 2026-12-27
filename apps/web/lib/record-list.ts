const collator=new Intl.Collator('pt-BR',{numeric:true,sensitivity:'base'});

export function searchTerm(value:unknown){
  return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
}

export function matchesSearch(value:string,query:string){
  if(!query.trim())return true;
  const text=searchTerm(value);
  return searchTerm(query).split(/\s+/).every(word=>text.includes(word));
}

// Nas tabelas de cobrança, alguns valores já chegam formatados para leitura.
export function sortValueOf(key:string,raw:unknown,text:string){
  if(typeof raw==='number')return raw;
  if(typeof raw==='string'){
    if(/(?:_at|At)$/.test(key)&&Number.isFinite(Date.parse(raw)))return Date.parse(raw);
    if(/^\d{4}-\d\d-\d\d$/.test(raw))return raw;
    if(/(?:_cents|Cents)$/.test(key)&&/^-?\d+$/.test(raw)&&Number.isSafeInteger(Number(raw)))return Number(raw);
  }
  const date=/^(\d{2})\/(\d{2})\/(\d{4})(?:$| – )/.exec(text);
  if(date)return [date[3],date[2],date[1]].join('-');
  const price=/^(-?)(R\$|US\$|€|[A-Z]{3})\s*([\d.]+),(\d{2})$/.exec(text);
  if(price)return Number(price[1]+price[3]!.replaceAll('.','')+price[4]);
  return text;
}

export type ListState={query:string;choice:string;page:number;sort:number|null;descending:boolean};
export const initialList:ListState={query:'',choice:'',page:0,sort:null,descending:false};

export function listPage<T>(rows:readonly T[],state:ListState,describe:(row:T)=>string,
  facet?:(row:T)=>string,sortValue?:(row:T)=>string|number,size=10){
  const choices=facet?[...new Set(rows.map(facet).filter(Boolean))].sort(collator.compare):[];
  const choice=choices.includes(state.choice)?state.choice:'';
  const filtered=rows.map((row,index)=>({row,index})).filter(({row})=>
    (!choice||facet?.(row)===choice)&&(!state.query.trim()||matchesSearch(describe(row),state.query)));
  if(sortValue)filtered.sort((a,b)=>{
    const x=sortValue(a.row),y=sortValue(b.row);
    const result=typeof x==='number'&&typeof y==='number'?x-y:collator.compare(String(x),String(y));
    return state.descending?-result:result;
  });
  const count=filtered.length;
  const last=Math.max(0,Math.ceil(count/size)-1);
  const page=Math.min(Math.max(0,state.page),last);
  const from=page*size;
  return {page,from,count,last,choices,choice,shown:filtered.slice(from,from+size)};
}
