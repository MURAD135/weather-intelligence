import {mark} from './provenance.js'
import {element as el, metric, printed, signedNumber} from './charts.js'
import {labURL,decodeModels,decodeProfile,aligned,levels,timeline,spread,relativeValues} from './models.js'
import {chart,airgram,rose,table} from './lab-plots.js'
import {renderStations,sampleStations,stationPair} from './stations.js'
import {renderTrip} from './trip.js'
import {extraURL,decodeExtra,plume,marine,gulf,differences,csvControl} from './lab-extra.js'

const colors=['var(--lab-blue)','var(--lab-orange)','var(--lab-teal)','var(--lab-purple)','var(--lab-steel)']
const metrics=['c','precip','msl','wind','cloud']
const dashes=['','7 3','2 3','9 3 2 3']

// Describe the interval rather than attaching a plus sign to an inequality.
export function signedOffset(value,unit,explicitPlus=true){
  if(!Number.isFinite(value))return '—'
  return signedNumber(value,unit,explicitPlus)+' '+unit
}

// A city update is independent from the submitted route. Reuse the live
// editor only while its original location, language and units still match.
export function sameTripContext(site,ar,imperial,next){
  const same=p=>p?.lat===site.lat&&p.lon===site.lon&&p.zone===site.zone
  return next.ar===ar&&next.imperial===imperial&&same(next.city)&&same(next.location)&&
    (next.data===null||same(next.data?.location))
}

