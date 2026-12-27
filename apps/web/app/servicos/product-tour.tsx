'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import s from './public.module.css';

export const departments=[
  {key:'fiscal',code:'fiscal',name:'Fiscal',title:'Confira as notas recebidas',text:'Veja as entradas e saídas, confira os lotes e acompanhe a apuração dos impostos.',value:'148 notas recebidas',detail:'92 entradas, 56 saídas e 8 lotes validados.'},
  {key:'pessoal',code:'payroll',name:'Pessoal',title:'Acompanhe a folha mensal',text:'Revise admissões, férias e o valor líquido da folha antes de fechar a competência.',value:'R$ 36.480,00 líquidos',detail:'12 colaboradores, 2 admissões e 3 pessoas em férias.'},
  {key:'contabil',code:'accounting',name:'Contábil',title:'Revise o balancete',text:'Confira os lançamentos, compare débitos e créditos e investigue diferenças antes do fechamento.',value:'86 lançamentos',detail:'Débitos e créditos de R$ 124.800,00. Diferença de R$ 0,00.'}
] as const;
const limit=(n:number)=>Math.max(0,Math.min(n,1));

export function ProductTour(){
  const zone=useRef<HTMLElement>(null);
  const sticky=useRef<HTMLDivElement>(null);
  const videos=useRef<(HTMLVideoElement|null)[]>([]);
  const manual=useRef(false);
  const current=useRef(0);
  const [active,setActive]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [failed,setFailed]=useState(false);
  const [ready,setReady]=useState(false);
  const sample=departments[active]!;

  const stop=useCallback(()=>{
    for(const video of videos.current)video?.pause();
    setPlaying(false);
  },[]);
  const select=useCallback((index:number)=>{
    if(index===current.current)return;
    stop();setFailed(false);current.current=index;setActive(index);
  },[stop]);
  const progress=useCallback((index:number,fraction:number)=>{
    sticky.current?.style.setProperty('--progress',String(fraction));
    const video=videos.current[index];
    if(!video||!Number.isFinite(video.duration))return;
    const time=Math.min(fraction*video.duration,video.duration-.045);
    if(Math.abs(video.currentTime-time)>.038)video.currentTime=Math.max(0,time);
  },[]);

  useEffect(()=>{
    const area=zone.current!;
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    const observer=new IntersectionObserver(([entry])=>{
      if(entry?.isIntersecting)setReady(true);
      else stop();
    },{rootMargin:'320px 0px'});
    observer.observe(area);
    let frame=0;
    function update(){
      frame=0;
      const pin=sticky.current;
      if(!pin||motion.matches||manual.current)return;
      const bounds=area.getBoundingClientRect();
      const distance=bounds.height-pin.offsetHeight;
      if(distance<20||bounds.top>window.innerHeight||bounds.bottom<0)return;
      const top=parseFloat(getComputedStyle(pin).top)||0;
      const position=limit((top-bounds.top)/distance)*departments.length;
      const index=Math.min(Math.floor(position),departments.length-1);
      select(index);
      progress(index,limit((position-index)*1.15));
    }
    function sync(){
      if(!frame)frame=requestAnimationFrame(update);
    }
    function scroll(){
      if(manual.current&&!motion.matches){
        manual.current=false;stop();
      }
      sync();
    }
    const clips=videos.current;
    clips.forEach(video=>video?.addEventListener('loadedmetadata',sync));
    window.addEventListener('scroll',scroll,{passive:true});
    window.addEventListener('resize',sync);
    motion.addEventListener('change',sync);
    sync();
    return ()=>{
      cancelAnimationFrame(frame);observer.disconnect();
      clips.forEach(video=>video?.removeEventListener('loadedmetadata',sync));
      window.removeEventListener('scroll',scroll);window.removeEventListener('resize',sync);
      motion.removeEventListener('change',sync);
    };
  },[select,stop,progress]);

  function choose(index:number){
    stop();setReady(true);select(index);
    const pin=sticky.current!,bounds=zone.current!.getBoundingClientRect();
    const length=bounds.height-pin.offsetHeight;
    manual.current=true;
    if(length>20&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      window.scrollTo({top:window.scrollY+bounds.top-(parseFloat(getComputedStyle(pin).top)||0)+length*(index+.06)/departments.length,behavior:'instant'});
    }
    progress(index,0);
  }
  async function play(){
    const video=videos.current[active];
    if(!video)return;
    manual.current=true;
    if(!video.paused){stop();return;}
    if(video.currentTime>video.duration-.15)video.currentTime=0;
    try{await video.play();}catch(e){if((e as Error).name!=='AbortError')setFailed(true);}
  }

  return <section ref={zone} id="demonstracao" className={s.tour} aria-label="Demonstração do ORBE">
    <a href="#fluxo" className={s.skip}>Pular demonstração</a>
    <div className={s.pinned} ref={sticky}>
      <div className={s.tourIntro}>
        <span className={s.kicker}>Por dentro do ORBE</span>
        <h2>Um mês, <em>três olhares.</em></h2>
        <p className={s.scrubHint}>Role para avançar ou escolha um departamento.</p>
        <div className={s.chapters} role="group" aria-label="Explorar departamentos">
          {departments.map(({name,key},i)=><button key={key} type="button" aria-pressed={i===active} onClick={()=>choose(i)}>
            <span aria-hidden="true">0{i+1}</span>{name}<b aria-hidden="true">↗</b>
          </button>)}
        </div>
        <div className={s.description} key={sample.key}>
          <h3>{sample.title}</h3><p>{sample.text}</p>
          {active===0&&<span className={s.example}>Apuração de ICMS</span>}
        </div>
      </div>
      <div className={s.theater}>
        <div className={s.screen}>
          {departments.map(({key,name},index)=><video
            key={key} hidden={index!==active} src={ready?'/orbe/'+key+'.mp4':undefined}
            ref={node=>{videos.current[index]=node;}} muted playsInline preload="metadata"
            width="1152" height="800" poster={'/orbe/'+key+'.jpg'} aria-label={'Demonstração sem áudio de '+name}
            onPlay={()=>setPlaying(true)} onPause={()=>{if(current.current===index)setPlaying(false);}}
            onError={()=>{if(current.current===index)setFailed(true);}}
            onTimeUpdate={e=>{if(manual.current&&current.current===index&&e.currentTarget.duration)
              sticky.current?.style.setProperty('--progress',String(e.currentTarget.currentTime/e.currentTarget.duration));}}
          />)}
          {failed&&<img className={s.poster} alt={sample.value} src={'/orbe/'+sample.key+'.jpg'}/>}
        </div>
        <div className={s.controls}>
          {!failed&&<button type="button" onClick={()=>void play()} aria-label={playing?'Pausar vídeo':'Reproduzir vídeo'}>
            <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path d={playing?'M5 3h4v14H5z M12 3h4v14h-4z':'M5 2 18 10 5 18Z'}/>
            </svg>
          </button>}
          <span className={s.track}><i/></span>
          <span>0{active+1} / 03</span>
        </div>
        <div className={s.caption}>Exemplo fictício <span>·</span> {sample.value}<span className={s.sr}>. {sample.detail}</span></div>
      </div>
    </div>
  </section>;
}
