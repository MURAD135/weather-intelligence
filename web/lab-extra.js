import {check,point} from './domain.js'
import {series,columnNames} from './open-meteo.js'
import {validateBlock,aligned} from './models.js'
import {element as el,svg,axis,printed,metric} from './charts.js'
import {chart,plot,table} from './lab-plots.js'
import {arc} from './trip.js'

export const gulf={name:'Gulf',lat:28,lon:50,zone:'GMT'}
const ocean={
  wave:['wave_height','m',0,60],from:['wave_direction','°',0,360],period:['wave_period','s',0,120],
  swell:['swell_wave_height','m',0,60],sst:['sea_surface_temperature','°C',-5,50],
  current:['ocean_current_velocity','km/h',0,100],to:['ocean_current_direction','°',0,360]
}
const members=Array.from({length:31},(_,i)=>i?'_member'+String(i).padStart(2,'0'):'')
const ensemble=Object.fromEntries(members.flatMap((suffix,i)=>[
  ['c'+i,['temperature_2m'+suffix,'°C',-120,80]],['wind'+i,['wind_speed_10m'+suffix,'km/h',0,600]]
]))
export function extraURL(loc,kind){
  check(kind==='marine'||kind==='ensemble')
  point(loc.lat,loc.lon)
  const query=new URLSearchParams({latitude:loc.lat,longitude:loc.lon,forecast_hours:49,timeformat:'unixtime',timezone:'GMT'})
  if(kind==='ensemble'){
    query.set('models','gfs025')
    query.set('hourly','temperature_2m,wind_speed_10m')
    return 'https://ensemble-api.open-meteo.com/v1/ensemble?'+query
  }
  query.set('hourly',columnNames(ocean))
  return 'https://marine-api.open-meteo.com/v1/marine?'+query
}
export function decodeExtra(raw,loc,retrieved,kind){
  validateBlock(raw,loc,retrieved)
  check(raw.utc_offset_seconds===0&&['marine','ensemble'].includes(kind))
  const at={lat:raw.latitude,lon:raw.longitude,elevation:raw.elevation}
  const offset=arc(loc,at)
  check(offset<=40)
  const hours=series(raw,'hourly',kind==='marine'?ocean:ensemble)
  if(kind==='ensemble'){
    check(Object.values(ensemble).every(([field])=>Array.isArray(raw.hourly[field])))
    check(hours.some(h=>members.every((_,i)=>Number.isFinite(h['c'+i]))))
  }else {
    check(hours.some(h=>Number.isFinite(h.wave)||Number.isFinite(h.sst)||Number.isFinite(h.current)),'inland')
    for(const h of hours){
      if(!(h.wave>0)){h.from=null;h.period=null}
      if(!(h.current>0))h.to=null
    }
  }
  return {hours,offset,at,location:loc,retrieved}
}

