import {fogConflict,HOUR,dayKey,freshness,point,check} from './domain.js'

// Adapt only validated point reports. Never infer a cycle from the download time.
export function describe(report,now){
  if(!report)return null
  const {provider,model,grid,location,current,retrieved}=report
  point(location.lat,location.lon)
  point(...grid)
  check(provider==='Open-Meteo'&&['CAMS Global','best_match'].includes(model))
  check([current.time,retrieved,now].every(Number.isSafeInteger))
  const run=Number.isSafeInteger(report.run)&&report.run>0&&report.run<=Math.min(current.time,retrieved)?report.run:null
  return {provider,model,location,grid,elevation:Number.isFinite(report.elevation)?report.elevation:null,
    observation:null,run,valid:current.time,lead:run==null?null:(current.time-run)/HOUR,
    retrieved,rendered:now,age:freshness(report,now),resolution:report.resolution??null,
    uncertainty:report.uncertainty??null,attribution:report.attribution,interval:current.interval??null,
    license:'https://open-meteo.com/en/terms',kind:'Estimated',forecast:'Forecast'}
}

export function sameSite(a,b){
  return !!a&&!!b&&['lat','lon','zone'].every(k=>a[k]===b[k])&&Number.isFinite(a.lat)&&Number.isFinite(a.lon)
}
function comparable(previous,current,now){
  if(!previous||!current||previous.provider!==current.provider||previous.model!==current.model||
     !sameSite(previous.location,current.location)||!Array.isArray(previous.grid)||!Array.isArray(current.grid)||current.grid.length!==2||previous.grid.length!==2||!Number.isFinite(previous.elevation)||
     !previous.grid.every((v,i)=>Number.isFinite(v)&&v===current.grid?.[i])||
     previous.elevation!==current.elevation||previous.retrieved>=current.retrieved||
     freshness(previous,now)==='expired'||freshness(current,now)!=='recent')return null
  return true
}
// Match absolute valid times. Each interval is the hour ending at that UTC timestamp.
export function hourlyRevision(previous,current,now,time){
  if(!comparable(previous,current,now)||current.provider!=='Open-Meteo'||current.model!=='best_match'||
     !Number.isSafeInteger(time)||time<=now||time%HOUR||!Number.isSafeInteger(previous.retrieved)||
     !Number.isSafeInteger(current.retrieved))return null
  const pair=[]
  for(const report of [previous,current]){
    if(!Array.isArray(report.hours))return null
    const selected=report.hours.filter(row=>row?.time===time)
    if(selected.length!==1)return null
    pair.push(selected[0])
  }
  const bounds={c:[-120,80],gust:[0,600],precip:[0,5000],pop:[0,100]}
  const keys=Object.keys(bounds).filter(k=>pair.every(row=>Number.isFinite(row[k])&&row[k]>=bounds[k][0]&&row[k]<=bounds[k][1]))
  return keys.length?{keys,pair,then:previous.retrieved,now:current.retrieved,time}:null
}
export function revision(previous,current,now){
  if(!comparable(previous,current,now))return null
  const zone=current.location.zone
  const date=new Date(Date.parse(dayKey(now,zone)+'T00:00:00Z')+86400000).toISOString().slice(0,10)
  const get=d=>d.days?.find(x=>x.date===date)?.high
  const a=get(previous),b=get(current)
  return [a,b].every(Number.isFinite)?{date,a,b,delta:b-a,then:previous.retrieved,now:current.retrieved}:null
}

// The preceding hour is (end - 1h, end]. Include only whole future hours for totals.
export function windowStats(data,now){
  if(!data||freshness(data,now)!=='recent')return null
  const start=Math.ceil(now/HOUR)*HOUR
  const rows=data.hours.filter(r=>r.time>start&&r.time<=start+12*HOUR)
  if(rows.length!==12||!rows.every((r,i)=>r.time===start+(i+1)*HOUR))return null
  const complete=rows.every(h=>Number.isFinite(h.precip)&&h.precip>=0)
  const wet=complete?rows.findIndex(h=>h.precip>0):-1
  let end=wet
  if(wet>=0)while(end+1<rows.length&&rows[end+1].precip>0)end++
  const a=rows[0],b=rows[3]
  return {start,end:start+12*HOUR,total:complete?rows.reduce((s,h)=>s+h.precip,0):null,
    first:wet<0?null:[rows[wet].time-HOUR,rows[end].time],
    pressure:[a.msl,b.msl].every(Number.isFinite)?{from:a.time,to:b.time,delta:b.msl-a.msl}:null}
}

