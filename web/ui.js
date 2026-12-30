import {hourlyRevision,airWindow,windowStats,revision,watchForecast,updateRules,ruleOK,criteria} from './guide.js'
import {mark,logSource,clearHistory} from './provenance.js'
import {quality} from './quality.js'
import {fogConflict,condition,freshness,outlook,dayKey,amountConflict,amountNotice,unknownAmountPeriod} from './domain.js'
import {latest,weather} from './application.js'
import {workspace,preferences,hourFields,fields,nickname,savedNames,localTerm,parseCoords,localPlaces,move,due,identity} from './workspace.js'
import {openMeteo} from './open-meteo.js'
import {airProvider,airLevel} from './air.js'
import {insights} from './insights.js'
import {astronomy} from './astronomy.js'
import {range} from './art.js'
import {renderChart,printed,comparisonAir} from './charts.js'
import {renderMap} from './map.js'
import {landscape} from './sky.js'
import {$,el,button,label,options,glyph,format,installWeatherTicks,installSearchEscape,localNotices} from './view.js'
import {transport} from './network.js'

const send=transport((...args)=>{requests++;return fetch(...args)})
const get=(url,...args)=>{
  if(s.networkPaused||cache.reader||cache.retired||!cache.permitsRequests())return Promise.reject(Error('paused'))
  if(String(url).startsWith('https://geocoding-api.open-meteo.com/')){
    const name=new URL(url).searchParams.get('name')
    if(s.localNamesOnly||!cache.permitsNameSearch()||localTerm(s,name)||cache.protectsName(name))return Promise.reject(Error('query'))
  }
  return send(url,...args)
}
const forecast=openMeteo(get),atmosphere=airProvider(get)
const system=matchMedia('(prefers-color-scheme:dark)')
const search=latest()
let stopPage=()=>{}, pointMode=false,atlasMode=false
let cache, s, page='home', current={}, pollution={}, comparison=[], chartMode='weather', astroDay=0
let compareMode='compare'
let ticksAvailable=false
let clearing=false,locked=false, failed=false, attempted=0, requests=0, comparing=false, serial=0, comparisonAbort
let detailDay='', lastMinute=0, lastAge='', popup='', lastCompare=''
let t,word,unit,temp,stamp,time,when,city,country,symbol,value,conditionName,rowName
const valid=x=>x?.data && freshness(x.data,Date.now())!=='expired'?x.data:null
const text=(key,val)=>{$(key).textContent=val}
const same=(a,b)=>identity(a)===identity(b)
const saved=()=>s.favorites.some(p=>same(p,s.city))
const today=()=>dayKey(Date.now(),s.city.zone)
function persist(){
  const updated=savedNames(s.favorites,s.nicknames)
  if(Object.keys(s.nicknames).some(k=>!Object.hasOwn(updated,k))&&localTerm(s,$('query').value)){
    $('query').value=''
    dismiss()
  }
  s.nicknames=updated
  failed=!cache.write('settings',s)
}
const localName=loc=>s.nicknames[identity(loc)]
function colors(){
  document.documentElement.dataset.theme=s.theme==='system'?(system.matches?'dark':'light'):s.theme
  try {globalThis.WeatherAppearance?.postMessage(document.documentElement.dataset.theme)} catch {}
  document.body.classList.toggle('quiet',s.reduced)
  document.body.classList.toggle('compact',s.compact)
}
function heading(root,title,ic) {
  const h=el(root,'h2','heading')
  if(ic)h.innerHTML=glyph(ic)
  el(h,'span','',title)
  return h
}
function note(root,message) {return el(root,'p','note',message)}
function origin(node,report,kind,...flags){
  const stale=report&&freshness(report,Date.now())!=='recent'
  return mark(node,s.ar,kind,...flags,stale&&'Stale')
}
function isolateBearing(node,text){
  // Keep the spoken compass name in the reader's language while the
  // number and trailing degree sign form one left-to-right run.
  const suffix=typeof text==='string'&&text.match(/\d{1,3}°$/)
  if(!suffix)return
  node.textContent=text.slice(0,suffix.index)
  el(node,'bdi','wi-angle',suffix[0]).dir='ltr'
}
function metric(root,title,number,ic,key) {
  const row=el(root,'div','metric')
  const k=el(row,'div','key')
  if(ic)k.innerHTML=glyph(ic)
  el(k,'span','',title)
  const fig=el(row,'bdi','figure',number)
  fig.dir='auto'
  if(key==='bearing')isolateBearing(fig,number)
  const solar=root.closest('#sun')||key==='daylightSeconds'||key==='sunshineSeconds'
  const report=page==='air'?valid(pollution):page==='astro'&&!solar?null:valid(current)
  origin(fig,report,solar?'Forecast':page==='astro'?'Derived':'Estimated',
    number==='—'&&'Unavailable',key==='rate'&&'Derived',
    (key==='visibility'&&fogConflict(current.data?.current)||amountConflict(current.data?.current,key))&&'Conflicting')
  if(key)fig.dataset.field=key
  return row
}
function link(root,name,url) {
  const a=el(root,'a','',name)
  a.href=url
}
function credit(root) {
  const p=note(root,t('نموذج جودة الهواء ','Air quality model '))
  const credits=el(p,'bdi','origin-pair')
  credits.dir='ltr'
  link(credits,'CAMS Global','https://atmosphere.copernicus.eu/')
  el(credits,'span','',' · ')
  link(credits,'Open-Meteo','https://open-meteo.com/en/docs/air-quality-api')
  el(p,'span','',t(' · إسناد إضافي إلى CAMS ENSEMBLE',' · Additional credit CAMS ENSEMBLE'))
}
function badge(root,message) {return el(root,'div','notice',message)}
function pageTitle(root,name){
  const title=el(root,'div','bar subhead')
  el(title,'h1','',name)
  button(title,city(s.city)+' · '+s.city.zone,()=>go('home'),'soft','cities')
}
function chooseOption(root,values,val,fn,title){
  const selector=label(el(root,'select'),title)
  for(const [k,v] of values)selector.add(new Option(v,k))
  selector.value=val
  selector.onchange=()=>fn(selector.value)
  return selector
}
function navigate(){
  $('menu').replaceChildren()
  for(const k of ['home','map','lab','charts','air','astro','cities','settings']){
    const brief={home:t('اليوم','Today'),lab:t('المختبر','Lab'),cities:t('المدن','Cities'),astro:t('الفلك','Sky'),air:t('الهواء','Air'),charts:t('الرسوم','Plots'),settings:t('الضبط','Prefs')}
    const b=button($('menu'),matchMedia('(max-width:540px)').matches?(brief[k]||word(k)):word(k),()=>go(k),'nav-item',k)
    label(b,word(k))
    b.dataset.page=k
    b.setAttribute('aria-current',page===k?'page':'false')
  }
  const pins=$('pins')
  pins.replaceChildren()
  if (s.favorites.length) {
    el(pins,'small','',t('المفضلة','Favorites'))
    for(const loc of s.favorites) {
      const b=button(pins,localName(loc)||city(loc),()=>choose(loc),'pin')
      if(localName(loc))el(b.firstChild,'small','pin-city',city(loc))
      const d=same(loc,s.city)?valid(current):cache.snapshot(forecast,loc)
      el(b,'bdi','',d?(freshness(d,Date.now())==='recent'?temp(d.current.c):word('local')):'—')
      b.title=[city(loc),loc.country,loc.region,d?when(d.current.time,loc):loc.zone].join(' · ')
    }
  }
}
function controls(){
  ;({t,word,unit,temp,stamp,time,when,city,country,symbol,value,conditionName,rowName}=format(s))
  document.documentElement.dir=t('rtl','ltr')
  document.documentElement.lang=t('ar','en')
  colors()
  aboutLinks()
  $('theme').replaceChildren(...['system','light','dark'].map((v,i)=>new Option(t(['النظام','فاتح','داكن'][i],['System','Light','Dark'][i]),v)))
  $('theme').value=s.theme
  label($('theme'),t('المظهر','Theme'))
  const namesOff=s.localNamesOnly||cache.settingsBlocked
  $('query').placeholder=s.networkPaused?t('المواقع المحفوظة…','Saved places…'):namesOff?
    t('محلي أو إحداثيات…','Saved or coordinates…'):t('مدينة أو إحداثيات…','City or coordinates…')
  label($('query'),s.networkPaused?t('البحث في المواقع المحفوظة','Search saved places'):namesOff?
    t('اسم محفوظ أو إحداثيات تُرسل للمزوّد','Saved name or coordinates sent to the provider'):
    t('ابحث عن مدينة أو خط العرض، خط الطول','Search a city or latitude, longitude'))
  $('glass').innerHTML=glyph('search')
  $('query').setAttribute('aria-keyshortcuts','Control+K')
  text('go',t('بحث','Search'))
  text('units',unit())
  label($('units'),t('تغيير الوحدات','Change units'))
  text('lang',t('English','العربية'))
  label($('refresh'),t('تحديث','Refresh')).innerHTML=glyph('refresh')
  text('hourTitle',word('hours'))
  text('dayTitle',t('الأيام القادمة','Daily forecast'))
  text('prev',t('→','←')); text('next',t('←','→'))
  label($('prev'),t('ساعات سابقة','Earlier hours'));label($('next'),t('ساعات لاحقة','Later hours'))
  text('interval',t('اختر ساعة للتفاصيل، ثم حرّك المؤشر لتغيير الوقت.','Select an hour for details, then drag the slider to change the time.'))
  text('uncertain',t('الصغرى ثم العظمى. اختر يومًا للتفاصيل. يزداد عدم اليقين مع بُعد الموعد.','Low then high. Select a day for details. Later forecasts are less certain.'))
  text('about',t('المصادر وطبيعة البيانات','Sources & data quality'))
  text('privacy',cache.reader?word(cache.viewNotice):!s.connectionChosen?t('الطقس والبحث عبر الإنترنت اختياريان.','Online weather and search are optional.'):s.networkPaused?word('paused'):namesOff?
    t('بحث الأسماء محلي. تُرسل الإحداثيات إلى Open-Meteo للتجربة الشخصية.','Name search stays local. Open-Meteo receives coordinates for personal evaluation.'):
    t('تجربة شخصية غير تجارية. تُرسل عبارة البحث وإحداثيات المكان إلى Open-Meteo.','Private non-commercial use. Searches and coordinates go to Open-Meteo.'))
  text('cancel',t('إلغاء','Cancel'))
}
function go(next,point=null){
  if(clearing)return
  if(next==='home'&&page==='home'&&valid(current)&&ageKey(Date.now())===lastAge){
    popup='';dismiss();status();window.scrollTo(0,0)
    return
  }
  if(next==='map'){
    atlasMode=!!point?.atlas
    pointMode=!!point&&!atlasMode
    selected.atlasProfile=point?.atlas==='R'?'R':'W'
    selected.pointTime=point?.time??null
    if(point)selected.layer=point.layer
  }
  page=next; popup='';dismiss();render()
  window.scrollTo(0,0)
  const active=$('menu').querySelector('[aria-current=page]')
  if(active && innerWidth<=900)active.scrollIntoView({block:'nearest',inline:'nearest'})
}
// A one-render handoff only. Never persist pins or chart timestamps.
function change(k,v){
  // Transient notices are localized when created. Persistent warnings are rendered anew.
  if(k==='ar'&&s.ar!==v)popup=''
  s[k]=v;persist();controls()
  if(!['imperial','ar','theme','hours','days'].includes(k)){render();return}
  redrawReading(true)
}
// A clock tick only refreshes age labels and time windows on the same
// response. Never invoke this helper to replace a city or forecast payload.
function redrawReading(allowMap=false){
  const active=document.activeElement
  const focusSelector=active?.matches?.('.wx-step,.wx-field,.wx-zoom,.hour-slider')?'.'+active.classList[0]:
    active?.matches?.('.wx-row-choice input')?'.wx-row-choice input:checked':
    active?.matches?.('.cell[aria-expanded=true]')?'.cell[aria-expanded=true]':null
  const charts=[...document.querySelectorAll('.plot-holder')].map(root=>root._reading?.()).filter(Boolean)
  const map=allowMap&&page==='map'&&!pointMode?stopPage.take?.():null
  const panel=$('hour-panel')
  const hour=page==='home'&&!panel.hidden?Number(panel.dataset.at):null
  selected.presentation={map,charts,hour}
  try{render()}finally{
    delete selected.presentation
    // Fail closed on an interrupted render rather than orphaning a request.
    map?.carry?.worker?.terminate()
  }
  if(focusSelector&&!active.isConnected&&document.activeElement===document.body){
    const next=document.querySelector(focusSelector)
    if(next&&!next.disabled&&next.getClientRects().length){
      next.focus({preventScroll:true})
      const box=next.getBoundingClientRect()
      const edge=innerWidth<=900?document.querySelector('aside').getBoundingClientRect().top:innerHeight
      if(box.top<4||box.bottom>edge-4)next.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
    }
  }
}
function saveHere(){
  if(cache.reader)return
  if(saved()) s.favorites=s.favorites.filter(p=>!same(p,s.city))
  else if(s.favorites.length<6)s.favorites.push(s.city)
  else {popup=t('الحد ست مدن. أزل مدينة من قسم المدن لإضافة أخرى.','Six favorites maximum. Remove a city to add another.');status();return}
  popup='';persist();resetComparison();render()
}
function star(){
  const b=label($('star'),saved()?t('إزالة من المفضلة','Remove favorite'):t('حفظ المدينة','Save city'))
  b.innerHTML=glyph('star')
  b.disabled=cache.reader
  b.setAttribute('aria-pressed',String(saved()))
}
function status(){
  const data=valid(current), age=current.data && freshness(current.data,Date.now())
  const flags=[s.networkPaused&&!cache.reader&&(s.connectionChosen||!['home','settings'].includes(page))&&'paused',current.busy&&'loading',current.error,age==='expired'?'expired':age==='stale'?'stale':current.local&&'local',
    !locked&&(failed||current.saveFailed||pollution.saveFailed)&&'save'].filter(Boolean)
  if(data) {
    const {hours,days}=outlook(data,Date.now(),s.hours,s.days)
    if(hours.length<s.hours || days.length<s.days || [...hours,data.current].some(h=>h.c==null||condition(h.code)==='unknown') ||
      days.some(d=>d.high==null||d.low==null))flags.push('partial')
  }
  const storageNotice=cache.settingsBlocked?t('تعذّر استرجاع الإعدادات. التغييرات لهذه الجلسة فقط وبحث الأسماء متوقف.','Settings unavailable. Changes are temporary and name search is off.'):''
  const warning=cache.reader?word(cache.viewNotice):''
  text('status',[...new Set([...flags.map(word),storageNotice,warning,popup].filter(Boolean))].join(' · '))
  $('refresh').disabled=!!current.busy||s.networkPaused
  $('refresh').classList.toggle('busy',!!current.busy)
}
function daily(data,days){
  const dp=$('dayPick')
  dp.replaceChildren()
  options(dp,[7,10,14].map(n=>[n,n]),s.days,n=>change('days',n),word('days'))
  const ticks=days.flatMap(d=>[d.high,d.low]).filter(Number.isFinite)
  $('days').replaceChildren()
  for(const d of days) {
    const title=d.date===today()?t('اليوم','Today'):stamp(d.time+43200000,{weekday:'long'})
    const row=el($('days'),'button','day')
    origin(row,data,'Forecast')
    const left=el(row,'span','dayname',title)
    if(s.days>7)el(left,'small','',stamp(d.time+43200000,{day:'numeric',month:'short'}))
    symbol(row,d)
    el(row,'bdi','lo',temp(d.low)).dir='ltr'
    row.insertAdjacentHTML('beforeend',range(d.low,d.high,Math.min(...ticks),Math.max(...ticks)))
    el(row,'bdi','hi',temp(d.high)).dir='ltr'
    row.title=d.date+' · '+conditionName(d.code)
    row.setAttribute('aria-expanded',String(detailDay===d.date))
    row.onclick=()=>{detailDay=detailDay===d.date?'':d.date;daily(data,days);$('days').querySelectorAll('.day')[days.indexOf(d)].focus({preventScroll:true})}
    if(detailDay===d.date) {
      const box=el($('days'),'div','dailyInfo')
      el(box,'b','',d.date+' · '+conditionName(d.code))
      for(const k of ['pop','precip','rain','snow','gust','uv']){
        const text=value(k,d)
        const line=el(box,'div','',(k==='pop'?t('أعلى احتمال ساعي','Peak hourly chance'):word(k))+' · ⁦'+text+'⁩')
        line.dataset.dayField=k
        origin(line,data,'Forecast',amountConflict(d,k)&&'Conflicting',text==='—'&&'Unavailable')
      }
      if(d.amountConflict)note(box,amountNotice(s.ar))
      el(box,'div','',t('الشروق والغروب','Sunrise & sunset')+' · ⁦'+time(d.sunrise)+' – '+time(d.sunset)+'⁩')
    }
  }
}
function hero(data){
  const r=data.current
  text('city',city(s.city))
  el($('city'),'small','',[country(s.city),localName(s.city)].filter(Boolean).join(' · '))
  text('zone',stamp(Date.now(),{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+'  ·  '+s.city.zone)
  const sky=$('sky'),kind=fogConflict(r)?'unknown':condition(r.code)
  const key=kind+'/'+r.daylight
  if(!sky.firstChild||sky.dataset.scene!==key){
    sky.dataset.scene=key
    $('sky').innerHTML=landscape(kind,r.daylight)
  }
  text('degree',r.c==null?'—':temp(r.c).slice(0,-1))
  if(r.c!=null)el($('degree'),'small','',unit())
  text('condition',rowName(r))
  text('feels',s.hide.includes('feels')?'':word('feels')+' ⁦'+temp(r.feels,true)+'⁩')
  const day=data.days.find(d=>d.date===today())
  const range=$('hero-range')
  range.replaceChildren()
  if(day)for(const key of ['high','low']){
    const part=el(range,'span')
    el(part,'span','',key==='high'?t('العظمى','High'):t('الصغرى','Low'))
    el(part,'bdi','',temp(day[key],true)).dir='ltr'
    origin(part,data,'Forecast',!Number.isFinite(day[key])&&'Unavailable')
  }
  const q=$('quick')
  q.replaceChildren()
  for(const [k,ic] of [['humidity','humidity'],['wind','air'],['cloud','cloud'],['visibility','eye']])
    if(!s.hide.includes(k))metric(q,word(k),value(k,r),ic,k)
  const warning=$('consistency')
  const notices=[fogConflict(r)&&fogMessage(r),r.amountConflict&&amountNotice(s.ar),
    r.amountPeriodUnknown&&unknownAmountPeriod(s.ar)].filter(Boolean)
  warning.hidden=!notices.length
  warning.textContent=notices.join(' · ')
  text('times',t('تقدير النموذج ','Model estimate ')+when(r.time)+t('   ·   آخر جلب ','   ·   Retrieved ')+when(data.retrieved))
  for(const id of ['degree','feels','condition'])origin($(id),data,'Estimated',id==='condition'&&fogConflict(r)&&'Conflicting',$(id).textContent.includes('—')&&'Unavailable')
  star()
}
function fogMessage(r){
  return t('تعارض محتمل · رمز الضباب ','Possible conflict · fog code ')+r.code+
    t(' مع رؤية مقدّرة تبلغ ',' with estimated visibility of ')+r.visibility+
    t(' م في الوقت نفسه. لا يمكن تأكيد الضباب.',' m at the same time. Fog is uncertain.')
}
function instant(ms){
  return stamp(ms,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset'})
}
function watchRows(data,air,now){
  // A saved threshold neither changes another rule nor borrows a different site's series.
  const site=identity(s.city),rows=[]
  for(const rule of s.rules){
    if(rule.site!==site)continue
    const isAir=['dust','pm25','aqi'].includes(rule.field)
    const report=isAir?air:data
    const validSource=report?.provider==='Open-Meteo'&&Array.isArray(report.hours)&&
      (isAir?report.model==='CAMS Global'&&report.standard==='US AQI':report.model==='best_match')
    const result=validSource?watchForecast(data,air,s.city,rule,now):{state:'unavailable'}
    if(!result)continue
    const [ar,en,u]=criteria[rule.field]
    const title=t(ar,en)+' ⁦'+(rule.field==='visibility'?'≤':'≥')+' '+rule.limit+' '+u+'⁩ · '+rule.period+t(' س',' h')
    const source=isAir?'CAMS Global':'Open-Meteo'
    let message
    if(result.state==='unavailable')message=t('بيانات غير كافية','Not enough data')
    else if(result.state==='clear')message=t('لا تطابق في الساعات المتوقعة','No matching forecast hours')
    else {
      const first=result.partial?t('أول تطابق متاح','First available match'):t('أول تطابق متوقع','First forecast match')
      message=first+' '+instant(result.first.time)+' · ⁦'+result.first[rule.field]+' '+u+'⁩'+
        (result.partial?t(' · تغطية جزئية',' · Partial coverage'):'')
    }
    rows.push({rule,result,title,message:source+' · '+message,isAir})
  }
  const rank={hit:0,unavailable:1,clear:2}
  return rows.sort((a,b)=>rank[a.result.state]-rank[b.result.state]||
    (a.result.first?.time??0)-(b.result.first?.time??0))
}
function watchLine(data,air,now){
  return watchRows(data,air,now).map(r=>r.title+' · '+r.message).join('\n')
}
function watchBanner(root,data,air,now){
  const rows=watchRows(data,air,now)
  if(!rows.length)return
  const box=el(root,'div','watch-banner')
  const hits=rows.filter(row=>row.result.state==='hit').length
  const missing=rows.filter(row=>row.result.state==='unavailable').length
  function row(parent,r){
    const item=el(parent,'div','watch-item')
    item.dataset.state=r.result.state
    el(item,'strong','',r.title)
    el(item,'div','',r.message)
    origin(item,r.result.report,'Derived','Forecast',r.isAir&&'Interpolated',r.result.state==='unavailable'&&'Unavailable')
  }
  const head=el(box,'div','watch-head')
  el(head,'span','',t('متابعة شخصية','Personal watch')+' · '+hits+'/'+rows.length+t(' مطابقة',' matched')+
    (missing?t(' · بيانات ناقصة ',' · incomplete ')+missing:''))
  button(head,t('تعديل','Edit'),()=>{
    go('settings')
    const field=document.querySelector('.watch-field')
    if(field){field.scrollIntoView({block:'center'});field.focus({preventScroll:true})}
  },'watch-edit')
  row(box,rows[0])
  if(rows.length>1){
    const more=el(box,'details')
    el(more,'summary','',t('باقي المتابعات','Other watches')+' ('+(rows.length-1)+')')
    for(const item of rows.slice(1))row(more,item)
  }
}
function showWatchResults(node,text){
  if(node.dataset.current===text)return
  node.dataset.current=text
  node.replaceChildren()
  if(text)for(const line of text.split('\n'))el(node,'span','',line)
}
function watchSettings(root){
  const site=identity(s.city)
  const stored=key=>s.rules.find(x=>x.site===site&&(!key||x.field===key))
  const old=stored()
  const card=el(root,'section','panel rule-card')
  heading(card,t('متابعة شخصية','Personal watch')+' · '+city(s.city),'clock')
  note(card,t('اختر أكثر من مؤشّر للمدينة. لكل مؤشّر حد مستقل، ويعدّل الحفظ المؤشّر المختار فقط. تظهر النتائج داخل التطبيق دون تنبيهات خلفية. راجع التحذيرات الرسمية.',
  'Track several variables for one city. Each threshold is independent. Saving changes only the selected variable. In-app only, without background alerts. Check official warnings.'))
  const form=el(card,'form','rule-form')
  const field=chooseOption(form,Object.entries(criteria).map(([k,[a,b]])=>[k,t(a,b)]),old?.field||'precip',reset,t('المؤشر','Variable'))
  field.className='watch-field'
  const caption=el(form,'label','rule-value')
  const unit=el(caption,'bdi')
  const number=el(caption,'input','watch-threshold')
  number.type='number';number.step='any';number.required=true;number.dir='ltr'
  const horizon=chooseOption(form,[6,12,24].map(n=>[n,n+t(' س',' hours ahead')]),old?.period||12,()=>{},t('المدة','Horizon'))
  const submit=el(form,'button','primary',t('حفظ المتابعة','Save watch'))
  submit.type='submit'
  const clear=button(form,t('إيقاف المؤشر','Turn off variable'),()=>save(null),'soft watch-off')
  const hint=el(card,'p','note watch-hint')
  const message=el(card,'p','note watch-message')
  message.setAttribute('role','status')
  const pickers=el(card,'div','watch-picks')
  const result=el(card,'p','note watch-result')
  result.setAttribute('role','status')
  function reset(){
    const k=field.value,[,,u,min,max]=criteria[k],currentRule=stored(k)
    unit.textContent=(k==='visibility'?'≤ ':'≥ ')+u
    unit.dir='ltr'
    number.min=min;number.max=max;number.value=currentRule?.limit??''
    number.placeholder=min+' … '+max
    horizon.value=String(currentRule?.period??12)
    label(number,t('الحد ','Threshold ')+unit.textContent)
    clear.disabled=!currentRule
    message.textContent=''
    hint.textContent=['gust','precip','uv'].includes(k)?
      t('الهطول مجموع، والهبّة أقصى سرعة، والأشعة متوسط للساعة المنتهية عند الموعد.','Precipitation total, peak gust and mean UV refer to the hour ending at the stated time.'):
      ['dust','pm25','aqi'].includes(k)?t('توقع إقليمي من CAMS Global عبر Open-Meteo. لا يمثّل رصدًا محليًا أو تحذيرًا صحيًا.','Regional CAMS Global forecast via Open-Meteo. No local measurement or health alert.'):
      t('تُفحص العينات الساعية بالتوقيت المحلي للمدينة.','Hourly samples are shown in the city’s local time.')
    for(const b of pickers.children)b.setAttribute('aria-pressed',String(b.dataset.field===k))
  }
  function refresh(){
    pickers.replaceChildren()
    for(const rule of s.rules.filter(r=>r.site===site)){
      const [ar,en]=criteria[rule.field]
      const b=button(pickers,t(ar,en),()=>{field.value=rule.field;reset();number.focus()},'soft')
      b.dataset.field=rule.field
    }
    reset()
    showWatchResults(result,watchLine(current.data,pollution.data,Date.now()))
  }
  function save(rule){
    const next=updateRules(s.rules,site,field.value,rule)
    if(!next){message.textContent=t('بلغت الحد البالغ 24 متابعة. أوقف مؤشّرًا لإضافة آخر.','Limit of 24 watches. Turn one off before adding another.');return}
    s.rules=next
    persist();status();refresh()
    message.textContent=(failed?t('تغيير للجلسة فقط · ','Session only · '):'')+
      (rule?t('حُفظت المتابعة.','Watch saved.'):t('أُوقفت متابعة هذا المؤشر.','Watch off for this variable.'))
    if(!rule)field.focus({preventScroll:true})
  }
  form.onsubmit=e=>{
    e.preventDefault()
    const rule={site,field:field.value,period:+horizon.value,limit:number.valueAsNumber}
    if(ruleOK(rule))save(rule)
  }
  refresh()
}
function nextHours(data,root,now){
  const stats=windowStats(data,now),change=revision(current.previous,data,now)
  const slot=(start,end)=>instant(start)+' – '+instant(end)
  if(!stats&&!change)return
  const more=el(root,'details','outlook-detail')
  el(more,'summary','',t('الهطول والضغط وتغيّر التوقع','Precipitation, pressure & forecast updates'))
  if(stats){
    note(more,t('مجموع الهطول المتوقع · ','Forecast precipitation total · ')+slot(stats.start,stats.end)+' · '+value('precip',{precip:stats.total}))
    if(stats.first)note(more,t('أول فترة هطول متوقعة · ','First forecast wet interval · ')+slot(...stats.first))
    if(stats.total==null)note(more,t('حُجب المجموع لوجود كميات مفقودة أو متعارضة.','Missing or conflicting amounts prevent a total.'))
    const p=stats.pressure
    if(p){
      const n=s.imperial?p.delta/33.86389:p.delta
      const signed=n!==0&&Math.abs(n)<.01?(n>0?'0 < Δ < 0.01':'−0.01 < Δ < 0'):(n>0?'+':'')+printed(n,s.imperial?'inHg':'hPa')
      note(more,t('تغيّر ضغط مستوى البحر المتوقع · ','Forecast change in sea-level pressure · ')+slot(p.from,p.to)+' · ⁦'+signed+(s.imperial?' inHg':' hPa')+'⁩')
    }
  }
  if(change)note(more,t('عظمى الغد بين جلبين لنقطة الشبكة نفسها · ','Tomorrow’s high at the same grid point, two retrievals · ')+instant(change.then)+' ⁦'+temp(change.a,true)+'⁩ → '+instant(change.now)+' ⁦'+temp(change.b,true)+'⁩'+t(' · قد تكون الدورة نفسها.',' · Runs may be identical.'))
  note(more,t('مشتق من توقعات Open-Meteo. الأوقات محلية، وبداية الفترة ونهايتها حدّان ساعيان تقريبيان.','Derived from Open-Meteo forecasts. Window boundaries are local hours, not exact onset or end times.'))
}
function brief(){
  const root=$('brief'),data=valid(current)
  root.replaceChildren()
  watchBanner(root,data,valid(pollution),Date.now())
  heading(root,word('summary'),'summary')
  el(root,'small','wi-origin',origin(root,data,'Derived','Forecast'))
  const rows=insights(data,valid(pollution),Date.now(),s.ar,s.imperial,s.cityWind)
  if(!rows.length)note(root,t('تحتاج الخلاصة إلى توقعات حديثة وكاملة.','Insights require fresh, complete forecasts.'))
  rows.slice(0,3).forEach(({title,text},i)=>{
    const e=el(root,'div','insight')
    origin(e,data,'Derived','Forecast')
    el(e,'span','tile').innerHTML=glyph(['heat','humidity','air'][i])
    const body=el(e,'div')
    el(body,'strong','',title)
    el(body,'div','sub',text)
  })
  if(rows.length<=3&&rows.some(r=>r.text.includes('AQI')))credit(root)
  if(rows.length>3) {
    const more=el(root,'details','more')
    el(more,'summary','',t('الغد وتفاصيل إضافية','Tomorrow & more'))
    for(const r of rows.slice(3))note(more,r.title+' · '+r.text)
    if(rows.some(r=>r.text.includes('AQI')))credit(more)
  }
}
function periodPicker(root,mode) {
  const daily=mode==='daily'
  options(root,(daily?[7,10,14]:[24,48,72]).map(v=>[v,v+(daily?t(' يوم',' d'):t(' س',' h'))]),
    daily?s.days:s.hours,n=>change(daily?'days':'hours',n),t('الفترة','Period'))
}
function drawChart(root,mode) {
  const previous=root.querySelector('.wx-field')?.value || selected[mode]
  root.replaceChildren()
  const bar=el(root,'div','bar')
  heading(bar,mode==='airCompare'?t('مقارنة هواء المدن','Air by city'):mode==='compare'?t('مقارنة الساعات','Hourly comparison'):mode==='air'?t('توقعات الهواء','Air forecast'):mode==='daily'?t('مقارنة الأيام','Daily comparison'):word('chart'),'charts')
  periodPicker(bar,mode)
  const graph=el(root,'div','plot-holder')
  origin(graph,mode==='compare'||mode==='airCompare'?null:mode==='air'?valid(pollution):valid(current),'Forecast',(mode==='air'||mode==='airCompare')&&'Interpolated')
  renderChart(graph,{initialField:previous,selection:selected.presentation?.charts.find(x=>x.mode===mode),cityLabel:city,data:valid(current),air:valid(pollution),comparison:comparisons(),period:mode==='daily'?s.days:s.hours,mode,ar:s.ar,imperial:s.imperial,windUnit:s.cityWind})
  const field=graph.querySelector('.wx-field')
  if(field){
    field.addEventListener('change',()=>{selected[mode]=field.value})
  }
}
// Change the prominent number in place so keyboard focus, inspection and scroll survive.
function hourChoice(data,hours,onChange){
  const controls=$('hour-field')
  controls.replaceChildren()
  const strip=$('hours')
  const selector=chooseOption(controls,hourFields.map(k=>[k,word(k)]),s.hourField,k=>{
    if(!hourFields.includes(k))return
    s.hourField=k
    persist();status()
    display()
    const selected=strip.querySelector('[aria-expanded=true]')
    onChange()
    if(selected)selected.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
  },t('القراءة البارزة في بطاقات الساعات','Main reading on hourly cards'))
  const picked=k=>k==='uv'?t('متوسط الأشعة خلال الساعة المنتهية','Mean UV for the preceding hour'):
    k==='gust'?t('أقصى هبّة خلال الساعة المنتهية','Peak gust in the preceding hour'):
    k==='precip'?t('مجموع الهطول للساعة المنتهية','Total precipitation in the preceding hour'):word(k)
  function display(){
    const k=s.hourField
    strip.dataset.primary=k
    selector.title=picked(k)
    for(const [i,h] of hours.entries()){
      const cell=strip.children[i],main=cell.querySelector('strong')
      const shown=value(k,h),conflict=k==='visibility'&&fogConflict(h)||amountConflict(h,k)
      main.textContent=(k==='c'?temp(h.c):shown)+(conflict?' ⚠':'')
      origin(main,data,'Forecast',conflict&&'Conflicting',shown==='—'&&'Unavailable')
      const description=[instant(h.time),rowName(h),picked(k)+' ⁦'+shown+'⁩',word('pop')+' ⁦'+value('pop',h)+'⁩',
        word('wind')+' ⁦'+value('wind',h)+'⁩']
      if(h.daylight!=null)description.push(h.daylight?t('نهار','Day'):t('ليل','Night'))
      if(conflict)description.push(k==='visibility'?fogMessage(h):amountNotice(s.ar))
      cell.title=description.join(' · ')
      cell.setAttribute('aria-label',cell.title)
    }
    $('interval').textContent=t('اختر ساعة للتفاصيل، ثم حرّك المؤشر لتغيير الوقت.','Select an hour for details, then drag the slider to change the time.')+
      (['uv','precip','gust'].includes(k)?' '+picked(k)+'.':'')
  }
  display()
}
// Selection is bound to the currently rendered forecast, never to a previous city.
function hourlyDetails(data,hours){
  const retainedHour=selected.presentation?.hour
  const outside=t('الساعة السابقة خارج الفترة المحددة.','The previous hour is outside this period.')
  const strip=$('hours'),panel=$('hour-panel'),cells=Array.from(strip.children)
  strip.onclick=strip.onkeydown=panel.onkeydown=null;panel.replaceChildren();panel.hidden=true
  if(!hours.length){$('hour-field').replaceChildren();return}
  const bar=el(panel,'div','bar'),title=el(bar,'strong','hour-selected')
  const close=button(bar,'×',()=>collapse(true),'square')
  label(close,t('إغلاق تفاصيل الساعة','Close hourly details'))
  const slider=el(panel,'input','hour-slider')
  slider.type='range';slider.min='0';slider.max=String(hours.length-1);slider.step='1'
  slider.disabled=hours.length<2
  label(slider,t('تغيير ساعة التوقع','Select forecast hour'))
  const tiles=el(panel,'div','hour-grid')
  const fields=['feels','humidity','gust','visibility','cloud','precip','msl','uv','bearing']
  const values=fields.map(key=>{
    const box=el(tiles,'div')
    el(box,'span','sub',word(key))
    const v=el(box,'bdi','hour-value')
    v.dataset.key=key
    return v
  })
  const foot=el(panel,'small','wi-origin')
  const changes=el(panel,'details','hour-history')
  el(changes,'summary','',t('تغيّر توقع هذه الساعة','How this hour changed'))
  const body=el(changes,'div')
  function history(r){
    const match=hourlyRevision(current.previous,data,Date.now(),r.time)
    body.replaceChildren()
    changes.hidden=!match
    if(!match)return
    origin(body,data,'Derived','Forecast','Historical')
    note(body,t('توقعان للموعد نفسه عند نقطة الشبكة نفسها. وقت الجلب لا يحدد دورة النموذج.','Same valid time and grid point. Retrieval times do not identify model runs.'))
    const table=el(body,'table')
    const row=el(table,'tr')
    const received=ms=>stamp(ms,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset'})
    for(const title of [t('وقت الجلب','Retrieved'),received(match.then),received(match.now)])el(row,'th','',title).scope='col'
    for(const key of match.keys){
      const tr=el(table,'tr')
      el(tr,'th','',word(key)).scope='row'
      for(const h of match.pair)el(el(tr,'td'),'bdi','',value(key,h))
    }
  }
  let selectedIndex=-1
  const actions=el(panel,'div','hour-actions')
  const layer=()=>['c','precip','gust','uv'].includes(s.hourField)?s.hourField:'c'
  const mapped=button(actions,'',()=>{
    const h=hours[selectedIndex]
    if(!h||!panel.isConnected||data!==valid(current)||!same(data.location,s.city))return
    go('map',{time:h.time,layer:layer()})
    document.querySelector('.wx-layer')?.focus({preventScroll:true})
  },'hour-to-map','map')
  const text=el(mapped,'span')
  const chartTitle=t('عرض على الرسم','Show on chart')
  const chart=button(actions,chartTitle,()=>{
    const h=hours[selectedIndex]
    if(!h||!panel.isConnected||panel.hidden||page!=='home'||clearing||cache.retired)return
    const target=$('graph').querySelector('.plot-holder')
    if(data!==valid(current)||!target?._jumpToHour?.(data,s.city,s.hourField,h.time)){
      unavailable.hidden=false
      unavailable.textContent=t('لم تعد هذه الساعة متاحة على الرسم. اختر موعدًا آخر.','That hour is no longer available on the chart. Choose another time.')
    }
  },'hour-to-chart','charts')
  chart.setAttribute('aria-controls','graph')
  const unavailable=el(panel,'small','hour-link-status')
  unavailable.setAttribute('role','status')
  unavailable.hidden=true
  function mapLink(){
    const h=hours[selectedIndex]
    if(!h)return
    text.textContent=word(layer())+t(' على خريطة المدن',' on city map')+' · '+time(h.time)
    label(mapped,word(layer())+' · '+instant(h.time)+' · '+t('خريطة المدن','City points'))
    mapped.disabled=!Number.isFinite(h[layer()])
    unavailable.hidden=true
    label(chart,chartTitle+' · '+word(s.hourField)+' · '+instant(h.time))
    chart.disabled=!Number.isFinite(h[s.hourField])||amountConflict(h,s.hourField)
  }
  hourChoice(data,hours,mapLink)
  function revealCard(b){
    const row=strip.getBoundingClientRect(),box=b.getBoundingClientRect()
    if(box.left<row.left-.5||box.right>row.right+.5){
      // Align to the strip's actual snap edge. Centering can snap to the
      // neighboring card and still leave the focused item clipped in RTL.
      strip.scrollBy({left:s.ar?box.right-row.right:box.left-row.left,behavior:'instant'})
    }
  }
  function collapse(focus){
    if(selectedIndex<0)return
    const b=cells[selectedIndex]
    b.setAttribute('aria-expanded','false')
    selectedIndex=-1;panel.hidden=true;delete panel.dataset.at
    if(focus&&b.isConnected){
      b.focus({preventScroll:true})
      const bounds=b.getBoundingClientRect()
      const limit=innerWidth<=900?document.querySelector('aside').getBoundingClientRect().top:innerHeight
      if(bounds.top<5||bounds.bottom>limit-5)b.scrollIntoView({behavior:'instant',block:'center',inline:'start'})
      revealCard(b)
    }
  }
  function inspect(i){
    const r=hours[i]
    if(!r||!Number.isInteger(i)||!panel.isConnected)return
    if(freshness(data,Date.now())==='expired'){collapse(false);return}
    if(selectedIndex>=0)cells[selectedIndex].setAttribute('aria-expanded','false')
    if(popup===outside){popup='';status()}
    selectedIndex=i;panel.hidden=false;panel.dataset.at=String(r.time);mapLink()
    const b=cells[i]
    b.setAttribute('aria-expanded','true')
    slider.value=String(i)
    title.textContent=instant(r.time)+' · '+rowName(r)+' · ⁦'+value('c',r)+'⁩'
    slider.setAttribute('aria-valuetext',title.textContent)
    for(const [j,key] of fields.entries()){
      const text=value(key,r),v=values[j]
      v.textContent=text
      if(key==='bearing')isolateBearing(v,text)
      origin(v,data,'Forecast',(key==='visibility'&&fogConflict(r)||amountConflict(r,key))&&'Conflicting',text==='—'&&'Unavailable')
    }
    history(r)
    const warnings=[fogConflict(r)&&fogMessage(r),r.amountConflict&&amountNotice(s.ar)].filter(Boolean)
    foot.textContent=[...warnings,origin(panel,data,'Forecast',!!warnings.length&&'Conflicting'),data.provider].join(' · ')+' · '+t('الهطول والهبّات للساعة المنتهية عند الموعد.','Precipitation and gusts refer to the preceding hour.')
    revealCard(b)
  }
  slider.oninput=()=>inspect(slider.valueAsNumber)
  panel.onkeydown=e=>{if(e.key==='Escape')collapse(true)}
  const index=e=>cells.indexOf(e.target.closest('.cell'))
  strip.onclick=e=>{
    const i=index(e)
    if(i<0)return
    if(selectedIndex===i){collapse(false);return}
    inspect(i)
    if(!panel.hidden&&panel.getBoundingClientRect().top>innerHeight-180)
      panel.scrollIntoView({block:'center',behavior:s.reduced?'instant':'auto'})
  }
  strip.onkeydown=e=>{
    const i=index(e)
    if(i<0)return
    if(e.key==='Escape'){collapse(false);return}
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
    e.preventDefault()
    const step=(e.key==='ArrowLeft'?-1:1)*(s.ar?-1:1)
    const pos=e.key==='Home'?0:e.key==='End'?cells.length-1:Math.max(0,Math.min(cells.length-1,i+step))
    cells[pos].focus({preventScroll:true});inspect(pos)
  }
  if(Number.isSafeInteger(retainedHour)){
    const i=hours.findIndex(h=>h.time===retainedHour)
    if(i>=0)inspect(i)
    else{
      popup=outside
      status()
    }
  }
}
function home(data) {
  // Keep sections in place unless the owner has actually changed the layout.
  const stack=$('stack')
  let slot=0
  for(const key of s.order)if(key!=='summary'){
    const node=$(key==='chart'?'graph':key==='hours'?'timeline':key)
    if(node!==stack.children[slot])stack.insertBefore(node,stack.children[slot]??null)
    slot++
  }
  hero(data);brief()
  const {hours,days}=outlook(data,Date.now(),s.hours,s.days)
  daily(data,days)
  $('hours').replaceChildren()
  const stamps=hours.map(h=>dayKey(h.time,s.city.zone)+time(h.time))
  hours.forEach((h,i)=>{
    const cell=el($('hours'),'button','cell')
    cell.type='button';cell.setAttribute('aria-controls','hour-panel')
    cell.setAttribute('aria-expanded','false')
    el(cell,'small','',stamp(h.time,{weekday:'short'}))
    const repeated=stamps.indexOf(stamps[i])!==stamps.lastIndexOf(stamps[i])
    el(cell,'bdi','',repeated?stamp(h.time,{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset'}):time(h.time)).dir='ltr'
    symbol(cell,h)
    if(h.daylight!=null)el(cell,'small','hour-phase',h.daylight?t('نهار','Day'):t('ليل','Night'))
    el(cell,'strong').dir='ltr'
    el(cell,'small','pop',value('pop',h)).dir='ltr'
    el(cell,'small','hour-wind',value('wind',h)).dir='ltr'
    cell.dataset.sun=h.daylight===0?'night':h.daylight===1?'day':'unknown'
    origin(cell,data,'Forecast',(fogConflict(h)||h.amountConflict)&&'Conflicting')
    origin(cell.querySelector('.pop'),data,'Forecast',h.pop==null&&'Unavailable')
    origin(cell.querySelector('.hour-wind'),data,'Forecast',h.wind==null&&'Unavailable')
  })
  // The neutral initial scroll must precede restoration, or it moves the
  // selected hour out of the strip immediately after we have revealed it.
  $('hours').scrollLeft=0
  for(const id of ['timeline','week']){
    // The hour inspector owns a nested credit. Replace only this section’s own source.
    for(const old of $(id).querySelectorAll(':scope > .wi-origin'))old.remove()
    el($(id),'small','wi-origin',origin($(id),data,'Forecast')+(id==='timeline'?t(' · احتمال تجاوز 0.1 مم في الساعة المنتهية',' · Chance of >0.1 mm in the hour ending then'):''))
  }
  hourlyDetails(data,hours)
  $('timeline').querySelector('.outlook-detail')?.remove()
  nextHours(data,$('timeline'),Date.now())
  const conditions=$('conditions')
  conditions.replaceChildren()
  const bar=el(conditions,'div','bar')
  heading(bar,word('conditions'),'gauge')
  button(bar,s.advanced?t('عرض مبسّط','Simple'):t('عرض متقدم','Advanced'),()=>change('advanced',!s.advanced),'soft')
  const tiles=el(conditions,'div','metrics')
  const r={...data.current,elevation:data.elevation}
  for(const k of (s.advanced?fields:['msl','gust','dew','uv','surface','bearing']))if(!s.hide.includes(k))
    metric(tiles,word(k),value(k,r),({feels:'heat',dew:'humidity',humidity:'humidity',wind:'air',gust:'air',cloud:'cloud',visibility:'eye',bearing:'bearing',uv:'sun',precip:'humidity',rain:'humidity',rate:'humidity'})[k]||'gauge',k)
  if(s.advanced&&r.amountConflict)note(conditions,amountNotice(s.ar))
  if(s.advanced&&r.amountPeriodUnknown)note(conditions,unknownAmountPeriod(s.ar))
  if (s.advanced&&r.interval)note(conditions,t('الهطول والثلج والمطر لفترة النموذج السابقة بالدقائق، والمعدل مكافئ ساعي محسوب منها.','Preceding model interval in minutes for precipitation, rain and snow. Rate is its hourly equivalent.')+' '+r.interval/60)
  const sun=$('sun')
  sun.replaceChildren()
  const top=el(sun,'div','bar')
  heading(top,word('sun'),'sun')
  button(top,word('astro'),()=>go('astro'),'soft')
  const day=days.find(d=>d.date===today())
  const m=el(sun,'div','metrics')
  metric(m,t('الشروق','Sunrise'),time(day?.sunrise))
  metric(m,t('الغروب','Sunset'),time(day?.sunset))
  metric(m,t('طول النهار','Day length'),duration(day?.daylightSeconds))
  metric(m,t('السطوع المتوقع','Sunshine'),duration(day?.sunshineSeconds))
  drawChart($('graph'),'weather')
  airPeek()
}
function airPeek(){
  const panel=$('airPeek'),a=valid(pollution)
  panel.replaceChildren()
  const bar=el(panel,'div','bar')
  heading(bar,word('air'),'air')
  button(bar,t('التفاصيل','Details'),()=>go('air'),'soft')
  if(!a) {note(panel,word(pollution.error|| (pollution.busy?'loading':'expired')));return}
  airHeader(panel,a)
  note(panel,t('غبار مقدّر','Estimated dust')+' · '+mass(a.current.dust))
  credit(panel)
}
function mass(n){return n==null?'—':n+' µg/m³'}
function airHeader(root,a) {
  const band=el(root,'div','airline')
  const num=el(band,'bdi','airNumber',a.current.aqi??'—')
  origin(num,a,'Estimated',a.current.aqi==null&&'Unavailable')
  if(Number.isFinite(a.current.aqi))num.dataset.band=String([50,100,150,200,300,Infinity].findIndex(v=>a.current.aqi<=v))
  const side=el(band,'div')
  el(side,'strong','',airLevel(a.current.aqi,s.ar))
  el(side,'div','sub','US AQI · '+when(a.current.time))
  const local=pollution.local?word('local')+' · ':''
  note(root,local+t('تقدير نموذج · جُلب ','Model estimate · retrieved ')+when(a.retrieved))
  if(freshness(a,Date.now())!=='recent')badge(root,word('stale'))
  if(pollution.error)badge(root,word(pollution.error))
}
function airPage(root,a){
  if(!a){badge(root,word(pollution.error||(pollution.busy?'loading':'expired')));return}
  const duo=el(root,'div','duo')
  const hero=el(duo,'section','panel')
  heading(hero,word('air'),'air');airHeader(hero,a)
  note(hero,t('تركيز الغبار وحده لا يثبت حدوث عاصفة ترابية.','Dust concentration alone does not establish a dust storm.'))
  note(hero,t('تغطي خلية النموذج نحو 45 كم، وتُشتق القيم الساعية من بيانات بفاصل ثلاث ساعات. قد تختلف الأجواء في شارعك.','The model grid spans roughly 45 km. Hourly values derive from three-hour data. Local conditions may vary.'))
  credit(hero)
  const group=el(duo,'section','panel')
  heading(group,t('تركيز الملوّثات والغبار','Pollutants & dust'),'cloud')
  const tiles=el(group,'div','metrics')
  for(const k of ['dust','pm25','pm10','o3','co','no2','so2'])metric(tiles,word(k),mass(a.current[k]))
  const peaks=el(root,'section','panel air-outlook')
  const head=el(peaks,'div','bar')
  heading(head,t('ذروة الغبار والجسيمات','Dust & particle peaks'),'air')
  const body=el(peaks,'div')
  const showPeaks=n=>{
    body.replaceChildren()
    const span=airWindow(a,s.city,Date.now(),n)
    if(!span){origin(body,a,'Unavailable');note(body,t('تحتاج المقارنة إلى ساعات متتالية وبيانات حديثة.','Fresh consecutive hourly samples required.'));return}
    const originText=origin(body,a,'Derived','Forecast','Interpolated')
    el(body,'small','wi-origin',originText+' · CAMS Global / Open-Meteo')
    note(body,instant(span.start)+' — '+instant(span.end))
    const list=el(body,'div','peak-list')
    for(const [key,p] of Object.entries(span.peaks)){
      const box=el(list,'div')
      box.dataset.key=key
      el(box,'span','sub',key==='aqi'?'US AQI':word(key))
      const val=el(box,'bdi','figure',!p?'—':key==='aqi'?String(p.value):mass(p.value))
      val.dir='ltr'
      origin(val,a,'Derived','Forecast','Interpolated',!p&&'Unavailable')
      el(box,'small','',p?instant(p.time)+(p.count>1?t(' · أول تكرار',' · first occurrence'):''):t('ساعات ناقصة','Incomplete series'))
    }
    note(body,t('أعلى عيّنة ساعية لكل متغيّر. قد تقع القيم في أوقات مختلفة. الغبار وPM2.5 بوحدة ميكروغرام لكل متر مكعب.','Highest hourly sample per variable. Times can differ. Dust and PM2.5 use micrograms per cubic metre.'))
  }
  const controls=options(head,[6,12,24].map(n=>[n,n+t(' س',' h')]),12,n=>{
    for(const b of controls.children)b.setAttribute('aria-pressed',String(Number(b.dataset.value)===n))
    showPeaks(n)
  },t('الساعات المقبلة','Upcoming hours'))
  showPeaks(12)
  drawChart(el(root,'section','panel'),'air')
  const info=el(root,'section','panel')
  heading(info,t('كيف أقرأ المؤشر؟','Reading the index'))
  for(const [i,max] of [50,100,150,200,300,Infinity].entries()){
    const range=['0–50','51–100','101–150','151–200','201–300','301+'][i]
    const l=el(info,'span','band')
    el(l,'bdi','',range);el(l,'span','',airLevel(i===5?301:max,s.ar))
  }
  note(info,t('مؤشر US AQI كما يورده المزود. بيانات CAMS Global على شبكة 0.4° (نحو 45 كم)، بخطوة مصدر ثلاث ساعات، تُعرض على فترات ساعية. تقدير للنطاق المحيط، وليس قراءة جهاز محلي.','US AQI from the provider. CAMS Global at 0.4° (~45 km), three-hour source sampled to hourly values. Regional estimates without a local station measurement.'))
}
function duration(sec){
  if(sec==null)return '—'
  const mins=Math.round(sec/60)
  return Math.floor(mins/60)+t(' س ',' h ')+mins%60+t(' د',' min')
}
function astro(root,data){
  const days=outlook(data,Date.now(),0,14).days
  if(!days.length){badge(root,word('partial'));return}
  astroDay=Math.min(astroDay,days.length-1)
  const d=days[astroDay]
  const head=el(root,'section','panel bar')
  heading(head,t('التوقيت المحلي','Local time')+' · '+s.city.zone,'clock')
  chooseOption(head,days.map((d,i)=>[i,d.date]),astroDay,n=>{astroDay=Number(n);render()},t('التاريخ','Date'))
  let a
  try {a=astronomy(s.city,d.date)}catch{badge(root,word('invalid'));return}
  const duo=el(root,'div','duo')
  const solar=el(duo,'section','panel solar')
  heading(solar,t('مسار الشمس','Sun path'),'sun')
  if(a.polar)badge(solar,a.polar==='day'?t('نهار قطبي','Midnight sun'):t('ليل قطبي','Polar night'))
  const group=el(solar,'div','metrics')
  for(const [title,v,key] of [
    [t('الشروق','Sunrise'),time(a.sunrise)],[t('الظهر الشمسي','Solar noon'),time(a.solarNoon)],
    [t('الغروب','Sunset'),time(a.sunset)],[t('طول النهار','Day length'),duration(d.daylightSeconds),'daylightSeconds'],
    [t('سطوع الشمس المتوقع','Expected sunshine'),duration(d.sunshineSeconds),'sunshineSeconds']]) metric(group,title,v,null,key)
  const lunar=el(duo,'section','panel lunar')
  heading(lunar,t('القمر','Moon'),'astro')
  const phases=t(['يوم المحاق','هلال متزايد','يوم التربيع الأول','أحدب متزايد','يوم البدر','أحدب متناقص','يوم التربيع الأخير','هلال متناقص'],
    ['New moon day','Waxing crescent','First quarter day','Waxing gibbous','Full moon day','Waning gibbous','Last quarter day','Waning crescent'])
  const moon=el(lunar,'div','metrics')
  metric(moon,t('الطور التقريبي','Approx. phase'),phases[a.moonPhase])
  metric(moon,t('الإضاءة عند الظهر','Illumination at noon'),a.illumination.toFixed(1)+'%')
  metric(moon,t('طلوع القمر','Moonrise'),time(a.moonrise))
  metric(moon,t('أفول القمر','Moonset'),time(a.moonset))
  const night=data.hours.filter(h=>h.time>Date.now()&&dayKey(h.time,s.city.zone)===d.date&&h.daylight===0&&h.cloud!=null)
  if(night.length && freshness(data,Date.now())==='recent'){
    const best=night.reduce((x,y)=>x.cloud<=y.cloud?x:y)
    const low=note(lunar,t('أقل غطاء سحابي بين ساعات الليل المتاحة','Lowest cloud cover in available night hours')+' · ')
    el(low,'bdi','',time(best.time)).dir='ltr'
    low.append(' · ')
    el(low,'bdi','',best.cloud+'%').dir='ltr'
  }
  const twilight=el(root,'section','panel')
  heading(twilight,t('الشفق وأوقات التصوير','Twilight & photography'),'sun')
  const span=pair=>pair?'⁦'+pair.map(v=>time(v)).join(' – ')+'⁩':'—'
  const line=(name,morning,evening)=>{
    const row=el(twilight,'div','astroRow')
    for(const v of [name,morning,evening])el(row,'span','',v)
  }
  line(t('الفترة','Period'),t('صباحًا','Morning'),t('مساءً','Evening'))
  line(t('الشفق الفلكي','Astronomical'),time(a.astronomicalDawn),time(a.astronomicalDusk))
  line(t('الشفق البحري','Nautical'),time(a.nauticalDawn),time(a.nauticalDusk))
  line(t('الشفق المدني','Civil'),time(a.civilDawn),time(a.civilDusk))
  line(t('الساعة الزرقاء','Blue hour'),span(a.blueMorning),span(a.blueEvening))
  line(t('الساعة الذهبية','Golden hour'),span(a.goldenMorning),span(a.goldenEvening))
  note(twilight,t('أوقات محسوبة تقريبيًا لأفق مستوٍ عند سطح البحر. الإضاءة عند 12 ظهرًا بالتوقيت المحلي. الأزرق من ‎−6° إلى ‎−4° والذهبي من ‎−4° إلى ‎+6°. الشرطة تعني غياب الحدث أو تعذر تحديده. طول النهار والسطوع من Open-Meteo.','Approximate events for a flat sea-level horizon. Illumination at local noon. Blue −6° to −4°, golden −4° to +6°. Dash means absent or unresolved. Day length and sunshine from Open-Meteo.'))
}
function resetComparison() {
  compareMode='compare'
  serial++;comparisonAbort?.abort()
  comparing=false;comparison=[];lastCompare=''
}
function comparisons(){
  return comparison.filter(x=>!same(x.location,s.city)&&freshness(x,Date.now())!=='expired')
    .map(x=>x.air&&freshness(x.air,Date.now())==='expired'?{...x,air:null}:x)
}
async function compare(){
  if(comparing||clearing)return
  resetComparison()
  const run=serial
  comparisonAbort=new AbortController()
  const signal=comparisonAbort.signal
  comparing=true
  const places=s.favorites.filter(loc=>!same(loc,s.city))
  render()
  let misses=0
  async function fetchCity(provider,loc){
    const known=cache.snapshot(provider,loc)
    if(s.networkPaused)return known?{...known,cached:true}:null
    if(known && freshness(known,Date.now())==='recent')return {...known,cached:true}
    try{
      const raw=await provider.forecast(loc,signal)
      const retrieved=Date.now(), d=provider.decode(raw,loc,retrieved)
      if(serial!==run)return null
      if(!cache.write(cache.key(provider.id,loc),{location:loc,retrieved,raw}))failed=true
      return d
    }catch{return known?{...known,cached:true}:null}
  }
  for(const loc of places){
    if(run!==serial || document.hidden)break
    const data=await fetchCity(forecast,loc)
    if(!data){misses++;continue}
    if(run!==serial)break
    const air=await fetchCity(atmosphere,loc)
    if(!air)misses++
    if(serial===run)comparison.push({...data,air})
  }
  if(run!==serial)return
  comparing=false
  lastCompare=misses||comparison.length<places.length?t('بعض التوقعات غير متاحة أو لم يكتمل التحديث.','Some forecasts unavailable or update interrupted.'):''
  render()
}
function compareActions(root) {
  const area=el(root,'section','panel')
  const row=el(area,'div','bar')
  heading(row,t('المواقع المحفوظة','Saved locations'),'star')
  if(s.favorites.some(p=>!same(p,s.city))) {
    const b=button(row,comparing?word('loading'):t('جلب ومقارنة','Load & compare'),compare,'primary compare')
    b.disabled=comparing
  }else note(area,t('اختر مدينة أخرى واحفظها بالنجمة لإجراء مقارنة.','Star another city to compare it here.'))
  if(lastCompare)note(area,lastCompare)
  for(const d of comparisons()){
    const e=el(area,'div','compareStamp')
    e.textContent=[city(d.location),temp(d.current.c,true),when(d.current.time,d.location),d.location.zone,
      d.cached?word('local'):'',freshness(d,Date.now())==='stale'?word('stale'):'',
      d.air?'US AQI · '+when(d.air.current.time,d.location)+(freshness(d.air,Date.now())==='stale'?' · '+word('stale'):''):''].filter(Boolean).join(' · ')
  }
}
function comparisonPlot(root){
  const section=el(root,'section','panel comparePlot')
  const head=el(section,'div','compare-picker')
  const canvas=el(section,'div')
  const modes=[['compare',t('الطقس','Weather')],['airCompare',t('الهواء والغبار','Air & dust')]]
  const group=options(head,modes,compareMode,k=>{
    compareMode=k
    for(const b of group.children)b.setAttribute('aria-pressed',String(b.dataset.value===k))
    show()
  },t('نوع مقارنة المدن','City comparison type'))
  function show(){
    canvas.querySelector('.plot-holder')?._chartObserver?.disconnect()
    canvas.replaceChildren()
    if(compareMode==='compare'){drawChart(canvas,compareMode);return}
    const now=Date.now(),air=valid(pollution),cities=comparisons()
    const primary=comparisonAir(valid(current),air,now)
    const others=cities.filter(d=>comparisonAir(d,d.air,now))
    if(!primary||!others.length){
      const n=note(canvas,t('تحتاج المقارنة إلى توقعات هواء متاحة للمدينة الحالية ولمدينة محفوظة أخرى.','Comparison needs air forecasts for this city and another saved location.'))
      origin(n,null,'Unavailable')
      return
    }
    const chart=el(canvas,'div')
    drawChart(chart,compareMode)
    const missing=cities.filter(d=>!others.includes(d))
    if(missing.length)note(canvas,t('هواء غير متاح · ','Air unavailable · ')+missing.map(d=>city(d.location)).join(' · '))
    note(canvas,t('عينات ساعية من حقل نموذجي بفاصل ثلاث ساعات وشبكة نحو 45 كم. القيم إقليمية. مؤشر US AQI من المزوّد. لا يثبت الغبار وحده عاصفة.',
      'Hourly samples from three-hourly model data on a roughly 45 km grid. Regional forecasts. US AQI supplied by the provider. Dust alone cannot establish a storm.'))
    credit(canvas)
    const sources=el(canvas,'details','compare-sources')
    el(sources,'summary','',t('أوقات الجلب ونقاط شبكة الهواء','Retrieval times and air grid points'))
    for(const a of [primary,...others.map(d=>d.air)]){
      const line=note(sources,[city(a.location),'⁦'+a.location.lat+', '+a.location.lon+'⁩',a.location.zone,
        t('الشبكة ','Grid ')+'⁦'+a.grid.join(', ')+'⁩',t('جُلب ','Retrieved ')+when(a.retrieved,a.location),
        freshness(a,now)==='stale'?word('stale'):''].filter(Boolean).join(' · '))
      origin(line,a,'Forecast','Interpolated')
    }
  }
  show()
}
function editFavorite(root,loc,i){
  const panel=el(root,'details','nickname')
  const labelText=()=>localName(loc)?t('الاسم المحلي · ','Local label · ')+'⁨'+localName(loc)+'⁩':t('تسمية هذا المكان','Label this place')
  const open=el(panel,'summary','',labelText())
  const form=el(panel,'form','nickname-form')
  const field=el(form,'input','nickname-input')
  field.dir='auto';field.autocomplete='off';field.maxLength=64;field.spellcheck=false
  field.value=localName(loc)||''
  field.placeholder=t('مثل المنزل أو المكتب','e.g. Home or Office')
  label(field,t('اسم محلي لـ','Local label for ')+city(loc))
  const description=note(panel,t('حتى 32 حرفًا. يظهر الاسم على هذا الجهاز فقط. تجنّب كتابة معلومات حساسة.','Up to 32 characters. Displayed only on this device. Avoid sensitive information.'))
  description.id='alias-help-'+i
  field.setAttribute('aria-describedby',description.id)
  const save=el(form,'button','primary',t('حفظ','Save'))
  save.type='submit'
  const clear=button(form,t('إزالة الاسم','Remove label'),()=>apply(null),'soft clear-nickname')
  clear.disabled=!localName(loc)
  const result=el(panel,'div','note')
  result.setAttribute('role','status')
  function apply(value){
    if(!panel.isConnected||!same(loc,s.favorites[i]))return
    if(localTerm(s,$('query').value))$('query').value=''
    if(value)s.nicknames[identity(loc)]=value
    else delete s.nicknames[identity(loc)]
    field.value=value||''
    field.removeAttribute('aria-invalid')
    persist();dismiss();navigate();status()
    result.textContent=failed?t('تغيير لهذه الجلسة فقط.','Session only.'):value?t('حُفظ الاسم محليًا.','Label saved on this device.'):t('أُزيل الاسم.','Label removed.')
    clear.disabled=!value
    open.textContent=labelText()
    open.focus({preventScroll:true})
  }
  form.onsubmit=e=>{
    e.preventDefault()
    const value=nickname(field.value)
    if(value)apply(value)
    else{
      field.setAttribute('aria-invalid','true')
      result.textContent=t('اكتب اسمًا مختصرًا بالحروف والأرقام دون رموز خاصة.','Enter a short label with letters or numbers, without special symbols.')
      field.focus()
    }
  }
  panel.onkeydown=e=>{
    if(e.key==='Escape'&&panel.open){
      panel.open=false;field.value=localName(loc)||'';field.removeAttribute('aria-invalid')
      open.focus({preventScroll:true})
    }
  }
}
function cities(root,data) {
  const list=el(root,'section','panel')
  const top=el(list,'div','bar')
  heading(top,t('المفضلة','Favorites')+' · '+s.favorites.length+'/6','star')
  button(top,saved()?t('أزل المدينة الحالية','Remove current'):t('احفظ المدينة الحالية','Save current'),saveHere,'soft').disabled=cache.reader
  const coord=el(list,'form','coord')
  coord.hidden=s.networkPaused
  const input=el(coord,'input')
  input.placeholder='33.34, 44.40'
  input.dir='ltr';input.maxLength=60;input.required=true
  label(input,word('coords'))
  el(coord,'button','primary',t('افتح الإحداثيات','Open coordinates'))
  coord.onsubmit=e=>{e.preventDefault();$('query').value=input.value;submit(true)}
  if(!s.networkPaused&&!/Android/i.test(navigator.userAgent)&&navigator.geolocation) {
    button(list,t('استخدم موقعي لمرة واحدة','Use my location once'),locate,'soft locate','bearing')
    note(list,t('يُطلب إذنك أولًا. تُقرّب الإحداثيات إلى منزلتين وتُرسل للمزود وتُحفظ محليًا.','After permission, coordinates rounded to two decimals are sent to the provider and saved locally.'))
  }
  s.favorites.forEach((loc,i)=>{
    const row=el(list,'div','savedRow')
    const d=same(loc,s.city)?data:cache.snapshot(forecast,loc)
    const b=button(row,city(loc)+' · '+country(loc),()=>choose(loc),'location')
    el(b,'small','',d?[temp(d.current.c,true),rowName(d.current),when(d.current.time,loc),freshness(d,Date.now())==='stale'?word('stale'):word('local')].join(' · '):loc.zone)
    el(b,'small','city-clock',t('الوقت المحلي · ','Local time · ')+when(Date.now(),loc)).dataset.index=i
    if(cache.reader)return
    for(const direction of [-1,1]){
      const btn=button(row,direction<0?'↑':'↓',()=>change('favorites',move(s.favorites,i,direction)),'move')
      label(btn,direction<0?t('رفع','Move up'):t('خفض','Move down'))
      btn.disabled=!s.favorites[i+direction]
    }
    label(button(row,'',()=>{resetComparison();change('favorites',s.favorites.filter(p=>!same(loc,p)))},'remove','trash'),t('إزالة من المفضلة','Remove favorite'))
    editFavorite(list,loc,i)
  })
  if(s.recent.length) {
    heading(list,t('آخر المواقع','Recent locations'),'clock')
    const recent=el(list,'div','row')
    for(const p of s.recent)button(recent,city(p)+' · '+country(p),()=>choose(p),'soft')
    recentClearButton(recent)
  }
  compareActions(root)
  if(data&&comparisons().length)comparisonPlot(root)
}

const selected={}
// Recent places are an explicit list, separate from the current city and snapshots.
// A failed write must never be presented as a successful preference or erasure.
function canChangeRecent(){
  return !clearing&&!locked&&!cache.reader&&!cache.retired&&!cache.settingsBlocked
}
function applyRecent(next){
  if(!canChangeRecent())return false
  if(!cache.write('settings',next)){
    failed=true
    popup=t('تعذّر حفظ التغيير. بقيت قائمة المواقع كما كانت.','Change not saved. Recent places are unchanged.')
    status()
    return false
  }
  failed=false
  s.rememberRecent=next.rememberRecent
  s.recent=next.recent
  return true
}
function changeRecentSaving(enabled){
  if(typeof enabled!=='boolean'||!applyRecent({...s,rememberRecent:enabled}))return false
  popup=enabled?t('سيُضاف ما تفتحه إلى آخر المواقع.','New selections will appear in Recent locations.'):
    t('توقف حفظ مواقع جديدة. بقيت القائمة السابقة.','New selections will stay out of the list. Existing entries remain.')
  status()
  return true
}
function clearRecent(){
  const dialog=$('confirm'),accept=$('accept')
  if(!canChangeRecent()||!s.recent.length||dialog.open)return
  const initial=s.recent
  text('question',t('مسح قائمة آخر المواقع؟','Clear recent locations?'))
  text('explain',t('ستبقى المدينة الحالية والمفضلة والتسميات وقواعد المتابعة والتوقعات المحفوظة. لا يتغير خيار حفظ المواقع الجديدة.',
    'The active location, favourites, local labels, watch rules and saved forecasts will stay. This leaves your history preference unchanged.'))
  text('accept',t('مسح القائمة فقط','Clear list only'))
  accept.disabled=false
  const confirmRecent=()=>{
    if(!dialog.open||accept.onclick!==confirmRecent)return
    accept.onclick=null
    if(initial!==s.recent||!canChangeRecent()){dialog.close();return}
    if(!applyRecent({...s,recent:[]})){dialog.close();return}
    dismiss();$('query').value=''
    dialog.close()
    popup=t('مُسحت قائمة آخر المواقع.','Recent locations cleared.')
    render()
    document.querySelector('.recent-setting input,.savedRow button,.coord button')?.focus({preventScroll:true})
  }
  accept.onclick=confirmRecent
  dialog.showModal()
  $('cancel')?.focus?.({preventScroll:true})
}
function recentClearButton(parent){
  const btn=button(parent,t('مسح آخر المواقع','Clear recent locations'),clearRecent,'soft clear-recent','trash')
  btn.disabled=!s.recent.length||!canChangeRecent()
  return btn
}
function clearData(all){
  text('question',all?t('مسح جميع بيانات هذا الإصدار؟','Clear all data for this version?'):t('مسح التوقعات المحفوظة؟','Clear cached forecasts?'))
  text('explain',all?t('ستُحذف المواقع والإعدادات وبيانات الطقس والهواء. يعود التطبيق إلى بغداد وينتظر اختيار الاتصال من جديد.','Locations, settings and weather snapshots will be erased. The app returns to Baghdad and waits for a new connection choice.'):t('ستبقى الإعدادات والمدن. سيحتاج التحديث التالي إلى اتصال.','Locations and preferences will stay. The next update needs a connection.'))
  text('accept',t('تأكيد المسح','Confirm deletion'))
  const confirmErase=async()=>{
    if(clearing||locked||cache.retired||!$('confirm').open||$('accept').onclick!==confirmErase)return
    clearing=true;resetRecovery();dismiss()
    $('accept').disabled=true
    try{
      if(all){
        loadWeather.cancel?.()
        loadAir.cancel?.()
        resetComparison()
        s.networkPaused=true
        s.connectionChosen=false
        if(!cache.revokeOnline())throw Error('revocation')
      }
      if(current.busy||pollution.busy||comparing)throw Error('busy')
      await (await import('./updates.js')).clearCycles(()=>!cache.retired)
      if(cache.retired)return
      ;(await import('./grid-data.js')).clearBundledGrid()
      if(!cache.clear(all))throw Error('storage')
      clearHistory()
      delete current.previous
    }catch{
      if(all&&!cache.retired){
        cache.holdAfterReset()
        resetComparison()
        s=preferences({networkPaused:true,connectionChosen:false,privacySearch:true})
        current={};pollution={}
        $('query').value=''
        controls()
      }
      popup=t('لم يكتمل المسح.','Clearing was incomplete.')
      if(all&&!cache.retired)render()
      else status()
      return
    }
    finally{if(!cache.retired){clearing=false;$('accept').disabled=false;$('confirm').close()}}
    resetComparison();dismiss()
    if(all){
      if(cache.write('reset',true))cache.clear(false)
      s=cache.loadSettings();current={}; pollution={};controls()
      $('report').hidden=true
      $('query').value=''
      for(const key of ['city','degree','zone','hero-range','hours','days','brief','sky','times','airPeek','quick','feels','condition','conditions','sun'])$(key).replaceChildren()
    }
    popup=t('تم مسح البيانات المختارة.','Selected data cleared.')
    if(all)failed=false
    render()
  }
  $('accept').onclick=confirmErase
  $('confirm').showModal()
}
function aboutLinks(){
  for(const open of document.querySelectorAll('.app-about')){
    open.innerHTML='<svg class="lineicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.25"/><path d="M12 11v5m0-9v.3"/></svg>'
    el(open,'span','',t('حول التطبيق','About'))
    open.setAttribute('aria-haspopup','dialog')
    open.setAttribute('aria-controls','identity-page')
    open.onclick=()=>showIdentity(open)
  }
}
function showIdentity(open){
    const d=$('identity-page')
    d.replaceChildren()
    const top=el(d,'div','id-top')
    el(top,'span','',t('حول التطبيق','About this app')).id='identity-title'
    const close=button(top,t('إغلاق','Close'),()=>d.close(),'id-close')
    close.id='identity-close'
    const hero=el(d,'div','id-sky')
    const mark=el(hero,'div','id-symbol')
    mark.innerHTML=glyph('cloud')
    const title=el(hero,'h2','','Weather Intelligence')
    title.dir='ltr'
    el(hero,'bdi','','v0.4.0-alpha.1  ·  R11a11  /  '+(/Android/i.test(navigator.userAgent)?'Android · 17':'Windows · 0.4.0.19')).dir='ltr'
    const body=el(d,'div','id-body')
    const owner=el(body,'div','id-owner')
    // Provisional seal from the owner's example, confined to About.
    const seal=el(owner,'span','mk-mark')
    seal.setAttribute('aria-hidden','true')
    seal.innerHTML="<svg viewBox=\"0 0 96 96\" focusable=\"false\"><circle cx=\"48\" cy=\"48\" r=\"47\" fill=\"#FAF3E5\"/><circle cx=\"48\" cy=\"48\" r=\"43\" fill=\"none\" stroke=\"#997441\" stroke-width=\"2\"/><path fill=\"#342B29\" d=\"M15 67v-2h4V31h-4v-2h12l12 28 11-28h12v2h-4v34h4v2H46v-2h5V36L38 68h-2L22 36v29h5v2Z\"/><path fill=\"#986932\" d=\"M59 48 74 31h-5v-2h12v2h-3L64 46l14 19h3v2H67v-2h3L59 50Z\"/><path d=\"m48 12 3.5 5-3.5 5-3.5-5zm0 62 3.5 5-3.5 5-3.5-5z\" fill=\"#986932\"/></svg>"
    el(owner,'span','',t('إنشاء وتطوير','Created & Developed by'))
    el(owner,'strong','',t('مراد عدنان خيون','Murad Adnan Khayoon'))
    const alternate=el(owner,'bdi','mk-other',t('Murad Adnan Khayoon','مراد عدنان خيون'))
    alternate.dir=t('ltr','rtl')
    el(owner,'div','mk-role',t('المؤسس والمطوّر','Founder & Developer'))
    const profile=el(owner,'div','id-links')
    el(profile,'bdi','','Mesopotamia Systems').dir='ltr'
    const gh=el(profile,'a','','GitHub / MURAD135 ↗')
    gh.href='https://github.com/MURAD135'
    gh.dir='ltr'
    gh.rel='noreferrer noopener'
    gh.setAttribute('aria-label',t('فتح حساب MURAD135 في المتصفح','Open MURAD135 on GitHub in your browser'))
    function section(name,description){
      const n=el(body,'section')
      el(n,'h3','',name)
      el(n,'p','',description)
      return n
    }
    const mobile=/Android/i.test(navigator.userAgent)
    section(t('الخصوصية','Privacy'),t(
      'تُحفظ المدن والأسماء المحلية واللقطات وحدود المتابعة ومركز الخريطة بعد السحب على هذا الجهاز. يمكنك مسحها من الضبط. يتلقى Open-Meteo إحداثيات المدينة، ويتلقى عبارات البحث عند السماح ببحث الأسماء عبر الإنترنت. عند طلب رحلة يتلقى إحداثيات نقاطها معًا وبالترتيب. يبقى موعد الانطلاق والسرعة على الجهاز. ',
      'Cities, local labels, snapshots, watch limits and the map centre after panning stay on this device. Clear them in Preferences. Open-Meteo receives city coordinates and, when name search is enabled online, your submitted search terms. Submitting a route sends the ordered waypoints together. Departure and speed stay on this device. ')+
      (mobile?t('تحديد موقع الجهاز معطّل على Android.','Device location is disabled on Android.'):t('يتطلب تحديد موقع الجهاز إذنك.','Device location requires permission.')))
    el(body.lastChild,'p','',t(
      'تجري مقارنة النقطتين على الجهاز. يرسل زر طلب توقّع النقطة إحداثيات المؤشر المعروضة على الزر إلى Open-Meteo. يُضاف الموقع إلى القائمة الأخيرة بعد نجاح الطلب إذا فعّلت حفظها.',
      'Two-point comparisons run locally. Request point forecast sends the coordinates shown on the button to Open-Meteo. A successful lookup can add the point to recent places if you opt in.'))
    el(body.lastChild,'p','',t(
      'يبدأ الملف الجديد دون طلبات طقس حتى تختار الاتصال. بعد التفعيل قد يُعاد إرسال إحداثيات المدينة عند الفتح أو التحديث أو عودة الاتصال. إخفاء الاقتراحات لا يمسح المدن. يطلب الأطلس حقولًا لنطاقات ثابتة من NOAA عبر NOMADS.',
      'A new profile waits for you to enable requests. Once enabled, opening the app, refreshing or reconnecting can resend the selected coordinates. Hiding suggestions retains saved places. The atlas requests fixed grid areas from NOAA via NOMADS.'))
    el(body.lastChild,'p','',t(
      'تُطابق تسميات المفضلة على الجهاز. يوقف خيار الخصوصية طلبات الطقس والبحث الجديدة. قد تكتمل طلبات سابقة. النافذة الإضافية تعرض المحتوى المحفوظ فقط. عند تعذّر قراءة الإعدادات يتوقّف الاتصال تلقائيًا.',
      'Favorite labels are matched on this device. Pausing stops new weather and search requests. Earlier requests may finish. A second window displays saved content only. Requests pause if settings cannot be read.'))
    el(body.lastChild,'p','',t(
      'يمكنك إبقاء البحث بأسماء المدن على الجهاز من الضبط. عند الاتصال تُرسل إحداثيات الأماكن التي تطلب طقسها، حتى إذا كان البحث بالأسماء محليًا.',
      'Keep city name searches on this device in Preferences. While online, coordinates are sent for places you request even when names stay local.'))
    if(!mobile)el(body.lastChild,'p','',t(
      'يستخدم هذا الإصدار من Windows ملفًا مستقلًا. يقتصر تغيير الاتصال أو مسح البيانات هنا على هذا الملف ولا يمس النسخ السابقة.',
      'This Windows revision uses its own profile. Changing the connection choice or clearing data here affects only this profile. Older profiles stay intact.'))
    section(t('مصادر البيانات','Data sources'),t('توقعات وتقديرات تجريبية. راجع مركز جودة البيانات لمعرفة الصلاحية والدقة المتاحة.','Experimental forecasts and estimates. Check Data Quality Center for validity times and spatial resolution.'))
    el(body.lastChild,'bdi','','Open-Meteo · GeoNames · NOAA GFS / GEFS-Chem · AWC METAR · CAMS').dir='ltr'
    const l=section(t('التراخيص والإسناد','Licences & attribution'),t('حُوّلت الوحدات وحُسبت الفروق محليًا. تبقى حقوق البيانات والخرائط والمكتبات لأصحابها.','Unit conversions and differences are computed locally. Third-party data, maps and libraries retain their respective rights.'))
    const by=el(l,'a','','Open-Meteo · GeoNames / CC BY 4.0')
    by.href='https://creativecommons.org/licenses/by/4.0/'
    by.dir='ltr'
    const more=el(l,'details')
    el(more,'summary','',t('الخط والخرائط ومكونات التشغيل','Font, maps and runtime'))
    el(more,'p','','Vazirmatn · SIL OFL 1.1  /  Natural Earth 5.1.2 · Public domain')
    el(more,'p','',/Android/i.test(navigator.userAgent)?'AndroidX · Apache 2.0  /  Android System WebView':'Microsoft WebView2 SDK · LICENSE.txt & NOTICE.txt')
    if(/Android/i.test(navigator.userAgent)){
      const license=el(more,'details')
      el(license,'summary','',t('نص تراخيص Android','Android licence text'))
      license.ontoggle=async()=>{
        if(!license.open||license.querySelector('pre'))return
        const body=el(license,'pre','',word('loading'))
        body.dir='ltr'
        try{
          body.textContent=await localNotices()
        }catch{body.textContent=t('تعذر فتح نص الترخيص.','Licence text unavailable.')}
      }
    }
    section(t('خصوصية الطلبات','Request privacy'),t('قد يحتفظ Open-Meteo بسجلات طلبات تشمل الإحداثيات لمدة تصل إلى 90 يومًا. المسح هنا يخص جهازك فقط.','Open-Meteo may keep logs including coordinates for up to 90 days. Clearing data here applies to this device only.'))
    const terms=section(t('شروط التجربة','Evaluation terms'),t('نسخة اختبار شخصية غير تجارية. لا تعتمد عليها لخدمات الطوارئ.','Private non-commercial evaluation. Do not rely on it for emergency warnings.'))
    el(terms,'bdi','','Open-Meteo · CC BY 4.0')
    const foot=el(body,'div','id-rights')
    el(foot,'bdi','','© 2026 Murad Adnan Khayoon').dir='ltr'
    el(foot,'div','',t('حقوق النشر © 2026 مراد عدنان خيون للأجزاء الأصلية المملوكة فقط.','Applies only to original, owned portions.'))
    d.onclose=()=>{
      if(d.open)return
      d.replaceChildren()
      const target=open.offsetWidth?open:[...document.querySelectorAll('.app-about')].find(b=>b.offsetWidth)
      target?.focus({preventScroll:true})
    }
    d.showModal()
    d.scrollTop=0
    close.focus({preventScroll:true})
}
// The decision is scoped to this writable profile. Never reuse a detached button
// after navigation, a settings reset, window handover or a second activation.
function changeLocalNamesOnly(enabled,control){
  if(typeof enabled!=='boolean'||!control?.isConnected||control.disabled||control.checked!==enabled||
     enabled===s.localNamesOnly||clearing||locked||cache.reader||cache.retired||cache.settingsBlocked||
     cache.resetFailed||page!=='settings'||control!==document.querySelector('.local-names-setting input'))return false
  dismiss()
  $('query').value=''
  const stored=cache.setLocalNamesOnly({...s,localNamesOnly:enabled})
  if(stored||enabled)s.localNamesOnly=enabled
  failed=!stored
  popup=stored?'':nameSaveNotice()
  controls()
  render()
  const current=document.querySelector('.local-names-setting input')
  current?.focus({preventScroll:true})
  if(!stored)current?.scrollIntoView?.({block:'center',behavior:'instant'})
  return stored
}
function nameSaveNotice(){
  if(cache.nameSaveError==='unconfirmed')return t(
    'تعذّر تأكيد الإعداد المحفوظ. يبقى البحث بالأسماء محليًا الآن. تحقّق من الإعداد بعد إعادة الفتح.',
    'Could not verify the saved choice. Names stay local for now. Check the setting when you reopen the app.')
  return cache.nameSaveError==='session'?t(
    'تعذّر حفظ الخيار. تبقى الأسماء على الجهاز لهذه الجلسة. راجع الإعداد عند إعادة الفتح.',
    'Could not save this choice. Names stay local this session. Check this setting when you reopen the app.'):
    t('تعذّر حفظ التغيير. بقي البحث بالأسماء محليًا.','Could not save the change. City name search stays local.')
}

function decideConnection(online,source,first=true){
  if(typeof online!=='boolean'||!source?.isConnected||source.disabled||clearing||
     cache.reader||cache.retired||cache.resetFailed)return false
  if(first){
    if(s.connectionChosen||!s.networkPaused||locked||cache.settingsBlocked)return false
  }else if(!s.connectionChosen||source.checked!==!online||online!==s.networkPaused||
           page!=='settings'||source!==document.querySelector('.pause-setting input'))return false
  dismiss()
  $('query').value=''
  resetComparison()
  const temporary=cache.settingsBlocked
  if(!online)cache.revokeOnline()
  s.connectionChosen=true
  s.networkPaused=!online
  if(!temporary)persist()
  if(online&&((!temporary&&failed)||!cache.grantOnline())){
    s.connectionChosen=!first
    s.networkPaused=true
    cache.revokeOnline()
    if(!temporary&&!failed)persist()
    failed=true
    popup=t('تعذّر حفظ الاختيار. بقي الاتصال متوقفًا.','Could not save this choice. Requests remain paused.')
    status()
    return false
  }
  controls()
  update(false)
  return true
}
function connectionPanel(root){
  const box=el(root,'section','connection-panel')
  box.setAttribute('aria-labelledby','connection-title')
  const head=el(box,'div','connection-heading')
  const icon=el(head,'span','connection-emblem')
  icon.innerHTML=glyph('cloud')
  const caption=el(head,'div','connection-caption')
  const tag=el(caption,'p','connection-site')
  el(tag,'span','',t('الموقع المحدّد','Selected place'))
  el(tag,'bdi','',city(s.city))
  const title=el(caption,'h2','',t('كيف تريد عرض الطقس؟','Online or offline weather?'))
  title.id='connection-title'
  const body=el(box,'div','connection-message')
  el(body,'p','',s.localNamesOnly||cache.settingsBlocked?t(
    'عند الاتصال تبقى أسماء البحث محلية. يتلقى Open-Meteo إحداثيات الموقع للتوقعات وجودة الهواء ونقاط الرحلة عند طلبها.',
    'Name searches stay local. Online, Open-Meteo receives coordinates for the forecast and air quality, plus route points you submit.'):t('عند الاتصال، يتلقى Open-Meteo إحداثيات الموقع للتوقعات وجودة الهواء، وأسماء المدن عند البحث، ونقاط الرحلة عند طلبها.',
    'Online, Open-Meteo receives the selected coordinates for forecasts and air quality, city searches and any route points you submit.'))
  el(body,'p','',t('دون اتصال، يمكنك استكشاف الخريطة المؤرّخة وأي توقعات محفوظة. غيّر اختيارك من الإعدادات.',
    'Offline, explore the archived map and any saved forecasts. Change this choice in Settings.'))
  const actions=el(box,'div','connection-actions')
  function select(online,source){
    if(!decideConnection(online,source))return
    const focus=page==='settings'?document.querySelector('.pause-setting input'):
      (online?$('query'):document.querySelector('#welcome .offline-map')||$('query'))
    focus?.focus({preventScroll:true})
    focus?.scrollIntoView({block:'nearest',behavior:'instant'})
  }
  const local=button(actions,t('البقاء دون اتصال','Stay offline'),()=>select(false,local),'soft connection-offline','map')
  const online=button(actions,t('الاتصال وعرض الطقس','Enable online weather'),()=>select(true,online),'soft connection-online','refresh')
  const details=el(box,'details','connection-details')
  el(details,'summary','',t('الخصوصية ومصادر البيانات','Privacy and data sources'))
  el(details,'p','',t('تُحفظ المدينة وتفضيلاتك على هذا الجهاز. لا نطلب موقع الجهاز تلقائيًا. تسجيل آخر المواقع متوقف افتراضيًا.',
    'This device stores the selected place and preferences. No automatic device location request. Recent locations are off by default.'))
  el(details,'p','',t('يمكن أن تتضمن سجلات Open-Meteo إحداثيات لمدة تصل إلى 90 يومًا. تستقبل NOAA طلبات الخرائط المتصلة لمناطق محددة. قد يرى المزوّدون عنوان الإنترنت.',
    'Open-Meteo logs can contain coordinates for up to 90 days. NOAA receives online map requests for fixed areas. Providers can see your IP address.'))
  el(details,'p','',t('يسري الاختيار على هذا الملف. يمكنك إبقاء البحث بأسماء المدن محليًا من الضبط. لا يشمل القرار الروابط الخارجية أو اتصالات النظام. للاستخدام التجريبي الشخصي فقط.',
    'This choice applies to this profile. Keep city name searches local in Preferences. System traffic and external links are separate. For private evaluation only.'))
}
function settings(root){
  if(!s.connectionChosen&&!cache.reader&&!cache.settingsBlocked)connectionPanel(root)
  quality(root,s.ar,s.city,current.data,pollution.data,city(s.city))
  const duo=el(root,'div','duo')
  const setup=el(duo,'section','panel preference-panel')
  heading(setup,t('العرض والتحديث','Display & updates'),'settings')
  function setting(title,key){
    const row=el(setup,'label','setting')
    if(key)row.dataset.pref=key
    el(row,'span','',title)
    return row
  }
  for(const [k,title,values] of [
    ['ar',t('اللغة','Language'),[[true,'العربية'],[false,'English']]],
    ['theme',t('المظهر','Theme'),[...$('theme').options].map(x=>[x.value,x.text])],
    ['imperial',t('الوحدات','Units'),[[false,'°C · km/h'],[true,'°F · mph']]],
    ['cityWind',t('رياح المدن ورسومها','City wind & charts'),[['auto',t('تلقائي','Auto')],...['km/h','mph','m/s','kt'].map(v=>[v,v])]],
    ['interval',t('التحديث','Refresh'),[0,15,30,60,120].map(v=>[v,v?v+t(' دقيقة',' min'):t('يدوي','Manual')])]
  ]){
    const choice=chooseOption(setting(title,k),values,s[k],v=>change(k,values.find(([key])=>String(key)===v)[0]),title)
    if(k==='imperial')choice.dir='ltr'
    if(k==='interval'&&locked)choice.disabled=true
  }
  function toggle(row,on,fn) {
    const c=el(row,'input');c.type='checkbox';c.checked=on;c.onchange=()=>fn(c.checked,c)
    if(row.dataset.pref)c.setAttribute('role','switch')
  }
  for(const [k,title] of [['advanced',t('الوضع المتقدم','Advanced')],['compact',t('عرض مكثف','Compact layout')],['reduced',t('تقليل الحركة','Reduce motion')]])
    toggle(setting(title,k),s[k],v=>change(k,v))
  if(cache.reader){
    note(setup,word(cache.viewNotice))
  }else if(cache.resetFailed){
    badge(setup,t('لم يكتمل المسح. توقفت الطلبات وحفظ التغييرات. أعد محاولة مسح جميع البيانات قبل الإغلاق.',
      'Clearing was incomplete. Requests and saving are paused. Retry Clear all data before closing.'))
  }else if(cache.settingsBlocked){
    const reason=s.networkPaused?t('توقفت الطلبات لتعذّر قراءة إعداداتك. يمكنك استئناف الطقس لهذه الجلسة.',
      'Requests paused because settings could not be read. Weather can resume for this session.'):
      t('طلبات الطقس مفعّلة لهذه الجلسة فقط.','Weather requests are on for this session only.')
    const retry=locked?t('أعد فتح التطبيق بعد استعادة التخزين المحلي.','Reopen the app when local storage is available.'):
      t('أعد محاولة القراءة، أو امسح جميع البيانات إذا أردت البدء من جديد.','Retry reading, or clear all data to start over.')
    badge(setup,[reason,t('يبقى البحث بالأسماء معطّلًا لحماية تسمياتك.','Name search stays off to protect local labels.'),retry].join(' '))
    button(setup,t('إعادة فتح التطبيق وقراءة الإعدادات','Reopen and read settings'),()=>location.reload(),'soft retry-settings')
  }
  const pause=setting(t('إيقاف طلبات الطقس والبحث','Pause weather and search requests'),'networkPaused')
  pause.classList.add('pause-setting')
  toggle(pause,s.networkPaused,(v,c)=>{
    if(!decideConnection(!v,c,false)){c.checked=s.networkPaused;return}
    document.querySelector('.pause-setting input')?.focus({preventScroll:true})
  })
  if(cache.reader||!s.connectionChosen)pause.querySelector('input').disabled=true
  if(s.connectionChosen&&s.networkPaused&&!cache.reader)note(setup,s.localNamesOnly||cache.settingsBlocked?t(
    'عند الاستئناف تبقى أسماء البحث محلية. يتلقى Open-Meteo إحداثيات المدينة للطقس والهواء، ونقاط الرحلة عند طلبها.',
    'On resume, name searches stay local. Open-Meteo receives coordinates for weather and air quality, plus route points you submit.'):t(
    'عند الاستئناف يتلقى Open-Meteo إحداثيات المدينة للطقس والهواء، وأسماء المدن ونقاط الرحلة عند طلبها.',
    'On resume, Open-Meteo receives city coordinates for weather and air quality, plus searches and route points you submit.'))
  if(!cache.reader&&failed&&s.networkPaused)note(setup,t('تعذّر حفظ الإيقاف. قد تعود الإعدادات السابقة بعد إغلاق التطبيق.','Could not save the pause. Earlier settings may return when you reopen the app.'))
  if(!cache.reader&&!cache.settingsBlocked)note(setup,t('يستمر الإيقاف بعد إعادة الفتح عند نجاح الحفظ. تبقى اللقطات بعمرها الأصلي والخريطة المؤرّخة متاحة. قد تكتمل طلبات بدأت سابقًا. لا يشمل الإيقاف الروابط الخارجية أو اتصالات النظام.',
    'When saved, this pause survives restart. Saved forecasts keep their original ages. The archived map remains available. Existing requests may finish. System connections and external links are separate.'))
  const names=setting(t('إبقاء البحث بأسماء المدن على الجهاز','Keep city name searches on this device'),'localNamesOnly')
  names.classList.add('local-names-setting')
  toggle(names,s.localNamesOnly,(v,c)=>{
    if(!changeLocalNamesOnly(v,c))c.checked=s.localNamesOnly
  })
  const input=names.querySelector('input')
  input.disabled=locked||cache.reader||cache.settingsBlocked
  if(cache.nameSaveError)badge(setup,nameSaveNotice()).id='local-names-error'
  const explanation=el(setup,'p','note',t(
    'عند التفعيل، يقتصر البحث بالأسماء على المواقع المحفوظة. عند الاتصال، تظل إحداثيات الموقع والرحلة متاحة للمزوّد، حتى عند إدخالها يدويًا.',
    'When enabled, name searches cover saved places only. While online, the provider still receives coordinates for locations and routes you request, including coordinates you enter.'))
  explanation.id='local-names-note'
  input.setAttribute('aria-describedby',(cache.nameSaveError?'local-names-error ':'')+explanation.id)
  const hideSaved=setting(t('إخفاء اقتراحات المدن المحفوظة أثناء البحث','Hide saved places in search suggestions'),'privacySearch')
  hideSaved.classList.add('saved-search-setting')
  toggle(hideSaved,s.privacySearch,v=>{s.privacySearch=v;dismiss();persist();status()})
  if(cache.reader||cache.settingsBlocked)hideSaved.querySelector('input').disabled=true
  const recent=setting(t('إضافة ما أفتحه إلى آخر المواقع','Add selections to Recent locations'),'rememberRecent')
  recent.classList.add('recent-setting')
  toggle(recent,s.rememberRecent,v=>{
    if(!changeRecentSaving(v))recent.querySelector('input').checked=s.rememberRecent
  })
  recent.querySelector('input').disabled=!canChangeRecent()
  note(setup,t('تضم القائمة حتى ستة مواقع. إيقاف الإضافة يُبقي القائمة السابقة. تُحفظ المدينة الحالية والتوقعات بشكل منفصل.',
    'Keep up to six places. Turning this off preserves the list. Your active location and forecast cache are stored separately.'))
  const history=el(setup,'div','row recent-actions')
  recentClearButton(history)
  el(history,'span','note',t('في القائمة ','In the list ')+s.recent.length)
  if(ticksAvailable){
    toggle(setting(t('اهتزاز عند تحريك المؤشرات','Haptic feedback on sliders'),'haptics'),s.haptics,v=>{s.haptics=v;persist();status()})
    note(setup,t('لمسات خفيفة عند تغيير الوقت أو مسارات الرياح، حسب دعم الجهاز وإعداداته.','Light ticks for time and wind trail changes, subject to device support and system settings.'))
  }
  if(!locked&&!s.networkPaused)note(setup,t('التحديث التلقائي للموقع الحالي فقط أثناء ظهور النافذة.','Auto-refresh runs for the active location while visible.'))
  toggle(setting(t('تنسيق 12 ساعة للمدينة','12-hour city clock'),'hour12'),s.hour12,v=>change('hour12',v))
  note(setup,t('وحدة رياح المدن تشمل نقاطها. للشبكات والمختبر وحدات مستقلة تظهر بجانب القيم.','City wind includes point maps. Grids and lab show their own units beside values.'))
  const order=el(duo,'section','panel')
  heading(order,t('ترتيب بطاقات الرئيسية','Dashboard order'),'home')
  const keys=s.order.filter(k=>k!=='summary')
  keys.forEach((k,i)=>{
    const row=el(order,'div','savedRow')
    el(row,'span','location',word(k))
    for(const dir of [-1,1]){
      const b=button(row,dir===-1?'↑':'↓',()=>change('order',['summary',...move(keys,i,dir)]),'move')
      label(b,word(k)+' · '+(dir<0?t('رفع','Up'):t('خفض','Down')))
      b.disabled=!keys[i+dir]
    }
  })
  button(order,word('cities'),()=>go('cities'),'soft','cities')
  button(order,t('استعادة ترتيب البطاقات','Reset card order'),()=>change('order',preferences().order),'soft')
  watchSettings(root)
  const variables=el(root,'section','panel')
  heading(variables,t('مؤشرات الملخص وتفاصيل الوضع المتقدم','Quick readings & advanced details'),'gauge')
  const checks=el(variables,'div','checks')
  for(const k of fields){
    const row=el(checks,'label','setting')
    el(row,'span','',word(k))
    toggle(row,!s.hide.includes(k),show=>{s.hide=show?s.hide.filter(v=>v!==k):[...s.hide,k];persist();status()})
  }
  const diag=el(root,'section','panel')
  heading(diag,t('التخزين والتشخيص','Storage & diagnostics'),'clock')
  note(diag,'Weather Intelligence · v0.4.0-alpha.1 · WebView · Vazirmatn (OFL 1.1) · Natural Earth 5.1.2')
  const bytes=cache.bytes()
  note(diag,[t('حجم التوقعات','Snapshots'),bytes==null?'—':Math.ceil(bytes/1024)+' KiB / 1024 KiB',
    t('طلبات الجلسة','Session requests'),requests,current.error?word(current.error):'',pollution.error?word(pollution.error):''].filter(v=>v!=='').join(' · '))
  const row=el(diag,'div','row')
  for(const all of [false,true])button(row,all?t('مسح جميع البيانات','Clear all data'):t('مسح التوقعات','Clear snapshots'),()=>clearData(all),all?'remove':'soft').disabled=locked||comparing||!!current.busy||!!pollution.busy
  if(comparing||current.busy||pollution.busy)note(diag,word('loading'))
}
function metadata(data){
  for(const [name,report] of [['Open-Meteo',data],['CAMS',valid(pollution)]])
    logSource(name,report?.retrieved,report?(freshness(report,Date.now())==='recent'?'Estimated':'Stale'):'Unavailable')
  const root=$('metadata')
  root.replaceChildren()
  if(data) {
    note(root,'Open-Meteo · best_match · '+when(data.current.time)+' · '+s.city.zone)
    note(root,t('إحداثيات الموقع ثم خلية النموذج','Location then model grid')+' · ⁦'+[s.city.lat,s.city.lon].join(', ')+' → '+data.grid.join(', ')+'⁩')
  }
  note(root,t('هذه تقديرات عددية قد تتغير. دقة الشبكة ووقت تشغيل النموذج وهامش الخطأ غير محددة في الاستجابة. تتبع المجاميع اليومية حدود اليوم لدى المزوّد. الأوقات محلية للمدينة.','Numerical estimates can change. Grid resolution, run time and uncertainty are unspecified. Daily totals follow provider boundaries. All times refer to the selected city.'))
  note(root,t('تُحوّل الوحدات وتُستخلص الملخصات محليًا. الشرطة تعني غياب القيمة. الحدود تقريبية من Natural Earth. خريطة الشبكة إقليمية مؤرخة ومستقلة عن توقعات المدن.','Units and insights calculated locally. Dashes indicate missing values. Generalised Natural Earth boundaries. The dated regional grid is independent of point forecasts.'))
  credit(root)
}
function explore(root,data){
  const bar=el(root,'div','mode-bar')
  const live=button(bar,t('الأطلس المتجدد','GFS atlas'),()=>{pointMode=false;atlasMode=true;selected.atlasProfile='W';render()},'atlas-mode')
  live.setAttribute('aria-pressed',String(atlasMode))
  for(const [point,title] of [[false,t('الشبكة الإقليمية','Regional grid')],[true,t('نقاط المدن','City points')]]){
    const b=button(bar,title,()=>{if(atlasMode||pointMode!==point){atlasMode=false;pointMode=point;render()}},point?'point-mode':'grid-mode')
    b.setAttribute('aria-pressed',String(!atlasMode&&point===pointMode))
  }
  if(pointMode)return
  const state=el(bar,'small','',t('جارٍ فحص ملفات التوقع…','Checking forecast files…'))
  const control=new AbortController(), signal=control.signal
  stopPage=()=>control.abort()
  if(atlasMode){
    const show=(atlas,carry)=>{
      if(signal.aborted)return
      state.remove()
      const stop=atlas(root,{initialProfile:selected.atlasProfile,
        // A running atlas must recheck the same permission before each batch.
        get readOnly(){return locked||s.networkPaused||!cache.permitsRequests()},
        data:data||{location:s.city},ar:s.ar,imperial:s.imperial,onCoordinate:s.networkPaused||cache.reader||!cache.permitsRequests()?null:coords,favorites:s.favorites,
        prefs:s.mapPrefs,save:obj=>{s.mapPrefs=obj;persist()},reduced:s.reduced},carry)
      stopPage=()=>{control.abort();stop()}
      stopPage.take=()=>({atlas,carry:stop.take()})
    }
    const failed=()=>{
      if(!signal.aborted){
        state.textContent=t('تعذر فتح الأطلس','Atlas unavailable')
        if(!state.isConnected)bar.append(state)
      }
    }
    const view=selected.presentation?.map
    if(view?.atlas){
      try{show(view.atlas,view.carry)}catch{failed()}
    }else import('./atlas.js').then(({atlas})=>show(atlas)).catch(failed)
    return
  }
  const selection=selected.presentation?.map?.fixed
  if(selection)stopPage.take=()=>({fixed:selection})
  Promise.all([import('./explorer.js'),import('./grid-data.js').then(async m=>{
    const grid=await (window.__wiCacheTrial===true?m.loadBundledGrid(signal):m.loadGrid(signal))
    return {grid,release:()=>m.releaseRegionalCopy(grid)}
  })]).then(([{renderExplorer},{grid,release}])=>{
    if(signal.aborted)return release()
    const expired=Date.now()>grid.times.at(-1)
    state.textContent=(expired?t('أرشيف','Archive'):t('لقطة ثابتة','Fixed run'))+' · ⁦'+new Date(grid.run).toISOString().slice(0,16).replace('T',' ')+' UTC⁩ · '+t('التحديث للمدينة فقط','Refresh applies to city only')
    const dispose=renderExplorer(el(root,'div','regional'),{grid,data:data||{location:s.city},ar:s.ar,imperial:s.imperial,onCoordinate:s.networkPaused||cache.reader||!cache.permitsRequests()?null:coords,favorites:s.favorites,
      prefs:s.mapPrefs,save:obj=>{s.mapPrefs=obj;persist()},reduced:s.reduced,selection})
    stopPage=()=>{control.abort();dispose();release()}
    stopPage.take=()=>({fixed:dispose.selection?.()})
  }).catch(()=>{if(!signal.aborted)state.textContent=t('تعذر فتح الشبكة. جرّب نقاط المدن.','Regional grid unavailable. Try city points.')})
}
function emptyHome(root){
  const icon=el(root,'span','empty-icon')
  icon.innerHTML=glyph(current.busy?'refresh':'cloud')
  icon.setAttribute('aria-hidden','true')
  el(root,'h1','',city(s.city))
  if(current.busy){note(root,word('loading'));return}
  note(root,t('لا تتوفر توقعات صالحة لهذا الموقع الآن. يمكنك استكشاف خريطة محفوظة دون اتصال.','No usable forecast for this location right now. A saved map is available offline.'))
  const actions=el(root,'div','empty-actions')
  if(!s.networkPaused)button(actions,t('إعادة المحاولة','Try again'),()=>update(true),'primary','refresh')
  button(actions,t('خريطة أرشيفية','Archived map'),()=>go('map'),'soft offline-map','map')
  if(s.networkPaused){
    button(actions,word('settings'),()=>go('settings'),'soft','settings')
    note(root,t('خريطة الأرشيف محفوظة ومؤرّخة، ولا تصف الطقس الحالي.','The bundled map is an archive. It does not describe current weather.'))
    return
  }
  const regional=s.city.lat>=20&&s.city.lat<=44&&s.city.lon>=30&&s.city.lon<=62
  button(actions,t('أطلس NOAA','NOAA atlas'),()=>go('map',{atlas:regional?'R':'W'}),'soft public-map','bearing')
  note(root,t('يبحث الأطلس عبر الإنترنت عن دورة نموذجية من NOAA لشبكة ثابتة. قد يستغرق تحميلها دقيقة أو أكثر.','The atlas checks NOAA online for a fixed-area forecast run. Loading can take a minute or more.'))
  note(root,t('الخريطة الإقليمية لقطة مؤرّخة ولا تصف الطقس الحالي.','The bundled regional map is a dated snapshot, not current weather.'))
}
function render(){
  if(cache.retired)return
  const focusedSetting=page==='settings'&&document.activeElement?.closest?.('label[data-pref]')?.dataset.pref
  const data=valid(current),a=valid(pollution)
  lastAge=ageKey(Date.now())
  if(page==='lab'&&!clearing&&!locked&&!s.networkPaused&&!cache.reader&&
      stopPage.refreshTrip?.({data,city:s.city,location:current.location,ar:s.ar,imperial:s.imperial})){
    status();metadata(data);navigate()
    return
  }
  stopPage();stopPage=()=>{}
  document.querySelector('.map-holder')?._mapObserver?.disconnect()
  for(const root of document.querySelectorAll('.plot-holder'))root._chartObserver?.disconnect()
  $('graph').replaceChildren()
  navigate();status();metadata(data)
  $('report').hidden=!data || page!=='home'
  if($('report').hidden){
    $('consistency').hidden=true;text('consistency','')
    $('hours').onclick=$('hours').onkeydown=$('hour-panel').onkeydown=null
    // home() recreates these sections. Release hidden SVGs, listeners and their captured records.
    for(const id of ['sky','quick','brief','hour-field','hours','hour-panel','days','conditions','sun','airPeek','dayPick'])$(id).replaceChildren()
  }
  const welcome=$('welcome')
  const ask=page==='home'&&!s.connectionChosen&&!cache.reader&&!cache.settingsBlocked
  welcome.hidden=page!=='home'||(!!data&&!ask)
  welcome.classList.toggle('connection-start',ask)
  welcome.replaceChildren()
  if(ask)connectionPanel(welcome)
  else if(!welcome.hidden)emptyHome(welcome)
  const root=$('extra')
  root.replaceChildren()
  root.hidden=page==='home'
  if(page==='home'){if(data)home(data);return}
  pageTitle(root,word(page))
  if(page==='settings'){
    settings(root)
    // A settings change (or a completed provider) can rebuild the entire
    // panel during a key press. Never move focus from another control.
    if(focusedSetting){
      const group=[...root.querySelectorAll('label[data-pref]')].find(row=>row.dataset.pref===focusedSetting)
      const control=group?.querySelector(':is(select,input):enabled')
      if(control){
        control.focus({preventScroll:true})
        const rect=control.getBoundingClientRect()
        const bottom=innerWidth<=900?document.querySelector('aside').getBoundingClientRect().top:innerHeight
        if(rect.top<5||rect.bottom>bottom-5)control.scrollIntoView({block:'center',behavior:'instant'})
      }
    }
    return
  }
  if(page==='cities')return cities(root,data)
  if(page==='air')return airPage(root,a)
  if(page==='map'){explore(root,data);if(!pointMode)return}
  if(!data){badge(root,current.busy?word('loading'):t('حدّث التوقعات أولًا','Refresh forecasts first'));return}
  if(page==='lab'){
    if(s.networkPaused){badge(root,word(cache.reader?cache.viewNotice:'paused'));return}
    let ended=false
    stopPage=()=>{ended=true}
    import('./lab.js').then(({renderLab})=>{
      if(!ended)stopPage=renderLab(root,{data,air:a,ar:s.ar,imperial:s.imperial,get,onCityExpired:render})
    }).catch(()=>{if(!ended)badge(root,word('service'))})
    return
  }
  if(page==='astro'){
    el(root,'small','wi-origin',origin(root,null,'Derived','Experimental'))
    return astro(root,data)
  }
  if(page==='charts'){
    options(root,[['weather',word('hours')],['daily',t('التوقعات اليومية','Daily forecast')]],chartMode,v=>{chartMode=v;render()},word('charts'))
    drawChart(el(root,'section','panel'),chartMode)
  }
  if(page==='map'){
    const m=el(root,'section','panel')
    const holder=el(m,'div','map-holder')
    const attribution=el(m,'div','point-source')
    let previous
    function onSource({key,isAir,source,age}){
      if(previous?.key===key&&previous.source===source&&previous.age===age)return
      previous={key,source,age}
      attribution.replaceChildren()
      attribution.dataset.layer=key
      attribution.dataset.model=source?.model||''
      attribution.dataset.retrieved=source?String(source.retrieved):''
      if(!source)note(attribution,t('لا مصدر صالح لهذه الطبقة عند الموقع المحدد.','No usable source at the selected location for this layer.'))
      if(isAir)credit(attribution)
      else if(source){
        const p=note(attribution,t('توقعات المدن عبر ','City forecasts via '))
        const provider=el(p,'bdi','origin-pair')
        provider.dir='ltr'
        link(provider,'Open-Meteo','https://open-meteo.com/')
        el(provider,'span','',' · best_match')
        el(p,'span','',t(' · اختيار تلقائي. قد يختلف النموذج حسب الموقع.',' · Automatic selection. The model can vary by location.'))
      }
      if(age==='stale')badge(attribution,word('stale')+' · '+(isAir?key==='aqi'?'US AQI':word('dust'):'Open-Meteo'))
    }
    renderMap(holder,{data,air:a,ar:s.ar,imperial:s.imperial,windUnit:s.cityWind,cityLabel:city,
      comparison:comparisons(),onSource,onSelect:choose,onCoordinate:s.networkPaused||cache.reader||!cache.permitsRequests()?null:coords,initialTime:selected.pointTime,
      onTime:time=>{selected.pointTime=time;if(time==null)render()}})
    const layer=holder.querySelector('.wx-layer')
    if(layer){
      layer.addEventListener('change',()=>{selected.layer=layer.value})
      if(selected.layer){layer.value=selected.layer;layer.dispatchEvent(new Event('change'))}
    }
    compareActions(root)
  }
}
let loadWeather,loadAir,geocode=0
function update(force=false){
  if(clearing||document.querySelector?.('#confirm')?.open===true)return
  resetRecovery()
  attempted=Date.now()
  popup=''
  const localOnly=s.networkPaused||!!cache.reader
  loadWeather(s.city,force,localOnly)
  loadAir(s.city,force,localOnly)
}
// The online signal may precede a failed request settling. Retry only affected
// channels and consume the signal before synchronous cache publication.
let pendingSite=null,retrySpent=false
function resetRecovery(){pendingSite=null;retrySpent=false}
function retryPending(){
  if(!pendingSite||clearing||locked||s.networkPaused||document.hidden||current.busy||pollution.busy||document.querySelector?.('#confirm')?.open===true)return false
  const site=pendingSite
  pendingSite=null
  if(s.city!==site||window.navigator?.onLine===false||retrySpent)return false
  const recover=x=>['network','timeout'].includes(x.error)
  const weatherFailed=recover(current),airFailed=recover(pollution)
  if(!weatherFailed&&!airFailed)return false
  retrySpent=true
  if(weatherFailed)loadWeather(site,true)
  if(airFailed)loadAir(site,true)
  return true
}
function choose(loc){
  if(clearing)return
  dismiss();resetComparison();detailDay='';astroDay=0
  s.city=loc
  if(s.rememberRecent&&!cache.reader&&!cache.settingsBlocked)s.recent=[loc,...s.recent.filter(x=>!same(x,loc))].slice(0,6)
  persist()
  current={};pollution={};page='home'
  $('query').value=''
  window.scrollTo(0,0);update()
}
function dismiss(){
  geocode++
  search(async()=>null,()=>{},()=>{})
  $('results').hidden=true
  $('results').replaceChildren()
}
function suggestions(){
  dismiss()
  // A storage event can still be queued in a competing view.
  const savedState=cache.reader?cache.loadSettings():s
  if(savedState.privacySearch||cache.settingsBlocked)return
  const box=$('results'),matches=localPlaces(savedState,$('query').value)
  if(!matches.length)return
  el(box,'strong','local-title',t('على هذا الجهاز','On this device'))
  for(const {place:p,saved} of matches){
    const alias=saved&&savedState.nicknames[identity(p)]
    const name=[alias&&'⁨'+alias+'⁩',city(p),p.region,p.country].filter(Boolean).join(' · ')
    const b=button(box,name,()=>choose(p),'local-place')
    el(b,'small','',saved?t('المفضلة','Favorite'):t('مؤخرًا','Recent'))
    el(b,'bdi','',[p.zone,p.lat.toFixed(3),p.lon.toFixed(3)].join(' · ')).dir='ltr'
  }
  box.hidden=false
}
function coords(lat,lon){
  if(clearing||s.networkPaused||!cache.permitsRequests())return
  $('query').value=lat+', '+lon
  submit(true)
}
function locate(){
  if(clearing||s.networkPaused||!cache.permitsRequests())return
  const token=++geocode
  navigator.geolocation.getCurrentPosition(pos=>{
    if(token===geocode)coords(pos.coords.latitude.toFixed(2),pos.coords.longitude.toFixed(2))
  },()=>{if(token===geocode){popup=t('تعذر تحديد الموقع. أدخل المدينة أو الإحداثيات.','Location unavailable. Enter a city or coordinates.');status()}},{enableHighAccuracy:false,timeout:12000,maximumAge:0})
}
function submit(pair=false){
  if(clearing)return
  const input=$('query').value.trim()
  const coordinate=pair||/^[+−\-\d٠-٩۰-۹٫.]+\s*[,،]/u.test(input)
  const box=$('results')
  if(cache.settingsBlocked&&!coordinate){
    dismiss();popup=t('البحث بالأسماء متوقف لحماية تسمياتك. راجع الإعدادات.','To protect saved labels, name search is off. Check Preferences.')
    status();return
  }
  if(!cache.reader&&!s.networkPaused&&!coordinate&&(s.localNamesOnly||!cache.permitsNameSearch())){
    suggestions()
    popup=box.hidden?t('بحث الأسماء محلي فقط. راجع المواقع المحفوظة في المدن والمقارنة.','Name search is local. Open Locations to see saved places.'):''
    status()
    return
  }
  if(!cache.reader&&!coordinate&&cache.protectsName(input)&&!localTerm(s,input)){
    dismiss()
    popup=t('لم يُحفظ تعديل هذا الاسم المحلي. بقي البحث على الجهاز.','Your change to this local label was not saved. The search stayed on this device.')
    status();return
  }
  if(cache.reader||s.networkPaused||localTerm(s,input)){
    dismiss()
    if(!coordinate){suggestions();if(!box.hidden)return}
    popup=cache.reader?word(cache.viewNotice):s.networkPaused?(s.connectionChosen?word('paused'):t('البحث محلي فقط حتى تختار الاتصال.','Search stays local until you allow online requests.')):t('هذا اسم محلي. افتح الموقع من المدن والمقارنة.','This is a local label. Open it in Locations.')
    status();return
  }
  geocode++;window.scrollTo(0,0)
  box.hidden=false;box.textContent=word('loading')
  search(signal=>coordinate?forecast.coordinates(...parseCoords(input),signal):forecast.search(input,t('ar','en'),signal),list=>{
    if(!coordinate&&(s.localNamesOnly||!cache.permitsNameSearch())){dismiss();return}
    if(coordinate){choose(list);return}
    box.textContent=list.length?'':word('empty')
    for(const p of list){
      const b=button(box,[p.name,p.region,p.country].filter(Boolean).join(' · '),()=>choose(p))
      el(b,'small','',[p.zone,p.lat.toFixed(3),p.lon.toFixed(3)].join(' · ')).dir='ltr'
    }
  },error=>{box.textContent=word(error)})
}
function ageKey(now){
  const forecasts=[current.data,pollution.data,...comparison.flatMap(d=>[d,d.air])]
  for(const p of s.favorites){
    const raw=cache.read(cache.key(forecast.id,p))
    if(raw?.raw?.current)forecasts.push({retrieved:raw.retrieved,current:{time:raw.raw.current.time*1000}})
  }
  return [Math.floor(now/900000),...forecasts.map(x=>x&&freshness(x,now))].join('/')
}
function tick(){
  if(clearing||document.hidden||document.querySelector?.('#confirm')?.open===true)return
  const now=Date.now()
  if(!s.networkPaused&&!locked&&due(s.interval,attempted,now,current.busy||pollution.busy,document.hidden)){update(true);return}
  if(!locked&&retryPending())return
  const digest=ageKey(now)
  if(page==='settings'){
    const watch=document.querySelector('.watch-result')
    if(watch){
      const text=watchLine(current.data,pollution.data,now)
      showWatchResults(watch,text)
    }
    if(digest!==lastAge)document.querySelector('.quality-center')?.dispatchEvent(new Event('toggle'))
  }
  const minute=Math.floor(now/60000)
  if(digest!==lastAge){
    const input=document.querySelector('.coord input'), draft=input?.value, focus=input===document.activeElement
    if(['home','charts','air','cities'].includes(page))redrawReading()
    else if(page!=='settings' && !(page==='map'&&!pointMode) && !(page==='lab'&&valid(current)))render()
    else {lastAge=digest;status();navigate();metadata(valid(current))}
    if(input){
      const row=document.querySelector('.coord input')
      row.value=draft
      if(focus)row.focus({preventScroll:true})
    }
  }
  if(lastMinute!==minute){
    for(const clock of document.querySelectorAll('.city-clock')){
      const city=s.favorites[clock.dataset.index]
      if(city)clock.textContent=t('الوقت المحلي · ','Local time · ')+when(now,city)
    }
    for(const age of document.querySelectorAll('[data-received]')){
      const delta=now-Number(age.dataset.received)
      age.textContent=delta<0?'—':Math.floor(delta/60000)+t(' د',' min')
    }
  }
  if(lastMinute!==minute && page==='home' && valid(current)) {
    text('zone',format(s).stamp(now,{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+'  ·  '+s.city.zone)
  }
  lastMinute=minute
}
function boot(writable,coordinated=true){
  let store
  try{store=localStorage}catch{}
  locked=!writable||!store
  // A competing window can lose storage access independently of the lock.
  cache=workspace(store,!locked,!writable)
  cache.viewNotice=coordinated?'reader':'noLock'
  s=cache.loadSettings()
  ticksAvailable=installWeatherTicks(document,window.WeatherTicks,()=>s.haptics)
  controls()
  loadWeather=weather(forecast,cache,state=>{
    current=state
    if(!state.busy&&pendingSite)queueMicrotask(retryPending)
    if(page==='map'&&!pointMode && document.querySelector('.mode-bar')){
      lastAge=ageKey(Date.now());status();metadata(valid(current));navigate()
    }else render()
  })
  loadAir=weather(atmosphere,cache,state=>{
    pollution=state
    if(!state.busy&&pendingSite)queueMicrotask(retryPending)
    if(page==='home'&&valid(current)){airPeek();brief();status()}
    else if((page==='map'&&pointMode)||['air','settings'].includes(page)||page==='cities'&&compareMode==='airCompare')render()
  })
  $('search').onsubmit=e=>{e.preventDefault();submit()}
  const query=$('query'),results=$('results')
  installSearchEscape(document,query,results,dismiss)
  query.setAttribute('aria-controls','results')
  query.oninput=suggestions
  query.onfocus=()=>{if(results.hidden)suggestions()}
  query.onkeydown=e=>{
    if(e.key!=='ArrowDown'||e.isComposing)return
    if(results.hidden)suggestions()
    const first=results.querySelector('button')
    if(first){e.preventDefault();first.focus()}
  }
  results.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return
    const buttons=[...results.querySelectorAll('button')],i=buttons.indexOf(e.target)
    if(i<0)return
    e.preventDefault()
    if(i===0&&e.key==='ArrowUp')query.focus()
    else buttons[Math.min(buttons.length-1,i+(e.key==='ArrowDown'?1:-1))].focus()
  }
  document.querySelector('.find').addEventListener('focusout',e=>{
    if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget)&&!results.hidden)dismiss()
  })
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||e.keyCode===229)return
    if(!e.defaultPrevented&&page==='home'&&!$('hour-panel').hidden&&$('graph').contains(e.target)&&$('results').hidden){
      e.preventDefault()
      $('hour-panel').querySelector('.square')?.click()
    }
    dismiss()
  })
  document.addEventListener('click',e=>{if(!e.target.closest('.find,.coord,.wx-map-fetch,.locate')&&!$('results').hidden)dismiss()})
  $('cancel').onclick=()=>$('confirm').close()
  // The saved-forecast panel may never render in a restricted companion.
  $('star').disabled=cache.reader
  $('star').onclick=saveHere
  addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
  addEventListener('storage',e=>{
    if(cache.retired)return
    if(!cache.reader&&!locked&&(e.key===null||e.key==='wi:2:settings'||e.key==='wi:2:online')){
      // The active window never receives storage events for its own writes.
      // Stop before an old refresh, pending subscriber or theme write can race the new state.
      retire()
      location.reload()
      return
    }
    if(cache.reader&&(e.key==='wi:2:settings'||e.key===null)){
      const priorBlocked=cache.settingsBlocked,next=cache.loadSettings()
      const keys=['privacySearch','localNamesOnly','rememberRecent','favorites','recent','nicknames']
      if(e.key===null||e.newValue===null){dismiss();$('query').value='';location.reload();return}
      if(priorBlocked===cache.settingsBlocked&&keys.every(k=>JSON.stringify(s[k])===JSON.stringify(next[k])))return
      dismiss()
      if(s.localNamesOnly!==next.localNamesOnly||localTerm(s,$('query').value)||localTerm(next,$('query').value))$('query').value=''
      for(const k of keys)s[k]=next[k]
      resetComparison();render()
      return
    }
    if(locked&&e.key==='wi:2:settings'&&e.newValue!==null&&!s.networkPaused&&preferences(cache.read('settings')).networkPaused){
      location.reload();return
    }
    if(locked&&['wi:2:reset','wi:2:settings'].includes(e.key)&&e.newValue===null)location.reload()
  })
  $('refresh').onclick=()=>update(true)
  $('lang').onclick=()=>{dismiss();change('ar',!s.ar)}
  $('theme').onchange=e=>change('theme',e.target.value)
  $('units').onclick=()=>change('imperial',!s.imperial)
  for(const k of ['next','prev'])$(k).onclick=()=>$('hours').scrollBy({left:(s.ar?-1:1)*(k==='next'?1:-1)*220,behavior:s.reduced?'instant':'smooth'})
  system.onchange=colors
  matchMedia('(max-width:540px)').addEventListener('change',navigate)
  document.addEventListener('visibilitychange',tick)
  window.addEventListener('online',()=>{
    if(clearing||locked||s.networkPaused||retrySpent||document.querySelector?.('#confirm')?.open===true)return
    pendingSite=s.city
    retryPending()
  })
  window.addEventListener('offline',resetRecovery)
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.altKey||event.metaKey||document.querySelector('dialog[open]'))return
    if(event.ctrlKey&&event.key.toLowerCase()==='k'){
      event.preventDefault();$('query').focus();$('query').select()
    }
  })
  const timer=setInterval(tick,30000)
  function retire(){
    if(cache.retired)return
    cache.retire()
    locked=clearing=true
    geocode++
    resetRecovery()
    loadWeather.cancel()
    loadAir.cancel()
    search.cancel()
    resetComparison()
    clearInterval(timer)
    stopPage()
    stopPage=()=>{}
    document.querySelector('.map-holder')?._mapObserver?.disconnect()
    for(const root of document.querySelectorAll('.plot-holder'))root._chartObserver?.disconnect()
  }
  try{update()}catch(error){retire();throw error}
  return retire
}
async function startSession(){
  // No coordination, an API failure and a real competing writer require
  // the same local-only policy, but only the last case has a first window.
  let entered=false,departed=false,retire,release
  // The request can resolve after pagehide. Claiming a lock then would
  // start a hidden writer and miss the only release event for this page.
  addEventListener('pagehide',event=>{
    departed=true
    try{retire?.()}finally{
      release?.()
      if(!entered&&event?.persisted)
        addEventListener('pageshow',e=>{if(e.persisted)location.reload()},{once:true})
    }
  },{once:true})
  try{
    const locks=navigator.locks
    if(typeof locks?.request==='function'){
      await locks.request('wi2-writer',{ifAvailable:true},lock=>{
        if(departed)return
        entered=true
        retire=boot(!!lock)
        if(lock)return new Promise(done=>{release=done})
      })
      if(entered)return
    }
  }catch(error){
    if(entered)throw error
  }
  if(!departed){entered=true;retire=boot(false,false)}
}
startSession()
