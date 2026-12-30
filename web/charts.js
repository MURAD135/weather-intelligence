import {sameSite} from './guide.js'
import {mark} from './provenance.js'
import {freshness, readingText, fogConflict, temperature, windReading, dayKey, amountConflict, amountNotice, amountText, HOUR} from './domain.js'

const names = {
  c:['الحرارة','Temperature'],feels:['المحسوسة','Feels like'],dew:['نقطة الندى','Dew point'],
  high:['العظمى','High'],low:['الصغرى','Low'],precip:['الهطول','Precipitation'],
  rain:['المطر دون الزخات','Rain excl. showers'],snow:['الثلوج','Snowfall'],pop:['احتمال الهطول','Precipitation probability'],
  humidity:['الرطوبة','Humidity'],wind:['سرعة الرياح','Wind speed'],gust:['الهبات','Gusts'],
  bearing:['اتجاه الرياح','Wind direction'],msl:['ضغط مستوى البحر','Sea-level pressure'],
  surface:['الضغط السطحي','Surface pressure'],cloud:['الغيوم','Cloud cover'],
  uv:['الأشعة فوق البنفسجية','UV index'],visibility:['الرؤية','Visibility'],
  aqi:['مؤشر جودة الهواء الأمريكي','US air quality index'],dust:['الغبار','Dust'],
  pm25:['جسيمات PM2.5','PM2.5'],pm10:['جسيمات PM10','PM10'],o3:['الأوزون','Ozone'],
  no2:['ثاني أكسيد النيتروجين','Nitrogen dioxide'],so2:['ثاني أكسيد الكبريت','Sulfur dioxide'],
  co:['أول أكسيد الكربون','Carbon monoxide']
}
const weatherKeys=['c','feels','precip','pop','humidity','wind','gust','bearing','msl','surface','cloud','uv','visibility','dew','rain','snow']
const airKeys=['aqi','dust','pm25','pm10','o3','no2','so2','co']
const dailyKeys=['high','low','precip','rain','snow','pop','gust','uv']
const percentages=['pop','humidity','cloud']
const totals=['precip','rain','snow']
const degrees=['c','feels','high','low','dew']
let chartId=0

export function metric(key, ar, imperial,windUnit) {
  const name=names[key][ar ? 0 : 1]
  let unit='', convert=n=>n
  if (degrees.includes(key)) {
    unit=imperial?'°F':'°C'
    convert=n=>temperature(n,imperial)
  } else if (key==='wind'||key==='gust') {
    unit=windReading(null,imperial,windUnit).unit
    convert=n=>windReading(n,imperial,windUnit).value
  } else if (key==='bearing') unit='°'
  else if (key==='visibility') {
    unit=imperial?'mi':'km'
    convert=n=>n/(imperial?1609.344:1000)
  } else if (percentages.includes(key)) unit='%'
  else if (totals.includes(key)) {
    unit=imperial?'in':key==='snow'?'cm':'mm'
    if (imperial) convert=n=>n/(key==='snow'?2.54:25.4)
  } else if (key==='surface'||key==='msl') {
    unit=imperial?'inHg':'hPa'
    if(imperial)convert=n=>n/33.86389
  }
  else if (key==='aqi') unit='US AQI'
  else if (key==='uv') unit='UVI'
  else if (airKeys.includes(key)) unit='µg/m³'
  return {name,unit,value:n=>Number.isFinite(n)?convert(n):null}
}

export function printed(n,unit) {
  if (!Number.isFinite(n)) return '—'
  if (n>0 && n<0.01) return '<0.01'
  if (n<0 && n>-0.01) return '>−0.01'
  if(['m/s','kt','km/h','mph'].includes(unit))return String(+readingText(n,true))
  if(unit==='inHg')return n.toFixed(2)
  return String(+n.toFixed(Math.abs(n)<1 ? 2 : 1))
}

// A one-sided instrument label is ambiguous for a signed difference.
export function deltaRange(token){
  if(token==='<0.01')return '0 < Δ < 0.01'
  if(token==='>−0.01')return '−0.01 < Δ < 0'
  return token
}
export function signedNumber(value,unit,plus=true){
  const token=deltaRange(printed(value,unit))
  return plus&&Number.isFinite(value)&&value>=.01?'+'+token:token
}

