import {point} from './domain.js'
import {closestStep} from './guide.js'
import {mark,rememberLayers,mapFlags,layerTitle} from './provenance.js'
import {element,printed,signedNumber,svg} from './charts.js'
import {anchorMarker,betweenNodes,profileSeries,bearing,checkGrid,timeAxis,readingSelection,clamp,frameAt,initialProbe,inside,extreme,sample,valueAt,viewport} from './flow.js'
import {cities,displayMetric,scaleDelta,mapLayers as layers,renderer,resizeCanvas,windEngine,windClock,trailPlan} from './flowDraw.js'

const hour=3600000
const utc=ms=>new Date(ms).toISOString().slice(0,16).replace('T',' ')+' UTC'
const limit=(n,a,b,f)=>Number.isFinite(n)?clamp(n,a,b):f

const airLayer=k=>k==='dust'||k==='pm25'||k==='pm10'
const layerRun=(grid,key)=>airLayer(key)?grid.airRun??grid.run:grid.run

// One frame and one age decision for the pair. Reusing an exact cursor
// reading must never hide a positive weight on the other side.
export function pairReading(grid,frame,key,anchor,pin,now){
  const run=layerRun(grid,key),time=frame.time
  const read=(point)=>{
    const spatial=betweenNodes(grid,point.lat,point.lon)
    const raw=spatial===null?NaN:valueAt(grid,frame,key,point.lat,point.lon)
    const value=Number.isFinite(raw)?raw:null
    const flags=mapFlags(run,time,spatial||!frame.exact,now)
    if(!frame.exact||key==='wind')flags.push('Derived')
    if(value===null)flags.push('Unavailable')
    return {value,flags,spatial}
  }
  const cursor=read(pin)
  if(!anchor)return {time,run,cursor}
  const ref=read(anchor)
  const value=cursor.value===null||ref.value===null?null:cursor.value-ref.value
  const flags=mapFlags(run,time,ref.spatial||cursor.spatial||!frame.exact,now)
  flags.push('Derived')
  if(value===null)flags.push('Unavailable')
  return {time,run,anchor:ref,cursor,delta:{value,flags}}
}

// Only the original native times. No extra requests, retained scratch
// buffers, or synthetic intermediate values in the comparison table.
export function nativePairs(grid,key,anchor,pin,now){
  if(!anchor||!pin||![pin,anchor].every(p=>betweenNodes(grid,p.lat,p.lon)!==null)||
     !Object.hasOwn(layers,key)||(key==='wind'?!grid.fields.u||!grid.fields.v:!Object.hasOwn(grid.fields,key)))return []
  return grid.times.map(ms=>pairReading(grid,frameAt(grid,ms),key,anchor,pin,now))
}

export function mapDifference(key,raw,imperial,ar){
  const [unit]=displayMetric(key,imperial)
  const changeUnit=unit==='%'?(ar?'نقطة مئوية':'pp'):unit
  return [signedNumber(scaleDelta(key,raw,imperial),changeUnit),changeUnit]
}

// The SVG scales time and value axes independently. Undo horizontal
// stretching for each circular model marker, preserving its data centre.
export function profileMarkerScale(width,height){
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return 1
  return (height/32)/(width/360)
}
const locationText=p=>p.lat.toFixed(3)+'°, '+p.lon.toFixed(3)+'°'

