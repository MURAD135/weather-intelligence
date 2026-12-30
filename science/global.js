// Private prospective experiment, separate from the regional GFS archive.
// UTC milliseconds throughout. No inference of model cycle from capture time.
import {createHash} from 'node:crypto'
import {check,HOUR} from '../web/domain.js'
import {products,decodeModels} from '../web/models.js'

// NOAA Aviation Weather Center stationinfo, 2026-12-14 10:09 UTC.
// Preserve coordinates, elevation in metres and ICAO identity across both requests.
export const stationInfoHash='3f21f4042e94aa0488e66598409f41553d845207e7e03f92f559d6e2d257f681'
export const sites=[
  ['ORBI','Baghdad',33.263,44.235,37],
  ['ORER','Erbil',36.232,43.951,399],
  ['ORMM','Basra',30.549,47.662,2],
  ['OKKK','Kuwait',29.227,47.969,55],
  ['OERK','Riyadh',24.945,46.702,618],
  ['HECA','Cairo',30.133,31.405,142],
  ['FAOR','Johannesburg',-26.139,28.246,1684],
  ['YSSY','Sydney',-33.946,151.173,3],
  ['RJTT','Tokyo',35.553,139.781,5],
  ['WSSS','Singapore',1.368,103.982,17],
  ['LEMD','Madrid',40.466,-3.555,589],
  ['SBGR','Sao Paulo',-23.432,-46.469,745]
].map(([id,name,lat,lon,elevationM])=>({id,name,lat,lon,elevationM,zone:'GMT'}))
export const awc='https://aviationweather.gov/api/data/metar'
export const meteo='https://api.open-meteo.com/v1/forecast'
export const productIds=products.map(p=>p.id)
export const sha=value=>createHash('sha256').update(value).digest('hex')
export const json=data=>JSON.stringify(data,null,2)+'\n'
const isHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const valid=(v,low,high)=>Number.isFinite(v)&&v>=low&&v<=high
const time=t=>Number.isSafeInteger(t)&&t>0&&t<8640000000000000
const hour=t=>time(t)&&t%HOUR===0
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const site=id=>sites.find(s=>s.id===id)
const targetKey=({id,observed})=>id+'/'+observed
const ktToKmh=kt=>Math.round(kt*1852)/1000
const rounded=x=>Math.round(x*1e5)/1e5
export const slots=archived=>[3,5,8,11,14,20,26,32].map(h=>(Math.floor(archived/HOUR)+h)*HOUR)

export function requireSource(s){
  check(time(s?.retrieved)&&time(s.httpDate)&&Math.abs(s.httpDate-s.retrieved)<=300000&&isHash(s.sha256),'source metadata')
}
export function checkMetar(r){
  check(site(r?.id)&&hour(r.observed)&&time(r.received)&&time(r.retrieved)&&
    r.observed<=r.retrieved&&r.received<=r.retrieved,'METAR timestamps')
  check(Number.isSafeInteger(r.qcField)&&r.qcField>=0&&typeof r.variable==='boolean','METAR quality')
  check(valid(r.c,-120,80)&&Number.isInteger(r.kt)&&valid(r.kt,0,300)&&r.kmh===ktToKmh(r.kt),'METAR units')
  return r
}
export function normalizeMetar(raw,retrieved){
  const s=site(raw?.icaoId)
  check(s&&raw.metarType==='METAR'&&s.lat===raw.lat&&s.lon===raw.lon&&s.elevationM===raw.elev,'station')
  const observed=raw.obsTime*1000
  check(Number.isInteger(raw.obsTime)&&hour(observed)&&typeof raw.rawOb==='string','not exact hour')
  const stamp=new Date(observed).toISOString().replace(/[-:T]/g,'').slice(6,12)+'Z'
  const tokens=raw.rawOb.trim().split(/\s+/)
  const i=tokens.indexOf(s.id)
  check(i>=0&&i<=2&&tokens[i+1]===stamp&&!tokens.includes('NIL'),'METAR time token')
  const fields=tokens.slice(i+2,tokens.indexOf('RMK')<0?tokens.length:tokens.indexOf('RMK'))
  const wind=/^(\d{3}|VRB)(\d{2,3})(?:G\d{2,3})?KT$/.exec(fields.find(t=>!['AUTO','COR'].includes(t)))
  check(wind&&Number(wind[2])===raw.wspd,'missing or inconsistent KT')
  const variable=wind[1]==='VRB'||raw.wdir==='VRB'||fields.some(t=>/^\d{3}V\d{3}$/.test(t))
  // No direction stored, including for variable winds. Speed remains an observation.
  check(typeof raw.receiptTime==='string'&&raw.receiptTime.endsWith('Z'),'receipt time')
  return checkMetar({id:s.id,observed,received:Date.parse(raw.receiptTime),retrieved,
    qcField:raw.qcField,c:raw.temp,kt:raw.wspd,kmh:ktToKmh(raw.wspd),variable})
}

export function decodeReports(data,source){
  requireSource(source)
  check(Array.isArray(data)&&data.length<400,'AWC truncated or non-array')
  const seen=new Map(),excluded={}
  for(const item of data){
    let row
    try{row=normalizeMetar(item,source.retrieved)}
    catch(e){
      const why=e instanceof TypeError?'malformed':e.message
      excluded[why]=(excluded[why]??0)+1
      continue
    }
    const key=targetKey(row)
    if(seen.has(key)){
      excluded.ambiguous=(excluded.ambiguous??0)+(seen.get(key)?2:1)
      seen.set(key,null)
    }else seen.set(key,row)
  }
  return {source,receivedCount:data.length,excluded,rows:[...seen.values()].filter(Boolean)}
}