// City amounts retain the same precision on the card, table, plot and point layer.
// Grid legends are a distinct source and keep their calibrated readout format.
export function pointText(n,unit){
  return ['in','mm','cm'].includes(unit)?amountText(n):printed(n,unit)
}

export function extremaOf(line){
  let minIndex=-1,maxIndex=-1,n=0
  for(const [i,v] of line.values.entries()){
    if(!Number.isFinite(v)||line.conflicts?.[i])continue
    if(minIndex===-1||v<line.values[minIndex])minIndex=i
    if(maxIndex===-1||v>line.values[maxIndex])maxIndex=i
    n++
  }
  return n?{n,minIndex,maxIndex}:null
}

export function cityList(data, comparison=[]) {
  const cities=new Map()
  for(const d of [data,...comparison]) {
    if (!d?.location) continue
    const key=[d.location.lat,d.location.lon].join(',')
    if(!cities.has(key)) cities.set(key,d)
  }
  return Array.from(cities.values())
}

// Air follows a separate retrieval cadence. Never borrow the weather timestamp,
// freshness or name from another location. Inputs have passed decodeAir.
export function comparisonAir(weather,air,now) {
  if(!weather||!air||!sameSite(weather.location,air.location)||air.provider!=='Open-Meteo'||
    air.model!=='CAMS Global'||air.standard!=='US AQI'||freshness(air,now)==='expired'||
    !Array.isArray(air.hours)||!air.hours.length||!air.hours.every((h,i)=>
      Number.isSafeInteger(h?.time)&&h.time%HOUR===0&&(!i||h.time>air.hours[i-1].time)))return null
  return air
}

export function chartSeries({data,air,comparison,mode='weather',period,ar,imperial,windUnit,cityLabel=p=>p.name,now=Date.now()},key) {
  const airCompare=mode==='airCompare'
  const daily=mode==='daily',compare=mode==='compare'||airCompare
  const source=airCompare?comparisonAir(data,air,now):mode==='air'?air:data
  if(!source) return {rows:[],lines:[]}
  const zone=source.location.zone
  const today=dayKey(now,zone)
  const rows=daily ? source.days.filter(d=>d.date>=today && Date.parse(d.date+'T00:00:00Z')<Date.parse(today+'T00:00:00Z')+(period||7)*24*HOUR).slice(0,period||7)
    : source.hours.filter(h=>h.time>now && h.time<=now+(period||24)*HOUR)
  // Daily buckets are calendar days. Hourly comparison joins only identical instants.
  const instants=rows.map(row=>daily?Date.parse(row.date+'T12:00:00Z'):row.time)
  const lines=[]
  function add(field,records,report=source) {
    const spec=metric(field,ar,imperial,windUnit)
    const byTime=new Map(records.map(r=>[r.time,field==='bearing'&&!(Number.isFinite(r.wind)&&r.wind>0)?null:spec.value(r[field])]))
    const flagged=new Set(records.filter(r=>field==='visibility'?fogConflict(r):amountConflict(r,field)).map(r=>r.time))
    const stale=freshness(report,now)==='stale'
    const city=compare?report.location:null
    lines.push({stale,...(flagged?.size?{conflicts:rows.map(r=>flagged.has(r.time))}:{}),name:city?cityLabel(city):spec.name,unit:spec.unit,
      values:rows.map(row=>byTime.get(row.time)??null)})
  }
  if(compare) {
    const reports=cityList(source,airCompare?
      (comparison||[]).map(d=>comparisonAir(d,d?.air,now)).filter(Boolean):comparison)
    for(const d of reports){
      add(key,d.hours,d)
      const p=d.location
      if(reports.some(r=>r!==d&&cityLabel(r.location)===cityLabel(p))){
        lines.at(-1).name+=' · ⁦'+p.lat+', '+p.lon+'⁩'
      }
    }
  } else {
    add(key,rows)
    const secondary={c:'feels',wind:'gust',high:'low'}[key]
    if(secondary) add(secondary,rows)
  }
  return {rows,lines,instants,zone}
}