// The optional table retains only its displayed cells. One delegated action
// per table means a removed row can no longer select a different sample.
function locationPanel(app,pair,{grid,ar,imperial,choose}){
  const t=(a,b)=>ar?a:b
  const heading=t('مقارنة النقطتين عبر الوقت','Compare both points over time')
  const title=k=>layerTitle(k,grid.upper,ar,layers[k])+(grid.upper?' · '+grid.profile+' hPa':'')
  const across=element(app,'details','ex-across')
  across.hidden=true
  const summary=element(across,'summary','',heading)
  const body=element(across,'div','ex-pair-data')
  const bdi=(parent,cls,s)=>{const n=element(parent,'bdi',cls,s);n.dir='ltr';return n}
  const labels={anchor:t('المثبّتة','Pinned'),cursor:t('المؤشر','Cursor'),delta:t('الفرق','Difference')}
  const calc=t('المؤشر − المثبّتة قبل التقريب','Cursor − pinned before rounding')
  const columns=Object.keys(labels)
  let card=null,rows=[],key=null,points=null
  function createCard(){
    const head=element(pair,'div','pair-heading')
    const field=element(head,'strong')
    const time=bdi(head,'pair-time')
    const values=element(pair,'div','pair-values')
    const cells={}
    for(const k of columns){
      const box=element(values,'div','pair-cell')
      const name=element(box,'span','pair-label',labels[k])
      const value=bdi(box,'pair-'+k+' pair-value')
      const coords=k==='delta'?element(box,'small','',calc):bdi(box,'pair-site')
      const method=k==='delta'?null:element(box,'small','pair-support')
      cells[k]={value,coords,method}
      if(k==='anchor')name.classList.add('pair-pin-symbol')
    }
    const note=element(pair,'p','pair-note')
    const position=element(pair,'p','pair-note pair-position')
    return {field,time,cells,note,position}
  }
  function clearRows(){
    key=null;rows=[];body.replaceChildren()
  }
  function reset(){
    across.hidden=true;across.open=false;clearRows()
    points=null;card=null;pair.replaceChildren();pair.hidden=true
    for(const k of ['data-quality','title','aria-description'])pair.removeAttribute(k)
  }
  const values=(k,r)=>{
    const [u,convert]=displayMetric(k,imperial)
    const side=v=>[v===null?'—':printed(convert(v),u),u]
    return {anchor:side(r.anchor.value),cursor:side(r.cursor.value),delta:mapDifference(k,r.delta.value,imperial,ar)}
  }
  function fill(keyName,anchor,pin,now){
    const focused=rows.find(r=>r.button===document.activeElement)?.time
    body.replaceChildren()
    const records=nativePairs(grid,keyName,anchor,pin,now)
    const [unit]=displayMetric(keyName,imperial)
    const [,deltaUnit]=mapDifference(keyName,0,imperial,ar)
    const label=title(keyName)
    const context=element(body,'p','pair-context')
    bdi(context,'',airLayer(keyName)?'NOAA · GEFS-Chem 0.25°':grid.source)
    element(context,'span','',t('دورة النموذج','Run'))
    bdi(context,'',utc(layerRun(grid,keyName)))
    if(records[0]?.delta.flags.includes('Stale'))element(context,'strong','',t('متقادمة','Stale'))
    const strip=element(body,'div','pair-scroll')
    strip.setAttribute('role','region')
    strip.setAttribute('aria-label',heading)
    const table=element(strip,'table','pair-table')
    element(table,'caption','',label+' · '+t('مواعيد النموذج الأصلية','Native model times'))
    const header=element(element(table,'thead'),'tr')
    for(const k of ['time',...columns]){
      const th=element(header,'th')
      th.scope='col'
      element(th,'span','',k==='time'?t('الصلاحية','Valid'):labels[k])
      bdi(th,'',k==='time'?'UTC':k==='delta'?deltaUnit:unit)
    }
    const tbody=element(table,'tbody')
    rows=records.map(r=>{
      const row=element(tbody,'tr'),at=utc(r.time)
      row.dataset.utc=String(r.time)
      const th=element(row,'th');th.scope='row'
      const button=element(th,'button','ex-time-choice')
      button.type='button';button.dir='ltr'
      button.setAttribute('aria-label',t('عرض على الخريطة','Show on map')+' · '+label+' · ⁦'+at+'⁩')
      element(button,'span','',at.slice(0,10))
      element(button,'span','',at.slice(11,16))
      if(now>r.time)element(th,'small','',t('تاريخي','Historical'))
      const text=values(keyName,r)
      for(const k of columns){
        const cell=element(row,'td','pt-'+k,text[k][0])
        cell.dir='ltr'
        mark(cell,ar,...r[k].flags)
        if(k==='delta'&&r.delta.value!==null)cell.dataset.sign=String(Math.sign(r.delta.value))
      }
      return {row,time:r.time,button}
    })
    element(body,'p','pair-caption',t(
      'التثبيت يحفظ الموضع فقط. يتغير التوقع في النقطتين معًا. اختر وقتًا لعرضه على الخريطة. الشرطة تعني أن القراءة غير متاحة.',
      'Pinning fixes the position. Both forecasts change together. Select a time to open it on the map. A dash means unavailable.'))
    if(focused!==undefined)rows.find(r=>r.time===focused)?.button.focus({preventScroll:true})
  }
  function updateTable(now){
    if(!across.open||!points)return
    const {k,anchor,pin,time,run}=points
    const signature=[k,anchor.lat,anchor.lon,pin.lat,pin.lon,now-run>=12*hour,
      grid.times.filter(v=>now>v).length].join('|')
    if(key!==signature){fill(k,anchor,pin,now);key=signature}
    for(const r of rows){
      const selected=r.time===time
      r.row.classList.toggle('is-selected',selected)
      if(selected)r.button.setAttribute('aria-current','time')
      else r.button.removeAttribute('aria-current')
    }
  }
  function show(k,r,anchor,pin,now){
    if(!anchor){if(points)reset();return}
    if(!card)card=createCard()
    pair.hidden=false;across.hidden=false
    points={k,anchor,pin,time:r.time,run:r.run}
    const status=mark(pair,ar,...r.delta.flags)
    card.field.textContent=title(k)
    card.time.textContent=utc(r.time)
    const text=values(k,r)
    for(const side of columns){
      const item=r[side],cell=card.cells[side],[n,u]=text[side]
      cell.value.textContent=n==='—'?n:n+' '+u
      mark(cell.value,ar,...item.flags)
      if(side==='delta'){
        cell.value.dataset.sign=item.value===null?'':String(Math.sign(item.value))
      }else{
        cell.coords.textContent=locationText(side==='anchor'?anchor:pin)
        cell.method.textContent=item.spatial?t('استيفاء مكاني','Between grid nodes'):t('عقدة الشبكة','Grid node')
      }
    }
    card.note.textContent=status
    updateTable(now)
  }
  function marker(status){
    if(!card||!points)return
    const {pin,anchor}=points
    const same=pin.lat===anchor.lat&&pin.lon===anchor.lon
    card.position.textContent=same?t('اختر موضعًا آخر على الخريطة أو من قائمة الانتقال.','Choose another point on the map or in the jump list.'):
      locationText(anchor)===locationText(pin)?t('الموضعان مختلفان قبل تقريب الإحداثيات.','The coordinates differ before rounding.'):
      status==='outside'?t('المثبّتة خارج المشهد. بدّل النقطتين لرؤيتها.','Pinned point outside the view. Swap to see it.'):
      status==='near'?t('النقطتان متقاربتان على الخريطة.','The markers are close at this zoom.'):''
  }
  across.ontoggle=()=>{
    if(!across.open)clearRows()
    else if(!across.hidden)updateTable(Date.now())
  }
  body.onclick=e=>{
    const b=e.target.closest('.ex-time-choice')
    const r=rows.find(r=>r.button===b)
    if(r&&across.open&&!across.hidden)choose(points.k,r.time)
  }
  function close(){
    if(!across.open||across.hidden)return false
    across.open=false;clearRows();summary.focus()
    return true
  }
  function stop(){
    across.ontoggle=null;body.onclick=null;reset()
  }
  return {across,show,marker,close,stop}
}

// Keep camera movement and persistent preferences separate. A comparison
// may need to recenter the view, including when the layout is restored.
export function rememberMap(prefs,save){
  const center=p=>Number.isFinite(p?.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p?.lon)&&Math.abs(p.lon)<=180
  let saved=center(prefs)?{lat:prefs.lat,lon:prefs.lon}:{}
  return (state,pan=false)=>{
    const {layer,quality,opacity,density,trail,speed,particles,zoom}=state
    if(pan===true&&center(state))saved={lat:state.lat,lon:state.lon}
    save?.({layer,quality,opacity,density,trail,speed,particles,zoom,...saved})
  }
}

export function queryPoint(pin){
  point(pin.lat,pin.lon)
  const lat=Number(pin.lat.toFixed(4))||0,lon=Number(pin.lon.toFixed(4))||0
  return {lat,lon,text:lat.toFixed(4)+'°, '+lon.toFixed(4)+'°'}
}

