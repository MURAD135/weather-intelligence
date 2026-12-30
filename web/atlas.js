import {renderExplorer} from './explorer.js'
import {levels,hour,regionalChanges} from './cycles.js'
import {displayMetric,scaleDelta} from './flowDraw.js'
import {printed,deltaRange} from './charts.js'
import {mark,mapFlags} from './provenance.js'
import {el,button} from './view.js'

const utc=n=>new Date(n).toISOString().slice(0,16).replace('T',' ')+' UTC'
export function changeText(field,row,imperial){
  const [unit,convert]=displayMetric(field,imperial)
  const value=x=>Number.isFinite(x)?printed(convert(x),unit):'—'
  const difference=scaleDelta(field,row.delta,imperial)
  const sign=difference>=.01?'+':''
  return [value(row.prior),value(row.latest),sign+printed(difference,unit),unit]
}

// The prior grid is read only after opening the comparison. A separate short-lived
// worker never enters the update path. Detach all handlers even on a failed start.
export function priorRun(run,signal,create=()=>new Worker(new URL('./updates-worker.js',import.meta.url),{type:'module'})){
  return new Promise((resolve,reject)=>{
    let worker,timer,done=false
    const finish=(issue,value)=>{
      if(done)return
      done=true;clearTimeout(timer)
      signal.removeEventListener('abort',stop)
      if(worker){
        worker.onmessage=worker.onerror=worker.onmessageerror=null
        worker.terminate()
      }
      if(issue)reject(Error(issue))
      else resolve(value)
    }
    const stop=()=>finish('cancelled')
    if(signal.aborted){stop();return}
    try{
      worker=create()
      worker.onerror=worker.onmessageerror=()=>finish('invalid')
      worker.onmessage=({data})=>{
        if(data?.missing===true&&!data.grid&&!data.failed)finish(null,null)
        else if(data?.grid&&!data.missing&&!data.failed)finish(null,data.grid)
        else finish('invalid')
      }
      signal.addEventListener('abort',stop,{once:true})
      timer=setTimeout(()=>finish('slow'),12000)
      worker.postMessage({mode:'previous',profile:'R',readOnly:true,previous:run})
    }catch{finish('unavailable')}
  })
}