export function axis(key,values) {
  if (percentages.includes(key)) return [0,25,50,75,100]
  if (key==='bearing') return [0,90,180,270,360]
  const finite=values.filter(Number.isFinite)
  if(!finite.length) return [0,1,2,3,4]
  const baseline=!degrees.includes(key) && key!=='msl' && key!=='surface'
  const min=baseline?0:Math.min(...finite), max=Math.max(...finite)
  const unit=Math.max(.01,(max-min)/4) || 1
  const magnitude=10**Math.floor(Math.log10(unit))
  if(max===min) return baseline ? [0,1,2,3,4] : [-2,-1,0,1,2].map(n=>Math.floor(min)+n)
  for(const multiple of [1,1.5,2,2.5,3,4,5,6,8,10,12,15,20]) {
    const step=multiple*magnitude
    const start=Math.floor(min/step)*step
    const ticks=Array.from({length:5},(_,i)=>+(start+i*step).toFixed(4))
    if(ticks[0]<=min && ticks[4]>=max) return ticks
  }
  return [min,min+(max-min)*.25,(min+max)/2,min+(max-min)*.75,max]
}

export function segments(instants,values,interval) {
  const paths=[]
  let line=[]
  instants.forEach((t,i)=>{
    if(!Number.isFinite(values[i]) || t-instants[i-1]!==interval) line=[]
    if(!Number.isFinite(values[i])) return
    if(!line.length) paths.push(line)
    line.push(i)
  })
  return paths
}

export function element(parent,tag,cls='',label) {
  const n=document.createElement(tag)
  if(cls) n.className=cls
  if(label!=null) n.textContent=label
  parent.append(n)
  return n
}
export function svg(parent,type,attrs={},label) {
  const n=document.createElementNS('http://www.w3.org/2000/svg',type)
  for(const [k,v] of Object.entries(attrs)) n.setAttribute(k,v)
  if(label!=null) n.textContent=label
  parent.append(n)
  return n
}
// Daily instants are the chart's UTC-noon calendar keys. Other modes
// use absolute UTC instants, including both occurrences of a repeated hour.
export function chartSelection(saved,mode,field,instants,zone){
  if(!saved||saved.mode!==mode||saved.field!==field||saved.zone!==zone||
    !Number.isSafeInteger(saved.at)||!Array.isArray(instants))return -1
  const index=instants.indexOf(saved.at)
  return index===instants.lastIndexOf(saved.at)?index:-1
}

// An hourly card and a chart must belong to the same loaded response and
// city, even when two local clock labels describe the repeated DST hour.
export function hourTarget(source,current,city,field,at,period,now=Date.now()){
  if(!source||current!==source||!sameSite(source.location,city)||freshness(source,now)==='expired'||
    !weatherKeys.includes(field)||!Number.isSafeInteger(at)||!Number.isSafeInteger(period)||
    period<1||period>72||!Array.isArray(source.hours))return -1
  const rows=source.hours.filter(h=>h.time>now&&h.time<=now+period*HOUR)
  const i=rows.findIndex(h=>h.time===at)
  if(i<0||rows.some((h,j)=>j!==i&&h.time===at)||amountConflict(rows[i],field)||
    !Number.isFinite(rows[i][field])||(field==='bearing'&&!(rows[i].wind>0)))return -1
  return i
}