export function renderExplorer(root,{grid,data,ar,imperial,onCoordinate,prefs={},save,reduced=false,initialTime,favorites=[],history=null,selection=null}) {
  const t=(a,b)=>ar?a:b
  root.replaceChildren()
  if(!checkGrid(grid)||typeof Path2D!=='function') {
    element(root,'p','note',t('تعذّر عرض الشبكة. استخدم خريطة المواقع.','Grid unavailable. Use the point map.'))
    return ()=>{}
  }
  const chemical=grid.profile==='A'
  const keys=Object.keys(layers).filter(k=>k==='wind'?!chemical:Object.hasOwn(grid.fields,k))
  rememberLayers(keys,grid)
  const origin=initialProbe(grid,data?.location)
  const remember=rememberMap(prefs,save)
  const restore=readingSelection(grid,data?.location,keys,selection)
  const pin=restore?{...restore.pin}:origin
  if(restore){
    initialTime=restore.time
    prefs={...restore.prefs,layer:restore.layer}
  }
  const state={
    layer:keys.includes(prefs.layer)?prefs.layer:keys[0],
    quality:[1,2,3].includes(prefs.quality)?prefs.quality:0,
    opacity:limit(prefs.opacity,0,100,84),density:limit(prefs.density,1,3,2),
    trail:limit(prefs.trail,1,3,2),speed:[1,2,4].includes(prefs.speed)?prefs.speed:1,
    particles:prefs.particles!==false,zoom:limit(prefs.zoom,1,8,1),
    lat:limit(prefs.lat,grid.south,grid.north,pin.lat),lon:limit(prefs.lon,grid.west,grid.east,pin.lon)
  }
  const persist=()=>remember(state)
  const first=grid.times[0],last=grid.times.at(-1)
  let {steps,stride,index}=timeAxis(grid.times,state.layer,initialTime)
  const scratch={}
  let frame=frameAt(grid,steps[index],scratch)
  const app=element(root,'section','wx-explorer')
  app.dir=ar?'rtl':'ltr'
  app.setAttribute('aria-label',t('مستكشف الطقس','Weather explorer'))
  if(selection&&!restore){
    element(app,'p','ex-coverage',t('لم تعد العينة السابقة متاحة. تحقق من النقطة والموعد الجديدين.',
      'Previous sample unavailable. Check the new position and time.')).setAttribute('role','status')
  }
  if(origin.fallback){
    const warning=element(app,'p','ex-coverage',t(
      'المدينة خارج هذه الشبكة. القراءة لموضع المؤشر فقط. بدأ عند ',
      'City outside this grid. Values are for the probe only. Initial point ')+
      '⁦'+origin.lat.toFixed(2)+'°, '+origin.lon.toFixed(2)+'°⁩')
    warning.setAttribute('role','status')
  }
  const reducedQuery=matchMedia('(prefers-reduced-motion: reduce)')
  const limited=()=>chemical||reduced||reducedQuery.matches
  const labelled=(node,label)=>{node.title=label;node.setAttribute('aria-label',label);return node}
  function button(parent,cls,label,title,fn) {
    const el=labelled(element(parent,'button',cls,label),title)
    el.type='button';el.onclick=fn
    return el
  }
  function range(parent,cls,max,value,label,min=0) {
    const el=labelled(element(parent,'input',cls),label)
    el.type='range';el.dir='ltr';el.min=min;el.max=max;el.step=1;el.value=value
    return el
  }
  const toolbar=element(app,'div','ex-tools')
  const layer=labelled(element(toolbar,'select','ex-layer'),t('طبقة الطقس','Weather layer'))
  let group,prev
  for(const k of keys){
    const cat=['rate','total','swe','cin','cape','cloud'].includes(k)?t('السحب والهطول والحمل','Clouds, precipitation & convection'):
      ['dust','pm25','pm10'].includes(k)?t('الجسيمات','Aerosols'):t('الغلاف الجوي','Atmosphere')
    if(cat!==prev){group=element(layer,'optgroup');group.label=prev=cat}
    const title=layerTitle(k,grid.upper,ar,layers[k])
    element(group,'option','',title+(grid.upper?' · '+grid.profile+' hPa':'')).value=k
  }
  layer.value=state.layer
  const shortcuts=element(app,'div','ex-picks')
  shortcuts.setAttribute('role','group')
  labelled(shortcuts,t('طبقات سريعة','Quick layers'))
  const picks=new Map()
  for(const [key,arName,enName] of [['wind','رياح','Wind'],['c','حرارة','Temp'],['rate','هطول','Precip'],['dust','غبار','Dust'],['pm25','PM2.5','PM2.5'],['pm10','PM10','PM10']]){
    if(!keys.includes(key)||(!chemical&&picks.size>=4))continue
    const b=button(shortcuts,'ex-pick',t(arName,enName),layerTitle(key,grid.upper,ar,layers[key]),()=>{
      if(layer.value===key)return
      layer.value=key;layer.dispatchEvent(new Event('change'))
    })
    b.setAttribute('aria-pressed',String(state.layer===key))
    picks.set(key,b)
  }
  shortcuts.hidden=picks.size<2
  const particles=button(toolbar,'ex-particles','','',()=>{
    state.particles=!state.particles;syncMotion();persist()
  })
  if(chemical)particles.remove()
  const advanced=element(toolbar,'details','ex-settings')
  element(advanced,'summary','',t('إعدادات العرض','Display'))
  const panel=element(advanced,'div','ex-panel')
  function option(key,label,max,min) {
    const row=element(panel,'label')
    element(row,'span','',label)
    const input=range(row,'ex-'+key,max,state[key],label,min)
    const text=element(row,'bdi','',state[key]+(key==='opacity'?'%':''))
    input.oninput=()=>{
      state[key]=input.valueAsNumber
      text.textContent=state[key]+(key==='opacity'?'%':'')
      if(key==='opacity') draw()
      if(key==='density') resetFlow()
    }
    input.onchange=persist
  }
  option('opacity',t('عتامة الطبقة','Layer opacity'),100,0)
  if(!chemical){
    const title=t('جودة حركة الرياح','Wind animation quality')
    const row=element(panel,'label','ex-grade')
    element(row,'span','',title)
    const grade=labelled(element(row,'select','ex-quality'),title)
    for(const [i,title] of t(['تلقائية','اقتصادية','متوسطة','عالية'],['Auto','Low','Medium','High']).entries()){
      element(grade,'option','',title).value=i
    }
    grade.value=state.quality
    grade.onchange=()=>{
      state.quality=Number(grade.value)
      motionClock=windClock(plan().fps)
      syncMotion();persist()
    }
  }
  if(!chemical)option('density',t('كثافة المسارات','Particle density'),3,1)
  if(!chemical)option('trail',t('طول الأثر','Trail length'),3,1)
  const cityPicker=labelled(element(panel,'select','ex-city'),t('انتقل إلى مدينة','Jump to city'))
  element(cityPicker,'option','',t('انتقل إلى مدينة','Jump to city')).value=''
  for(const [i,city] of cities.entries())
    if(inside(grid,city[0],city[1])) element(cityPicker,'option','',city[ar?2:3]).value=i
  cityPicker.onchange=()=>{
    if(!cityPicker.value) return
    const [lat,lon]=cities[+cityPicker.value]
    cityPicker.value='';advanced.open=false;select(lat,lon,true)
  }
  const full=button(toolbar,'ex-full','⛶',t('ملء الشاشة','Full screen'),toggleFull)
  const stage=element(app,'div','ex-stage')
  const map=element(stage,'canvas','ex-map')
  map.tabIndex=0
  labelled(map,t('الأسهم تحرّك المؤشر، + و − للتكبير والتصغير، Home لإعادة الضبط','Arrows move the probe, + and − zoom, Home resets'))
  const flow=element(stage,'canvas','ex-flow')
  flow.setAttribute('aria-hidden','true')
  const anchorDot=element(stage,'span','ex-anchor-dot')
  anchorDot.hidden=true;anchorDot.setAttribute('aria-hidden','true')
  const tools=element(stage,'div','ex-nav')
  const plus=button(tools,'ex-in','+',t('تكبير','Zoom in'),()=>zoom(1.5))
  const minus=button(tools,'ex-out','−',t('تصغير','Zoom out'),()=>zoom(1/1.5))
  button(tools,'ex-home','⌖',t('توسيط المؤشر','Center probe'),home)
  const source=element(stage,'div','ex-source')
  const provider=element(source,'bdi')
  const stamp=element(source,'span')
  const scale=element(app,'div','ex-scale')
  scale.dir='ltr'
  const unit=element(scale,'strong')
  const ramp=element(scale,'div','ex-ramp')
  const gradient=element(ramp,'canvas')
  gradient.width=256;gradient.height=4;gradient.setAttribute('aria-hidden','true')
  const thresholds=element(ramp,'div')
  const info=element(app,'div','ex-info')
  const readout=element(info,'div','ex-readout')
  readout.setAttribute('aria-live','polite')
  const number=element(readout,'bdi','ex-value')
  const direction=element(readout,'span','ex-direction')
  const coords=element(info,'bdi','ex-coords')
  const peak=button(info,'ex-max',t('أعلى قيمة','Grid maximum'),t('انتقل لأعلى خلية في الإقليم في الوقت المعروض','Go to the highest grid node in the entire region at this time'),()=>{
    const target=extreme(grid,frame,state.layer)
    if(target){
      playing=false;syncPlayback()
      select(target.lat,target.lon,true)
    }
  })
  let outgoing
  if(onCoordinate){
    const query=button(info,'ex-query',t('طلب توقّع النقطة','Request point forecast'),
      t('إرسال موقع المؤشر إلى Open-Meteo لطلب التوقع','Send the cursor location to Open-Meteo for a point forecast'),
      ()=>{
        const {lat,lon}=queryPoint(pin)
        onCoordinate(lat,lon)
      })
    outgoing=element(query,'bdi','ex-outgoing')
    outgoing.dir='ltr'
    outgoing.id='point-request-position'
    query.setAttribute('aria-describedby',outgoing.id)
  }
  // A local navigation control. No request, nearest-city alias or grid substitution.
  const jump=labelled(element(info,'select','ex-jump'),t('نقطة على الخريطة','Jump to a map point'))
  element(jump,'option','',t('انتقل إلى…','Jump to…')).value=''
  const destinations=[]
  function groupPoints(title,locations){
    const points=locations.filter(p=>inside(grid,p.lat,p.lon))
    if(!points.length)return
    const set=element(jump,'optgroup')
    set.label=title
    for(const p of points)element(set,'option','',p.name).value=String(destinations.push(p)-1)
  }
  groupPoints(t('المفضلة ضمن الشبكة','Favorites in this grid'),favorites.map(p=>({...p,name:[p.name,p.region,p.country].filter(Boolean).join(' · ')})))
  const iraq=['Baghdad','Basra','Mosul','Erbil','Sulaymaniyah','Najaf','Karbala','Kirkuk','Duhok','Ramadi','Nasiriyah','Kut','Amarah','Tikrit','Baqubah','Samawah']
  groupPoints(t('مدن العراق','Iraqi cities'),cities.filter(p=>iraq.includes(p[3])).map(p=>({lat:p[0],lon:p[1],name:p[ar?2:3]})))
  if(!destinations.length)jump.remove()
  jump.onchange=()=>{
    if(!cam||jump.value==='')return
    const p=destinations[+jump.value]
    jump.value=''
    if(!p)return
    playing=false;syncPlayback()
    select(p.lat,p.lon,true)
  }
  let anchor=restore?.anchor?{...restore.anchor}:null
  const pinLabel=()=>anchor?t('إلغاء التثبيت','Unpin'):t('تثبيت نقطة','Pin point')
  const compare=button(info,'ex-pin',pinLabel(),pinLabel(),()=>{
    anchor=anchor?null:{lat:pin.lat,lon:pin.lon}
    compare.textContent=pinLabel()
    labelled(compare,pinLabel())
    compare.setAttribute('aria-pressed',String(!!anchor))
    profile();inspect();draw()
  })
  compare.setAttribute('aria-pressed',String(!!anchor))
  compare.setAttribute('aria-description',t('المقارنة ضمن الحقل والوقت نفسيهما','Compare the same field and time'))
  const swapName=t('تبديل النقطتين','Swap points')
  const exchange=button(info,'ex-exchange',swapName,swapName,()=>{
    if(!anchor||!cam||disposed)return
    playing=false;syncPlayback()
    const target=anchor
    anchor={lat:pin.lat,lon:pin.lon}
    select(target.lat,target.lon,true)
  })
  const pair=element(app,'div','ex-pair')
  pair.setAttribute('role','group')
  pair.setAttribute('aria-label',t('مقارنة موضعين','Compare two locations'))
  pair.hidden=true
  let previousLayer=keys.includes(restore?.previousLayer)?restore.previousLayer:null
  const back=button(info,'ex-previous','',t('الطبقة السابقة','Previous layer'),()=>{
    if(!previousLayer)return
    layer.value=previousLayer
    layer.onchange()
  })
  function updateBack(){
    const title=previousLayer?layerTitle(previousLayer,grid.upper,ar,layers[previousLayer]):t('الطبقة السابقة','Previous layer')
    back.disabled=!previousLayer
    back.textContent='⇄ '+title
    labelled(back,t('تبديل إلى ','Switch to ')+title)
  }
  updateBack()
  const clock=element(app,'div','ex-clock')
  const play=button(clock,'ex-play','','',()=>{playing=!playing;syncPlayback()})
  const speed=labelled(element(clock,'select','ex-speed'),t('سرعة التشغيل','Playback rate'))
  for(const n of [1,2,4]) element(speed,'option','',n+'×').value=n
  speed.value=state.speed
  speed.onchange=()=>{state.speed=+speed.value;persist()}
  const nearest=button(clock,'ex-now',t('أقرب وقت','Nearest time'),t('أقرب وقت متاح للآن ضمن التغطية','Nearest time to now within coverage'),()=>{
    const index=closestStep(steps,Date.now(),Number(time.step))
    if(index==null){nearest.disabled=true;return}
    playing=false;syncPlayback();show(index)
  })
  const timeline=element(clock,'div','ex-timeline')
  timeline.dir='ltr'
  const seriesKey=element(timeline,'div','ex-series-key')
  seriesKey.dir=ar?'rtl':'ltr'
  const plot=svg(timeline,'svg',{class:'ex-spark',viewBox:'0 0 360 32',preserveAspectRatio:'none','aria-hidden':'true'})
  const time=range(timeline,'ex-time',steps.length-1,index,t('وقت التوقع','Forecast validity'))
  const ticks=element(timeline,'div','ex-ticks')
  const tickText=v=>utc(v).slice(5,16)
  element(ticks,'span','',tickText(first));element(ticks,'span','',tickText(last))
  const validity=element(clock,'div','ex-validity')
  const current=element(validity,'bdi','ex-valid')
  current.dir='ltr'
  const type=element(validity,'span','ex-type')
  function chooseTime(key,valid){
    if(disposed||!grid.times.includes(valid)||!keys.includes(key))return
    playing=false;syncPlayback()
    if(layer.value!==key){layer.value=key;layer.onchange()}
    const next=steps.indexOf(valid)
    if(next<0||next%Number(time.step))return
    show(next)
    // Align the slider above the fixed navigation, including narrow layouts.
    time.focus({preventScroll:true})
    const target=clock.clientWidth<=475?timeline:clock
    target.scrollIntoView({block:'end',behavior:'instant'})
  }
  const locations=locationPanel(app,pair,{grid,ar,imperial,choose:chooseTime})
  const comparison=history?.(app,chooseTime)
  const meta=element(app,'div','ex-meta')
  element(meta,'span','',t('إصدار النموذج','Model run'))
  const run=element(meta,'bdi')
  const spacing=(grid.east-grid.west)/(grid.nx-1)
  element(meta,'bdi','',grid.nx+' × '+grid.ny+' · '+spacing+'° · 3 h')
  const method=element(meta,'details')
  element(method,'summary','',t('البيانات والتحكم','Data & controls'))
  element(method,'p','',t('زر القيمة القصوى يختار أول خلية بالقيمة المطلوبة عبر الإقليم الكامل في الوقت المعروض. عند التكبير تظهر الحدود الإدارية المتقطعة ثم الطرق الرئيسية باللون الرملي والأنهار بالأزرق. المعالم من Natural Earth تقريبية وقديمة في بعض المناطق، ولا تصلح للملاحة أو تحديد الحدود الرسمية.',
    'The maximum or minimum control jumps to the first matching node across the entire region at the displayed time. Zoom in for dashed administrative boundaries, then sand-coloured highways and blue rivers. Generalised Natural Earth features may be out of date. Unsuitable for navigation or official boundaries.'))
  element(method,'p','',t('الهطول توقع عددي. تعرض طبقاته وطبقة الثلج أوقات النموذج فقط. التراكم يشمل الماء المكافئ لكل الهطول منذ بدء التشغيل. المكافئ المائي للثلج على الأرض يختلف عن عمق الثلج. المناطق الشفافة تفتقر إلى بيانات. قد تختلف CIN حول الصفر بنحو نصف جول/كغ بسبب التقريب.',
    'Precipitation is forecast. Precipitation and snow layers show model times only. Accumulation is total water equivalent since run start. Snow water equivalent on land differs from snow depth. Transparent areas lack data. CIN near zero may differ by half a J/kg due to rounding.'))
  if(keys.some(k=>['dust','pm25','pm10'].includes(k))) element(method,'p','',t(
    'الغبار والهباء من NOAA GEFS-Chem. الجزيئات المتحركة تعرض رياح GFS. لا يثبت تركيز الغبار وحده حدوث عاصفة ترابية.',
    'Aerosols and dry dust from NOAA GEFS-Chem. Moving particles show GFS winds. Dust concentration alone does not establish a dust storm.'))
  element(method,'p','',t(
    'توقع إقليمي مضمّن من NOAA GFS. اسحب للتحريك واختر نقطة باللمس أو الأسهم. يعرض المنحنى أوقات النموذج والساعات المستوفاة للطبقات التي تقبل ذلك. نستوفي القيم مكانيًا بين الخلايا وزمنيًا بين الإطارات بفاصل ثلاث ساعات. الشرطة تعني غياب القيمة. الألوان تتشبع خارج حدود المفتاح.',
    'Bundled NOAA GFS forecast. Drag to pan, tap or use arrows to probe. The profile includes selectable intermediate hours where supported. Values use bilinear spatial and linear temporal interpolation between three-hour frames. A dash means missing. Colours saturate beyond the legend limits.'))
  element(method,'p','',t(
    'الجزيئات تمثل رياح ١٠ م في الوقت المختار. عند خط العرض الأوسط، تمثل حركة ٢٨ بكسل في الثانية رياحًا بسرعة ١٠ م/ث. يُقاس اتجاه القدوم من الشمال. خطوط الضغط كل ٤ هكتوباسكال. الخلفية تقريبية من Natural Earth.',
    'Particles follow 10 m wind at the selected time. At the central parallel 10 m/s maps to 28 CSS pixels per second. Bearings show origin clockwise from north. Isobars every 4 hPa. Generalised Natural Earth geography.'))
  const profileNote=t(
    'بعد تثبيت نقطة، يشترك الموضعان في مقياس واحد. الدوائر مواعيد النموذج. الخطوط دليل بين الساعات المعروضة، وتتضمن ساعات مستوفاة. طبقات الهطول والثلج تقتصر على دوائر المواعيد الأصلية.',
    'After pinning, both points use one scale. Circles mark model times. Lines guide the eye between selectable hours, including interpolated hours. Precipitation and snow only show native samples.')
  const backend=labelled(element(panel,'select','ex-backend'),t('محرك الرسم','Rendering engine'))
  element(backend,'option','','Canvas 2D').value='canvas'
  element(backend,'option','',t('WebGL2 · تجريبي','WebGL2 · Experimental')).value='webgl2'
  const gpuNote=element(panel,'small','ex-actual')
  function status(info){gpuNote.textContent=(info.active==='webgl2'?'WebGL2':'Canvas 2D')+(info.requested==='webgl2'&&info.active!=='webgl2'?' · '+t('احتياطي','Fallback'):'')}
  if(grid.profile&&!grid.upper)method.replaceChildren(method.querySelector('summary'),element(document.createDocumentFragment(),'p','',t('رياح 10 م، وحرارة ورطوبة 2 م، وحرارة السطح وضغطه. القيم بين عقد الشبكة مستوفاة واللون يتشبع عند طرفي المفتاح. لا تتجاوز دقة المصدر.','10 m wind, 2 m temperature and humidity, surface temperature and surface pressure. Values between nodes are interpolated. Colours saturate at legend endpoints. Zoom adds no detail.')))
  if(grid.profile==='R')element(method,'p','',t('15 طبقة GFS. التراكم من بداية الدورة والمعدل لحظي والمكافئ المائي للثلج عند موعد النموذج. للجسيمات دورة منفصلة.','15 GFS layers. Accumulation since run, instantaneous rate and snow water equivalent at model times. Aerosols have a separate run.'))
  if(chemical)method.replaceChildren(method.querySelector('summary'),element(document.createDocumentFragment(),'p','',t('توقع GEFS-Chem مستقل. غبار جاف أقل من 10 ميكرومتر، وجسيمات كلية أقل من 2.5 و10. القيم بين العقد مستوفاة. لا يدل التركيز وحده على عاصفة.','GEFS-Chem forecast. Dry dust below 10 µm and total particulate matter below 2.5 and 10 µm. Values between nodes are interpolated. Concentration alone cannot establish a storm.')))
  if(grid.upper)method.replaceChildren(method.querySelector('summary'),element(document.createDocumentFragment(),'p','',t('الحرارة والرياح والرطوبة والارتفاع الجهدي على مستوى الضغط المختار. الفراغ تحت الأرض لا يُملأ.','Temperature, wind, humidity and geopotential height on the selected pressure surface. Below-ground cells are masked.')))
  element(method,'p','',profileNote)
  const paint=renderer(grid,ar,{redraw:()=>requestAnimationFrame(draw),onStatus:status}),engine=windEngine(grid)
  status(paint.status())
  backend.onchange=()=>{paint.setBackend(backend.value);status(paint.status());draw()}
  const ruler=element(stage,'bdi','ex-ruler')
  ruler.dir='ltr'
  const dark=()=>!!app.closest('[data-theme="dark"]')
  const plan=()=>trailPlan(state.quality,engine,map.clientWidth*map.clientHeight)
  let motionClock=windClock(plan().fps),flowPending=false
  let cam,base,ink,cursor,drawId=null,animation=null,timer=null
  let playing=false,visible=true,disposed=false
  const active=()=>!disposed&&visible&&!document.hidden&&app.isConnected
  function legend(){
    const k=state.layer,[u,convert]=displayMetric(k,imperial)
    time.max=steps.length-1
    time.step=stride
    peak.textContent=k==='visibility'?t('أدنى رؤية','Lowest visibility'):k==='cin'?t('أدنى قيمة','Grid minimum'):t('أعلى قيمة','Grid maximum')
    labelled(peak,peak.textContent+' · '+t('الإقليم الكامل','Whole region'))
    const air=airLayer(k)
    provider.textContent=air?'NOAA · GEFS-Chem 0.25°':grid.source
    run.textContent=utc(layerRun(grid,k));run.dir='ltr'
    unit.textContent=u
    const ctx=gradient.getContext('2d')
    const fill=ctx.createLinearGradient(0,0,256,0)
    thresholds.replaceChildren()
    layers[k][4].forEach((color,i)=>{
      fill.addColorStop(i/5,color)
      element(thresholds,'bdi','',printed(convert(layers[k][3][i]),u))
    })
    ctx.fillStyle=fill;ctx.fillRect(0,0,256,4)
  }
  function profile() {
    plot.replaceChildren()
    const source=profileSeries(grid,state.layer,pin,anchor)
    const {min,max,discrete}=source
    plot.dataset.discrete=String(discrete)
    const x=ms=>360*(ms-first)/Math.max(1,last-first)
    const y=v=>max===min?16:28-(v-min)*24/(max-min)
    for(const role of anchor?['cursor','anchor']:['cursor']){
      const group=svg(plot,'g',{'data-point':role})
      const fixed=role==='anchor'
      const points=source[role].filter(p=>p.value!==null)
      if(!discrete&&points.length){
        const line=points.map(p=>(p.join?'L':'M')+x(p.time)+' '+y(p.value)).join('')
        const path=svg(group,'path',{d:line,stroke:'currentColor',fill:'none','stroke-width':1.6,'vector-effect':'non-scaling-stroke'})
        if(fixed)path.setAttribute('stroke-dasharray','4 3')
      }
      for(const p of points){
        if(!p.native)continue
        const shape={cx:x(p.time),cy:y(p.value),'data-time':p.time}
        if(fixed)Object.assign(shape,{r:3.2,stroke:'currentColor',fill:'none','stroke-width':1.45,'vector-effect':'non-scaling-stroke'})
        else Object.assign(shape,{r:2.1,fill:'currentColor'})
        svg(group,'circle',shape)
      }
    }
    seriesKey.hidden=!anchor
    seriesKey.dataset.discrete=String(discrete)
    timeline.classList.toggle('paired',!!anchor)
    seriesKey.replaceChildren()
    if(anchor){
      element(seriesKey,'span','series-current',t('المؤشر','Cursor'))
      element(seriesKey,'span','series-fixed',t('المثبّتة','Pinned'))
      const [u,convert]=displayMetric(state.layer,imperial)
      const range=min===null?'—':[min,...(min===max?[]:[max])].map(n=>printed(convert(n),u)).join(' … ')+' '+u
      element(seriesKey,'bdi','series-span',range).dir='ltr'
    }
    cursor=svg(plot,'line',{y1:0,y2:32,stroke:'var(--ink)','stroke-width':1.5,'vector-effect':'non-scaling-stroke'})
  }
  function inspect(){
    const {lat,lon}=pin
    const k=state.layer,[u,convert]=displayMetric(k,imperial)
    const now=Date.now()
    const reading=pairReading(grid,frame,k,anchor,pin,now)
    const val=reading.cursor.value
    number.textContent=Number.isFinite(val)?printed(convert(val),u)+' '+u:'—'
    const from=chemical||Math.abs(lat)>=89.99?NaN:bearing(sample(grid,frame.u,lat,lon),sample(grid,frame.v,lat,lon))
    direction.textContent=Number.isFinite(from)?t('رياح من ','Wind from '):''
    if(Number.isFinite(from))element(direction,'bdi','',Math.round(from)%360+'°').dir='ltr'
    coords.textContent=locationText(pin);coords.dir='ltr'
    if(outgoing)outgoing.textContent='Open-Meteo · '+queryPoint(pin).text
    current.textContent=utc(frame.time)
    type.textContent=frame.exact?t('وقت النموذج','Model time'):t('استيفاء زمني','Between model times')
    const interp=!frame.exact||reading.cursor.spatial
    mark(direction,ar,...mapFlags(grid.run,frame.time,interp,now),'Derived',!Number.isFinite(from)&&'Unavailable')
    type.textContent+=' · '+mark(number,ar,...reading.cursor.flags)
    nearest.disabled=closestStep(steps,now,Number(time.step))==null
    exchange.hidden=!anchor
    exchange.disabled=!anchor||pin.lat===anchor.lat&&pin.lon===anchor.lon
    locations.show(k,reading,anchor,pin,now)
    positionMarker()
    comparison?.observe(lat,lon,frame.time,k)
    stamp.textContent=current.textContent
    time.value=index
    time.setAttribute('aria-valuetext',current.textContent+' · '+type.textContent)
    for(const attr of ['x1','x2']) cursor.setAttribute(attr,360*(frame.time-first)/Math.max(1,last-first))
  }
  function positionMarker(){
    const marker=anchorMarker(cam,anchor,pin)
    anchorDot.hidden=marker.status!=='shown'
    if(!anchorDot.hidden){
      anchorDot.style.left=marker.x+'px'
      anchorDot.style.top=marker.y+'px'
    }
    locations.marker(marker.status)
    return marker
  }
  let obstructions=null
  function overlayBoxes(){
    if(!obstructions){
      const stageBox=stage.getBoundingClientRect()
      obstructions=[ruler,source,tools].map(el=>{
        const b=el.getBoundingClientRect()
        return [b.left-stageBox.left-3,b.top-stageBox.top-3,b.right-stageBox.left+3,b.bottom-stageBox.top+3]
      })
    }
    return obstructions
  }
  function draw(){
    if(!active()||drawId!==null) return
    drawId=requestAnimationFrame(()=>{
      drawId=null
      if(active()&&cam){
        if(flowPending){flowPending=false;resetFlow()}
        paint.draw(base,cam,frame,state,pin,dark(),positionMarker(),overlayBoxes())
        const dist=80/cam.sx*111.195*Math.cos(cam.cy*Math.PI/180)
        ruler.textContent='N ↑   ≈ '+(imperial?Math.round(dist/1.609344)+' mi':Math.round(dist)+' km')
      }
    })
  }
  function resetFlow(){
    // Discard only the transparent particle overlay. Keep weather pixels,
    // physical velocity, canvas density and grid values unchanged.
    if(!active()||limited()||!state.particles){
      if(ink||flow.width||flow.height){flow.width=flow.height=0;ink=null}
      return
    }
    if(!cam)return
    const budget=trailPlan(state.quality,engine,cam.width*cam.height)
    ink=resizeCanvas(flow,cam.width,cam.height,budget.pixels,budget.dpr)
    engine.reset(ink,cam,state.density*budget.density)
  }
  function position(){
    if(!base) return
    cam=viewport(grid,map.clientWidth||1,map.clientHeight||1,state.zoom,state.lat,state.lon)
    state.lon=cam.cx;state.lat=cam.cy
    plus.disabled=state.zoom>=8;minus.disabled=state.zoom<=1
    // A pinch may generate many pointer events before one repaint.
    flowPending=true;draw()
  }
  function resize(){
    if(disposed || document.hidden || !map.clientWidth || !map.clientHeight) return
    const firstPaint=!cam
    const w=map.clientWidth,h=map.clientHeight
    motionClock=windClock(plan().fps)
    base=resizeCanvas(map,w,h,1600000)
    position()
    if(firstPaint&&(cam.x(pin.lon)<0||cam.x(pin.lon)>w||cam.y(pin.lat)<0||cam.y(pin.lat)>h)){
      state.lat=pin.lat;state.lon=pin.lon;position()
    }
  }
  function select(lat,lon,recenter=false) {
    pin.lat=clamp(lat,grid.south,grid.north);pin.lon=clamp(lon,grid.west,grid.east)
    if(recenter||cam.x(pin.lon)<12||cam.x(pin.lon)>cam.width-12||cam.y(pin.lat)<12||cam.y(pin.lat)>cam.height-12) {
      state.lat=pin.lat;state.lon=pin.lon;position();persist()
    }
    profile();inspect();draw()
  }
  function home(){state.zoom=1;select(pin.lat,pin.lon,true)}
  function zoom(factor,x=cam.width/2,y=cam.height/2) {
    const z=clamp(state.zoom*factor,1,8)
    state.lon=cam.cx+(cam.lon(x)-cam.cx)*(1-state.zoom/z)
    state.lat=cam.cy+(cam.lat(y)-cam.cy)*(1-state.zoom/z)
    state.zoom=z;position();persist()
  }
  function show(i) {
    index=i-i%Number(time.step);frame=frameAt(grid,steps[index],scratch)
    inspect();resetFlow();draw()
  }
  function syncPlayback() {
    clearTimeout(timer);timer=null
    play.disabled=steps.length<2
    play.textContent=playing?'Ⅱ':'▶'
    labelled(play,playing?t('إيقاف','Pause'):t('تشغيل التوقع','Play forecast'))
    play.setAttribute('aria-pressed',String(playing))
    readout.setAttribute('aria-live',playing?'off':'polite')
    if(playing&&active()) timer=setTimeout(()=>{
      if(!active()) return
      const next=index+Number(time.step)
      show(next>=steps.length?0:next);syncPlayback()
    },1500/state.speed)
  }
  function animate(ms) {
    animation=null
    if(!active()||limited()||!state.particles) return
    const dt=motionClock.advance(ms)
    if(ink&&dt&&!flowPending)engine.tick(ink,cam,frame,dt,state.trail)
    animation=requestAnimationFrame(animate)
  }
  function syncMotion(){
    cancelAnimationFrame(animation);animation=null;motionClock.reset()
    const run=state.particles&&!limited()
    particles.disabled=limited()
    particles.textContent=limited()?t('حركة مخفّضة','Reduced motion'):t('مسارات الرياح','Wind trails')
    labelled(particles,particles.textContent)
    particles.setAttribute('aria-pressed',String(run))
    // Suggest an independent layer only for the moving low-power Android
    // overlay. The field, labels and probes stay on the full-resolution map.
    const moving=active()&&run
    if(engine.dpr===1)flow.style.willChange=moving?'transform':''
    resetFlow()
    if(moving)animation=requestAnimationFrame(animate)
  }
  function syncVisibility(){
    if(!active()&&document.hidden&&base){
      // Free both backing stores when the app is hidden. Reconstruct on resume.
      base=null;map.width=map.height=0;paint.reset()
    }
    if(active()&&(!base||!cam||map.clientWidth!==cam.width||map.clientHeight!==cam.height))resize()
    if(!document.hidden&&(active()||anchor))inspect()
    if(active())draw()
    else {cancelAnimationFrame(drawId);drawId=null}
    syncMotion();syncPlayback()
  }
  time.oninput=()=>{playing=false;syncPlayback();show(time.valueAsNumber)}
  layer.onchange=()=>{
    if(!keys.includes(layer.value))return
    if(layer.value!==state.layer)previousLayer=state.layer
    for(const [key,b] of picks)b.setAttribute('aria-pressed',String(layer.value===key))
    state.layer=layer.value
    ;({steps,stride,index}=timeAxis(grid.times,state.layer,frame.time))
    updateBack();legend();profile();show(index);persist()
  }
  const pointers=new Map()
  let gesture
  function begin() {
    const [a,b]=pointers.values()
    gesture={cam,zoom:state.zoom,a,b,drag:!!b}
  }
  map.onpointerdown=e=>{
    if(!cam||e.button!==0||pointers.size>=2) return
    advanced.open=false
    map.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);begin()
  }
  map.onpointermove=e=>{
    if(!pointers.has(e.pointerId)) return
    pointers.set(e.pointerId,[e.clientX,e.clientY])
    const [a,b]=pointers.values(),g=gesture,view=g.cam
    const dx=a[0]-g.a[0],dy=a[1]-g.a[1]
    if(!g.drag&&Math.hypot(dx,dy)<4) return
    g.drag=true
    if(b){
      const dist=(m,n)=>Math.max(1,Math.hypot(m[0]-n[0],m[1]-n[1]))
      state.zoom=clamp(g.zoom*dist(a,b)/dist(g.a,g.b),1,8)
      const r=map.getBoundingClientRect()
      const anchorX=view.lon((g.a[0]+g.b[0])/2-r.left),anchorY=view.lat((g.a[1]+g.b[1])/2-r.top)
      state.lon=anchorX-(view.lon((a[0]+b[0])/2-r.left)-view.cx)*g.zoom/state.zoom
      state.lat=anchorY-(view.lat((a[1]+b[1])/2-r.top)-view.cy)*g.zoom/state.zoom
    } else {
      state.lon=view.cx-dx/view.sx;state.lat=view.cy+dy/view.sy
    }
    position()
  }
  map.onpointerup=map.onpointercancel=map.onlostpointercapture=e=>{
    if(!pointers.delete(e.pointerId)) return
    if(!gesture.drag&&e.type==='pointerup'){
      const r=map.getBoundingClientRect()
      select(cam.lat(e.clientY-r.top),cam.lon(e.clientX-r.left))
    }else{
      const moved=gesture.cam.cx!==state.lon||gesture.cam.cy!==state.lat
      remember(state,e.type==='pointerup'&&gesture.drag&&!gesture.b&&moved)
    }
    if(pointers.size){begin();gesture.drag=true}
  }
  map.onwheel=e=>{
    if(!cam||(!e.ctrlKey&&!app.classList.contains('ex-expanded'))) return
    e.preventDefault()
    const r=map.getBoundingClientRect()
    zoom(Math.exp(clamp(-e.deltaY*.002,-.5,.5)),e.clientX-r.left,e.clientY-r.top)
  }
  map.onkeydown=e=>{
    const step=spacing*(e.shiftKey?4:1)
    const move={ArrowLeft:[0,-step],ArrowRight:[0,step],ArrowUp:[step,0],ArrowDown:[-step,0]}[e.key]
    if(move) select(pin.lat+move[0],pin.lon+move[1])
    else if(['+','=','-'].includes(e.key)) zoom(e.key==='-'?1/1.5:1.5)
    else if(e.key==='Home') home()
    else return
    e.preventDefault()
  }
  function expanded(open) {
    app.classList.toggle('ex-expanded',open)
    full.setAttribute('aria-pressed',String(open))
    labelled(full,open?t('إنهاء ملء الشاشة','Exit full screen'):t('ملء الشاشة','Full screen'))
  }
  async function toggleFull(){
    if(app.classList.contains('ex-expanded')){
      if(document.fullscreenElement===app) await document.exitFullscreen().catch(()=>{})
      expanded(false)
    } else {
      try{await app.requestFullscreen()}catch{/* WebView without fullscreen support uses the full app viewport. */}
      if(!disposed) expanded(true)
    }
  }
  const events=new AbortController(),opts={signal:events.signal}
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||e.keyCode===229||e.defaultPrevented||document.querySelector('dialog[open]'))return
    if(advanced.open){advanced.open=false;advanced.querySelector('summary').focus();e.preventDefault();return}
    if(locations.close()){e.preventDefault();return}
    if(!document.fullscreenElement) expanded(false)
  },opts)
  document.addEventListener('fullscreenchange',()=>expanded(document.fullscreenElement===app),opts)
  document.addEventListener('visibilitychange',syncVisibility,opts)
  reducedQuery.addEventListener('change',syncMotion,opts)
  for(const canvas of [flow,map]) canvas.addEventListener('contextrestored',()=>{paint.reset();resize()},opts)
  const themeObserver=new MutationObserver(draw)
  themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']})
  const ro=new ResizeObserver(entries=>{
    if(disposed)return
    let full=false,repaint=false
    for(const {target,contentRect} of entries){
      if(target===plot){
        plot.style.setProperty('--dot-scale',String(profileMarkerScale(contentRect.width,contentRect.height)))
      }else{
        obstructions=null
        if(target===stage)full=true
        else repaint=true
      }
    }
    if(full)resize()
    else if(repaint)draw()
  })
  const io=new IntersectionObserver(entries=>{visible=entries.at(-1).isIntersecting;syncVisibility()})
  for(const el of [stage,plot,ruler,source,tools])ro.observe(el)
  io.observe(stage)
  const ageTimer=setInterval(()=>{
    if(active()||!document.hidden&&anchor)inspect()
    else if(!document.hidden)comparison?.update()
  },30000)
  if(comparison)document.addEventListener('visibilitychange',()=>{if(!document.hidden)comparison.update()},opts)
  if(restore?.advanced)advanced.open=true
  if(restore?.method)method.open=true
  if(anchor&&restore?.across)locations.across.open=true
  legend();profile();inspect();resize();syncVisibility()
  document.fonts?.ready.then(draw)
  function dispose(){
    if(disposed) return
    disposed=true
    clearInterval(ageTimer);events.abort();themeObserver.disconnect();ro.disconnect();io.disconnect()
    cancelAnimationFrame(drawId);cancelAnimationFrame(animation);clearTimeout(timer)
    if(document.fullscreenElement===app) document.exitFullscreen().catch(()=>{})
    locations.stop()
    comparison?.stop()
    pointers.clear();paint.dispose()
    for(const c of [flow,map,gradient]) c.width=c.height=0
    app.remove()
  }
  // No DOM, frame arrays, listeners or personal labels in the snapshot.
  // Playback pauses at the selected instant. Only the current view may consume it.
  dispose.selection=()=>disposed?null:{
    city:{lat:data?.location?.lat,lon:data?.location?.lon,zone:data?.location?.zone},
    profile:grid.profile,run:grid.run,airRun:grid.airRun,source:grid.source,
    pin:{...pin},anchor:anchor&&{...anchor},time:frame.time,layer:state.layer,
    prefs:{...state},previousLayer,advanced:advanced.open,method:method.open,across:!!anchor&&locations.across.open
  }
  return dispose
}
