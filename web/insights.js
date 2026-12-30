import {HOUR, dayKey, freshness, temperature, windReading, readingText} from './domain.js'

function peak(rows,key) {
  // Report no maximum if a sample within the named period is missing.
  if (!rows.length || !rows.every(r=>Number.isFinite(r[key]))) return null
  return rows.reduce((a,b)=>a[key]>=b[key]?a:b)
}
function coming(rows,now,length) {
  const a = rows.filter(h=>h.time>now && h.time<=now+length*HOUR)
  return a.length===length && a.every((h,i)=>!i || h.time-a[i-1].time===HOUR) ? a : []
}

// Text only. Derived from forecast rows, never alerts, observations or activity guarantees.
export function insights(data,air,now=Date.now(),ar=true,imperial=false,windUnit) {
  if (!data || freshness(data,now)!=='recent') return []
  const t=(a,b)=>ar?a:b, out=[]
  const add=(title,text)=>out.push({title,text})
  const timeZone=data.location.zone
  const date=dayKey(now,timeZone)
  const fmt = new Intl.DateTimeFormat('en-GB',{timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'})
  const occurrences=new Map()
  for(const h of data.hours){
    const key=dayKey(h.time,timeZone)+fmt.format(h.time)
    occurrences.set(key,(occurrences.get(key)||0)+1)
  }
  const stamp = time=>{
    const label=fmt.format(time)
    const day=dayKey(time,timeZone)
    const repeated=occurrences.get(day+label)>1
    const shown=repeated?new Intl.DateTimeFormat('en-GB',{
      timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',timeZoneName:'shortOffset'
    }).format(time):label
    return shown + (day===date?'':t(' غدًا',' tomorrow'))
  }
  const degree=imperial?'°F':'°C'
  const temp=c=>ar?'⁦'+temperature(c,imperial).toFixed(1)+degree+'⁩':temperature(c,imperial).toFixed(1)+degree
  const hours=coming(data.hours,now,12)
  const hot=peak(hours,'c')
  const wet=peak(hours,'pop')
  const gust=peak(hours,'gust')
  if (hot) add(t('أعلى حرارة خلال 12 ساعة','Warmest in 12 hours'),
    t('تُتوقع '+temp(hot.c)+' عند '+stamp(hot.time)+'.',
      'Forecast '+temp(hot.c)+' at '+stamp(hot.time)+'.'))
  if (wet) add(t('الهطول خلال 12 ساعة','Precipitation in 12 hours'),
    wet.pop===0?t('احتمال الهطول المعروض ⁦0%⁩ لكل ساعة.','Each hourly probability is 0%.'):
    t('أعلى احتمال ⁦'+wet.pop+'%⁩ للساعة المنتهية عند '+stamp(wet.time)+'.',
      'Peak chance '+wet.pop+'% for the hour ending at '+stamp(wet.time)+'.'))
  if (gust) {
    const wind=windReading(gust.gust,imperial,windUnit)
    const velocity=readingText(wind.value,true)+' '+(ar?{'m/s':'م/ث','km/h':'كم/س',mph:'ميل/س',kt:'عقدة'}[wind.unit]:wind.unit)
    add(t('أقوى هبّة خلال 12 ساعة','Peak gust in 12 hours'),
      t(velocity+' للساعة المنتهية عند '+stamp(gust.time)+'.',
        velocity+' for the hour ending at '+stamp(gust.time)+'.'))
  }
  const [today,next]=data.days.filter(d=>d.date>=date)
  const tomorrow=new Date(Date.parse(date+'T00:00:00Z')+24*HOUR).toISOString().slice(0,10)
  if (today?.date===date && next?.date===tomorrow && [today.high,next.high].every(Number.isFinite)) {
    const delta=(next.high-today.high)*(imperial?1.8:1)
    const difference=Math.abs(delta).toFixed(1)+degree
    const change=Math.abs(delta)<0.05?t('مماثلة لعظمى اليوم','similar to today'):
      t((delta>0?'أعلى':'أقل')+' من اليوم بمقدار ⁦'+difference+'⁩',
        difference+(delta>0?' higher':' lower')+' than today')
    add(t('عظمى الغد','Tomorrow’s high'),temp(next.high)+t('، ',' · ')+change+'.')
  }
  if (air && air.location.lat===data.location.lat && air.location.lon===data.location.lon &&
    air.location.zone===timeZone && freshness(air,now)==='recent' && Number.isFinite(air.current.aqi)) {
    const worst=peak(coming(air.hours,now,12),'aqi')
    if (worst) add(t('جودة الهواء خلال 12 ساعة','Air quality in 12 hours'),
      t('مؤشر US AQI المقدّر '+air.current.aqi+'، وأعلى قيمة متوقعة '+worst.aqi+' عند '+stamp(worst.time)+'.',
        'Estimated US AQI '+air.current.aqi+', forecast peak '+worst.aqi+' at '+stamp(worst.time)+'.'))
  }
  return out
}
