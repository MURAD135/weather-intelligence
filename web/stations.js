import {mark} from './provenance.js'
import {element as el,metric,printed} from './charts.js'
import {bearing} from './flow.js'

// Dated factual extracts only. NOAA AWC stationinfo + METAR retrieved 2026-12-14
// 09:16:39/41 UTC and checked against dated METAR at 09:20:20 UTC. See OBSERVATIONS-03-AR.
// Temperature and dew point °C, wind knots and degrees FROM, QNH hPa, visibility metres.
// Model tuple = bilinear temperature °C and u,v m/s before deriving direction or speed.
export const stationRun=Date.UTC(2026,11,14)
export const stationTime=stationRun+9*3600000
export const stationSource='5c14f4c989bef2c5169d41838998fe4c72d4eeb07dc51d8d49927e8712fbc111'
export const sampleStations=[
  {id:'ORBI',name:['بغداد','Baghdad'],lat:33.263,lon:44.235,height:37,
    time:stationTime,c:16,dew:6,kt:3,from:40,qnh:1018,vis:10000,atLeast:true,qc:16,variable:true,
    model:[15.809342905883792,0.2663470368218418,-2.838569560489656]},
  {id:'ORER',name:['أربيل','Erbil'],lat:36.232,lon:43.951,height:399,
    time:stationTime,c:13,dew:5,kt:3,from:110,qnh:1019,vis:9000,qc:1,corrected:true,
    model:[11.982482989868164,0.9050054203662864,-0.6047447641963928]},
  {id:'ORMM',name:['البصرة','Basra'],lat:30.549,lon:47.662,height:2,
    time:stationTime,c:18,dew:9,kt:15,from:100,qnh:1015,vis:10000,atLeast:true,qc:0,
    model:[21.944872617797852,-4.121845153793335,3.4391576054382353]},
  {id:'ORNI',name:['النجف','Najaf'],lat:31.99,lon:44.405,height:33,
    time:stationTime-3600000,c:14,dew:10,kt:0,from:null,qnh:1018,vis:6000,qc:0},
  {id:'ORSU',name:['السليمانية','Sulaymaniyah'],lat:35.56,lon:45.318,height:760,time:null}
]

export function gridDistance(lat,lon) {
  const radians=Math.PI/180
  const a=Math.round(lat*4)/4,b=Math.round(lon*4)/4
  const d=Math.sin((a-lat)*radians/2)**2+
    Math.cos(a*radians)*Math.cos(lat*radians)*Math.sin((b-lon)*radians/2)**2
  return 12742*Math.asin(Math.sqrt(d))
}

export function stationPair(row,imperial=false) {
  if(row.time!==stationTime||!row.model||row.model.length!==3||
    ![row.c,row.kt,...row.model].every(Number.isFinite)) return null
  const [c,u,v]=row.model
  const tc=x=>imperial?x*1.8+32:x
  const speed=x=>x*(imperial?3600/1609.344:3.6)
  const wind=speed(Math.hypot(u,v)),from=bearing(u,v)
  const obs=speed(row.kt*1852/3600)
  const angular=row.kt>0&&Number.isFinite(row.from)&&Number.isFinite(from)
  return {
    temp:[tc(row.c),tc(c),tc(c)-tc(row.c)],
    speed:[obs,wind,wind-obs],
    direction:[row.kt>0?row.from:null,from,angular?(from-row.from+540)%360-180:null]
  }
}

export function stationStats(pairs,key) {
  const d=pairs.map(p=>p?.[key]?.[2]).filter(Number.isFinite)
  const count=d.length
  if(!count) return {count}
  const mean=f=>d.reduce((a,x)=>a+f(x),0)/count
  return {count,mae:mean(Math.abs),rmse:Math.sqrt(mean(x=>x*x)),bias:mean(x=>x)}
}