const retrievalTime=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ')+' UTC'
export function compareRuns(parent,grid,{ar,imperial},selectTime,load=priorRun,resume=null){
  const t=(a,b)=>ar?a:b
  const panel=el(parent,'details','run-history')
  const summary=el(panel,'summary','',t('ما الذي تغيّر بين الدورتين؟','What changed between runs?'))
  const note=el(panel,'p','run-result')
  note.setAttribute('role','status')
  const section=el(panel,'div','run-content')
  let job=null,prior=null,point=null,field='c',dead=false,rows=[],fieldChoice,tbody,place,heading,periods,previousKey
  const fieldTitle=k=>k==='c'?t('حرارة ٢ م','Temperature · 2 m'):t('رياح ١٠ م','Wind speed · 10 m')
  function reset(){
    job?.abort()
    job=null;prior=null;previousKey=null;rows=[]
    fieldChoice=tbody=place=heading=periods=null
    section.replaceChildren();note.textContent=''
    for(const name of ['aria-description','data-quality','title'])note.removeAttribute(name)
  }
  function setup(){
    const controls=el(section,'div','run-controls')
    fieldChoice=el(controls,'select','run-field')
    fieldChoice.setAttribute('aria-label',t('مؤشر المقارنة','Comparison variable'))
    for(const key of ['c','wind'])el(fieldChoice,'option','',fieldTitle(key)).value=key
    fieldChoice.value=field
    fieldChoice.onchange=()=>{field=fieldChoice.value;render()}
    place=el(controls,'bdi','run-position')
    place.dir='ltr'
    periods=el(section,'div','run-periods')
    const table=el(section,'table','run-table')
    heading=el(table,'caption')
    const head=el(el(table,'thead'),'tr')
    for(const name of [t('الصلاحية','Valid')+' · UTC',t('السابق','Previous'),t('الأحدث','Latest'),t('التغيّر','Change')])
      el(head,'th','',name).scope='col'
    tbody=el(table,'tbody')
    el(section,'p','run-help',t(
      'اختر موعدًا لفتحه على الخريطة. التغيّر هو الأحدث ناقص السابق قبل التقريب، وقد يختلف عن طرح الرقمين المعروضين. يقيس تغيّر التوقع ولا يحدد دقته.',
      'Select a time to show it on the map. Change is latest minus previous before rounding, so it may differ from the displayed subtraction. A revision alone cannot establish forecast accuracy.'))
  }
  function render(){
    if(dead||!prior||!point||!panel.open)return
    const now=Date.now(),{lat,lon}=point
    const key=JSON.stringify([lat,lon,field,now-prior.run>=12*hour,now-grid.run>=12*hour,
      now<grid.retrieved,grid.times.map(ms=>now>ms)])
    if(key!==previousKey){
      const values=regionalChanges(prior,grid,field,lat,lon,now)
      if(!values.length){
        reset()
        mark(note,ar,'Unavailable')
        note.textContent=t('تعذّرت مطابقة هوية الشبكة أو الوقت. لم تُعرض فروق.','Grid identity or times could not be matched. Changes withheld.')
        return
      }
      if(!tbody)setup()
      previousKey=key
      const [unit]=displayMetric(field,imperial)
      const flags=['Experimental','Forecast',values[0].spatial&&'Interpolated']
      note.textContent='NOAA GFS · 0.25° · '+mark(note,ar,...flags)
      place.textContent=lat.toFixed(3)+'°, '+lon.toFixed(3)+'°'
      periods.replaceChildren()
      for(const [value,name] of [[prior,t('الدورة السابقة','Previous run')],[grid,t('الدورة الأحدث','Latest run')]]){
        const box=el(periods,'div','run-period')
        const stale=now-value.run>=12*hour
        el(box,'strong','',name+(stale?t(' · متقادمة',' · Stale'):''))
        el(box,'bdi','',utc(value.run)).dir='ltr'
        el(box,'small','',t('آخر جلب','Last retrieval'))
        el(box,'bdi','',retrievalTime(value.retrieved)).dir='ltr'
        mark(box,ar,'Forecast','Experimental',stale&&'Stale',now>value.times.at(-1)&&'Historical')
      }
      heading.replaceChildren()
      el(heading,'span','',fieldTitle(field)+' · ')
      el(heading,'bdi','',unit).dir='ltr'
      el(heading,'span','',t(' · أوقات النموذج المشتركة',' · Common model times'))
      const focused=rows.find(r=>r.go===document.activeElement)?.time
      tbody.replaceChildren()
      rows=values.map(item=>{
        const row=el(tbody,'tr');row.dataset.utc=String(item.time)
        const label=el(row,'th');label.scope='row'
        const go=button(label,utc(item.time).slice(5,16),()=>selectTime(field,item.time),'run-choose')
        go.dir='ltr';go.title=utc(item.time)
        go.setAttribute('aria-label',t('عرض على الخريطة','Show on map')+' · '+fieldTitle(field)+' · '+utc(item.time))
        if(now>item.time)el(label,'small','',t('تاريخي','Historical'))
        const text=changeText(field,item,imperial)
        for(const [i,k] of ['prior','latest','delta'].entries()){
          const cell=el(row,'td','run-'+k,k==='delta'?deltaRange(text[i]):text[i]);cell.dir='ltr'
          const run=k==='latest'?grid.run:prior.run
          mark(cell,ar,...mapFlags(run,item.time,item.spatial,now),
            (field==='wind'||k==='delta')&&'Derived',item[k]===null&&'Unavailable')
          if(k==='delta'&&Number.isFinite(item.delta))cell.dataset.direction=String(Math.sign(item.delta))
        }
        return {row,time:item.time,go}
      })
      if(focused!==undefined)rows.find(r=>r.time===focused)?.go.focus({preventScroll:true})
    }
    for(const r of rows){
      const active=field===point.key&&point.time===r.time
      r.row.classList.toggle('is-selected',active)
      if(active)r.go.setAttribute('aria-current','time')
      else r.go.removeAttribute('aria-current')
    }
  }
  panel.ontoggle=async()=>{
    if(dead)return
    const retained=resume
    resume=null
    reset()
    if(!panel.open)return
    field=retained?.field??(point?.key==='wind'?'wind':'c')
    const request=job=new AbortController()
    note.textContent=t('جارٍ فحص الدورة المحفوظة على الجهاز…','Checking the saved run on this device…')
    try{
      const stored=retained?.prior??await load(grid.run,request.signal)
      if(dead||request!==job||!panel.open)return
      if(!stored){
        mark(note,ar,'Unavailable')
        note.textContent=t('تظهر الفروق بعد حفظ دورتين إقليميتين لهما أوقات مشتركة. لا يطلب هذا القسم تنزيلًا إضافيًا.',
          'Changes appear after two regional runs with common times are saved. This section makes no extra download.')
        return
      }
      prior=stored;render()
    }catch{
      if(!dead&&request===job&&panel.open){
        reset()
        mark(note,ar,'Unavailable')
        note.textContent=t('تعذّر التحقق من الدورة السابقة على الجهاز. أعد فتح المقارنة للمحاولة.','Could not verify the previous run on this device. Reopen to retry.')
      }
    }
  }
  if(resume)panel.open=true
  return {
    selection(){return !dead&&panel.open?(resume??{field,prior}):null},
    observe(lat,lon,time,key){point={lat,lon,time,key};render()},
    update:render,
    stop(){dead=true;resume=null;panel.ontoggle=null;reset();point=null;summary.removeAttribute('aria-expanded')}
  }
}

