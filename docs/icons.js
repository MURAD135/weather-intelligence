// Local, original line icons. The larger graphic identifies the active variable.
const basic={
  map:'M3 5 9 3l6 3 6-2v15l-6 2-6-3-6 2ZM9 3v15m6-12v15',
  layers:'m2 8 10-5 10 5-10 5ZM3 12.5l9 4.5 9-4.5M3 17l9 4.5 9-4.5',
  info:'M12 11v5m0-9v.3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  globe:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0M2.5 12h19M12 2.5c-5.3 5.2-5.3 13.8 0 19 5.3-5.2 5.3-13.8 0-19',
  moon:'M20.5 14.5A9 9 0 0 1 9.5 3.4a9.1 9.1 0 1 0 11 11.1Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19m0-14-1.5 1.5m-11 11L5 19',
  code:'m7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  external:'M8 6H4v14h14v-4M13 4h7v7m0-7L10 14',
  search:'M17.2 10.4a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 0 1 13.6 0M15.5 15.5 21 21',
  down:'m6 9 6 6 6-6',open:'M4 12h16m-6-6 6 6-6 6',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',x:'M6 6l12 12m0-12L6 18',
  fit:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  play:'M7.5 4.5 19 12 7.5 19.5Z',pause:'M8 5v14m8-14v14',left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',
  compare:'M4 8h16m-5-5 5 5-5 5M20 16H4m5 5-5-5 5-5',
  table:'M3 4h18v16H3zM3 10h18M3 15h18M10 10v10',
  pointer:'M4 3.5 20 10l-7 2.5L10 20ZM13 13l7 7',archive:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  c:'M9 13.2V5a3 3 0 1 1 6 0v8.2a5 5 0 1 1-6 0M12 9v8m5.5-11H20m-2.5 4h1M13 17a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
  wind:'M3 8h9a2.7 2.7 0 1 0-2.7-2.7M2 12h16a3.2 3.2 0 1 0-3.2-3.2M5 16h8a2.7 2.7 0 1 1-2.7 2.7',
  humidity:'M12 2c-1 2-7 8-7 12a7 7 0 0 0 14 0c0-4-6-10-7-12ZM9 14a3 3 0 0 0 3 3',
  msl:'M5 19a9 9 0 1 1 14 0ZM12 5v2M5 12h2m10 0h2m-7 2 4-6M14 14a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  cloud:'M7 18a4.7 4.7 0 1 1-.3-9.4 6 6 0 0 1 11.5 1.7A3.9 3.9 0 0 1 18 18Z'
}
const node=(tag,attrs)=>{
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [key,value] of Object.entries(attrs))n.setAttribute(key,value)
  return n
}
export function icon(k){
  const svg=node('svg',{viewBox:'0 0 24 24',class:'icon','aria-hidden':true,focusable:false})
  svg.append(node('path',{d:basic[k],stroke:'currentColor','stroke-width':k==='pause'?3:1.8,'stroke-linecap':'round','stroke-linejoin':'round',fill:k==='play'?'currentColor':'none'}))
  return svg
}
const artShapes={
  c:['#ffbf50','#ff7138'],wind:['#52dace','#0e79bb'],humidity:['#6dcffa','#165fd7'],
  msl:['#9eb0ff','#4152cb'],cloud:['#a5dfff','#5579b7']
}
export function symbol(k){
  const [light,deep]=artShapes[k]
  const svg=node('svg',{viewBox:'0 0 120 100',focusable:false})
  const defs=node('defs',{})
  const gradient=node('linearGradient',{id:'symbol-ink',x1:'.3',y1:'0',x2:'.65',y2:'1'})
  gradient.append(node('stop',{offset:'0','stop-color':light}),node('stop',{offset:'1','stop-color':deep}))
  defs.append(gradient);svg.append(defs)
  svg.append(node('circle',{cx:60,cy:50,r:48,fill:deep,opacity:'.064'}))
  svg.append(node('circle',{cx:60,cy:50,r:37,fill:deep,opacity:'.08'}))
  svg.append(node('path',{d:basic[k],transform:'translate(23 13) scale(3.084)',stroke:'url(#symbol-ink)','stroke-width':2.2,
    'stroke-linecap':'round','stroke-linejoin':'round',fill:k==='humidity'||k==='cloud'?light+'55':'none'}))
  for(const [cx,cy,r] of [[18,19,4],[107,64,6],[14,73,2.5],[99,21,2.8]])
    svg.append(node('circle',{cx,cy,r,fill:light}))
  return svg
}