// Type 7 linear order-statistic quantiles. A missing member makes the band a gap.
export function quantiles(samples){
  const sorted=samples.filter(Number.isFinite).sort((a,b)=>a-b)
  const n=sorted.length
  if(n!==31||samples.length!==31)return {n,low:null,mid:null,high:null}
  return {n,low:sorted[3],mid:sorted[15],high:sorted[27]}
}
const text=(parent,x,y,content,anchor)=>svg(parent,'text',{x,y,'text-anchor':anchor,fill:'var(--sub)'},content)
export function plume(panel,state,ctx,key){
  const {t,times,ar,imperial}=ctx, spec=metric(key,ar,imperial)
  const rows=aligned(state.hours,times)
  const curves=members.map((_,i)=>rows.map(r=>spec.value(r[key+i])))
  const ranges=times.map((_,i)=>quantiles(curves.map(curve=>curve[i])))
  const report=el(panel,'div','lab-percentiles')
  report.dir='ltr'
  const p=plot(panel,'lab-plume',ctx,t('مسارات أعضاء المجموعة','Ensemble member traces'),252,54)
  const ticks=axis(key,curves.flat())
  const y=v=>216-196*(v-ticks[0])/(ticks.at(-1)-ticks[0])
  for(const v of ticks){
    p.annotate(y(v)+4,String(v))
    svg(p.root,'line',{x1:p.left,x2:p.right,y1:y(v),y2:y(v),stroke:'var(--line)'})
  }
  for(const [i,r] of ranges.entries()){
    if(!Number.isFinite(r.mid))continue
    svg(p.root,'line',{x1:p.x(i),x2:p.x(i),y1:y(r.low),y2:y(r.high),stroke:'var(--lab-blue)',
      'stroke-width':Math.min(28,p.spacing*.95),opacity:.18})
  }
  for(const [j,curve] of [...curves,ranges.map(r=>r.mid)].entries()){
    let d=''
    curve.forEach((v,i)=>{
      if(Number.isFinite(v)){
        d+=(Number.isFinite(curve[i-1])?'L':'M')+p.x(i)+' '+y(v)
        if(j===31)svg(p.root,'circle',{cx:p.x(i),cy:y(v),r:2.4,fill:'var(--lab-orange)'})
      }
    })
    svg(p.root,'path',{d,fill:'none',stroke:j===31?'var(--lab-orange)':'var(--lab-blue)',opacity:j===31?1:.32,'stroke-width':j===31?2.7:1})
  }
  text(p.root,p.left,12,spec.unit,'start')
  const cursor=p.cursor()
  el(panel,'p','note',t('الأزرق مسارات الأعضاء ونطاق المئينين 10 و90. البرتقالي الوسيط. تُحجب المئينات الناقصة. هذا توزيع المجموعة قبل المعايرة. شبكة 0.25°، كل 3 ساعات في الأصل، وقد تُستوفى القيم الساعية. وقت الدورة غير متاح.',
    'Blue shows member paths and the P10–P90 band. Orange marks the median. Incomplete samples have no percentiles. Raw ensemble spread is uncalibrated. Native 0.25° and 3-hour steps, possibly interpolated hourly. Run time unavailable.'))
  const details=el(panel,'details')
  el(details,'summary','',t('جدول المئينات','Percentile table')+' · '+spec.unit)
  table(details,['UTC','n','P10','P50','P90'],ranges.map((r,i)=>[new Date(times[i]).toISOString().slice(5,16).replace('T',' '),r.n,...[r.low,r.mid,r.high].map(v=>printed(v,spec.unit))]))
  return i=>{
    const r=ranges[i]
    cursor(i)
    report.textContent='P10  '+printed(r.low)+'     P50  '+printed(r.mid)+'     P90  '+printed(r.high)+' '+spec.unit+'   ·   '+r.n+'/31'
  }
}
export function marine(panel,state,ctx,full){
  const {t,times,imperial,ar}=ctx
  const rows=aligned(state.hours,times)
  const height=n=>Number.isFinite(n)?n*(imperial?3.28084:1):null
  const length=imperial?'ft':'m'
  const c=metric('c',ar,imperial),speed=metric('wind',ar,imperial)
  const items=[
    ['wave',t('ارتفاع الموج الدال','Significant wave height'),length,height],
    ['swell',t('ارتفاع الموج البعيد (Swell)','Swell height'),length,height],
    ['period',t('دورة الموج','Wave period'),'s'],
    ['from',t('الموج من','Waves from'),'°'],
    ['sst',t('حرارة سطح البحر','Sea temperature'),c.unit,c.value],
    ['current',t('سرعة التيار','Current speed'),speed.unit,speed.value],
    ['to',t('التيار نحو','Current towards'),'°']
  ]
  const header=el(panel,'bdi','lab-caption')
  const cards=el(panel,'div','lab-readings')
  const lines=items.map(([k,name,unit,convert=v=>v],j)=>{
    const card=el(cards,'div','lab-s'+j%5)
    el(card,'span','',name)
    const value=el(card,'bdi')
    value.dir='ltr'
    return {name,value,unit,color:j?'var(--lab-orange)':'var(--lab-blue)',values:rows.map(r=>convert(r[k]))}
  })
  if(lines.slice(0,2).some(l=>l.values.some(Number.isFinite))){
    el(panel,'p','note',t('الأزرق لارتفاع الموج الدال والبرتقالي لارتفاع الموج المنتقل من مناطق بعيدة (Swell).','Blue shows significant wave height and orange shows swell height.')+' · '+length)
  }
  const cursor=chart(panel,ctx,[{key:'wave',lines:lines.slice(0,2),unit:length}],true)
  el(panel,'p','note',t('الزمن ضمن منطقة المدينة المختارة. تتفاوت تغطية البحر والسواحل بين المتغيرات. الشرطة لغياب البيانات. وقت الدورة غير متاح. للاطلاع فقط، ولا تعتمد عليه للملاحة.',
    'Times use the selected city zone. Coverage at sea and near shore varies by field. Missing data is shown by a dash. Run time unavailable. Unsuitable for navigation.'))
  el(panel,'small','note','Open-Meteo Marine · best_match · NOAA NCEP / DWD / ECMWF / Météo-France · Generated using E.U. Copernicus Marine Service Information · 10.48670/moi-00017 · 10.48670/moi-00016 · CC BY 4.0')
  return i=>{
    header.textContent=full(times[i])
    cursor(i)
    lines.forEach(l=>l.value.textContent=printed(l.values[i],l.unit)+' '+l.unit)
  }
}

export function differences(lines,mode){
  check(['spread','difference','change'].includes(mode))
  return lines[0].values.map((_,i)=>{
    const values=lines.map(l=>l.values[i])
    if(values.length<2||!values.every(Number.isFinite))return null
    return mode==='spread'?Math.max(...values)-Math.min(...values):values[0]-values[1]
  })
}

// Only machine-generated headers, timestamps and finite numbers enter CSV.
export function modelCSV(times,lines,unit,field,retrieved){
  const safe=s=>{check(typeof s==='string'&&/^[A-Za-z°%][a-zA-Z0-9°% ._/-]*$/.test(s));return s}
  const date=t=>new Date(t).toISOString()
  const header=['valid_utc','retrieved_utc','source',...lines.map(l=>safe(l.name)+'_'+safe(field)+'_'+safe(unit))]
  return [header.join(','),...times.map((t,i)=>[date(t),date(retrieved),'Open-Meteo_CC-BY-4.0',
    ...lines.map(l=>Number.isFinite(l.values[i])?+l.values[i].toFixed(5):'')].join(','))].join('\r\n')
}
export function csvControl(panel,ctx,lines,unit,field,retrieved){
  const {t,times}=ctx
  const details=el(panel,'details','lab-csv')
  el(details,'summary','',t('تصدير نص CSV للمنتجات الظاهرة','Export visible products as CSV text'))
  el(details,'p','note',t('انسخ النص واحفظه بترميز UTF-8. الحقل الفارغ لقيمة غائبة. التحويلات حسب وحدات العرض.','Copy and save as UTF-8. Empty cells are missing. Values use display units.'))
  const output=el(details,'textarea')
  output.dir='ltr'
  output.readOnly=true
  output.rows=5
  output.setAttribute('aria-label','CSV')
  output.value=modelCSV(times,lines,unit,field,retrieved)
  const select=el(details,'button','',t('تحديد الكل','Select all'))
  select.onclick=()=>{output.focus();output.select()}
}
