// Original landscape assembled from local SVG geometry. No remote images or map tiles.
export function landscape(kind,day) {
  const night=day===0, storm=['rain','drizzle','ice','storm','snow'].includes(kind)
  const mist=kind==='fog', cloudy=kind==='cloud'||storm||mist
  const [top,mid,low,ridge,forest,near]=day!==0&&day!==1
    ? ['#25496b','#4e7697','#b4c8cf','#506a83','#254363','#122d4b']
    : night
    ? ['#08163e','#384e9f','#cc8fbd','#544785','#2b336e','#111c45']
    : storm?['#1e3c61','#637f9b','#d1dce7','#61849e','#2b526e','#13354f']
    : cloudy?['#265b8d','#78aacc','#ffd4a3','#698ba6','#36607e','#153a5c']
    : ['#1666ac','#73c4eb','#ffe0ac','#5888af','#2d678e','#104673']
  let sky='<svg viewBox="0 0 900 375" preserveAspectRatio="xMidYMid slice"><defs>'+
    '<linearGradient id="dawn" x2="0" y2="1"><stop stop-color="'+top+'"/><stop offset=".45" stop-color="'+mid+'"/><stop offset=".72" stop-color="'+low+'"/><stop offset="1" stop-color="'+ridge+'"/></linearGradient>'+
    '<linearGradient id="edge"><stop stop-color="#031e42" stop-opacity="0"/><stop offset=".48" stop-color="#082851" stop-opacity=".24"/><stop offset=".88" stop-color="#061d3e" stop-opacity=".82"/></linearGradient>'+
    '<radialGradient id="glow"><stop stop-color="#fff4cc" stop-opacity=".98"/><stop offset="1" stop-color="#ffe6c3" stop-opacity="0"/></radialGradient>'+
    '<linearGradient id="shade" x2="0" y2="1"><stop stop-color="#031c35" stop-opacity="0"/><stop offset="1" stop-color="#051830" stop-opacity=".9"/></linearGradient>'+
    '</defs><path fill="url(#dawn)" d="M0 0h900v375H0Z"/>'
  if(night) for(let i=1;i<90;i++)sky+='<circle cx="'+i*167%880+'" cy="'+i*103%210+'" r="'+(.45+i%3*.38)+'" fill="#fff" opacity="'+(.25+i%8*.09)+'"/>'
  if((day===1||day===0)&&!storm&&!mist&&kind!=='unknown') sky+='<circle fill="url(#glow)" cx="232" cy="114" r="142" opacity="'+(night?.32:.86)+'"/><circle cx="232" cy="114" r="47" fill="'+(night?'#fffcdf':'#ffebab')+'"/>'
  if(kind!=='clear'&&kind!=='unknown') {
    const cloud='<path d="M-80 82Q-10 62 45 63Q67 37 97 38Q129 -8 169 15Q206 5 230 46Q264 41 276 64Q326 65 424 86Z"/>'
    sky+='<g class="cloudBank" fill="'+(night?'#bac5fa':storm?'#c1cedb':'#fff')+'"><g opacity=".38" transform="translate(-100 65) scale(1 .85)">'+cloud+'</g><g opacity=".26" transform="translate(260 32) scale(1.3 1.1)">'+cloud+'</g>'
    if(cloudy)sky+='<g opacity=".5" transform="translate(-8 101) scale(1.22 .75)">'+cloud+'</g>'
    sky+='</g>'
  }
  for(let i=0;i<7;i++)sky+='<path stroke="#fff4de" stroke-linecap="round" opacity=".21" stroke-width="'+(1+i%3)+'" d="M'+i*83%370+' '+(110+i*12)+'h'+(70+i*67%190)+'"/>'
  sky+='<path fill="'+ridge+'" d="M0 213L55 183l42 14 58-14 62 25 45-5 42-24 69-20 41 13 33-5 41 16 48 3 60 32 110-16 195 38v90H0Z"/>'
  sky+='<path fill="'+forest+'" d="M0 171l37 16 41 6 62 23 44-3 68 10 61-8 79-23 46 5 54 14 50 7 115-33 253 60v50H0Z"/>'
  sky+='<path fill="'+near+'" d="M0 247L94 228L225 244L407 230L512 214L620 236H910V340L0 338Z"/>'
  sky+='<path fill="'+mid+'" d="M0 244 Q160 266 439 234 L628 238 Q470 244 321 277 T693 332L0 378Z"/>'
  let ripples=''
  for(let i=0;i<57;i++)ripples+='M'+i*111%340+' '+(255+i*11%43)+'h'+(i*19%44+6)
  sky+='<path d="'+ripples+'" stroke="'+low+'" opacity=".38" stroke-width="1.6" stroke-linecap="round"/>'
  sky+='<g fill="'+near+'"><path d="M-10 250H426V280h-7q-30-40-63 0h-8q-30-40-63 0h-8q-30-40-63 0h-8q-30-40-63 0h-8q-30-40-63 0h-8q-30-40-63 0h-11Z"/>'
  for(let i=0;i<12;i++)sky+='<path d="M'+(12+i*35)+' 250v-10" stroke="'+near+'" stroke-width="2"/><circle cx="'+(12+i*35)+'" cy="240" r="1.8" fill="#ffdda0"/>'
  sky+='<path d="M0 272 Q126 289 195 325L250 375H0ZM900 193Q697 211 458 288L270 375H900Z"/>'
  sky+='<path d="'
  for(let i=0;i<66;i++) {
    const x=345+((i*61)%500),h=18+(i*37%55)
    sky+='M'+x+' 277v-'+h+'h'+(10+i%8)+'v'+h+'Z'
  }
  sky+='"/>'
  sky+='<path d="M339 243v-25h9v-7q0-13 20-21 20 8 20 21v7h10v26zm27-52 2-13 2 13zm39 53v-67l-3-4h4v-12l4-15 4 15v12h4l-3 4v67Z"/>'
  for(let j=0;j<3;j++)sky+='<g transform="translate('+(45+j*34)+' '+(311+j*6)+') scale('+(1.15-.23*j)+')"><path d="M0 0Q15-55 2-105Q19-72 9 0Z"/>'+Array.from({length:9},(_,i)=>'<path transform="rotate('+(i*33-132)+' 4 -102)" d="M4-102q25-14 40 13Q25-103 4-102"/>').join('')+'</g>'
  sky+='</g>'
  if(mist)sky+='<rect width="900" height="375" opacity=".46" fill="#eef5fb"/>'
  if(storm){
    sky+='<g class="shower" opacity=".57">'
    if(kind==='snow'){
      for(let i=0;i<120;i++)sky+='<circle cx="'+i*181%850+'" cy="'+i*31%405+'" r="2.3" fill="white"/>'
    }else{
      let drops=''
      for(let i=0;i<(kind==='drizzle'?45:120);i++)drops+='M'+i*139%904+' '+(i*43%420-44)+(kind==='drizzle'?'l-2 5':'l-5 13')
      sky+='<path d="'+drops+'" stroke="#d6f3ff" stroke-width="1.3"/>'
      if(kind==='ice')for(let i=0;i<36;i++)sky+='<path transform="translate('+(i*173%910)+' '+(i*59%420)+')" d="M0 -4V4M-3-2l6 4m0-4-6 4" stroke="#92dcff" stroke-width="1.8"/>'
    }
    sky+='</g>'
  }
  return sky+'<path fill="url(#edge)" d="M0 0h900v375H0Z"/><path fill="url(#shade)" d="M0 221h900v154H0Z"/></svg>'
}
