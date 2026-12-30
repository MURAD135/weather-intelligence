import {mark} from './provenance.js'
import {element,svg,cityList,metric,printed,pointText,comparisonAir} from './charts.js'
import {land,borders} from './geo.js'
import {HOUR,point,freshness,amountConflict,amountNotice} from './domain.js'

const palette=['#2964ae','#037985','#458039','#aa6409','#b03146','#713d97']
// US AQI ranges and colour families: https://www.airnow.gov/aqi/aqi-basics/
const indexPalette=['#55cb73','#f9dd40','#ff9737','#c6223a','#793da7','#771036']
const colors=key=>key==='aqi'?indexPalette:palette
// Descriptive display bands, in provider units. No event detection from a single field.
const levels={
  c:[0,10,20,30,40],wind:[5,15,25,40,60],gust:[10,25,40,60,80],
  cloud:[10,25,50,75,90],precip:[0.1,1,3,5,10],humidity:[15,30,45,60,75],
  uv:[1,3,6,8,11],aqi:[51,101,151,201,301],dust:[5,10,25,50,100]
}
const atmospheric=key=>key==='aqi'||key==='dust'
export function pointProvider(weather,air,key,now=Date.now()){
  if(!Object.hasOwn(levels,key))return null
  if(atmospheric(key))return comparisonAir(weather,air,now)
  if(weather?.provider!=='Open-Meteo'||weather.model!=='best_match'||
      !Array.isArray(weather.hours)||freshness(weather,now)==='expired')return null
  return weather
}
export function mapColor(key,v) {
  return Number.isFinite(v)?colors(key)[levels[key].filter(bound=>v>=bound).length]:'#657384'
}
export function project(lat,lon) {
  point(lat,lon)
  return [10*(180+lon),10*(90-lat)]
}
export function unproject(x,y) {
  if(!Number.isFinite(x)||!Number.isFinite(y)||y<0||y>1800) return null
  return [+(90-y/10).toFixed(3),+((((x%3600)+3600)%3600)/10-180).toFixed(3)]
}
export function mapValue(source,key,time,now=Date.now()) {
  if(!source || freshness(source,now)==='expired') return null
  return source.hours.find(row=>row.time===time)?.[key]??null
}
const wrapped=x=>((x%3600)+3600)%3600
const nearest=(x,center)=>center+wrapped(x-center+1800)-1800

