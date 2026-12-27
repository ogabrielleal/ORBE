// Banco Central, Manual de Padrões para Iniciação do Pix, QR dinâmico (BR Code).
function checksum(payload:string){
  let crc=0xffff;
  for(const byte of Buffer.from(payload,'utf8')){
    crc^=byte<<8;
    for(let i=0;i<8;i++)crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4,'0');
}
const tag=(id:string,value:string)=>id+String(Buffer.byteLength(value)).padStart(2,'0')+value;
export function dynamicCode(location:string,name:string,city:string){
  const url=location.replace(/^https:\/\//i,'');
  if(!/^[a-z0-9.-]+\.[a-z]{2,}\/[-a-z0-9._~/%?=&]+$/i.test(url)||url.length>77||
    !/^[A-Za-z0-9 .-]{1,25}$/.test(name)||!/^[A-Za-z0-9 .-]{1,15}$/.test(city))return '';
  const payload='000201010212'+tag('26',tag('00','br.gov.bcb.pix')+tag('25',url))+
    '5204000053039865802BR'+tag('59',name)+tag('60',city)+'62070503***6304';
  return payload+checksum(payload);
}
export function validCode(code:string){
  return code.length<=1500&&code.startsWith('000201')&&code.slice(-8,-4)==='6304'&&
    code.slice(-4).toUpperCase()===checksum(code.slice(0,-4));
}