export function renderChart(root,options) {
  const {mode='weather',ar,imperial}=options, t=(a,b)=>ar?a:b
  const daily=mode==='daily'
  const isAir=mode==='air'||mode==='airCompare'
  const keys=isAir?airKeys:daily?dailyKeys:weatherKeys
  let resume=options.selection?.mode===mode?options.selection:null
  const last=resume?.field??options.initialField??root.querySelector('.wx-field')?.value
  root._chartObserver?.disconnect()
  root.replaceChildren()
  const box=element(root,'div','wx-chart')
  const controls=element(box,'div','wx-controls')
  const select=element(controls,'select','wx-field')
  select.setAttribute('aria-label',t('متغير الرسم','Chart variable'))
  for(const key of keys) {
    let name=metric(key,ar,imperial).name
    if(mode!=='compare' && ['c','high','wind'].includes(key)) {
      name+=' '+t('و','& ')+metric(({c:'feels',wind:'gust',high:'low'})[key],ar,imperial).name
    }
    if(daily && ['pop','uv','gust'].includes(key)) name+=' '+t('(الأقصى)','(max)')
    select.add(new Option(name,key))
  }
  if(keys.includes(last)) select.value=last
  const unit=element(controls,'bdi','wx-unit')
  const zoom=element(controls,'button','wx-zoom')
  zoom.type='button'
  const detail=element(box,'div','wx-readout')
  const viewport=element(box,'div','wx-view')
  const slider=element(box,'input','wx-step')
  slider.type='range'
  slider.min='0'
  slider.setAttribute('aria-label',t('توقيت العينة','Sample time'))
  const note=element(box,'div','wx-note')
  const table=element(box,'details','wx-table')
  element(table,'summary','',t('عرض جدول القيم','Show data table'))
  const tableArea=element(table,'div','wx-scroll')
  let expanded=false,index=0,width=0
  const measureWidth=()=>Math.max(235,Math.floor(viewport.getBoundingClientRect().width)-1)
  let draw,inspect,displayed,series
  root._reading=root._jumpToHour=null
  function setup() {
    const key=select.value
    const {rows,lines,instants,zone}=chartSeries(options,key)
    const n=rows.length, end=n-1
    // Rebuilds can straddle the hour even when the page itself stays open.
    // A field change explicitly selects a new series at the old UTC instant.
    const prior=root._reading?.()
    const target=resume??(prior?{...prior,field:key}:null)
    const restore=chartSelection(target,mode,key,instants,zone)
    const lost=!!target&&restore<0
    displayed=instants
    series=lines[0]
    if(lost)index=0
    if(restore>=0){
      index=restore
      expanded=target.expanded===true
      table.open=target.table===true
    }
    resume=null
    const finite=lines.flatMap(s=>s.values).filter(Number.isFinite)
    unit.textContent=metric(key,ar,imperial,options.windUnit).unit
    index=Math.max(0,Math.min(index,end))
    const empty=finite.length===0
    root._reading=()=>!empty?{mode,field:key,zone,at:instants[index],expanded,table:table.open}:null
    table.ontoggle=tableArea.onchange=null
    viewport.replaceChildren()
    detail.replaceChildren()
    for(const k of ['data-quality','aria-description','title'])detail.removeAttribute(k)
    tableArea.replaceChildren()
    draw=inspect=null
    viewport.hidden=table.hidden=slider.hidden=zoom.hidden=empty
    note.textContent=''
    if(empty) {
      const conflict=lines.some(s=>s.conflicts?.some(Boolean))
      detail.textContent=conflict&&['rain','precip'].includes(key)?amountNotice(ar):t('لا تتوفر قيم لهذا المتغير في الفترة المحددة.','No values available for this period.')
      mark(detail,ar,conflict&&'Conflicting','Unavailable')
      return
    }
    const locale=ar?'ar-IQ-u-nu-latn':'en-GB'
    const fmt=(config)=>new Intl.DateTimeFormat(locale,{timeZone:daily?'UTC':zone,...config})
    const clock={hour:'2-digit',minute:'2-digit',hourCycle:'h23'}
    const full=fmt({weekday:'short',day:'numeric',month:'short',...daily?{}:{...clock,timeZoneName:'shortOffset'}})
    const short=fmt(daily?{day:'numeric',month:'numeric'}:clock)
    const timestamp=element(detail,'bdi','wx-stamp')
    const legend=s=>s.name+(s.stale?t(' (متقادم)',' (stale)'):'')
    const sourceFlags=[isAir&&'Interpolated',key==='aqi'&&'Derived']
    const nums=lines.map((line,i)=>{
      const item=element(detail,'span','wx-legend wx-s'+(i%7))
      mark(item,ar,'Forecast',...sourceFlags,line.stale&&'Stale')
      element(item,'bdi','',legend(line))
      return element(item,'bdi','wx-number')
    })
    const dt=element(tableArea,'table')
    const tr=element(element(dt,'thead'),'tr')
    element(tr,'th','',t('التوقيت','Time')+' · '+zone).scope='col'
    lines.forEach(s=>{element(tr,'th','',legend(s)+' ('+s.unit+')').scope='col'})
    const tbody=element(dt,'tbody')
    const heads=[],choices=[]
    let currentRow=-1
    const group='wi-rows-'+(++chartId)
    // Keep ordinary table text and headers until this disclosure is opened.
    // A single radio group gives keyboard users one stop, even with 72 hours.
    function highlight(i){
      if(!choices.length)return
      if(currentRow>=0&&currentRow!==i)heads[currentRow].parentElement.removeAttribute('aria-current')
      choices[i].checked=true
      heads[i].parentElement.setAttribute('aria-current',daily?'date':'time')
      currentRow=i
    }
    function revealRow(){
      if(!table.open||!table.isConnected||!choices[index])return
      const row=heads[index].getBoundingClientRect(),box=tableArea.getBoundingClientRect()
      const top=tr.getBoundingClientRect().bottom
      if(row.top<top||row.bottom>box.bottom)tableArea.scrollTop+=row.top+row.height/2-(top+box.bottom)/2
    }
    table.ontoggle=()=>{
      if(!table.open||table.hidden||!dt.isConnected)return
      if(!choices.length)for(const [i,head] of heads.entries()){
        const name=head.textContent
        head.replaceChildren()
        const label=element(head,'label','wx-row-choice')
        const input=element(label,'input')
        input.type='radio';input.name=group;input.value=String(i)
        input.setAttribute('aria-label',t('اختر ','Select ')+name+' · '+zone)
        element(label,'bdi','',name)
        choices.push(input)
      }
      highlight(index);revealRow()
    }
    tableArea.onchange=e=>{
      const i=choices.indexOf(e.target)
      if(i>=0&&e.target.checked&&dt.isConnected&&table.open)inspect?.(i,true)
    }
    for(let i=0;i<n;i++) {
      const row=element(tbody,'tr')
      const head=element(row,'th','',full.format(instants[i]))
      head.scope='row'
      heads.push(head)
      lines.forEach(s=>{
        const cell=element(row,'td','',pointText(s.values[i],s.unit)+(s.conflicts?.[i]?' ⚠':''))
        cell.dir='ltr'
        mark(cell,ar,'Forecast',...sourceFlags,s.conflicts?.[i]&&'Conflicting',!Number.isFinite(s.values[i])&&'Unavailable',s.stale&&'Stale')
      })
    }
    const notes=[t('توقع','Forecast')]
    if(lines.some(s=>s.conflicts?.some(Boolean)))
      notes.push(key==='visibility'?t('الرؤية المعلّمة تتعارض مع رمز ضباب. نعرضها مع التحذير ونستبعدها من القيم القصوى.','Flagged visibility conflicts with a fog code. These readings are shown but excluded from extrema.'):amountNotice(ar))
    const primary=lines[0]
    const extent=extremaOf(primary)
    if(extent&&key!=='bearing'){
      const extrema=(name,i)=>name+' ⁦'+pointText(primary.values[i],primary.unit)+' '+primary.unit+'⁩ · '+full.format(instants[i])
      notes.push(legend(primary)+' · '+extrema(t('أدنى','Min'),extent.minIndex)+' · '+extrema(t('أعلى','Max'),extent.maxIndex)+' · '+extent.n+'/'+n)
    }
    if(!daily&&mode==='weather'&&rows.some(x=>x.daylight===0))notes.push(t('التظليل لعينات الليل.','Shading marks nighttime samples.'))
    if(!daily&&key==='pop')notes.push(t('احتمال تجاوز 0.1 مم.','Probability of more than 0.1 mm.'))
    if(!daily&&key==='uv')notes.push(t('متوسط الساعة السابقة.','Mean of the preceding hour.'))
    if(!daily&&(key==='gust'||key==='wind'&&mode!=='compare'))notes.push(t('الهبة القصوى للساعة السابقة.','Peak gust of the preceding hour.'))
    if(mode==='compare'||mode==='airCompare') notes.push(t('التوقيت حسب ','Time shown in ')+zone+t('، والمقارنة للحظة نفسها فقط.',' · Exact timestamp matches only.'))
    if(key==='bearing') notes.push(t('اتجاه المنشأ من الشمال مع عقارب الساعة. يُحجب عند السكون أو غياب السرعة.','Wind from, clockwise from north. Direction omitted for calm or missing speed.'))
    if(!daily && (totals.includes(key)||key==='pop'))
      notes.push(t('للساعة المنتهية عند الوقت المعروض.','For the hour ending at the displayed time.'))
    if(finite.length<lines.length*n) notes.push(t('الشرطة تعني غياب البيانات.','A dash means no data.'))
    if(lost)notes.unshift(t('العينة السابقة خارج الفترة. يعرض المؤشر أول موعد متاح.','Previous sample outside this period. Showing the first available time.'))
    note.textContent=notes.join(' ')
    slider.max=String(end)
    const ticks=axis(key,finite)
    const bar=totals.includes(key), isolated=key==='bearing'
    const uid='wx-filled-'+(++chartId)
    const rootSvg=svg(viewport,'svg',{class:'wx-plot','aria-label':select.selectedOptions[0].text+' '+unit.textContent,role:'img',direction:'ltr'})
    let x,guide,halos,tip,markerText,w
    inspect=(i,reveal=false)=>{
      index=i
      const label=full.format(instants[i])
      timestamp.textContent=label+(mode==='weather'&&!daily&&rows[i].daylight!=null?(rows[i].daylight?t(' · نهار',' · Day'):t(' · ليل',' · Night')):'')
      nums.forEach((node,j)=>{node.textContent=pointText(lines[j].values[i],lines[j].unit)+(lines[j].conflicts?.[i]?' ⚠':'')})
      slider.value=String(i)
      highlight(i)
      if(reveal)revealRow()
      slider.setAttribute('aria-valuetext',[label,...lines.map(s=>legend(s)+' '+pointText(s.values[i],s.unit)+' '+s.unit+(s.conflicts?.[i]?t(' متعارض',' conflicting'):'') )].join(' · '))
      guide.setAttribute('transform','translate('+x(i)+' 0)')
      const left=Math.max(42,Math.min(w-42,x(i)))
      tip.setAttribute('transform','translate('+left+' 0)')
      markerText.textContent=short.format(instants[i])
      halos.forEach((circle,j)=>{
        const v=lines[j].values[i]
        circle.setAttribute('visibility',v==null?'hidden':'visible')
        if(v!=null) circle.setAttribute('cy',positionY(v))
      })
      if(reveal && expanded) viewport.scrollLeft=Math.max(0,x(i)-viewport.clientWidth/2)
    }
    const positionY=v=>184-144*(v-ticks[0])/(ticks[4]-ticks[0])
    draw=()=>{
      width=measureWidth()
      w=width*(expanded?2:1)
      viewport.setAttribute('data-fits',String(!expanded&&viewport.clientWidth>=w))
      rootSvg.setAttribute('width',w)
      rootSvg.setAttribute('height',218)
      rootSvg.setAttribute('viewBox','0 0 '+w+' 218')
      rootSvg.replaceChildren()
      const labelWidth=Math.max(32,...ticks.map(v=>String(v).length*7+8))
      const start=ar?28:labelWidth+14, finish=ar?w-labelWidth-14:w-28
      const duration=instants[end]-instants[0]
      const gap=n===1?32:(finish-start)*(daily?24*HOUR:HOUR)/duration
      x=i=>{
        if(n===1) return (start+finish)/2
        const offset=(finish-start)*(instants[i]-instants[0])/duration
        return ar?finish-offset:start+offset
      }
      if(!daily&&mode==='weather')for(let i=0;i<n;i++){
        if(rows[i].daylight!==0)continue
        const left=Math.max(start,x(i)-gap/2),right=Math.min(finish,x(i)+gap/2)
        svg(rootSvg,'rect',{x:left,y:40,width:Math.max(0,right-left),height:144,fill:'var(--sub)',opacity:.10,'aria-hidden':'true'})
      }
      const gradient=svg(svg(rootSvg,'defs'),'linearGradient',{id:uid,x1:0,x2:0,y1:0,y2:1})
      svg(gradient,'stop',{offset:'0%','stop-color':'var(--wx-first)','stop-opacity':'.27'})
      svg(gradient,'stop',{offset:'100%','stop-color':'var(--wx-first)','stop-opacity':'.015'})
      for(const tick of ticks) {
        const y=positionY(tick)
        svg(rootSvg,'line',{x1:start-8,x2:finish+8,y1:y,y2:y,class:tick===0?'wx-grid wx-zero':'wx-grid'})
        svg(rootSvg,'text',{x:ar?finish+14:start-14,y:y+4,'text-anchor':ar?'start':'end'},tick)
      }
      const labels=Math.min(n,Math.max(2,Math.floor((finish-start)/(daily?83:62))+1))
      for(let j=0;j<labels;j++) {
        const i=Math.round(j*end/Math.max(1,labels-1))
        svg(rootSvg,'text',{x:x(i),y:208,'text-anchor':'middle'},short.format(instants[i]))
      }
      lines.forEach((s,j)=>{
        const g=svg(rootSvg,'g',{class:'wx-s'+j%7})
        const barsize=Math.min(32,gap*.68)
        const segmentLength=daily?24*HOUR:HOUR
        if (!bar && !isolated) for(const indices of segments(instants,s.values,segmentLength)){
          if(indices.length<2) continue
          const path='M'+indices.map(i=>x(i)+' '+positionY(s.values[i])).join('L')
          if(j===0) svg(g,'path',{d:path+'V184H'+x(indices[0])+'Z',fill:'url(#'+uid+')'})
          svg(g,'path',{d:path,fill:'none',stroke:'currentColor','stroke-width':j?2:2.8,
            'stroke-dasharray':j?['6 4','2 4','9 3 2 3'][j%3]:'none','stroke-linejoin':'round'})
        }
        s.values.forEach((v,i)=>{
          if(v===null) return
          const y=positionY(v), center=bar?x(i)+barsize*((j+.5)/lines.length-.5):x(i)
          if(bar) svg(g,'rect',{x:center-barsize/lines.length/2,y,width:barsize/lines.length,height:Math.max(0,184-y),rx:2,fill:'currentColor',opacity:'.72'})
          const dot=svg(g,'circle',{cx:center,cy:y,r:gap>18?3.1:1.9,fill:'currentColor',class:'wx-point'})
          const title=[full.format(instants[i]),legend(s),pointText(v,s.unit),s.unit]
          if(s.conflicts?.[i]){
            title.push(t('تعارض محتمل','Possible conflict'))
            dot.setAttribute('data-quality','Conflicting')
            dot.setAttribute('stroke','var(--ink)')
            dot.setAttribute('stroke-width','1.5')
          }
          svg(dot,'title',{},title.join(' · '))
        })
      })
      guide=svg(rootSvg,'g',{'pointer-events':'none'})
      svg(guide,'line',{y1:27,y2:184,stroke:'var(--sub)','stroke-dasharray':'3 3'})
      halos=lines.map((_,i)=>svg(guide,'circle',{class:'wx-s'+i%7,r:5,fill:'currentColor',stroke:'var(--card)','stroke-width':2,
        cx:bar?Math.min(32,gap*.68)*((i+.5)/lines.length-.5):0}))
      tip=svg(rootSvg,'g',{'pointer-events':'none'})
      svg(tip,'rect',{x:-42,y:1,width:84,height:25,rx:9,fill:'var(--ink)'})
      markerText=svg(tip,'text',{x:0,y:18,'text-anchor':'middle',class:'wx-tip'})
      inspect(index,true)
    }
    function pointer(e) {
      const bounds=rootSvg.getBoundingClientRect()
      const pos=(e.clientX-bounds.left)*w/bounds.width
      let nextIndex=0
      for(let i=1;i<n;i++) if(Math.abs(x(i)-pos)<Math.abs(x(nextIndex)-pos)) nextIndex=i
      if(index!==nextIndex) inspect(nextIndex)
    }
    rootSvg.onpointermove=e=>{if(e.pointerType!=='touch') pointer(e)}
    rootSvg.onclick=pointer
    zoom.textContent=t(expanded?'تصغير':'تكبير',expanded?'Zoom out':'Zoom in')
    zoom.setAttribute('aria-pressed',String(expanded))
    draw()
    if(table.open)table.ontoggle()
  }
  // Install the link even if the first plotted series is wholly absent.
  if(mode==='weather')root._jumpToHour=(current,city,field,at)=>{
    if(!root.isConnected)return false
    const wanted=()=>hourTarget(options.data,current,city,field,at,options.period)
    const start=wanted()
    if(start<0)return false
    if(select.value!==field){
      select.value=field
      select.dispatchEvent(new Event('change',{bubbles:true}))
    }else if(displayed?.[start]!==at)setup()
    const idx=wanted()
    if(!root.isConnected||select.value!==field||idx<0||displayed?.[idx]!==at||
      !inspect||!Number.isFinite(series?.values[idx]))return false
    inspect(idx,true)
    slider.focus({preventScroll:true})
    slider.scrollIntoView({block:'center',behavior:'instant'})
    return true
  }
  slider.oninput=()=>inspect?.(slider.valueAsNumber,true)
  zoom.onclick=()=>{expanded=!expanded;setup()}
  select.onchange=setup
  setup()
  root._chartObserver=new ResizeObserver(()=>{
    if(draw&&width!==measureWidth())draw()
  })
  root._chartObserver.observe(viewport)
}