// The inspector hands off an absolute instant, including the two repeated DST hours.
// A removed or expired instant cannot fall back to the first computed point.
export function pointAxis(data,now,initialTime=null) {
  const timeline=data.hours.filter(r=>r.time>now&&r.time<=now+72*HOUR).map(r=>r.time)
  const index=initialTime==null&&timeline.length?0:timeline.indexOf(initialTime)
  return {timeline,index}
}
export function renderMap(root,{data,air,ar,imperial,windUnit,comparison=[],onSelect,onCoordinate,initialTime=null,onTime,onSource,cityLabel=p=>p.name,now=Date.now()}) {
  const t=(a,b)=>ar?a:b
  const cities=cityList(data,comparison)
  const primary=data.location
  const fmt=new Intl.DateTimeFormat(ar?'ar-IQ-u-nu-latn':'en-GB',{
    timeZone:primary.zone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',
    hourCycle:'h23',timeZoneName:'shortOffset'})
  const {timeline,index}=pointAxis(data,now,initialTime)
  const last=root.querySelector('.wx-layer')?.value
  root.replaceChildren()
  const box=element(root,'div','wx-map')
  if(!timeline.length) {box.textContent=t('لا توجد توقعات ساعية.','No hourly forecast available.');return}
  if(index===-1){
    const msg=element(box,'div','wx-note',t('لم يعد الموعد المختار متاحًا لهذا الموقع.','The selected forecast time is no longer available for this location.'))
    msg.setAttribute('role','status')
    mark(msg,ar,'Unavailable')
    if(onTime)button(box,'soft',t('عرض أول ساعة متاحة','Show first available hour'),()=>onTime(null))
    return
  }
  const controls=element(box,'div','wx-controls')
  const layer=element(controls,'select','wx-layer')
  for(const key of Object.keys(levels)){
    const {name,unit}=metric(key,ar,imperial,windUnit)
    layer.add(new Option(name+' · '+unit,key))
  }
  if(Object.hasOwn(levels,last)) layer.value=last
  layer.setAttribute('aria-label',t('طبقة الخريطة','Map layer'))
  function button(parent,cls,label,action,title=label) {
    const node=element(parent,'button',cls,label)
    node.type='button'
    node.onclick=action
    node.title=title
    node.setAttribute('aria-label',title)
    return node
  }
  const zooms=element(controls,'div','wx-zooms')
  const zoomOut=button(zooms,'wx-map-out','−',()=>magnify(1/1.6),t('تصغير','Zoom out'))
  const zoomIn=button(zooms,'wx-map-in','+',()=>magnify(1.6),t('تكبير','Zoom in'))
  button(zooms,'wx-map-home','◎',()=>focus(primary),t('توسيط المدينة','Recenter on city'))
  button(zooms,'wx-map-globe',t('العالم','World'),()=>{cx=1800;cy=900;zoom=1;draw()})
  const legend=element(box,'div','wx-legendbar')
  const map=svg(box,'svg',{class:'wx-world',tabindex:0,role:'group',direction:'ltr',
    'aria-label':t('خريطة التنبؤ النقطي، استخدم الأسهم للتنقل','Point forecasts. Use arrow keys to pan')})
  const back=svg(map,'g',{'pointer-events':'none'})
  const coast=svg(back,'path',{class:'wx-land',d:land,'fill-rule':'evenodd'})
  const boundary=svg(back,'path',{class:'wx-borders',d:borders,fill:'none'})
  for(const offset of [-3600,3600]) for(const shape of [coast,boundary]) {
    const copy=shape.cloneNode(false)
    copy.setAttribute('transform','translate('+offset+' 0)')
    back.append(copy)
  }
  for(let i=-3600;i<=7200;i+=300)
    svg(back,'line',{class:'wx-graticule',x1:i,x2:i,y1:0,y2:1800})
  for(let i=0;i<=1800;i+=300)
    svg(back,'line',{class:'wx-graticule',x1:-3600,x2:7200,y1:i,y2:i})
  const markerLayer=svg(map,'g')
  const pin=svg(map,'path',{d:'M-12 0H12M0 -12V12',stroke:'var(--ink)','stroke-width':3,visibility:'hidden','pointer-events':'none'})
  const query=element(box,'div','wx-query')
  const line=element(box,'div','wx-timebar')
  const timeLabel=element(line,'bdi','wx-stamp')
  const slider=element(line,'input','wx-map-time')
  slider.type='range'
  slider.min='0'
  slider.max=String(timeline.length-1)
  slider.value=String(index)
  slider.setAttribute('aria-label',t('توقيت التنبؤ','Forecast time'))
  const opacity=element(line,'label','wx-opacity',t('وضوح الطبقة','Layer opacity'))
  const alpha=element(opacity,'input')
  alpha.type='range'
  alpha.min='35';alpha.max='100';alpha.value='100'
  alpha.oninput=()=>markerLayer.setAttribute('opacity',String(alpha.valueAsNumber/100))
  const stations=element(box,'div','wx-stations')
  const action=element(box,'div','wx-controls')
  const note=element(box,'p','wx-note')
  element(box,'p','wx-note',t(
    'خريطة تقريبية بنقاط تنبؤ من Open-Meteo، دون استيفاء بين المدن أو رادار. اضغط على موقع لاختيار إحداثياته. جغرافيا Natural Earth ‏1:110m.',
    'Open-Meteo point forecasts. No radar or interpolation between cities. Tap to inspect coordinates. Generalised Natural Earth 1:110m geography.'))
  let selected=0,zoom=1,cx=1800,cy=900,cross=null,drag=null
  const markers=cities.map((d,i)=>{
    const g=svg(markerLayer,'g',{class:'wx-marker',tabindex:0,role:'button'})
    const badge=svg(g,'g')
    const marker=svg(badge,'path',{d:'M-31 -52h62q7 0 7 7v31q0 7-7 7H6L0 0l-6-7h-25q-7 0-7-7v-31q0-7 7-7Z',stroke:'white','stroke-width':1.6})
    const name=svg(badge,'text',{x:0,y:-34,'font-size':12,'text-anchor':'middle',direction:ar?'rtl':'ltr'})
    const titleChars=Array.from(cityLabel(d.location))
    name.textContent=titleChars.length>9?titleChars.slice(0,8).join('')+'…':cityLabel(d.location)
    const value=svg(badge,'text',{x:0,y:-16,'text-anchor':'middle',class:'wx-value'})
    const dot=svg(g,'circle',{r:4,stroke:'white','stroke-width':1.5})
    const title=svg(g,'title')
    const station=button(stations,'wx-location','',()=>{choose(i);focus(d.location)})
    station.removeAttribute('aria-label')
    const chip=svg(station,'svg',{width:12,height:12,'aria-hidden':'true'})
    const swatch=svg(chip,'circle',{cx:6,cy:6,r:6})
    element(station,'bdi','',cityLabel(d.location))
    const desc=element(station,'bdi','wx-number')
    g.onclick=()=>choose(i)
    g.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();choose(i)}}
    return {g,badge,marker,name,value,dot,title,station,desc,swatch}
  })
  function choose(index) {
    selected=index
    markerLayer.append(markers[index].g)
    cross=null
    draw()
    update()
  }
  function focus(p) {
    ;[cx,cy]=project(p.lat,p.lon)
    zoom=Math.max(5,zoom)
    draw()
  }
  function magnify(factor) {
    zoom=Math.max(1,Math.min(30,zoom*factor))
    draw()
  }
  function draw() {
    const width=3600/zoom
    cx=wrapped(cx)
    cy=Math.min(1800-width/4,Math.max(width/4,cy))
    const scale=width/Math.max(270,map.clientWidth)
    map.setAttribute('viewBox',[cx-width/2,cy-width/4,width,width/2].join(' '))
    zoomOut.disabled=zoom<=1
    zoomIn.disabled=zoom>=30
    function position(node,x,y,badge){
      const left=nearest(x,cx)
      node.setAttribute('transform','translate('+left+' '+y+') scale('+scale+')')
      if(badge) {
        const offset=(left-cx)/scale
        const limit=Math.max(0,map.clientWidth/2-40)
        const tx=Math.max(-limit,Math.min(limit,offset))-offset
        const ty=(y-cy+width/4)/scale < 54 ? 61 : 0
        badge.setAttribute('transform','translate('+tx+' '+ty+')')
      }
      const visible=Math.abs(left-cx)<=width/2 && Math.abs(y-cy)<=width/4
      node.setAttribute('visibility',visible?'visible':'hidden')
    }
    cities.forEach((d,i)=>position(markers[i].g,...project(d.location.lat,d.location.lon),markers[i].badge))
    if(cross) position(pin,...project(...cross))
    else pin.setAttribute('visibility','hidden')
  }
  function update(){
    const key=layer.value, spec=metric(key,ar,imperial,windUnit)
    const time=timeline[slider.valueAsNumber], isAir=atmospheric(key)
    const stamp=Date.now()
    const weatherSource=(d,i)=>pointProvider(d,i===0?air:d.air,key,stamp)
    timeLabel.dataset.instant=String(time)
    timeLabel.textContent=fmt.format(time)
    slider.setAttribute('aria-valuetext',timeLabel.textContent)
    cities.forEach((d,i)=>{
      const source=weatherSource(d,i)
      const v=mapValue(source,key,time,stamp)
      const conflict=source&&freshness(source,stamp)!=='expired'&&amountConflict(source.hours.find(h=>h.time===time),key)
      const color=mapColor(key,v)
      const ref=markers[i]
      const label=pointText(spec.value(v),spec.unit)
      const stale=source && freshness(source,stamp)==='stale'
      ref.marker.setAttribute('fill',color)
      ref.dot.setAttribute('fill',color)
      ref.swatch.setAttribute('fill',color)
      ref.value.textContent=label
      ref.value.setAttribute('fill',key==='aqi' && Number.isFinite(v) && v<=150?'#152333':'#fff')
      ref.name.setAttribute('fill',ref.value.getAttribute('fill'))
      ref.value.setAttribute('font-size',label.length>6?11:14)
      for(const n of [ref.g,ref.station,ref.value]){
        mark(n,ar,'Forecast',isAir&&'Interpolated',key==='aqi'&&'Derived',stale&&'Stale',conflict&&'Conflicting',v==null&&'Unavailable')
      }
      ref.desc.textContent=label+' '+spec.unit+(conflict?t(' · تعارض',' · Conflict'):'')+(stale?t(' · قديم',' · Stale'):'')
      const title=cityLabel(d.location)+' · '+ref.desc.textContent
      ref.title.textContent=title
      ref.g.setAttribute('aria-label',title)
      ref.g.setAttribute('aria-pressed',String(i===selected))
      ref.station.setAttribute('aria-pressed',String(i===selected))
      ref.station.title=title
    })
    const city=cities[selected], source=weatherSource(city,selected)
    onSource?.({key,isAir,source,age:source?freshness(source,stamp):'unavailable'})
    action.replaceChildren()
    element(action,'strong','',cityLabel(city.location))
    element(action,'bdi','',city.location.lat.toFixed(3)+', '+city.location.lon.toFixed(3))
    if(source){
      const retrieval=element(action,'small','point-retrieved',t('الجلب ','Retrieved '))
      element(retrieval,'bdi','',fmt.format(source.retrieved)).dir='auto'
    }
    if(source&&freshness(source,stamp)!=='expired'&&amountConflict(source.hours.find(h=>h.time===time),key))element(action,'small','amount-note',amountNotice(ar))
    if(onSelect && selected) button(action,'',t('عرض المدينة','Open city'),()=>onSelect(city.location))
    note.textContent=primary.zone+' · '+(isAir ?
      t('تقديرات CAMS Global عبر Open-Meteo. الغبار لا يثبت وقوع عاصفة.','CAMS Global via Open-Meteo. Dust alone does not establish a storm.')
      :key==='gust'?t('أعلى هبّة خلال الساعة المنتهية عند الموعد.','Peak gust in the preceding hour.'):
      key==='uv'?t('متوسط الأشعة للساعة المنتهية عند الموعد.','Mean UV for the preceding hour.'):
      key==='precip'?t('مجموع الهطول في الساعة المنتهية بالوقت المحدد.','Accumulation for the hour ending at the selected time.'):t('اختَر مدينة لتوسيطها أو اسحب للتنقل.','Select a city to center it, or drag to pan.'))+
      t(' الشرطة تعني غياب قيمة للساعة المحددة.',' A dash indicates no value at this time.')
    query.replaceChildren()
    if(cross) {
      element(query,'bdi','',cross.join(', '))
      if(onCoordinate)button(query,'wx-map-fetch',t('طلب طقس هذه النقطة','Request point forecast'),()=>onCoordinate(...cross))
    }
  }
  function changeLayer() {
    legend.replaceChildren()
    legend.dir='ltr'
    const spec=metric(layer.value,ar,imperial,windUnit)
    const bounds=levels[layer.value]
    for(const [i,color] of colors(layer.value).entries()) {
      const item=element(legend,'span')
      const chip=svg(item,'svg',{width:14,height:9,'aria-hidden':'true'})
      svg(chip,'rect',{width:14,height:9,rx:3,fill:color})
      const limit=spec.value(i===0?bounds[0]:bounds[i-1])
      const display=spec.unit==='in'?+limit.toFixed(4):printed(limit)
      element(item,'bdi','',(i===0?'< ':'≥ ')+display)
    }
    element(legend,'bdi','wx-unit',spec.unit)
    update()
  }
  map.onkeydown=e=>{
    const move={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
    if (move) {e.preventDefault();cx+=move[0]*430/zoom;cy+=move[1]*220/zoom;draw()}
  }
  map.onpointerdown=e=>{
    if(e.target.closest('.wx-marker') || !e.isPrimary || e.button!==0) return
    map.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,cx,cy,moved:false,id:e.pointerId}
  }
  map.onpointermove=e=>{
    if(!drag || drag.id!==e.pointerId) return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if (!drag.moved && Math.hypot(dx,dy)<5) return
    drag.moved=true
    cx=drag.cx-dx*3600/zoom/map.clientWidth
    cy=drag.cy-dy*1800/zoom/map.clientHeight
    draw()
  }
  map.onpointerup=e=>{
    if(!drag || drag.id!==e.pointerId) return
    if(!drag.moved) {
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(map.getScreenCTM().inverse())
      cross=unproject(p.x,p.y)
      draw();update()
    }
    drag=null
  }
  map.onlostpointercapture=map.onpointercancel=()=>{drag=null}
  slider.oninput=()=>{update();onTime?.(timeline[slider.valueAsNumber])}
  layer.onchange=changeLayer
  root._mapObserver?.disconnect()
  root._mapObserver=new ResizeObserver(draw)
  root._mapObserver.observe(map)
  if(cities.length===1) focus(primary)
  else {
    const points=cities.map(d=>project(d.location.lat,d.location.lon))
    const xs=points.map(([x])=>nearest(x,points[0][0])),ys=points.map(([,y])=>y)
    cx=(Math.max(...xs)+Math.min(...xs))/2
    cy=(Math.max(...ys)+Math.min(...ys))/2
    zoom=Math.max(1,Math.min(18,2600/(Math.max(...xs)-Math.min(...xs)),1050/(Math.max(...ys)-Math.min(...ys))))
    draw()
  }
  changeLayer()
}