export function persistence(batch){
  const rows=sites.map(({id})=>{
    const latest=batch.rows.filter(r=>r.id===id&&batch.source.retrieved-r.observed<=2*HOUR)
      .sort((a,b)=>b.observed-a.observed)[0]
    check(latest,'no eligible baseline for '+id)
    return latest
  })
  return {...batch,format:'global-persistence/1',provider:awc,rows}
}

function checkBaseline(b,archived){
  check(b?.format==='global-persistence/1'&&b.provider===awc&&b.rows.length===sites.length,'persistence identity')
  requireSource(b.source)
  check(b.source.retrieved<=archived&&archived-b.source.retrieved<=300000,'persistence retrieval')
  b.rows.forEach((r,i)=>{
    checkMetar(r)
    check(r.id===sites[i].id&&r.retrieved===b.source.retrieved&&archived-r.observed<=2*HOUR,'persistence leak or stale')
  })
}
function distanceKm(s,lat,lon){
  const f=Math.PI/180
  const d=Math.sin((lat-s.lat)*f/2)**2+Math.cos(lat*f)*Math.cos(s.lat*f)*Math.sin((lon-s.lon)*f/2)**2
  return rounded(12742*Math.asin(Math.sqrt(d)))
}
function checkForecastValue(v){
  check(valid(v?.c,-120,80)&&valid(v.kmh,0,600)&&valid(v.mm,0,5000)&&valid(v.pop,0,100),'missing or invalid forecast value')
}
export function modelPoint(s,raw,source,times){
  requireSource(source)
  // A negative hourly water total is physically invalid. Keep the original
  // value solely as QC evidence. Never replace it with dry weather, and remove
  // the entire target from all sites and products if that time was requested.
  const hourly={...raw.hourly},rejected=[]
  for(const id of productIds){
    const key='precipitation_'+id
    if(!Array.isArray(hourly[key]))continue
    hourly[key]=hourly[key].map((mm,i)=>{
      if(!Number.isFinite(mm)||mm>=0)return mm
      rejected.push({product:id,valid:hourly.time[i]*1000,negativeMm:mm})
      return null
    })
  }
  const {models}=decodeModels({...raw,hourly},s,source.retrieved)
  const {latitude:lat,longitude:lon,elevation:elevationM}=raw
  check(raw.utc_offset_seconds===0&&valid(elevationM,-500,9000),'invalid provider metadata')
  const responsePoint={lat,lon,elevationM,distanceKm:distanceKm(s,lat,lon)}
  check(responsePoint.distanceKm<=40,'remote provider point')
  const rows=times.filter(t=>!rejected.some(e=>e.valid===t)).map(valid=>{
    const forecast={}
    for(const {id,hours} of models){
      const r=hours.find(h=>h.time===valid)
      check(r,'missing target')
      forecast[id]={c:r.c,kmh:r.wind,mm:r.precip,pop:r.pop}
      checkForecastValue(forecast[id])
    }
    return {valid,forecast}
  })
  return {id:s.id,source,responsePoint,rejected,rows}
}

function commonTargets(points,archived){
  const excluded=new Set()
  for(const p of points){
    for(const r of p.rejected){
      check(productIds.includes(r.product)&&hour(r.valid)&&Number.isFinite(r.negativeMm)&&r.negativeMm<0,'precipitation QC')
      excluded.add(r.valid)
    }
  }
  const common=slots(archived).filter(t=>!excluded.has(t))
  check(common.length>=5,'insufficient complete common times')
  return common
}
export function freeze(points,b,archived){
  const common=commonTargets(points,archived)
  const targets=common.map(valid=>({valid,horizonMs:valid-archived}))
  points=points.map(p=>({...p,rows:p.rows.filter(r=>common.includes(r.valid))}))
  const f={format:'global-prospective/1',archived,issueTime:null,provider:meteo,
    stationInfoHash,sites,products:productIds,baselineSha256:sha(json(b)),targets,points}
  validate(f,b)
  return f
}
export function validate(f,b){
  check(f?.format==='global-prospective/1'&&f.issueTime===null&&time(f.archived)&&
    f.provider===meteo&&f.stationInfoHash===stationInfoHash&&same(f.sites,sites)&&same(f.products,productIds),'forecast identity')
  checkBaseline(b,f.archived)
  check(f.baselineSha256===sha(json(b)),'persistence fingerprint')
  const expected=commonTargets(f.points,f.archived)
  check(f.targets.length===expected.length&&f.points.length===sites.length,'incomplete snapshot')
  f.targets.forEach(({valid,horizonMs},i)=>{
    check(valid===expected[i]&&horizonMs===valid-f.archived&&horizonMs>=2*HOUR&&horizonMs<=36*HOUR,'horizon')
  })
  check(new Set(f.points.map(p=>p.source.sha256)).size===sites.length,'repeated response')
  f.points.forEach((p,i)=>{
    requireSource(p.source)
    const s=sites[i],g=p.responsePoint
    check(p.id===s.id&&p.source.retrieved>=b.source.retrieved&&p.source.retrieved<=f.archived,'point provenance')
    check(valid(g.elevationM,-500,9000)&&valid(g.lat,-90,90)&&valid(g.lon,-180,180)&&
      g.distanceKm===distanceKm(s,g.lat,g.lon)&&g.distanceKm<=40,'response point')
    check(p.rows.length===expected.length,'missing row')
    p.rows.forEach(({valid,forecast},j)=>{
      check(valid===expected[j]&&same(Object.keys(forecast),productIds),'unaligned product')
      productIds.forEach(id=>checkForecastValue(forecast[id]))
    })
  })
}
