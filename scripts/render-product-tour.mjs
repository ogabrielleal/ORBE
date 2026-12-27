// Uso local, sem autenticação. As três cenas são ilustrações com números fictícios.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const out=resolve(import.meta.dirname,'../apps/web/public/orbe');
mkdirSync(out,{recursive:true});
const fps=24,frames=120;
const scenes=[
  {file:'fiscal',title:'Fiscal',summary:'Documentos fiscais',value:'148',unit:'notas recebidas',label:'Movimento por dia',status:'Lotes validados',
    records:[['Notas de entrada','92'],['Notas de saída','56'],['Lotes validados','8 de 8']],bars:[30,64,52,85,56,36,65,55,96,81,45,75]},
  {file:'pessoal',title:'Pessoal',summary:'Folha mensal',value:'R$ 36.480,00',unit:'líquido da folha',label:'Líquido por mês',status:'Folha conferida',
    records:[['Colaboradores','12'],['Admissões','2'],['Férias no mês','3']],bars:[54,60,58,67,66,77,70,80,74,91,85,94]},
  {file:'contabil',title:'Contábil',summary:'Balancete',value:'86',unit:'lançamentos',label:'Débitos e créditos',status:'Saldos conferidos',
    records:[['Débitos','R$ 124.800,00'],['Créditos','R$ 124.800,00'],['Diferença','R$ 0,00']],bars:[34,53,42,59,51,65,58,72,66,80,72,94]}
];
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
try{
  const page=await browser.newPage();
  await page.setContent('<canvas width="1152" height="800"></canvas>');
  for(const scene of scenes){
    const ff=spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0',
      '-an','-c:v','libx264','-threads','3','-preset','medium','-crf','17','-pix_fmt','yuv420p','-g','6','-bf','0','-movflags','+faststart',resolve(out,scene.file+'.mp4')],
      {stdio:['pipe','inherit','inherit'],windowsHide:true});
    const done=once(ff,'close');
    for(let i=0;i<frames;i++){
      const frame=await page.evaluate(({s,t})=>{
        const canvas=document.querySelector('canvas'),c=canvas.getContext('2d');
        const ink='#102b4a',muted='#4c677d',green='#01776f',teal='#00ada1';
        const ease=x=>1-Math.pow(1-Math.min(1,Math.max(0,x)),3);
        function rect(x,y,w,h,r,fill){
          c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();
        }
        function text(str,x,y,px=25,color=ink,weight=600,align='left'){
          c.font=weight+' '+px+'px "Segoe UI", Arial, sans-serif';c.textAlign=align;c.fillStyle=color;c.fillText(str,x,y);
        }
        function check(x,y,alpha){
          c.save();c.translate(x,y);c.scale(alpha,alpha);rect(-16,-16,32,32,16,'#d4f6eb');
          c.strokeStyle=green;c.lineWidth=3.5;c.lineCap='round';c.beginPath();c.moveTo(-7,0);c.lineTo(-2,5);c.lineTo(7,-6);c.stroke();c.restore();
        }
        rect(0,0,1152,800,0,'#f1f6f9');rect(0,0,1152,86,0,'#fff');
        text('ORBE',44,55,36,ink,800);text('/',169,54,28,'#96abba');text(s.title,206,54,27,ink,600);
        rect(844,19,261,48,24,'#e6f6f3');text('Empresa exemplo',974,52,23,green,600,'center');
        text(s.summary,45,166,42,ink,700);text('Dezembro  ·  2026',1107,164,24,muted,500,'right');
        rect(44,208,405,240,26,ink);
        text(s.value,78,305,s.file==='pessoal'?45:64,'white',700);text(s.unit,79,354,28,'#d4e6f4',500);
        rect(79,397,315,9,5,'#38536c');rect(79,397,315*(.13+.87*ease(t*1.5)),9,5,'#52e0c3');
        rect(471,208,636,240,26,'white');text(s.label,505,260,26,muted);
        s.bars.forEach((v,j)=>{
          const height=v*(.16+1.27*ease((t-.019*j)*2.3));
          const x=506+j*48;
          if(s.file==='contabil'){
            rect(x,411-height,15,height,5,'#365981');rect(x+17,411-height,15,height,5,teal);
          }else rect(x,411-height,30,height,7,j<=t*19?teal:'#cdebe7');
        });
        rect(44,470,1063,285,26,'#fff');
        text('Conferência',78,528,29,ink,700);
        const progress=ease((t-.69)*5);
        if(progress>0){
          c.globalAlpha=progress;rect(778,492+10*(1-progress),290,48,24,'#def8ee');
          text(s.status,923,525+10*(1-progress),23,green,650,'center');c.globalAlpha=1;
        }
        s.records.forEach(([title,value],j)=>{
          const y=594+j*60, done=ease((t-.13-.19*j)*5);
          rect(78,y-40,985,2,0,'#e7eef3');rect(80,y-24,31,31,16,'#edf1f6');check(96,y-9,done);
          text(title,135,y,25,muted,500);
          c.globalAlpha=.18+.82*done;text(value,1060,y,27,ink,650,'right');c.globalAlpha=1;
        });
        return canvas.toDataURL('image/jpeg',.96).split(',')[1];
      },{s:scene,t:i/(frames-1)});
      const bytes=Buffer.from(frame,'base64');
      if(i===frames-1)writeFileSync(resolve(out,scene.file+'.jpg'),bytes);
      if(!ff.stdin.write(bytes))await once(ff.stdin,'drain');
    }
    ff.stdin.end();
    const [code]=await done;
    if(code!==0)throw Error('Erro ao codificar '+scene.file);
    console.log(scene.file,frames,'quadros');
  }
}finally{await browser.close();}