export function atlas(root,opts,carry=null){
  const {ar}=opts,t=(a,b)=>ar?a:b
  let worker,timer,dispose,grid,comparison,ended=false,busy=false,last=0,error=false
  // A hidden document cannot cancel data already sent by a host. It can end
  // its own batch before that worker starts the next forecast file.
  let privateRead=!!opts.readOnly,interrupted=false,needsLocal=false
  let viewPrefs=opts.prefs,clockConflict=false
  const save=value=>{viewPrefs=value;opts.save?.(value)}
  const events=new AbortController()
  const lifecycle={signal:events.signal}
  let profile=opts.initialProfile==='R'?'R':'W'
  if(carry){
    if(!['W','R','A',...levels].includes(carry.profile))throw Error('Invalid view profile')
    profile=carry.profile
  }
  const header=el(root,'section','atlas-head')
  const form=el(header,'div','atlas-form')
  const region=el(form,'select','atlas-region')
  region.setAttribute('aria-label',t('نطاق الشبكة','Grid coverage'))
  for(const [v,label] of [['W',t('العالم · 1°','World · 1°')],['R',t('المنطقة · 0.25°','Regional · 0.25°')],['A',t('الغبار والجسيمات · 0.25°','Aerosols · 0.25°')]])
    el(region,'option','',label).value=v
  const level=el(form,'select','atlas-level')
  level.setAttribute('aria-label',t('مستوى الضغط','Pressure level'))
  el(level,'option','',t('السطح','Surface')).value='surface'
  for(const p of levels)el(level,'option','',p+' hPa').value=p
  region.value=levels.includes(profile)?'W':profile
  level.value=levels.includes(profile)?profile:'surface'
  level.disabled=region.value!=='W'
  const update=button(form,t('فحص الدورة','Check run'),()=>start('check'),'atlas-check')
  const status=el(form,'span','atlas-status')
  status.setAttribute('role','status')
  const notice=el(header,'div','atlas-notice')
  const mount=el(root,'div','regional atlas-view')
  const details=el(root,'details','atlas-notes')
  el(details,'summary','',t('جودة الحقول وحدود التغطية','Field quality & coverage'))
  const stats=el(details,'div','atlas-stats')
  const method=el(details,'p')
  const label=()=>profile==='R'||profile==='A'?t('20–44° شمالًا · 30–62° شرقًا','20–44°N · 30–62°E'):t('العالم · خطو 1°','Global · 1° spacing')
  // Receipt timestamps are checked on ingestion. A restored document can
  // cross that boundary again when the device clock moves backwards.
  function rejectClock(value,now){
    if(!value||Number.isSafeInteger(now)&&Number.isSafeInteger(value.retrieved)&&
        value.run<=value.firstFetch&&value.firstFetch<=value.retrieved&&value.retrieved<=now)return false
    stop()
    dispose?.();dispose=null;comparison=null;grid=null
    mount.replaceChildren()
    needsLocal=false;interrupted=false;error=true;clockConflict=true
    finishedStatus()
    return true
  }
  function describe(){
    const now=Date.now()
    if(rejectClock(grid,now))return
    stats.replaceChildren()
    if(clockConflict){
      notice.replaceChildren()
      notice.textContent=t('حُجب الحقل لتعذّر مطابقة وقت الجلب. تحقّق من الساعة ثم أعد فتح الأطلس.',
        'Field withheld because the retrieval time is inconsistent. Check the clock and reopen the atlas.')
      notice.classList.toggle('aged',true)
      method.textContent=''
      return
    }
    if(!grid&&busy)return
    if(!grid){notice.textContent=t('لا توجد قراءة متحققة لهذا الاختيار.','No verified reading for this selection.');method.textContent='';return}
    const past=now>grid.times.at(-1),old=now-grid.run>=12*hour
    const age=Math.floor((now-grid.run)/60000)
    notice.replaceChildren()
    const kind=grid.embedded?t('لقطة مضمّنة','Bundled run'):t('دورة محفوظة','Stored run')
    const phase=past?t('تاريخية','Historical'):old?t('متقادمة','Stale'):t('توقع عددي','Forecast')
    el(notice,'span','',kind+' · '+phase+' · ')
    el(notice,'bdi','',utc(grid.run)).dir='ltr'
    el(notice,'span','',t(' · عمر الدورة ',' · Run age '))
    el(notice,'bdi','',Math.floor(age/60)+'h '+age%60+'m').dir='ltr'
    notice.classList.toggle('aged',past||old||error)
    for(const [name,v] of [[t('المصدر','Source'),grid.source],[t('التغطية','Coverage'),label()],
      [t('أول جلب','First retrieval'),utc(grid.firstFetch)],[t('آخر جلب','Last retrieval'),utc(grid.retrieved)],
      [t('الدورة التالية المتوقعة','Next nominal run'),utc(grid.run+6*hour)],
      [t('آخر صلاحية','Last valid'),utc(grid.times.at(-1))]]){
      const b=el(stats,'div');el(b,'small','',name);el(b,'bdi','',v)
    }
    if(profile==='A'){
      method.textContent=t('GEFS-Chem · توقع تركيز سطحي كل 3 ساعات. دورة مستقلة عن GFS وCAMS. لا رصد محلي، ولا تُعرض رياح من دورة أخرى.','GEFS-Chem · forecast surface concentration every 3 h. Separate from GFS and CAMS. No local measurements or winds from another cycle.')
      return
    }
    const schedule=opts.readOnly?t('العرض من التخزين فقط. التحقق التلقائي متوقف.','Saved content only. Automatic checking is off.'):
      t('يُعاد التحقق كل 15 دقيقة أثناء ظهور الشاشة.','Checks every 15 minutes while visible.')
    method.textContent=t('تجريبي · دورة كل 6 ساعات وقد يتأخر النشر. خمسة مواعيد بفاصل 3 ساعات. التكبير والاستيفاء لا يضيفان دقة.',
      'Experimental · 6 h cycles, publication may lag. Five 3-hour steps. Zoom and interpolation add no resolution.')+' '+schedule+
      (profile==='R'?t(' تتوقف المسارات عند حواف المنطقة.',' Paths stop at the regional edges.'):t(' تلتقي الحافتان عند خط التاريخ وتتوقف المسارات عند القطبين.',' Edges meet at the dateline and paths stop at the poles.'))+
      (grid.upper?t(' مستوى ضغط متغيّر الارتفاع. تُحجب الخلية عند سطح الأرض وتحته.',' Pressure levels vary in height. At or below ground is masked.'):'')
  }
  function stop(){
    const w=worker
    worker=null;busy=false
    w?.terminate()
  }
  function finishedStatus(){
    update.disabled=!!opts.readOnly
    status.textContent=clockConflict?t('تعارض الساعة','Clock conflict'):interrupted?t('توقّف التحديث عند إخفاء الشاشة. يمكنك فحص الدورة مجددًا.','Update paused while hidden. Check the run again when ready.'):
      error?t('تعذّر التجديد','Update unavailable'):t('اكتمل الفحص','Check complete')
    describe()
  }
  function finish(failed){
    error=failed;stop();finishedStatus()
  }
  function display(value,selection=null,savedComparison=null){
    if(rejectClock(value,Date.now()))return
    dispose?.()
    comparison=null
    grid=value
    const now=Date.now()
    const history=profile==='R'?(parent,selectTime)=>{
      comparison=compareRuns(parent,value,opts,selectTime,priorRun,savedComparison)
      savedComparison=null
      return comparison
    }:null
    const initialTime=Math.min(grid.times.at(-1),Math.max(grid.times[0],Math.floor(now/hour)*hour))
    dispose=renderExplorer(mount,{...opts,grid,history,initialTime,selection,prefs:viewPrefs,save})
    describe()
  }
  // Moving a live request between layouts stays synchronous on the UI thread.
  // A display change must never cause a second forecast request.
  function connect(w){
    worker=w
    w.onmessage=({data})=>{
      if(ended||worker!==w)return
      if(data.grid){
        try{display(data.grid,dispose?.selection?.())}
        catch{finish(true)}
      }else if(data.run)status.textContent=t('فحص ','Checking ')+utc(data.run)+' · '+data.count+'/5'
      else finish(!data.done)
    }
    w.onerror=()=>{if(w===worker)finish(true)}
  }
  function start(mode,local=false){
    if(ended||busy||mode==='check'&&(opts.readOnly||document.hidden))return
    if(clockConflict){clockConflict=false;notice.replaceChildren();notice.classList.toggle('aged',false)}
    needsLocal=false
    privateRead=!!(opts.readOnly||local||document.hidden)
    if(!local)interrupted=!!document.hidden&&!opts.readOnly
    busy=true;last=Date.now();update.disabled=true
    status.textContent=t('جارٍ التحقق…','Checking…')
    if(!grid)notice.textContent=t('سيظهر الحقل بعد التحقق من المواعيد الخمسة. قد يستغرق ذلك دقيقة أو أكثر.','The field appears once all five times pass checks. This can take a minute or more.')
    try{
      const w=new Worker(new URL('./updates-worker.js',import.meta.url),{type:'module'})
      connect(w)
      w.postMessage({profile,mode,readOnly:privateRead,previous:grid?.run??0})
    }catch{finish(true)}
  }
  region.onchange=level.onchange=()=>{
    stop();dispose?.();dispose=null;comparison=null;grid=null;mount.replaceChildren()
    level.disabled=region.value!=='W'
    if(level.disabled)level.value='surface'
    profile=level.value==='surface'?region.value:level.value
    describe();start('open')
  }
  if(carry){
    last=carry.last
    clockConflict=!!carry.clockConflict
    error=carry.error
    privateRead=!!carry.privateRead
    interrupted=!!carry.interrupted
    needsLocal=!!carry.needsLocal
    details.open=carry.details
    if(carry.grid)display(carry.grid,carry.selection,carry.comparison)
    if(clockConflict&&carry.worker){carry.worker.terminate();carry.worker=null}
    if(carry.worker){
      busy=true;update.disabled=true
      status.textContent=t('جارٍ التحقق…','Checking…')
      connect(carry.worker)
      carry.worker=null
      if(document.hidden||opts.readOnly)pauseNetwork()
    }else finish(error)
    carry=null
  }else{describe();start('open')}
  function pauseNetwork(){
    if(ended||!worker||privateRead)return
    interrupted=true
    needsLocal=!grid
    stop()
    finishedStatus()
  }
  function visibility(){
    if(ended)return
    if(document.hidden){pauseNetwork();return}
    describe()
    // One cache read may be needed if we were hidden before the first frame.
    // No catch-up fetch, including after a page restore or a language change.
    if(needsLocal&&!grid&&!busy)start('open',true)
  }
  document.addEventListener('visibilitychange',visibility,lifecycle)
  window.addEventListener('pageshow',visibility,lifecycle)
  timer=setInterval(()=>{
    if(ended||document.hidden)return
    describe()
    if(!clockConflict&&!opts.readOnly&&!busy&&Date.now()-last>=900000)start('check')
  },30000)
  function close(){
    ended=true;events.abort();clearInterval(timer);stop();dispose?.();dispose=null;grid=comparison=null
  }
  close.take=()=>{
    const saved={profile,last,error,details:details.open,grid,worker,privateRead,interrupted,needsLocal,clockConflict,
      selection:dispose?.selection?.(),comparison:comparison?.selection()}
    // Retire the old callbacks. The caller transfers or terminates this worker.
    worker=null
    return saved
  }
  return close
}
