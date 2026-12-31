const paths = {
  home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',
  list:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  stamp:'M3 9h18L12 3 3 9Zm2 3v5m5-5v5m4-5v5m5-5v5M3 21h18',
  chart:'M4 20h16M6 16V9m6 7V4m6 12v-5',
  briefcase:'M3 8h18v12H3zM8 8V4h8v4M3 12l9 2 9-2M12 13v3',
  monitor:'M3 4h18v13H3zM12 17v3M8 21h8',
  layers:'M2 7 12 2l10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  card:'M3 5h18v14H3zM3 10h18M6 15h3',
  down:'m6 9 6 6 6-6',
  menu:'M3 5h18M3 12h18M3 19h18',
  right:'m9 6 6 6-6 6',
  note:'M6 3h8l5 5v13H5V3h1m8 0v6h5M9 13h6M9 17h4',
  book:'M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1Zm0 0v14',
  people:'M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m11-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-3.6a4 4 0 0 1 0 7.2m1 3.5a4 4 0 0 1 4 4V20',
  folder:'M2 7a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10H2V7Zm0 4h20',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  office:'M4 21V3h11v18M15 10h5v11M2 21h20M8 7h3m-3 4h3m-3 4h3',
  arrow:'M4 12h16m-6-6 6 6-6 6',
  open:'M5 19 19 5M6 5h13v13',
  search:'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 16l5 5',
  close:'M6 6l12 12M18 6 6 18',
  exit:'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2',
  bell:'M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2Zm4 5h4',
  upload:'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4',
  clock:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  back:'m15 6-6 6 6 6',
  check:'m4 6 2 2 4-4m3 3h7M4 16l2 2 4-4m3 3h7',
  settings:'M4 7h4m5 0h7M4 17h7m5 0h4M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm3 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z'
};
export type IconName=keyof typeof paths;
export function Icon({name,size=19}:{name:IconName;size?:number}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
