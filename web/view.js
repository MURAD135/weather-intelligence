import {fogConflict,condition,direction,windReading,temperature,readingText,amountText} from './domain.js'
import {baghdad} from './application.js'
import {icon} from './art.js'
export const $=id=>document.getElementById(id)
export function el(parent,tag,cls='',text=null) {
  const e=document.createElement(tag)
  if(cls)e.className=cls
  if(text!=null)e.textContent=text
  parent.append(e)
  return e
}
const paths={
  lab:'M8 3h8m-6 0v6L4 18q-2 3 2 3h12q4 0 2-3l-6-9V3M7 14h10',
  home:'M3 10l9-8 9 8v10h-6v-7H9v7H3Z',
  charts:'M3 3v18h18M6 15l5-6 4 3 6-8',
  air:'M3 8h9a3 3 0 1 0-3-3M3 12h16a3 3 0 1 0-3-3M5 16h8a3 3 0 1 1-3 3',
  astro:'M19 14A9 9 0 0 1 10 3a9.5 9.5 0 1 0 11 11ZM17 3v6m-3-3h6',
  cities:'M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13Zm3-13a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
  map:'M2 6l6-3 8 3 6-3v15l-6 3-8-3-6 3ZM8 3v15m8-12v15',
  settings:'M3 6h10m4 0h4M3 12h3m4 0h11M3 18h10m4 0h4M17 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  refresh:'M20 10a8 8 0 1 0-1 7m1-13v6h-6',
  star:'m12 2 3 6.5 7 1-5 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5-5 7-1Z',
  summary:'M11 3q1 9 9 10-8 1-9 9-1-8-9-9 8-1 9-10ZM19 2v5m-2.5-2.5h5',
  heat:'M9 14V5a3 3 0 1 1 6 0v9a5 5 0 1 1-6 0M12 17V9M18 5h3m-3 4h2',
  humidity:'M12 2Q4 12 5 15a7 7 0 0 0 14 0Q20 12 12 2M9 15q0 3 3 3',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M19 19l-1.5-1.5M5 19l1.5-1.5M19 5l-1.5 1.5',
  cloud:'M6 19a5 5 0 0 1-1-10 7 7 0 0 1 13 1 4.5 4.5 0 1 1 0 9Z',
  bearing:'M21 3 14 21l-3-8-8-3Z',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  eye:'M2 12q10-16 20 0-10 16-20 0Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  gauge:'M4 18a9 9 0 1 1 16 0ZM12 14l5-6',
  days:'M3 5h18v16H3ZM7 3v4m10-4v4M3 10h18M7 14h3m4 0h3M7 17h3',
  more:'M4 6h16M4 12h16M4 18h16',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7'
}
export function glyph(k) {
  return '<svg class="lineicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+(paths[k]||paths.gauge)+'"/></svg>'
}
export function button(root,name,fn,cls='',key=null) {
  const e=el(root,'button',cls)
  e.type='button'
  if(key)e.innerHTML=glyph(key)
  if(name)el(e,'span','',name)
  e.onclick=fn
  return e
}
export function label(e,name) {e.title=name;e.setAttribute('aria-label',name);return e}
export function options(root,values,value,change,title) {
  const picker=label(el(root,'div','choice'),title)
  picker.setAttribute('role','group')
  for(const [k,v] of values) {
    const b=button(picker,v,()=>change(k))
    b.dataset.value=k
    b.setAttribute('aria-pressed',String(k===value))
  }
  return picker
}
export const names={
  c:['الحرارة','Temperature'],
  lab:['مختبر الطقس','Weather lab'],
  days:['عدد الأيام','Days'],
  home:['الرئيسية','Overview'],charts:['الرسوم البيانية','Charts'],air:['جودة الهواء','Air quality'],astro:['الشمس والقمر','Sun & moon'],
  cities:['المدن والمقارنة','Locations'],map:['الخريطة','Map'],settings:['الإعدادات','Settings'],
  summary:['ملخص اليوم','Daily insights'],chart:['منحنى التوقعات','Forecast chart'],hours:['توقعات الساعات','Hourly forecast'],conditions:['تفاصيل الطقس','Conditions'],sun:['ضوء النهار','Daylight'],
  feels:['المحسوسة','Feels like'],humidity:['الرطوبة','Humidity'],wind:['الرياح','Wind'],gust:['الهبات','Gusts'],
  bearing:['اتجاه الرياح','Wind from'],dew:['نقطة الندى','Dew point'],surface:['الضغط السطحي','Surface pressure'],
  msl:['ضغط مستوى البحر','Sea-level pressure'],visibility:['الرؤية','Visibility'],cloud:['الغيوم','Cloud cover'],
  rate:['معدل الهطول','Precip. rate'],precip:['الهطول الكلي','Precipitation'],rain:['المطر دون الزخات','Rain excl. showers'],
  snow:['تساقط الثلج','Snowfall'],uv:['الأشعة فوق البنفسجية','UV index'],elevation:['الارتفاع','Elevation'],
  pop:['احتمال الهطول','Precip. chance'],dust:['الغبار','Dust'],pm25:['جسيمات PM2.5','PM2.5'],pm10:['جسيمات PM10','PM10'],
  co:['أول أكسيد الكربون','Carbon monoxide'],no2:['ثاني أكسيد النيتروجين','Nitrogen dioxide'],so2:['ثاني أكسيد الكبريت','Sulfur dioxide'],o3:['الأوزون','Ozone'],
  clear:['صحو','Clear'],fair:['صحو غالبًا','Mainly clear'],partly:['غائم جزئيًا','Partly cloudy'],cloudSky:['غائم كليًا','Overcast'],
  rainSky:['مطر أو زخات','Rain or showers'],snowSky:['ثلج','Snow'],ice:['هطول متجمّد','Freezing precipitation'],storm:['عاصفة رعدية','Thunderstorm'],drizzle:['رذاذ','Drizzle'],fog:['ضباب','Fog'],unknown:['الحالة غير متاحة','Unavailable'],
  query:['أدخل اسم مدينة من حرفين على الأقل','Enter a city name of at least two letters'],
  coords:['أدخل خط العرض ثم الطول، مثل 33.3, 44.4','Enter latitude, longitude e.g. 33.3, 44.4'],
  noLock:['يتوفر المحتوى المحفوظ فقط. تعذّر تأمين حفظ الإعدادات في هذا المتصفح. جرّب إعادة الفتح أو تحديث مكوّن العرض.','Saved content only. This browser could not coordinate settings. Try reopening the app or updating WebView.'],
  reader:['هذه نافذة إضافية للمحتوى المحفوظ. استخدم النافذة الأولى للتحديث والبحث.','Saved content only in this window. Use the first window to refresh or search.'],
  paused:['طلبات بيانات الطقس متوقفة. يمكنك استئنافها من الإعدادات.','Weather requests are paused. Resume them in Settings.'],
  network:['تعذر الاتصال. تحقق من الشبكة ثم أعد المحاولة.','Connection failed. Check your network and retry.'],
  timeout:['انتهت مهلة الاتصال. أعد المحاولة.','Request timed out. Try again.'],service:['الخدمة غير متاحة مؤقتًا.','Service temporarily unavailable.'],
  limited:['بلغت حد الطلبات. انتظر دقيقة على الأقل.','Rate limited. Wait at least one minute.'],
  invalid:['تعذر التحقق من البيانات المستلمة.','Could not validate the response.'],
  loading:['جارٍ جلب البيانات…','Loading weather…'],empty:['لا نتائج. جرّب تهجئة أخرى.','No results. Try a different spelling.'],
  expired:['انتهت الصلاحية. اضغط تحديث.','Snapshot expired. Select Refresh.'],
  stale:['بيانات قديمة. حدّثها قبل الاعتماد عليها.','Stale snapshot. Refresh before use.'],
  local:['نسخة محلية محفوظة','Saved snapshot'],save:['تعذر الحفظ محليًا.','Could not save locally.'],
  partial:['بيانات جزئية. الشرطة تعني أن القيمة غير متاحة.','Partial data. A dash means unavailable.']
}
export function format(s) {
  const t=(a,b)=>s.ar?a:b
  const word=k=>{
    if(s.networkPaused&&k==='expired')return t('انتهت صلاحية اللقطة.','Snapshot expired.')
    if(s.networkPaused&&k==='stale')return t('لقطة متقادمة.','Stale snapshot.')
    return (names[k]||names.invalid)[s.ar?0:1]
  }
  const conditionName=code=>word(['cloud','rain','snow'].includes(condition(code))?condition(code)+'Sky':condition(code))
  const unit=()=>s.imperial?'°F':'°C'
  const temp=(v,full=false)=>v==null?'—':Math.round(temperature(v,s.imperial))+(full?unit():'°')
  const formats=new Map()
  const stamp=(ms,opts,loc=s.city)=>{
    if(ms==null)return '—'
    const key=JSON.stringify([loc.zone,opts])
    if(!formats.has(key)){
      if(formats.size>=32)formats.delete(formats.keys().next().value)
      formats.set(key,new Intl.DateTimeFormat(t('ar-IQ-u-nu-latn','en-GB'),{timeZone:loc.zone,...opts,...(s.hour12&&opts.hour?{hourCycle:'h12'}:{})}))
    }
    return formats.get(key).format(ms)
  }
  const time=(ms,loc=s.city)=>stamp(ms,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'},loc)
  const when=(ms,loc=s.city)=>stamp(ms,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'},loc)
  const city=loc=>loc.lat===baghdad.lat&&loc.lon===baghdad.lon?t('بغداد','Baghdad'):/^[+\-\d.]+, [+-]?[\d.]+$/.test(loc.name)?'⁦'+loc.name+'⁩':loc.name
  const country=loc=>loc.zone==='Asia/Baghdad'?t('العراق','Iraq'):loc.country
  const rowName=row=>fogConflict(row)?t('تعارض · رمز ضباب','Conflict · fog code'):conditionName(row.code)
  function symbol(root,row) {
    const span=label(el(root,'span','symbol'),rowName(row))
    span.setAttribute('role','img')
    span.innerHTML=icon(fogConflict(row)?'unknown':condition(row.code),row.daylight)
  }
  function value(k,r) {
    const v=r[k], us=s.imperial
    if(k==='bearing' && r.wind===0)return t('ساكنة','Calm')
    if(k==='bearing'&&!(Number.isFinite(r.wind)&&r.wind>0))return '—'
    if(v==null||!Number.isFinite(v))return '—'
    if(['feels','c','dew','high','low'].includes(k))return temp(v,true)
    if(['humidity','cloud','pop'].includes(k))return v+'%'
    if(['wind','gust'].includes(k)){
      const wind=windReading(v,us,s.cityWind)
      return readingText(wind.value,true)+' '+(s.ar?{'m/s':'م/ث','km/h':'كم/س',mph:'ميل/س',kt:'عقدة'}[wind.unit]:wind.unit)
    }
    if(k==='bearing')return t(['شمالية','شمالية شرقية','شرقية','جنوبية شرقية','جنوبية','جنوبية غربية','غربية','شمالية غربية'],['North','Northeast','East','Southeast','South','Southwest','West','Northwest'])[direction(v)]+' · '+Math.round(v)+'°'
    if(k==='visibility')return readingText(v/(us?1609.344:1000))+(us?t(' ميل',' mi'):t(' كم',' km'))
    if(k==='elevation')return Math.round(v*(us?3.28084:1))+(us?t(' قدم',' ft'):t(' م',' m'))
    if(['surface','msl'].includes(k))return us?(v/33.86389).toFixed(2)+' inHg':v.toFixed(1)+' hPa'
    if(['rain','precip','rate','snow'].includes(k)){
      const snow=k==='snow'
      const n=us?v/(snow?2.54:25.4):v
      return amountText(n)+' '+(us?t('بوصة','in'):snow?t('سم','cm'):t('مم','mm'))+(k==='rate'?t('/س','/h'):'')
    }
    return String(v)
  }
  return {t,word,unit,temp,stamp,time,when,city,country,symbol,value,conditionName,rowName}
}

// Only trusted, direct changes of discrete controls can ask Android for a tick.
// No coordinates, weather values or preference data cross this boundary.
export function installWeatherTicks(doc,channel,enabled,now=()=>performance.now()){
  if(typeof channel?.postMessage!=='function')return false
  let active=null,last=-Infinity
  const reset=()=>{active=null}
  const passive={capture:true,passive:true}
  doc.addEventListener('pointerdown',e=>{
    reset()
    if(!e.isTrusted||!e.isPrimary||!['touch','pen'].includes(e.pointerType)||doc.hidden||!enabled())return
    const node=e.target
    if(node?.type!=='range'||node.disabled||!node.isConnected)return
    const time=node.matches('.wx-step,.wx-map-time,.lab-time,.ex-time,.hour-slider')
    if(!time&&!node.matches('.ex-density,.ex-trail'))return
    active={node,id:e.pointerId,value:node.valueAsNumber,kind:time?'time':'wind'}
  },passive)
  doc.addEventListener('input',e=>{
    if(!active||!e.isTrusted||active.node!==e.target)return
    const {node,kind}=active,v=node.valueAsNumber
    if(doc.hidden||!enabled()||node.disabled||!node.isConnected){reset();return}
    if(!Number.isInteger(v)||v===active.value||v<Number(node.min)||v>Number(node.max))return
    active.value=v
    const t=now()
    if(t-last<80)return
    last=t
    try{channel.postMessage(kind)}catch{reset()}
  },passive)
  const release=e=>{if(e.pointerId===active?.id)reset()}
  for(const event of ['pointerup','pointercancel','lostpointercapture'])doc.addEventListener(event,release,passive)
  doc.addEventListener('visibilitychange',reset)
  doc.defaultView.addEventListener('blur',reset)
  return true
}

export async function localNotices(){
  if(location.origin!=='https://appassets.androidplatform.net')throw Error('local')
  const response=await fetch('./wi_notices.txt',{credentials:'omit',redirect:'error',mode:'same-origin'})
  if(!response.ok||!response.headers.get('content-type')?.startsWith('text/plain'))throw Error('unavailable')
  return response.text()
}

export function installSearchEscape(doc,query,results,dismiss){
  // A Back gesture dispatches a non-cancelable key event on document.
  // Consume it once, before listeners belonging to the screen underneath.
  doc.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||results.hidden||doc.querySelector('dialog[open]'))return
    event.stopImmediatePropagation()
    if(event.isComposing||event.keyCode===229)return
    event.preventDefault()
    query.focus({preventScroll:true})
    dismiss()
  },true)
}
