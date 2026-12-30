import {describe} from './guide.js'
import {verification,strictSample} from './verified-sample.js'
import {mapLayers} from './flowDraw.js'
import {layersSeen,history,labels,mark,layerTitle} from './provenance.js'
import {el} from './view.js'
import {fogConflict,freshness,amountNotice,unknownAmountPeriod,HOUR} from './domain.js'
const utc=n=>Number.isFinite(n)?new Date(n).toISOString().slice(0,16).replace('T',' ')+' UTC':'—'
const utcSecond=n=>new Date(n).toISOString().slice(0,19).replace('T',' ')+' UTC'
export function amountIntervals(hours){
  const windows=[]
  for(const row of hours){
    if(!row.amountConflict)continue
    const prior=windows.at(-1),start=row.time-HOUR
    if(prior&&prior[1]===start)prior[1]=row.time
    else windows.push([start,row.time])
  }
  return windows
}
export function quality(root,ar,city,data,air,displayName=city.name){
  const t=(a,b)=>ar?a:b
  const card=el(root,'details','quality-center panel')
  el(card,'summary','',t('مركز جودة البيانات','Data Quality Center'))
  const box=el(card,'div','quality-grid')
  // Treat point coordinates, UTC labels and numeric pairs as atomic LTR
  // text even in Arabic. All values are inserted as text, never markup.
  const ltr=value=>({value})
  function pieces(node,parts){
    for(const part of parts){
      if(typeof part==='string')el(node,'span','',part)
      else el(node,'bdi','',part.value).dir='ltr'
    }
    return node
  }
  function fill(){
    const state=new Set()
    let focus
    for(const d of box.querySelectorAll?.('details[data-section]')??[]){
      if(d.open)state.add(d.dataset.section)
      if(d.firstElementChild===document.activeElement)focus=d.dataset.section
    }
    box.replaceChildren()
    function item(title,...rows){
      const block=el(box,'section')
      el(block,'strong','',title)
      for(const line of rows)if(line){
        if(Array.isArray(line))pieces(el(block,'div'),line)
        else el(block,'div','',line)
      }
      return block
    }
    for(const [title,report,description] of [
      ['Open-Meteo · Best Match',data,t('تقدير وتوقع · يختلف النموذج والدقة حسب الموقع.','Estimate and forecast · model and resolution vary by location.')],
      ['CAMS · Open-Meteo',air,t('تقدير جودة الهواء · المصدر العالمي نحو 0.4° كل 3 ساعات.','Estimated air quality · global source ~0.4° every 3 hours.')]
    ]){
      const meta=describe(report,Date.now()),age=meta?.age
      const section=item(title,[displayName+' · ',ltr(city.lat+'°, '+city.lon+'°')],
        !report||age==='expired'?t('غير متاح','Unavailable'):age==='recent'?t('ضمن فترة الحداثة','Within freshness window'):t('متقادم','Stale'),
        description,
        meta?[t('نقطة الاستجابة ','Response point '),ltr(meta.grid.join(', ')+' · '+(meta.elevation==null?'—':meta.elevation+' m'))]:'',
        [t('الصلاحية · ','Valid · '),ltr(utc(report?.current?.time))],
        [t('الجلب · ','Retrieved · '),ltr(utc(report?.retrieved))],
        t('وقت الدورة غير متاح.','Run time unavailable.')+
          (meta?.interval?t(' فترة الاستجابة ',' Response interval ')+meta.interval+t(' ث.',' s.'):''))
      if(meta&&meta.rendered>=meta.retrieved){
        const row=el(section,'div','',t('منذ الجلب · ','Since retrieval · '))
        el(row,'span','',Math.floor((meta.rendered-meta.retrieved)/60000)+t(' د',' min')).dataset.received=meta.retrieved
      }
    }
    if(air?.current?.interval){
      item(t('حدود بيانات الهواء','Air data limits'),t('الارتفاع عند نقطة الاستجابة يصف التضاريس. فترة الاستجابة لا تحدد زمن حساب مؤشر الهواء ولا الخطوة الأصلية للنموذج.','Response elevation describes terrain. The response interval does not identify the AQI averaging period or the native model step.'))
    }
    if(data&&freshness(data,Date.now())!=='expired'){
      const stale=freshness(data,Date.now())==='stale'
      if(data.current?.amountPeriodUnknown){
        const bad=item(t('مدة الهطول الحالي','Current precipitation interval'),unknownAmountPeriod(ar),utc(data.current.time))
        mark(bad,ar,'Unavailable',stale&&'Stale')
      }
      const hours=data.hours??[]
      const conflicts=hours.filter(h=>h.amountConflict)
      const days=(data.days??[]).filter(d=>d.amountConflict)
      if(data.current?.amountConflict||conflicts.length||days.length){
        const issue=item(t('تعارض في بيانات الهطول','Precipitation conflict'),amountNotice(ar),
          data.current?.amountConflict?t('التقدير الحالي · ','Current estimate · ')+'⁦('+utcSecond(data.current.time-data.current.interval*1000)+', '+utcSecond(data.current.time)+']⁩':'',
          conflicts.length?t('ساعات متأثرة في الاستجابة · ','Affected response hours · ')+conflicts.length:'',
          days.length?[t('أيام محلية متأثرة · ','Affected local days · '),ltr(days.map(row=>row.date).join(', '))]:'',
          t('قد تتباين مصادر النموذج أو عمليات التقريب والمعالجة. لا نعدّل القيمة محليًا.','Different model inputs, processing or rounding may explain it. We do not correct the source locally.'))
        issue.className='amount-issue'
        if(conflicts.length){
          const span=el(issue,'details','amount-periods')
          span.dataset.section='amounts'
          el(span,'summary','',t('فترات الساعات المحجوبة','Withheld hourly intervals'))
          el(span,'small','',t('البداية مستبعدة والنهاية مشمولة.','Start excluded, end included.'))
          for(const [from,to] of amountIntervals(hours)){
            const row=el(span,'div')
            el(row,'bdi','', '('+utc(from)+', '+utc(to)+']').dir='ltr'
          }
        }
        mark(issue,ar,'Conflicting','Unavailable',stale&&'Stale')
      }
      const affected=hours.filter(h=>h.time>Date.now()&&fogConflict(h))
      if(fogConflict(data.current)||affected.length){
        const block=item(t('تعارض محتمل بين الضباب والرؤية','Possible fog and visibility conflict'),
          t('رمز 45 أو 48 مع رؤية تتجاوز 1000 م في الموعد نفسه. قد تختلف مدخلات النموذج.','Code 45 or 48 with visibility over 1000 m at the same time. Model inputs may differ.'),
          fogConflict(data.current)?[t('التقدير الحالي · ','Current estimate · '),ltr(utc(data.current.time))]:'',
          affected.length?[t('عدد الساعات المقبلة المتأثرة · ','Affected forecast hours · ')+affected.length+' · '+t('أولها ','First '),ltr(utc(affected[0].time))]:'')
        mark(block,ar,'Conflicting',freshness(data,Date.now())==='stale'&&'Stale')
      }
    }
    item(t('الحقول الجوية','Weather fields'),'NOAA · GFS / GEFS-Chem',
      t('الشبكة الأصلية لقطة ثابتة إقليمية 0.25°. شبكة GFS المتجددة تغطي العالم 1° والمنطقة 0.25°. تظهر الدورة والصلاحية والعمر والجلب مع الخريطة المتجددة.','Original regional snapshot at 0.25°. Updating GFS covers the globe at 1° or the region at 0.25°. Run, validity, age and retrieval are on that map.'),
      t('القيم بين العقد مستوفاة. الهطول توقع. لا تغطية رادار مثبتة هنا.','Between nodes values are interpolated. Rain is forecast. No verified radar here.'))
    item(t('اختلاف المصادر','Model disagreement'),'GFS · ICON · IFS · AIFS',
      t('يعرض المختبر المدى والفروق عند نفس الموعد. قد تتشارك المنتجات المدخلات. الاختلاف لا يثبت خطأً ولا يعطي احتمالًا معايرًا.','The lab compares matched times. Products can share inputs. Spread alone establishes neither error nor calibrated probability.'),
      t('عُزل هطول سالب في IFS. الشرطة تعني غياب قراءة صالحة، والصفر قيمة فعلية.','Negative IFS precipitation is excluded. A dash means no valid value. Zero is a value.'))
    item(t('رصد مستقل · عينة تاريخية','Independent observations · historical sample'),'NOAA AWC METAR × GFS · 2026-12-14 09 UTC',
      t('بغداد وأربيل والبصرة · 3 مطابقات استعادية. متوسط الخطأ المطلق للحرارة 1.72°م وللسرعة 4.93 كم/س وللاتجاه 80.48°.','Baghdad, Erbil and Basra · 3 retrospective pairs. MAE 1.72°C, 4.93 km/h, direction 80.48°.'),
      t('رياح ضعيفة ومتغيرة. عينتان ثابتتا الاتجاه أعطتا 98.04°. لا ترتيب للنماذج.','Weak and variable wind. Two non-variable reports gave 98.04°. No ranking.'))
    const v=verification
    const fmt=x=>Number.isFinite(x)?x.toFixed(2):'—'
    const places={ORBI:'بغداد / Baghdad',ORMM:'البصرة / Basra',ORER:'أربيل / Erbil',OKKK:'الكويت / Kuwait',LTAC:'أنقرة / Ankara',OERK:'الرياض / Riyadh',HECA:'القاهرة / Cairo',FAOR:'جوهانسبرغ / Johannesburg',YSSY:'سيدني / Sydney',RJTT:'طوكيو / Tokyo',WSSS:'سنغافورة / Singapore',LEMD:'مدريد / Madrid',SBGR:'ساو باولو / São Paulo'}
    function fold(title,key){
      const d=el(box,'details')
      d.dataset.section=key
      el(d,'summary','',title)
      return d
    }
    const past=fold(t('سجل الجلسة · آخر 24 تغيرًا','Session log · last 24 changes'),'history')
    for(const h of history)pieces(el(past,'p'),[h.name+' · ',ltr(utc(h.at)),' · '+(ar?labels[h.age]:h.age)+' · '+
      t('جلب المدينة أو دورة الخريطة ','City retrieval or map run '),ltr(utc(h.run))])
    const inventory=fold(t('الطبقات المفتوحة في الجلسة','Layers loaded this session')+' · '+layersSeen.size,'layers')
    el(inventory,'p','',t('A جسيمات GEFS-Chem، R الإقليم المتجدد، W العالم، الأرقام ضغط hPa، snapshot لقطة ثابتة. افتح خريطة لرؤية آخر دورة تحققت منها.','A GEFS-Chem, R regional, W world, numbers in hPa, snapshot fixed. Open a map to inspect its last validated run.'))
    for(const {k,id,source,run,end} of layersSeen.values()){
      const p=el(inventory,'p')
      const flags=mark(p,ar,'Forecast','Experimental',Date.now()>end&&'Historical',Date.now()-run>=43200000&&'Stale')
      pieces(p,[id+' · '+layerTitle(k,/^\d+$/.test(id),ar,mapLayers[k])+' · '+source+' · ',ltr(utc(run)),' · '+flags])
    }
    item(t('تحقق استباقي · أرشيف ثابت','Prospective check · frozen archive'),[ltr('NOAA AWC METAR · '+utc(v.asOf))],
      [t('مؤرشف / ناضج / مطابق / مفقود / ملتبس / معلّق','Planned / matured / matched / missing / ambiguous / pending')+' · ',ltr([v.planned,v.matured,v.matched,v.missing,v.ambiguous,v.pending].join(' / '))],
      t('محطة ووقت مميزان · ','Distinct station-times · ')+v.distinctMatched,
      t('عينة مترابطة. لا ترتيب ولا معايرة مطر معتمدة. الأخطاء المطلقة بالوحدات المبيّنة. الأفق من الحفظ.','Dependent sample. No ranking or validated rain calibration. Absolute errors in the units shown. Lead from archive.'))
    // Samples are correlated across providers. Never divide these counts into a skill percentage.
    const archive=el(box,'section','quality-archive')
    el(archive,'strong','',t('التحقق من التوقعات · عينة محفوظة','Forecast verification · archived sample'))
    pieces(el(archive,'p','cutoff'),[t('آخر تقييم محفوظ · ','Archive cutoff · '),ltr(utc(v.asOf))])
    const counts=el(archive,'div','quality-counts')
    for(const [label,n] of [[t('مطابقات','Matched'),v.matched],[t('محطة ووقت مميّزان','Distinct station-times'),v.distinctMatched],[t('بلا رصد مطابق','No match'),v.missing],[t('بانتظار الرصد','Pending'),v.pending]]){
      const cell=el(counts,'div')
      el(cell,'bdi','',n)
      el(cell,'span','',label)
    }
    el(archive,'p','strict-count',t('مع استبعاد التقارير المستلمة قبل موعدها · ','Excluding reports received early · ')+
      strictSample.matched+t(' مطابقة من ',' matches across ')+strictSample.distinctMatched+t(' زوج محطة ووقت',' station-times'))
    el(archive,'p','archive-note',t('لا تتحدث هذه العينة تلقائيًا. قد تستخدم نماذج عدّة الرصد نفسه. لا تكفي النتائج لترتيب النماذج أو اعتماد معايرة المطر.','This sample does not refresh automatically. Several models can share one observation. No model ranking or validated rain calibration.'))
    const scores=m=>m?[ltr('n='+m.n+' · MAE '+fmt(m.tempMaeC)+' °C · '+fmt(m.windMaeKmh)+' km/h · '+
      fmt(m.directionMaeDeg)+(Number.isFinite(m.directionMaeDeg)?'°':'')+' (n='+m.directionN+')'),' · '+
      t('استمرارية الرياح ','Wind persistence '),ltr(fmt(m.windRefMaeKmh)+' km/h')]:['—']
    for(const model of v.models){
      const d=fold(model.id+' · n='+model.matched,'model-'+model.id)
      pieces(el(d,'p'),scores(model.all))
      for(const s of model.stations){
        const p=el(d,'p')
        const conflict=s.status==='ambiguous'
        mark(p,ar,'Derived','Historical',conflict&&'Conflicting',!s.metrics&&'Unavailable')
        const detail=conflict?[t('تعارض','Conflict')]:s.metrics?scores(s.metrics):[t('لا رصد مطابق','No matching observation')]
        pieces(p,[s.id+' · '+(places[s.id]?.split(' / ')[ar?0:1]??'')+' · ',ltr(utc(s.valid)),' · ',ltr(fmt(s.leadHours)+' h'),' · ',...detail])
      }
    }
    for(const d of box.querySelectorAll?.('details[data-section]')??[]){
      if(state.has(d.dataset.section))d.open=true
      if(focus&&d.dataset.section===focus)d.firstElementChild.focus({preventScroll:true})
    }
    item(t('سياسة الدقة','Accuracy policy'),t('المرصود قياس، والمشتق حساب، والمتوقع أو المقدر مخرج نموذج. تبقى البيانات التاريخية والمتقادمة والتجريبية مميزة، وتُحجب القيم غير الصالحة.','Observed means measured, derived means calculated. Forecasts and estimates are model outputs. Historical, stale and experimental data are qualified. Invalid values are withheld.'),
      'DATA_ACCURACY_GATE · '+t('الاعتماد العلمي مفتوح','Scientific acceptance pending'))
  }
  card.ontoggle=()=>{if(card.open)fill()}
}