export const criteria={
  c:['الحرارة','Temperature','°C',-70,70],gust:['الهبّات','Gusts','km/h',1,350],
  precip:['الهطول في ساعة','Hourly precipitation','mm',0.1,500],
  visibility:['انخفاض الرؤية','Low visibility','m',1,100000],
  pm25:['الجسيمات الدقيقة PM2.5','Fine particles PM2.5','µg/m³',1,10000],
  uv:['الأشعة فوق البنفسجية','UV index','UVI',1,30],
  dust:['الغبار','Dust','µg/m³',1,10000],aqi:['جودة الهواء','Air quality','US AQI',1,500]
}
export function ruleOK(rule){
  if(!rule||typeof rule.field!=='string'||!Object.hasOwn(criteria,rule.field)||![6,12,24].includes(rule.period))return false
  const [,,,min,max]=criteria[rule.field]
  return Number.isFinite(rule.limit)&&rule.limit>=min&&rule.limit<=max
}
// A watch is unique by requested location (including zone) and variable.
// Replacing a threshold is independent of every other saved watch.
export function updateRules(items,site,field,rule){
  if(!Array.isArray(items)||typeof site!=='string'||!site||site.length>=150||
     typeof field!=='string'||!Object.hasOwn(criteria,field))return null
  if(rule!==null&&(!ruleOK(rule)||rule.site!==site||rule.field!==field))return null
  const other=items.filter(r=>r.site!==site||r.field!==field)
  if(!rule)return other
  return other.length<24?[rule,...other]:null
}
export function watchForecast(data,air,city,rule,now){
  if(!ruleOK(rule))return null
  const {field,limit,period}=rule
  const report=['dust','pm25','aqi'].includes(field)?air:data
  if(field==='pm25'&&(report?.provider!=='Open-Meteo'||report.model!=='CAMS Global'||report.standard!=='US AQI'||!Array.isArray(report.hours)))return {state:'unavailable'}
  if(!report||!sameSite(report.location,city)||freshness(report,now)!=='recent')return {state:'unavailable'}
  const rows=report.hours.filter(r=>r.time>now&&r.time<=now+period*HOUR)
  if(!rows.every((h,i)=>h.time===(Math.floor(now/HOUR)+i+1)*HOUR))return {state:'unavailable'}
  const [min,max]={c:[-120,80],gust:[0,600],precip:[0,5000],visibility:[0,1000000],uv:[0,100],dust:[0,1000000],pm25:[0,1000000],aqi:[0,100000]}[field]
  const valid=h=>!(field==='visibility'&&fogConflict(h))&&Number.isFinite(h[field])&&h[field]>=min&&h[field]<=max&&(field!=='aqi'||Number.isInteger(h[field]))
  const hits=rows.filter(h=>valid(h)&&(field==='visibility'?h[field]<=limit:h[field]>=limit))
  const partial=rows.length!==period||rows.some(h=>!valid(h))
  if(!hits.length)return {state:partial?'unavailable':'clear',report}
  return {state:'hit',first:hits[0],count:hits.length,partial,report}
}
export function closestStep(steps,now,stride){
  if(!Number.isFinite(now)||!steps.length||now<steps[0]||now>steps.at(-1)||!Number.isInteger(stride)||stride<1)return null
  let result=0
  for(let i=stride;i<steps.length;i+=stride)if(Math.abs(steps[i]-now)<Math.abs(steps[result]-now))result=i
  return result
}

// Exact UTC samples only. Each series has its own completeness and extrema.
// Keep earliest tied time. Missing single hours preclude a claimed peak.
export function airWindow(report,city,now,n=12){
  if(![6,12,24].includes(n)||report?.model!=='CAMS Global'||report.provider!=='Open-Meteo'||
     report.standard!=='US AQI'||!sameSite(city,report.location)||Math.abs(city.lat)>90||Math.abs(city.lon)>180||
     typeof city.zone!=='string'||!city.zone||
     freshness(report,now)!=='recent'||!Array.isArray(report.hours))return null
  const start=(Math.floor(now/HOUR)+1)*HOUR,end=start+(n-1)*HOUR
  const rows=report.hours.filter(r=>r?.time>=start&&r.time<=end)
  if(rows.length!==n||!rows.every((r,i)=>r.time===start+i*HOUR))return null
  const peaks={}
  for(const key of ['dust','pm25','aqi']){
    const series=rows.map(r=>r[key])
    const ok=series.every(v=>Number.isFinite(v)&&v>=0&&(key==='aqi'?Number.isInteger(v)&&v<=100000:v<=1000000))
    if(!ok){peaks[key]=null;continue}
    const value=Math.max(...series),first=series.indexOf(value)
    peaks[key]={value,time:rows[first].time,count:series.filter(v=>v===value).length}
  }
  return {start,end,peaks}
}
