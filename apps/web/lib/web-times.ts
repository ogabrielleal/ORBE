// Tempo sentido na tela. Só sai o nome da tela e um número: nenhum endereço, filtro ou dado de cliente.
type Entry={screen:string;kind:'open'|'request';ms:number};
const LIMIT=40,EVERY=60_000,QUIET=800;
let screen='',opened=0,running=0,last=0,counting=false,sent=0;
let queue:Entry[]=[];
let quiet:ReturnType<typeof setTimeout>|undefined;

const push=(entry:Entry)=>{if(entry.screen&&queue.length<LIMIT)queue.push({...entry,ms:Math.round(entry.ms)});};
/** Uma troca de tela começa a contagem. Ela termina na última resposta antes de um período sem chamadas. */
export function enterScreen(id:string|undefined,now=performance.now()){
  clearTimeout(quiet);
  screen=id??'';opened=now;last=0;counting=!!id;
}
/** Aba em segundo plano é desacelerada pelo navegador e daria um tempo falso. */
export function leaveScreen(){counting=false;}
export function startRequest(now=performance.now()){
  const from=screen;
  let done=false;
  running++;clearTimeout(quiet);
  return (end=performance.now())=>{
    if(done)return;
    done=true;running--;
    push({screen:from,kind:'request',ms:end-now});
    if(!counting||from!==screen)return;
    last=end;
    if(running<=0)quiet=setTimeout(()=>{
      if(counting&&last)push({screen,kind:'open',ms:last-opened});
      counting=false;
    },QUIET);
  };
}
/** Entrega no máximo uma vez por minuto, junto do uso normal. */
export function takeTimes(now=Date.now()){
  if(!sent){sent=now;return [];}
  if(!queue.length||now-sent<EVERY)return [];
  sent=now;
  const entries=queue;
  queue=[];
  return entries;
}
