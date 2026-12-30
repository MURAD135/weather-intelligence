import {HOUR,check,point} from './domain.js'
import {validateBlock} from './models.js'
import {series,columnNames} from './open-meteo.js'
import {element as el,printed,metric} from './charts.js'
import {table} from './lab-plots.js'
import {mark} from './provenance.js'

const fields={c:['temperature_2m','°C',-120,80],wind:['wind_speed_10m','km/h',0,600],
  precip:['precipitation','mm',0,5000],gust:['wind_gusts_10m','km/h',0,600]}
const stamp=time=>new Date(time).toISOString().slice(0,16).replace('T',' ')
export function arc(a,b){
  const r=Math.PI/180
  const d=Math.sin((b.lat-a.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((b.lon-a.lon)*r/2)**2
  return 12742*Math.asin(Math.sqrt(Math.min(1,d)))
}
export function plan(route,date,kmh,now){
  check(typeof route==='string'&&route.length<=280&&Number.isFinite(kmh)&&kmh>=1&&kmh<=1000,'route')
  const points=route.trim().split(/\r?\n/)
  check(points.length>=2&&points.length<=6,'route')
  const start=Date.parse(date+'Z')
  check(Number.isFinite(start)&&new Date(start).toISOString().slice(0,16)===date&&start>=now,'departure')
  let distance=0,previous
  return points.map((line,i)=>{
    const nums=line.trim().split(/\s*[,،]\s*/)
    check(nums.length===2&&nums.every(n=>/^-?\d{1,3}(\.\d{1,4})?$/.test(n)),'route')
    const [lat,lon]=nums.map(Number)
    point(lat,lon)
    const s={lat,lon,name:'Point '+(i+1),zone:'GMT'}
    if(previous){
      const delta=arc(previous,s)
      check(delta>.01,'route')
      distance+=delta
    }
    previous=s
    const eta=start+Math.round(distance/kmh*HOUR)
    check(eta<=(Math.floor(now/HOUR)+48)*HOUR,'horizon')
    return {...s,eta,distance}
  })
}
export function tripURL(stops){
  check(stops.length>=2&&stops.length<=6)
  const q=new URLSearchParams({latitude:stops.map(s=>s.lat).join(','),longitude:stops.map(s=>s.lon).join(','),
    hourly:columnNames(fields),forecast_hours:49,timeformat:'unixtime',timezone:'GMT',models:'gfs_global',
    temperature_unit:'celsius',wind_speed_unit:'kmh',precipitation_unit:'mm'})
  return 'https://api.open-meteo.com/v1/forecast?'+q
}
export function decodeTrip(raw,stops,retrieved,delayHours=0){
  check(Number.isInteger(delayHours)&&delayHours>=0&&delayHours<=3,'delay')
  check(Array.isArray(raw)&&raw.length===stops.length)
  return raw.map((r,i)=>{
    const stop=stops[i]
    check(Number.isSafeInteger(stop.eta))
    const eta=stop.eta+delayHours*HOUR
    check(Number.isSafeInteger(eta)&&eta<=(Math.floor(retrieved/HOUR)+48)*HOUR,'horizon')
    validateBlock(r,stop,retrieved)
    check((r.location_id??0)===i&&r.utc_offset_seconds===0)
    const offset=arc(stop,{lat:r.latitude,lon:r.longitude})
    check(offset<=40)
    const block={...r.hourly},invalid=[]
    if(Array.isArray(block.precipitation))block.precipitation=block.precipitation.map((n,i)=>{
      if(!Number.isFinite(n)||n>=0)return n
      invalid.push(block.time[i]*1000)
      return null
    })
    const hours=series({...r,hourly:block},'hourly',fields)
    const time=Math.round(eta/HOUR)*HOUR
    const reading=hours.find(h=>h.time===time)
    const elevation=Number.isFinite(r.elevation)&&r.elevation>=-500&&r.elevation<=9000?r.elevation:null
    return {...stop,eta,offset,time,at:[r.latitude,r.longitude],elevation,precipInvalid:invalid.includes(time),reading:reading??null}
  })
}

function isolated(node,value,cls=''){
  const part=el(node,'bdi',cls,value)
  part.dir='ltr'
  return part
}
function measuredHeader(node,name,unit){
  node.textContent=name+' · '
  isolated(node,unit)
}
const tripLife=30*60000
const compareHours=[1,2,3]

// The displayed UTC minute is truncated. Compare the full ETA and the
// forecast sample independently, without implying that travel took place.
function elapsed(row,index,at,ar){
  const departure=ar?'مضى موعد الانطلاق المخطط.':'The planned departure time has passed.'
  const arrival=ar?'مضى موعد الوصول المقدّر.':'The estimated arrival time has passed.'
  const sample=ar?'مضت ساعة عيّنة التوقع.':'The forecast sample time has passed.'
  return [at>row.eta&&(index===0?departure:arrival),at>row.time&&sample].filter(Boolean).join(' ')
}
function pastStops(rows,at,ar){
  const list=(field,start)=>rows.flatMap((row,i)=>i>=start&&at>row[field]?[i+1]:[])
  const arrivals=list('eta',1),samples=list('time',0),join=items=>items.join(ar?'، ':', ')
  const arrival=arrivals.length===1?
    (ar?'مضى موعد الوصول المقدّر للنقطة '+arrivals[0]+'.':'The estimated arrival time at stop '+arrivals[0]+' has passed.'):
    arrivals.length>1&&(ar?'مضت مواعيد الوصول المقدّرة للنقاط '+join(arrivals)+'.':'Past estimated arrivals at stops '+join(arrivals)+'.')
  const sample=samples.length===1?
    (ar?'مضت ساعة عيّنة التوقع للنقطة '+samples[0]+'.':'The forecast sample time at stop '+samples[0]+' has passed.'):
    samples.length>1&&(ar?'مضت ساعات عيّنات التوقع للنقاط '+join(samples)+'.':'Past forecast sample times at stops '+join(samples)+'.')
  return [at>rows[0].eta&&(ar?'مضى موعد الانطلاق الأصلي.':'The original departure time has passed.'),arrival,sample].filter(Boolean).join(' ')
}

// A narrow table keeps the stop, UTC sample and a complete value column.
// Switching the view never changes the model response, the clock or the route.
function metricPicker(host,columns,ar){
  const label=el(host,'label','trip-picker')
  el(label,'span','',ar?'قارن النقاط حسب':'Compare stops by')
  const field=el(label,'select','trip-metric')
  field.setAttribute('aria-controls','trip-original-table')
  for(const [i,title] of columns.entries()){
    if(i<2)continue
    el(field,'option','',title).value=String(i)
  }
  return field
}

// One group for the original itinerary and a disposable one for the open
// comparison. Update annotations in place so keyboard focus and values stay put.
function timeMarks(ar){
  const fields=[],notices=[]
  function bind(node,row,key){
    const eta=key==='eta',sample=key==='time'
    const flags=[eta?'Estimated':sample?'Derived':'Forecast','Experimental']
    if(key==='precip'&&row.precipInvalid)flags.push('Invalid')
    if(!eta&&(sample?!row.reading:!Number.isFinite(row.reading?.[key])))flags.push('Unavailable')
    fields.push({node,when:eta?row.eta:row.time,flags})
  }
  function notice(parent,read,announce=false){
    const node=el(parent,'div','trip-clock')
    node.hidden=true
    if(announce){
      node.setAttribute('role','status')
      node.setAttribute('aria-atomic','true')
    }
    notices.push({node,read})
  }
  function update(at){
    let next=Infinity
    for(const item of fields){
      const past=at>item.when
      if(!past)next=Math.min(next,item.when+1)
      if(item.past===past)continue
      item.past=past
      mark(item.node,ar,...item.flags,past&&'Historical')
    }
    for(const {node,read} of notices){
      const message=read(at)
      if(node.textContent===message)continue
      node.hidden=!message
      node.textContent=message
    }
    return next
  }
  return {bind,notice,update,clear(){fields.length=notices.length=0}}
}

// Compare strict UTC lookups in the same response. A missing sample is not
// an instruction to search for a more favourable hour or load a new model.
function compareDepartures(root,raw,stops,rows,now,keys,ar,stillFresh,marks){
  const t=(a,b)=>ar?a:b
  const section=el(root,'details','trip-comparison')
  const summary=el(section,'summary','',t('قارن وقت انطلاق آخر','Compare departure times'))
  section.onkeydown=e=>{
    if(e.defaultPrevented||e.isComposing||e.key!=='Escape'||!section.open)return
    e.preventDefault()
    section.open=false
    summary.focus()
  }
  const limit=(Math.floor(now/HOUR)+48)*HOUR
  const choices=el(section,'div','trip-delays')
  choices.setAttribute('role','group')
  choices.setAttribute('aria-label',t('تأخير الانطلاق','Delay departure'))
  const names=t(['ساعة','ساعتان','3 ساعات'],['1 hour','2 hours','3 hours'])
  const options=compareHours.map((n,i)=>{
    const button=el(choices,'button','',names[i])
    button.type='button'
    button.disabled=rows.at(-1).eta+n*HOUR>limit
    button.setAttribute('aria-pressed',String(n===1&&!button.disabled))
    button.onclick=()=>{
      if(button.disabled||!section.open||!stillFresh())return
      if(active===n)return
      active=n
      draw()
    }
    return button
  })
  const status=el(section,'p','trip-next')
  status.setAttribute('role','status')
  const description=el(section,'p','note',t(
    'نفس التوقع والنقاط والسرعة. قد تفصل 30 دقيقة بين العيّنة والوصول. سرعة الرياح لحظية، وأقصى هبّة ومجموع الهطول للساعة السابقة.',
    'Same forecast, stops and speed. The sample can be up to 30 minutes from arrival. Wind speed is instantaneous. Peak gust and total precipitation cover the preceding hour.'))
  if(options.some(b=>b.disabled))el(section,'p','note',t(
    'الخيار المعطّل يتجاوز أفق الرحلة البالغ 48 ساعة.','A disabled delay would exceed the 48-hour trip window.'))
  const grid=el(section,'div','trip-pairs')
  const metrics=['c','wind','gust','precip'].map(id=>keys.find(m=>m.k===id))
  let active=options[0].disabled?null:1
  function draw(){
    marks.clear()
    grid.replaceChildren()
    if(active===null||!stillFresh())return
    const other=decodeTrip(raw,stops,now,active)
    options.forEach((button,i)=>button.setAttribute('aria-pressed',String(i+1===active)))
    status.textContent=t('الانطلاق البديل · ','Later departure · ')
    isolated(status,stamp(other[0].eta)+' UTC')
    description.hidden=false
    for(const [i,original] of rows.entries()){
      const next=other[i]
      const title=t('النقطة ','Stop ')+(i+1)
      const wrap=el(grid,'div','lab-scroll trip-pair')
      const tab=el(wrap,'table')
      tab.setAttribute('aria-label',title+' · '+t('مقارنة وقت الانطلاق','Departure comparison'))
      const head=el(el(tab,'thead'),'tr')
      for(const caption of [title,t('الأصلي','Original'),t('البديل','Later')])el(head,'th','',caption).scope='col'
      const body=el(tab,'tbody')
      for(const id of ['eta','time']){
        const tr=el(body,'tr','trip-instant')
        el(tr,'th','',id==='eta'?t('الوصول','Arrival'):t('ساعة العيّنة','Sample time')).scope='row'
        for(const item of [original,next]){
          const cell=el(tr,'td')
          const instant=stamp(item[id])
          cell.dir='ltr'
          isolated(cell,instant.slice(0,10))
          isolated(cell,instant.slice(11)+' UTC')
          marks.bind(cell,item,id)
        }
      }
      for(const metric of metrics){
        const tr=el(body,'tr')
        const header=el(tr,'th')
        header.scope='row'
        measuredHeader(header,metric.name,metric.unit)
        for(const item of [original,next]){
          const cell=el(tr,'td')
          cell.dir='ltr'
          const v=metric.value(item.reading?.[metric.k])
          cell.textContent=printed(v,metric.unit)
          marks.bind(cell,item,metric.k)
        }
      }
      marks.notice(wrap,at=>{
        const a=elapsed(original,i,at,ar),b=elapsed(next,i,at,ar)
        return [a&&t('الأصلي · ','Original · ')+a,b&&t('البديل · ','Later · ')+b].filter(Boolean).join(' ')
      })
      if(!next.reading||next.precipInvalid){
        const reason=!next.reading?t('لا تتوافر عيّنة البديل.','Later sample unavailable.'):
          t('حُجبت كمية هطول سالبة للموعد البديل.','Negative amount withheld for the later departure.')
        el(wrap,'p','note',reason)
      }
    }
    stillFresh()
  }
  section.ontoggle=()=>{
    if(section.open){
      if(!stillFresh())return
      if(active!==null)draw()
      else {status.textContent=t('لا يتسع الأفق لتأجيل الرحلة.','No later trip fits the forecast window.');description.hidden=true}
    }else{
      marks.clear()
      grid.replaceChildren()
      status.textContent=''
    }
  }
}

export function renderTrip(root,{get,ar,imperial}){
  const t=(a,b)=>ar?a:b
  const panel=el(root,'section','panel trip-planner')
  el(panel,'h2','',t('طقس الرحلة','Weather along a route'))
  el(panel,'p','note',t('مثال بغداد إلى البصرة عبر الكوت والناصرية. أدخل من نقطتين إلى ست بالترتيب، كل نقطة في سطر. استخدم أرقام 0–9 وفاصلة وحتّى 4 منازل عشرية.',
    'Baghdad to Basra via Kut and Nasiriyah. Enter 2–6 waypoints in sequence, one per line. Use digits 0–9, a comma and up to 4 decimals.'))
  const fieldsBox=el(panel,'div','trip-fields')
  function input(type,caption,cls,value){
    const label=el(fieldsBox,'label',cls,caption)
    const box=el(label,type==='textarea'?'textarea':'input')
    if(type!=='textarea')box.type=type
    box.dir='ltr'
    box.value=value
    box.autocomplete='off'
    box.spellcheck=false
    box.oninput=cancel
    return box
  }
  const route=input('textarea',t('خط العرض، خط الطول','Latitude, longitude'),'trip-route','33.32,44.37\n32.51,45.82\n31.05,46.26\n30.51,47.81')
  route.rows=5
  route.maxLength=280
  const start=input('datetime-local',t('الانطلاق · UTC','Departure · UTC'),'trip-departure',stamp((1+Math.floor(Date.now()/HOUR))*HOUR).replace(' ','T'))
  const speed=input('number',t('سرعة ثابتة','Constant speed')+' · '+(imperial?'mph':'km/h'),'trip-speed',imperial?'50':'80')
  speed.min=1
  speed.max=imperial?621:1000
  el(panel,'p','note',t('عند طلب التوقع تُرسل إحداثيات النقاط معًا وبالترتيب إلى Open-Meteo. يبقى وقت الانطلاق والسرعة على الجهاز ولا تُحفظ الرحلة. المسافة قوس مباشر بين النقاط دون الطرق أو التوقف. للتقدير فقط، ولا تعتمد عليها للملاحة.',
    'A request sends all waypoint coordinates together, in order, to Open-Meteo. Departure and speed stay on your device. No stored itinerary. Distances follow direct great-circle legs, without roads or stops. Estimates only, unsuitable for navigation.'))
  const submit=el(panel,'button','primary trip-submit',t('جلب الطقس على المسار','Fetch route weather'))
  submit.type='button'
  const status=el(panel,'p','note')
  status.setAttribute('role','status')
  const results=el(panel,'div','trip-results')
  let controller,expiry,refresh
  function cancel(){
    controller?.abort()
    clearTimeout(expiry)
    refresh=null
    controller=null
    status.textContent=''
    results.replaceChildren()
    submit.disabled=false
  }
  cancel.recheck=()=>refresh?.()??false
  submit.onclick=async()=>{
    cancel()
    const own=controller=new AbortController()
    submit.disabled=true
    try{
      const stops=plan(route.value,start.value,speed.valueAsNumber*(imperial?1.609344:1),Date.now())
      status.textContent=t('جارٍ الجلب…','Fetching…')
      const raw=await get(tripURL(stops),own.signal)
      if(own.signal.aborted)return
      const now=Date.now(),rows=decodeTrip(raw,stops,now)
      if(stops[0].eta<now)throw Error('departure')
      const distance=n=>printed(n/(imperial?1.609344:1))+(imperial?' mi':' km')
      const baseline=timeMarks(ar),alternatives=timeMarks(ar)
      const stillFresh=()=>{
        if(own.signal.aborted||controller!==own)return false
        const at=Date.now(),end=now+tripLife
        if(!(at>=now&&at<end)){
          cancel()
          status.textContent=t('تقادم جلب المسار. حدّث الانطلاق وأعد الطلب.','Route retrieval expired. Update departure and request again.')
          return false
        }
        // One timer, anchored to receipt and UTC instants. While visible also
        // recheck wall-clock jumps. Resume events handle suspended timers.
        const next=Math.min(baseline.update(at),alternatives.update(at),end,at+30000)
        clearTimeout(expiry)
        expiry=setTimeout(stillFresh,Math.max(1,(document.hidden?end:next)-Date.now()))
        return true
      }
      status.textContent=t('مسافة الرحلة · ','Route distance · ')
      isolated(status,distance(rows.at(-1).distance))
      status.append(' · ')
      isolated(status,'NOAA GFS / Open-Meteo')
      status.append(t(' · جُلبت ',' · Retrieved '))
      isolated(status,new Date(now).toISOString().slice(0,19).replace('T',' ')+' UTC')
      const cards=el(results,'div','trip-cards')
      const keys=Object.keys(fields).map(k=>({...metric(k,ar,imperial),k}))
      for(const [i,r] of rows.entries()){
        const card=el(cards,'article','trip-card')
        const label=el(card,'strong','',t('النقطة ','Stop ')+(i+1)+' · ')
        isolated(label,distance(r.distance))
        isolated(card,r.lat+', '+r.lon,'trip-coordinate')
        const eta=el(card,'span','trip-arrival',t('الوصول · ','Arrival · '))
        isolated(eta,stamp(r.eta)+' UTC')
        baseline.bind(eta,r,'eta')
        const target=el(card,'span','trip-sample',t('وقت التوقع · ','Forecast time · '))
        isolated(target,stamp(r.time)+' UTC')
        baseline.bind(target,r,'time')
        const k=keys[0],value=k.value(r.reading?.c)
        const degrees=isolated(card,value===null?'—':printed(value,k.unit)+' '+k.unit,'trip-value')
        baseline.bind(degrees,r,'c')
        baseline.notice(card,at=>elapsed(r,i,at,ar))
      }
      baseline.notice(results,at=>pastStops(rows,at,ar),true)
      const titles=['#',t('ساعة العينة','Sample'),...keys.map(k=>k.name),t('بُعد الشبكة','Grid distance'),
        t('نقطة الاستجابة','Response point'),t('الارتفاع','Elevation')]
      const picker=metricPicker(results,titles,ar)
      const body=table(results,titles,
        rows.map((r,i)=>[i+1,stamp(r.time),...keys.map(k=>printed(k.value(r.reading?.[k.k]),k.unit)),distance(r.offset),
          r.at.map(n=>+n.toFixed(5)).join(', '),r.elevation==null?'—':printed(r.elevation*(imperial?1/.3048:1))+(imperial?' ft':' m')]))
      const base=body.closest('table'),columns=base.tHead.rows[0].cells
      base.id='trip-original-table'
      picker.value='2'
      picker.onchange=()=>{
        if(!/^[2-8]$/.test(picker.value))picker.value='2'
        base.setAttribute('data-column',picker.value)
      }
      picker.onchange()
      base.setAttribute('aria-label',t('توقعات المسار الأصلي','Original route forecast'))
      measuredHeader(columns[1],t('ساعة العينة','Sample'),'UTC')
      keys.forEach((k,j)=>{
        measuredHeader(columns[j+2],k.name,k.unit)
        rows.forEach((r,i)=>{
          const cell=body.rows[i].cells[j+2]
          baseline.bind(cell,r,k.k)
          if(cell.textContent!=='—')cell.setAttribute('data-unit',k.unit)
        })
      })
      for(const [i,r] of rows.entries()){
        baseline.bind(body.rows[i].cells[1],r,'time')
        if(r.precipInvalid)el(results,'p','note',t('حُجب هطول سالب عند النقطة ','Negative precipitation withheld at waypoint ')+(i+1))
        if(!r.reading)el(results,'p','note',t('لا توجد عيّنة للموعد عند النقطة ','No hourly sample at waypoint ')+(i+1))
      }
      compareDepartures(results,raw,stops,rows,now,keys,ar,stillFresh,alternatives)
      el(results,'p','note',t('الوصول تقديري. تعرض البطاقات والجدول أقرب ساعة للتوقع، وعند التعادل نختار التالية. مجموع الهطول والهبات القصوى للساعة المنتهية. الشرطة لغياب القيمة. دورة التشغيل مجهولة.',
        'Arrival is estimated. Cards and table use the nearest forecast hour, rounding ties forward. Precipitation totals and peak gusts cover the preceding hour. A dash indicates a gap. Run time unavailable.'))
      const sourceNote=el(results,'p','note',t('توقع تجريبي. دقة ','Experimental forecast. Nominal '))
      isolated(sourceNote,'GFS')
      sourceNote.append(t(' الاسمية ',' spacing is '))
      isolated(sourceNote,'0.11°')
      sourceNote.append(t(' أو ',' or '))
      isolated(sourceNote,'0.25°')
      sourceNote.append(t(' حسب المتغير. الارتفاع لنقطة الاستجابة. وقت النشر غير متاح.',
        ' by field. Elevation refers to the response point. Publication time unavailable.'))
      document.addEventListener('visibilitychange',stillFresh,{signal:own.signal})
      window.addEventListener('pageshow',stillFresh,{signal:own.signal})
      refresh=stillFresh
      stillFresh()
    }catch(e){
      if(own.signal.aborted)return
      results.replaceChildren()
      status.textContent=e.message==='departure'?t('اختر وقت انطلاق مستقبلي بالتوقيت العالمي.','Choose a future UTC departure.'):
        e.message==='horizon'?t('تتخطى الرحلة أفق 48 ساعة. قرّب الانطلاق أو اختصر المسار.','Trip exceeds 48 hours. Depart earlier or shorten the route.'):
        e.message==='limited'?t('بلغت حد الخدمة. أعد المحاولة لاحقًا.','Rate limited. Try later.'):
        ['route','invalid'].includes(e.message)?t('تحقق من النقاط والسرعة. تُرفض بيانات المصدر غير المطابقة.','Check coordinates and speed. Inconsistent source data is rejected.'):
        t('تعذّر جلب الطقس.','Unable to fetch weather.')
    }finally{
      if(controller===own)submit.disabled=false
    }
  }
  return cancel
}
