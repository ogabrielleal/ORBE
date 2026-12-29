// Free-form records (scope, questionnaire, cost centers...) edited as rows instead of JSON.
// Whatever the rows cannot show is kept exactly as it was saved.
export type Pair={key:string;text:string;kept?:unknown};
export type Item={text:string;kept?:unknown};

const nested=(value:unknown)=>value!==null&&typeof value==='object';
const shown=(value:unknown)=>typeof value==='string'?value:value===undefined?'':JSON.stringify(value);

function parse(json:string,fallback:unknown):unknown{
  if(!json.trim())return fallback;
  try{return JSON.parse(json);}catch{return fallback;}
}
/** An untouched value keeps its type. An edited number stays a number and yes/no stays yes/no. */
function typed(text:string,kept:unknown){
  if(kept===undefined||typeof kept==='string')return text;
  if(nested(kept)||shown(kept)===text)return kept;
  if(typeof kept==='number'&&/^-?\d+(\.\d+)?$/.test(text)&&Number.isFinite(Number(text)))return Number(text);
  if(typeof kept==='boolean'&&/^(true|false)$/.test(text))return text==='true';
  return text;
}

export const locked=(row:{kept?:unknown})=>nested(row.kept);

/** Lists that were saved as a record, or the reverse, are not converted: the caller shows them read-only. */
export const mismatched=(json:string,list:boolean)=>{
  if(!json.trim())return false;
  try{const value=JSON.parse(json) as unknown;return !nested(value)||Array.isArray(value)!==list;}catch{return true;}
};

export function readPairs(json:string):Pair[]{
  const value=parse(json,{});
  if(!nested(value)||Array.isArray(value))return [];
  return Object.entries(value as Record<string,unknown>).map(([key,kept])=>({key,text:shown(kept),kept}));
}
/** Rows still without a name stay out until they are named. */
export function writePairs(rows:readonly Pair[]):string{
  const entries=rows.filter(r=>r.key.trim()).map(r=>[r.key.trim(),typed(r.text,r.kept)] as const);
  return entries.length?JSON.stringify(Object.fromEntries(entries)):'{}';
}
export function repeated(rows:readonly Pair[],index:number):boolean{
  const key=rows[index]?.key.trim();
  return !!key&&rows.some((r,i)=>i!==index&&r.key.trim()===key);
}

export function readItems(json:string):Item[]{
  const value=parse(json,[]);
  return Array.isArray(value)?value.map(kept=>({text:shown(kept),kept})):[];
}
export function writeItems(rows:readonly Item[]):string{
  return JSON.stringify(rows.filter(r=>r.text.trim()).map(r=>typed(r.text.trim(),r.kept)));
}