const stamp=ms=>new Date(ms).toISOString().slice(0,16).replace('T',' ')+' UTC'
const num=x=>Number.isFinite(x)?x.toFixed(2):'—'
const delta=x=>Number.isFinite(x)?(x>0?'+':'')+num(x):'—'
export function renderStations(root,{ar,imperial}){
  const t=(a,b)=>ar?a:b
  const section=el(root,'section','panel wx-historical-stations')
  section.dir=ar?'rtl':'ltr'
  const heading=el(section,'div','st-heading')
  el(heading,'h2','',t('محطات العراق · مقارنة مؤرّخة','Iraq stations · archived comparison'))
  el(heading,'span','',t('عينة تاريخية','Historical sample'))
  const times=el(section,'div','st-times')
  el(times,'span','',t('تشغيل GFS','GFS run'))
  el(times,'bdi','',stamp(stationRun))
  el(times,'span','',t('موعد المقارنة','Valid time'))
  el(times,'bdi','',stamp(stationTime))
  const rows=sampleStations.map(s=>({s,p:stationPair(s,imperial)}))
  const units={temp:imperial?'°F':'°C',speed:imperial?'mph':'km/h',direction:'°'}
  const labels={temp:t('الحرارة','Temperature'),speed:t('سرعة الرياح','Wind speed'),direction:t('اتجاه القدوم','Wind from')}
  const scores=el(section,'div','st-scores')
  for(const key of Object.keys(labels)){
    const stat=stationStats(rows.map(r=>r.p),key)
    const item=el(scores,'div')
    el(item,'span','',labels[key])
    el(item,'bdi','',num(stat.mae)+' '+units[key])
    el(item,'small','',t('متوسط الخطأ المطلق','Mean absolute error')+' · n='+stat.count)
    if(key!=='direction') el(item,'small','st-stat','RMSE '+num(stat.rmse)+' · '+t('انحياز ','Bias ')+delta(stat.bias))
  }
  el(section,'p','st-note',t(
    'لقطة واحدة بعد الحدث. الفرق يساوي التوقع ناقص الرصد. حسبنا اتجاه الرياح بأقصر قوس، وشملت العينة رياحًا ضعيفة ومتغيّرة. لا تكفي لتقييم أداء النموذج أو لاتخاذ قرارات الطيران.',
    'One retrospective sample. Differences are forecast minus observation. Direction errors use the shortest arc and include light and variable winds. Insufficient for judging model skill or for aviation decisions.'))
  const cards=el(section,'div','st-cards')
  const format=(k,v)=>{
    const m=metric(k,ar,imperial)
    return printed(m.value(v),m.unit)+' '+m.unit
  }
  for(const {s,p} of rows) {
    const card=el(cards,'article','st-site')
    const title=el(card,'div','st-city')
    el(title,'strong','',s.name[ar?0:1])
    el(title,'bdi','',s.id)
    const height=imperial?Math.round(s.height/.3048)+' ft':s.height+' m'
    el(card,'bdi','st-location',s.lat.toFixed(3)+'°, '+s.lon.toFixed(3)+'° · '+height)
    if(!s.time){
      el(card,'p','st-note',t('لم يُرجع الطلب تقريرًا لهذه المحطة.','No report returned for this station.'))
      continue
    }
    el(card,'bdi','st-observed','METAR · '+stamp(s.time))
    if(p) {
      const table=el(card,'table')
      table.setAttribute('aria-label',s.id+' · METAR / GFS')
      const header=el(el(table,'thead'),'tr')
      for(const label of [t('المتغير','Field'),'METAR','GFS','Δ']){
        const th=el(header,'th','',label)
        th.scope='col'
        if(label==='Δ') th.setAttribute('aria-label',t('الفرق','Difference'))
      }
      const tbody=el(table,'tbody')
      for(const key of Object.keys(labels)){
        const row=el(tbody,'tr')
        const title=el(row,'th','',labels[key]+' ')
        title.scope='row'
        el(title,'bdi','',units[key])
        p[key].forEach((v,i)=>{
          const cell=el(el(row,'td'),'bdi','',i===2?delta(v):num(v))
          mark(cell,ar,['Observed','Forecast','Derived'][i],i===1&&'Interpolated','Historical',!Number.isFinite(v)&&'Unavailable')
        })
      }
      const dist=gridDistance(s.lat,s.lon)
      const note=el(card,'p','st-note',t('أقرب عقدة للشبكة ','Nearest grid node '))
      el(note,'bdi','',num(imperial?dist/1.609344:dist)+(imperial?' mi':' km'))
    } else {
      el(card,'p','st-note',t('الرصد أقدم بساعة، فاستُبعد من المقارنة.','One hour earlier, excluded from the comparison.'))
      el(card,'bdi','st-location',format('c',s.c)+' · '+format('wind',s.kt*1.852))
    }
    const extra=el(card,'details')
    el(extra,'summary','',t('تفاصيل الرصد والجودة','Observation and quality'))
    const notes=el(extra,'div','st-note')
    for(const [label,value] of [
      [t('نقطة الندى','Dew point'),format('dew',s.dew)],
      ['QNH',format('msl',s.qnh)],
      [t('الرؤية','Visibility'),(s.atLeast?'≥ ':'')+format('visibility',s.vis)],
      ['qcField',s.qc]
    ]) {
      const line=el(notes,'div', '',label+' ')
      el(line,'bdi','',value)
    }
    if(s.corrected) el(notes,'p','',t('تقرير مصحّح COR','Corrected report · COR'))
    if(s.variable) el(notes,'p','',t('اتجاه متغيّر من 360° إلى 130°','Direction varied from 360° to 130°'))
    if(!s.kt) el(notes,'p','',t('سكون · الاتجاه غير محدد','Calm · direction undefined'))
  }
  el(section,'p','st-note',t(
    'المصدر NOAA Aviation Weather Center ‏(METAR) وNOAA GFS ‏0.25°. جمعنا القيم في 14 ديسمبر 2026 بين 09:16 و09:21 UTC. الحرارة عند مترين والرياح عند عشرة أمتار من النموذج باستيفاء ثنائي الخطية عند المحطة. ارتفاع تضاريس النموذج غير متاح، فلم نُجرِ تصحيحًا للارتفاع. رمز الجودة من المصدر دون اعتماد مستقل.',
    'NOAA Aviation Weather Center (METAR) and NOAA GFS 0.25°. Retrieved 14 Dec 2026, 09:16–09:21 UTC. Model temperature at 2 m and wind components at 10 m interpolated bilinearly at each station. Model terrain unavailable, no elevation correction. Source quality codes shown without independent certification.'))
  return section
}