export function renderLab(root,{data,ar,imperial,get,onCityExpired}) {
  const t=(a,b)=>ar?a:b, loc=data.location
  const fmt=options=>new Intl.DateTimeFormat(ar?'ar-IQ-u-nu-latn':'en-GB',{timeZone:loc.zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',...options}).format
  const clock=fmt({}), full=fmt({month:'short',day:'numeric',timeZoneName:'shortOffset'})
  const spec=k=>metric(k,ar,imperial)
  const ltr=text=>ar?'\u2066'+text+'\u2069':text
  const value=(k,v)=>printed(spec(k).value(v),spec(k).unit)
  const shell=el(root,'div','lab')
  const control=new AbortController()
  const loaded={}, pending=new Map()
  let count=24,index=0,field='c',heat='c',active,stopped=false
  let reference
  let ensembleField='c',view='models',previous,closeTrip
  let listeners=[],width=0,last=Date.now()
  const group=el(shell,'section','panel lab-dock')
  const toolbar=el(group,'div','lab-row')
  function button(host,name,cls,job) {
    const b=el(host,'button',cls,name)
    b.type='button'
    b.onclick=job
    return b
  }
  function choice(host,keys,selected,cls,title,change) {
    const sel=el(host,'select',cls)
    sel.setAttribute('aria-label',title)
    for(const k of keys)sel.add(new Option(spec(k).name+' · '+ltr(spec(k).unit),k))
    sel.value=selected
    sel.onchange=()=>change(sel.value)
    return sel
  }
  const load=button(toolbar,t('مقارنة 4 نماذج','Compare 4 models'),'primary lab-load',()=>request('models'))
  const upper=button(toolbar,t('طبقات الجو','Upper air'),'lab-upper',()=>request('profile'))
  const stations=button(toolbar,t('أرشيف محطات العراق · 14 ديسمبر 2026','Iraq stations · 14 Dec 2026 archive'),
    'lab-stations',()=>toggleArchive(archive.hidden||Boolean(closeTrip)))
  stations.setAttribute('aria-expanded','false')
  const periods=el(toolbar,'div','choice')
  for(const n of [12,24,48]){
    const b=button(periods,n+t(' س',' h'),'',()=>{
      count=n
      for(const x of periods.children)x.setAttribute('aria-pressed',String(x===b))
      draw()
    })
    b.setAttribute('aria-pressed',String(n===count))
  }
  const tools=el(group,'details','lab-tools')
  el(tools,'summary','',t('المجموعة التنبؤية والبحر والرحلات','Ensembles, marine & trips'))
  const extras=el(tools,'div','lab-row')
  const ensemble=button(extras,t('مجموعة GEFS · 31 عضوًا','GEFS · 31 members'),'lab-ensemble',()=>request('ensemble'))
  const sea=el(extras,'select','lab-sea-site')
  sea.setAttribute('aria-label',t('موقع البحر','Marine point'))
  sea.add(new Option(t('الخليج · 28° شمالًا، 50° شرقًا','Gulf · 28°N 50°E'),'gulf'))
  sea.onchange=()=>{delete loaded.marine;delete failures.marine;message();draw()}
  sea.add(new Option(loc.name,'selected'))
  const waves=button(extras,t('جلب توقعات البحر','Fetch marine forecast'),'lab-marine',()=>request('marine'))
  const journey=button(extras,t('طقس الرحلة','Plan a trip'),'lab-trip',()=>toggleArchive(!closeTrip,true))
  journey.setAttribute('aria-expanded','false')
  el(tools,'p','note',t('تُرسل الإحداثيات المحددة إلى Open-Meteo عند الطلب. يستخدم GEFS موقع المدينة.','Requests send the selected coordinates to Open-Meteo. GEFS uses the current city.'))
  const controls=el(group,'div','lab-row')
  const stamp=el(controls,'bdi','lab-stamp')
  const slider=el(controls,'input','lab-time')
  slider.type='range'
  slider.min='0'
  slider.setAttribute('aria-label',t('وقت التنبؤ المشترك','Shared forecast time'))
  slider.oninput=()=>choose(slider.valueAsNumber)
  const status=el(group,'div','lab-status')
  status.setAttribute('role','status')
  const archive=el(shell,'div','lab-archive')
  archive.hidden=true
  const content=el(shell,'div','lab-panels')
  function toggleArchive(open,trip=false) {
    if(open===!archive.hidden&&(!open||Boolean(closeTrip)===trip))return
    const leavingTrip=!!closeTrip
    closeTrip?.()
    closeTrip=null
    if(leavingTrip&&!data){onCityExpired();return}
    stations.setAttribute('aria-expanded',String(open&&!trip))
    journey.setAttribute('aria-expanded',String(open&&trip))
    archive.hidden=!open
    // The dated station comparison has its own time, unaffected by the forecast slider.
    content.hidden=controls.hidden=periods.hidden=open
    archive.replaceChildren()
    if(open&&trip)closeTrip=renderTrip(archive,{get,ar,imperial})
    else if(open){
      renderStations(archive,{ar,imperial})
      const detail=el(archive,'details','panel lab-sensitivity')
      el(detail,'summary','',t('تحليل حساسية خطأ الاتجاه','Wind direction error sensitivity'))
      const pairs=sampleStations.map(s=>stationPair(s)).filter(p=>Number.isFinite(p?.direction[2]))
      const light=p=>Math.max(p.speed[0],p.speed[1])<=11.112
      for(const [title,rows] of [[t('كل الأزواج','All pairs'),pairs],
        [t('السرعتان حتى 6 عقد','Both speeds ≤ 6 kt'),pairs.filter(light)],
        [t('بقية الأزواج','Remaining pairs'),pairs.filter(p=>!light)]]){
        const mae=rows.length?rows.reduce((sum,p)=>sum+Math.abs(p.direction[2]),0)/rows.length:null
        el(detail,'p','note',title+' · '+rows.length+' · '+(mae===null?'—':mae.toFixed(2)+'°'))
      }
      el(detail,'p','note',t('تحليل استعادي بأقصر قوس. أبقينا جميع الأزواج، ومنها اتجاه متغيّر في بغداد. لا تكفي العينة لتحديد سبب الخطأ.',
        'Retrospective shortest-arc errors. All pairs retained, including variable direction in Baghdad. Too few samples to establish a cause.'))
    }
    else draw()
  }
  const failures={}
  function message() {
    const messages={limited:t('بلغت حد الطلبات. انتظر دقيقة أو أكثر.','Rate limited. Wait at least a minute.'),
      inland:t('لا بيانات بحرية صالحة هنا. اختر نقطة بحرية.','No valid marine data here. Select a sea point.'),
      invalid:t('لم تجتز البيانات فحص الوقت أو القيم أو الوحدات.','Time, value or unit validation failed.'),
      expired:t('انتهت فترة العرض. أعد الجلب.','Display period expired. Fetch again.'),
      network:t('تعذّر الاتصال. أعد المحاولة.','Connection failed. Retry.')}
    const names={models:t('النماذج','Models'),profile:t('الطبقات','Levels'),ensemble:'GEFS',marine:t('البحر','Marine')}
    status.textContent=Object.keys(names).map(k=>{
      const v=pending.has(k)?t('جارٍ الجلب…','Fetching…'):failures[k]?(messages[failures[k]]||messages.network):''
      return v?names[k]+' · '+v:''
    }).filter(Boolean).join(' / ')
  }
  async function request(kind) {
    if(stopped||pending.has(kind))return
    toggleArchive(false)
    if(stopped)return
    const b={models:load,profile:upper,ensemble,marine:waves}[kind]
    const extra=kind==='ensemble'||kind==='marine'
    const site=kind==='marine'&&sea.value==='gulf'?gulf:loc
    if(kind==='marine'){
      sea.disabled=true
      delete loaded.marine
      draw()
    }
    b.disabled=true
    pending.set(kind,b)
    message()
    try {
      const raw=await get(extra?extraURL(site,kind):labURL(site,kind),control.signal)
      if(stopped)return
      const now=Date.now()
      const result=extra?decodeExtra(raw,site,now,kind):(kind==='models'?decodeModels:decodeProfile)(raw,site,now)
      if(kind==='models')previous=loaded.models
      loaded[kind]=result
      delete failures[kind]
      active=kind
      if(!extra)b.textContent=kind==='models'?t('تحديث النماذج','Refresh models'):t('تحديث الطبقات','Refresh layers')
    }catch(e){
      if(!stopped)failures[kind]=e.message
    }finally{
      pending.delete(kind)
      if(!stopped){b.disabled=false;if(kind==='marine')sea.disabled=false;message();draw()}
    }
  }
  function choose(i) {
    index=Math.min(count-1,i)
    for(const fn of listeners)fn(index)
  }
  function section(name,meta) {
    const panel=el(content,'section','panel lab-section')
    const row=el(panel,'div','lab-row')
    el(row,'h2','',name)
    if(meta)el(row,'small','',meta)
    return panel
  }
  function source(panel,state){
    const info=el(panel,'details','lab-provenance')
    el(info,'summary','',t('توقع تجريبي · الموقع ومصدر التوقيت','Experimental forecast · location & timing'))
    const {location:l,at}=state
    const pos=p=>ltr(printedCoord(p.lat)+', '+printedCoord(p.lon))
    const printedCoord=n=>String(+n.toFixed(5))
    el(info,'p','note',t('الموقع المطلوب','Requested')+' · '+pos(l)+' · '+t('نقطة الاستجابة','Response point')+' · '+pos(at))
    const z=Number.isFinite(at.elevation)&&at.elevation>=-500&&at.elevation<=9000?at.elevation:null
    el(info,'p','note',t('ارتفاع نقطة الاستجابة','Response elevation')+' · '+(z==null?'—':ltr(printed(imperial?z/.3048:z)+(imperial?' ft':' m'))))
    el(info,'p','note',t('وقت الجلب','Retrieved')+' · '+ltr(new Date(state.retrieved).toISOString())+' · '+loc.zone)
    el(info,'p','note',t('اتفاق النماذج لا يثبت دقة التوقع. قد تختلف شبكة كل حقل وارتفاعها عن النقطة المعادة. وقت الدورة والنشر غير متاحين. قد تكون القيم الساعية مستوفاة. يُحجب الجلب بعد 30 دقيقة.',
      'Agreement does not establish accuracy. Individual field grids and elevations may differ from the response point. Run and publication times unavailable. Hourly samples may be interpolated. Retrievals expire after 30 minutes.'))
  }
  function matrix(panel,ctx,lines){
    const details=el(panel,'details')
    el(details,'summary','',t('كل القيم الساعية','All hourly values'))
    table(details,[loc.zone,...lines.map(l=>l.name+' · '+ltr(l.unit))],
      ctx.times.map((time,i)=>[full(time),...lines.map(l=>printed(l.values[i],l.unit))]))
  }
  const hidden=new Set()
  function comparison(ctx,state) {
    const panel=section(t('مقارنة النماذج','Model comparison'),'Open-Meteo · '+t('جُلبت ','Retrieved ')+full(state.retrieved))
    el(panel,'small','wi-origin',mark(panel,ar,'Forecast','Experimental'))
    const excluded=state.excluded.filter(row=>ctx.times.includes(row.time))
    if(excluded.length){
      const note=el(panel,'details','lab-exclusions')
      mark(note,ar,'Invalid')
      el(note,'summary','',t('حُجبت قيم هطول سالبة من المصدر · ','Invalid negative precipitation amounts omitted · ')+excluded.length)
      el(note,'p','note',t('تشير الشرطة إلى غياب قيمة صالحة. لا تعني انعدام الهطول.','A dash marks unavailable data. Rain remains possible.'))
      for(const row of excluded)el(note,'div','note',row.model+' · '+full(row.time))
    }
    const options=el(panel,'div','lab-row')
    const keys=['c','wind','precip','msl','humidity','pop'].filter(k=>state.models.some(m=>m.hours.some(h=>Number.isFinite(h[k]))))
    if(!keys.includes(field))field=keys[0]
    choice(options,keys,field,'lab-field',t('متغير المقارنة','Comparison variable'),k=>{
      field=k;draw();content.querySelector('.lab-field').focus({preventScroll:true})
    })
    const range=el(options,'strong','lab-range')
    const {unit,value:convert}=spec(field)
    const refRow=el(panel,'div','lab-ref-row')
    const refLabel=el(refRow,'label','',t('مرجع الفرق','Reference'))
    const selector=el(refLabel,'select','lab-reference')
    const shown=state.models.filter(m=>!hidden.has(m.id))
    if(!shown.some(m=>m.name===reference))reference=shown[0].name
    for(const m of shown)selector.add(new Option(m.name,m.name))
    selector.value=reference
    selector.onchange=()=>{
      reference=selector.value;draw()
      content.querySelector('.lab-reference').focus({preventScroll:true})
    }
    const valid=el(refRow,'bdi','lab-valid')
    valid.dir='ltr'
    el(panel,'p','note lab-explain',t(
      'تُظهر كل بطاقة الفرق عن المرجع قبل التقريب في الموقع والساعة نفسيهما. قد تختلف دورات النماذج وشبكاتها. وقت التشغيل غير متاح.',
      'Each card subtracts the reference before rounding for this location and hour. Grids and cycles may differ. Run times unavailable.'))
    const products=el(panel,'div','lab-products')
    const lines=[]
    const outputs=[],offsets=[]
    for(const [i,m] of state.models.entries()){
      const values=aligned(m.hours,ctx.times).map(r=>convert(r[field]))
      const selected=!hidden.has(m.id)
      const b=button(products,'','lab-model lab-s'+i,()=>{
        if(selected && lines.length===1)return
        if(selected)hidden.add(m.id)
        else hidden.delete(m.id)
        draw();content.querySelectorAll('.lab-model')[i].focus({preventScroll:true})
      })
      b.setAttribute('aria-pressed',String(selected))
      const title=el(b,'bdi','',m.name)
      title.dir='ltr'
      const num=el(b,'strong')
      num.dir='ltr'
      el(b,'small','',m.grid+' · '+m.step+'h').dir='ltr'
      outputs.push(i=>{
        num.textContent=printed(values[i],unit)+' '+unit
        const rejected=field==='precip'&&state.excluded?.some(e=>e.model===m.name&&e.time===ctx.times[i])
        mark(num,ar,'Forecast','Experimental',rejected&&'Invalid',!Number.isFinite(values[i])&&'Unavailable')
      })
      if(selected){
        const offset=el(b,'span','lab-offset')
        offset.dir='ltr'
        offsets.push(offset)
        lines.push({name:m.name,values,unit,color:colors[i],dash:dashes[i]})
      }
    }
    listeners.push(i=>{
      outputs.forEach(f=>f(i))
      valid.textContent=new Date(ctx.times[i]).toISOString().slice(0,16).replace('T',' ')+' UTC'
      const delta=relativeValues(lines,i,reference)
      const unitDiff=['humidity','pop'].includes(field)?'pp':unit
      offsets.forEach((node,j)=>{
        const v=delta[j]
        node.textContent=v==null?'—':lines[j].name===reference?t('المرجع','Reference'):
          signedOffset(v,unitDiff)
        mark(node,ar,'Derived','Experimental',v==null&&'Unavailable')
      })
      const samples=lines.map(l=>l.values[i]).filter(Number.isFinite)
      const diff=samples.length===lines.length?spread(samples):null
      mark(range,ar,'Derived','Experimental',diff==null&&'Unavailable')
      range.textContent=t('الفارق','Range')+' · ⁦'+(diff==null?'—':printed(diff,unit)+' '+(['humidity','pop'].includes(field)?t('نقطة مئوية','pp'):unit))+' · '+samples.length+'/'+lines.length+'⁩'
    })
    const modes=el(panel,'div','lab-modes')
    if(previous&&(['lat','lon','elevation'].some(k=>previous.at[k]!==state.at[k])||previous.retrieved>=state.retrieved||last-previous.retrieved>=1800000))previous=null
    if((!previous&&view==='change')||(lines.length<2&&['difference','spread'].includes(view)))view='models'
    for(const [key,label] of [['models',t('المسارات','Traces')],['spread',t('التباعد','Spread')],
      ['difference',t('طرح نموذجين','Difference')],['change',t('التغير منذ الجلب','Since last fetch')]]){
      const b=button(modes,label,'lab-'+key,()=>{
        view=key;draw();content.querySelector('.lab-'+key).focus({preventScroll:true})
      })
      b.disabled=(key==='change'&&!previous)||(lines.length<2&&['difference','spread'].includes(key))
      b.setAttribute('aria-pressed',String(view===key))
    }
    if(view==='models')listeners.push(chart(panel,ctx,[{key:field,lines,unit}],true))
    else {
      const parts=view==='spread'?lines:lines.slice(0,view==='difference'?2:1)
      if(view==='change'){
        const prior=previous.models.find(m=>m.name===lines[0].name)
        parts.push({name:t('السابق','Earlier'),values:aligned(prior.hours,ctx.times).map(r=>convert(r[field]))})
        el(panel,'small','note',t('أول منتج ظاهر مقابل جلبه السابق. قد تكون الدورة نفسها. ','First visible product versus its earlier retrieval. The model run may be unchanged. ')+full(previous.retrieved))
      }
      const unitDiff=['humidity','pop'].includes(field)?'pp':unit
      const values=differences(parts,view)
      const result=el(panel,'bdi','lab-spread-value')
      result.dir='ltr'
      const descriptor=view==='spread'?'max − min':parts.map(l=>l.name).join(' − ')
      const isSpread=view==='spread'
      listeners.push(i=>{
        const x=values[i]
        const amount=isSpread?printed(x,unitDiff)+' '+unitDiff:signedOffset(x,unitDiff,false)
        result.textContent=descriptor+'   ·   '+amount
      })
      listeners.push(chart(panel,ctx,[{key:'msl',lines:[{values,color:colors[2]}],unit:unitDiff}],true))
      el(panel,'p','note',view==='spread'?
        t('أعلى قيمة ناقص أدناها عند اكتمال جميع المنتجات الظاهرة فقط.','Maximum minus minimum only where all visible products report.'):
        t('نطرح القيمة الثانية من الأولى عند اللحظة نفسها. الفراغ لنقص قيمة أو منتج.','Second value subtracted from the first at identical times. Gaps indicate absent values or products.'))
    }
    el(panel,'p','note',t('اضغط اسم النموذج لتبديل ظهوره. يظهر المدى عند اكتمال النماذج المختارة في الساعة المحددة، ولا يعبّر عن الثقة.','Toggle models by name. Range requires all selected models at this hour. It does not measure confidence.'))
    if(field==='precip'||field==='pop')el(panel,'p','note',field==='precip'?
      t('مجموع الهطول للساعة المنتهية عند الوقت المعروض.','Total precipitation for the hour ending at the displayed time.'):
      t('احتمال تجاوز 0.1 مم في الساعة السابقة كما يعيده المزوّد من مصادر احتمالية. لا يعبّر عن تصويت النماذج.','Provider probability of exceeding 0.1 mm during the preceding hour, from ensemble sources. No voting across models.'))
    const info=el(panel,'details')
    el(info,'summary','',t('الدقة وأفق التنبؤ','Resolution and forecast horizon'))
    table(info,[t('النموذج','Model'),t('الشبكة','Grid'),t('الخطوة','Step'),t('الأفق','Horizon')],
      state.models.map(m=>[m.agency+' '+m.name,m.grid,m.step+' h',m.days+' d']))
    el(info,'p','note',t('شبكة اسمية وخطوة أصلية قريبة المدى. التحديث عادة كل 6 ساعات. يعرض Open-Meteo قيمًا ساعية قد تكون مستوفاة. وقت التشغيل غير متاح وقد تختلف الدورات. العرض حتى 48 ساعة.','Nominal grids and near-term native steps. Typically updated every 6 hours. Open-Meteo hourly values may be interpolated. Run times unavailable and cycles may differ. Up to 48 hours shown.'))
    matrix(panel,ctx,lines)
    csvControl(panel,ctx,lines,unit,field,state.retrieved)
    source(panel,state)
  }
  function surface(ctx) {
    const panel=section(t('مخطط الطقس','Meteogram'),ltr('Open-Meteo · best_match')+' · '+full(data.retrieved))
    const rows=aligned(data.hours,ctx.times)
    const items=el(panel,'div','lab-readings')
    const lines=metrics.map((key,j)=>{
      const {name,unit,value}=spec(key)
      const item=el(items,'div','lab-s'+j)
      el(item,'span','',name)
      const num=el(item,'bdi')
      num.dir='ltr'
      const values=rows.map(r=>value(r[key]))
      listeners.push(i=>num.textContent=printed(values[i],unit)+' '+unit)
      return {key,name,unit,values,color:colors[j]}
    })
    listeners.push(chart(panel,ctx,lines.map(l=>({key:l.key,unit:l.unit,lines:[l]}))))
    el(panel,'p','note',t('من الأعلى إلى الأسفل حسب ترتيب المؤشرات. الهطول مجموع الساعة السابقة.','Rows follow the readings above in order. Precipitation covers the preceding hour.'))
    matrix(panel,ctx,lines)
    const wind=section(t('وردة الرياح','Wind rose'),t('توزيع ساعات التنبؤ · من اتجاه المنشأ','Forecast hours by wind origin'))
    rose(wind,rows,ctx)
    el(wind,'p','note',t('رياح على ارتفاع 10 م. اتجاه المنشأ من الشمال مع عقارب الساعة. السكون عند سرعة صفر.','10 m wind from the indicated direction, clockwise from north. Calm means zero speed.'))
  }
  function profile(ctx,state) {
    const panel=section(t('الطبقات الجوية','Airgram'),ltr('NOAA GFS · 0.25°')+' · '+full(state.retrieved))
    const rows=aligned(state.hours,ctx.times)
    const strip=el(panel,'div','lab-row')
    choice(strip,['c','humidity'],heat,'lab-heat',t('لون الطبقات','Layer shading'),v=>{
      heat=v;draw();content.querySelector('.lab-heat').focus({preventScroll:true})
    })
    const legend=el(strip,'div','lab-scale')
    legend.dir='ltr'
    for(const n of heat==='humidity'?[0,100]:[-65,40]){
      if(n>0)el(legend,'span',heat==='c'?'lab-thermal':'lab-moist')
      el(legend,'bdi','',value(heat,n)+spec(heat).unit)
    }
    listeners.push(airgram(panel,ctx,rows,heat))
    el(panel,'p','note',t('الضغط بالهكتوباسكال على صفوف منفصلة. تشير الأسهم إلى وجهة الرياح في ساعات مختارة. الفراغ لقيمة غائبة أو تحت السطح.','Discrete pressure rows in hPa. Arrows point downwind at selected hours. Blank cells are missing or below ground.'))
    const caption=el(panel,'h3','lab-caption')
    const head=imperial?'ft':'m'
    const body=table(panel,['hPa',t('ارتفاع','Height')+' · '+head,ltr(spec('c').unit),ltr('RH %'),ltr(spec('wind').unit),t('من °','From °')],
      levels.map(p=>[p,...Array(5).fill('—')]),'lab-profile')
    listeners.push(i=>{
      const row=rows[i]
      caption.textContent=t('الملف الرأسي','Vertical profile')+' · '+full(row.time)
      levels.forEach((_,k)=>{
        const r=row.layers?.[k]
        const cells=body.rows[k].cells
        const height=r?.height==null?'—':Math.round(r.height*(imperial?3.28084:1))
        const fields=[height,value('c',r?.c),value('humidity',r?.humidity),value('wind',r?.wind),r?.wind>0?printed(r?.bearing):'—']
        fields.forEach((v,j)=>cells[j+1].textContent=v)
      })
    })
    el(panel,'p','note',t('ارتفاع جيوبوتنسيالي مرجعه مستوى البحر. ضغط السطح يحجب المستويات الأعمق. الخطوة ساعة، ووقت تشغيل النموذج غير متاح.','Geopotential height relative to sea level. Surface pressure masks lower levels. Hourly step, run time unavailable.'))
    source(panel,state)
  }
  function draw(){
    if(stopped||!archive.hidden)return
    last=Date.now()
    if(previous&&(last<previous.retrieved||last-previous.retrieved>=1800000))previous=null
    const times=timeline(last,count)
    slider.max=String(count-1)
    listeners=[i=>{
      slider.value=String(i)
      stamp.textContent=full(times[i])
      slider.setAttribute('aria-valuetext',stamp.textContent)
    }]
    content.replaceChildren()
    const ctx={times,clock,choose,ar,t,imperial}
    const order=['models','profile','ensemble','marine'].sort((a,b)=>Number(b===active)-Number(a===active))
    for(const key of order){
      const state=loaded[key]
      if(!state)continue
      if(last<state.retrieved||last-state.retrieved>=1800000){
        delete loaded[key]
        failures[key]='expired'
        message()
      }else if(key==='models')comparison(ctx,state)
      else if(key==='profile')profile(ctx,state)
      else {
        const point=state.location
        const panel=section(key==='ensemble'?t('مسارات المجموعة','Ensemble plumes'):t('توقعات البحر','Marine forecast'),
          (key==='ensemble'?'NOAA GEFS · Open-Meteo':'Open-Meteo Marine')+' · '+t('جُلبت ','Retrieved ')+full(state.retrieved))
        el(panel,'bdi','note',point.name+' · '+point.lat+', '+point.lon+' · '+loc.zone)
        if(key==='ensemble'){
          choice(panel,['c','wind'],ensembleField,'lab-ensemble-field',t('متغير المجموعة','Ensemble field'),k=>{
            ensembleField=k;draw();content.querySelector('.lab-ensemble-field').focus({preventScroll:true})
          })
          listeners.push(plume(panel,state,ctx,ensembleField))
        }else listeners.push(marine(panel,state,ctx,full))
        source(panel,state)
      }
    }
    surface(ctx)
    el(content,'p','note',t('تقديرات عددية من Open-Meteo. الأوقات محلية للموقع. الشرطة تعني أن البيانات غير متاحة. للاطلاع فقط، ولا تعتمد عليها في الطيران أو الملاحة.','Open-Meteo numerical estimates in local time. A dash indicates missing data. Informational only. Unsuitable for flight or navigation.')+' · '+loc.zone+' · CC BY 4.0')
    choose(index)
  }
  function tick(){
    if(document.hidden || stopped)return
    const now=Date.now()
    if(now<last || (previous&&(now<previous.retrieved||now-previous.retrieved>=1800000)) || Math.floor(now/3600000)!==Math.floor(last/3600000) ||
        Object.values(loaded).some(d=>now-d.retrieved>=1800000))draw()
  }
  const watch=new ResizeObserver(()=>{
    if(width!==shell.clientWidth){width=shell.clientWidth;draw()}
  })
  width=shell.clientWidth
  watch.observe(shell)
  draw()
  const timer=setInterval(tick,30000)
  document.addEventListener('visibilitychange',tick)
  function dispose(){
    stopped=true
    closeTrip?.()
    closeTrip=null
    control.abort()
    watch.disconnect()
    clearInterval(timer)
    document.removeEventListener('visibilitychange',tick)
    listeners=[]
    shell.remove()
  }
  dispose.refreshTrip=next=>{
    if(stopped||!closeTrip||!shell.isConnected||!sameTripContext(loc,ar,imperial,next))return false
    // The model panels remain hidden until toggleArchive rebuilds them.
    // Never reset the route receipt clock when a separate city request completes.
    data=next.data
    closeTrip.recheck()
    return true
  }
  return dispose
}
