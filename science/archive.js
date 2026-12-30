// Prospective point verification. All times are absolute milliseconds UTC.
// This module never fetches or writes. The CLI owns isolation and provenance.
import {check,HOUR} from '../web/domain.js'
import {sample,bearing} from '../web/flow.js'
import {decodeFrame,geometry} from '../web/grib.js'
import {createHash} from 'node:crypto'

// NOAA Aviation Weather Center METAR station metadata checked 2026-12-14.
// Airport coordinates are the targets. They do not describe an entire city.
export const stations=[
  ['ORBI','Baghdad',33.263,44.235,37],
  ['ORMM','Basra',30.549,47.662,2],
  ['ORER','Erbil',36.232,43.951,399],
  ['OKKK','Kuwait',29.227,47.969,55],
  ['LTAC','Ankara',40.128,32.995,952],
  ['OERK','Riyadh',24.945,46.702,618]
].map(([id,city,lat,lon,elevationM])=>({id,city,lat,lon,elevationM}))
export const model='NOAA GFS 0.25°'
export const windEventKmh=36
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const digest=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s)
const integer=Number.isSafeInteger
const validTime=t=>integer(t)&&t>0&&t<8640000000000000
const seenStation=id=>stations.find(s=>s.id===id)
const validValue=(v,low,high)=>Number.isFinite(v)&&v>=low&&v<=high
const validateValues=r=>check(validValue(r.c,-120,80)&&validValue(r.kmh,0,1000)&&
  (r.direction===null || (r.kmh>0 && validValue(r.direction,0,360))))
const round=n=>Math.round(n*1e5)/1e5
const hour=t=>new Date(t).toISOString().replace(/[-:T]/g,'').slice(6,12)+'Z'

// Select only the three instantaneous forecast variables used here.
// Wind direction and speed are derived after interpolation of components.
export function extract(bytes,run,frame) {
  check(integer(frame.lead)&&integer(frame.raw)&&frame.raw>0&&frame.raw<=bytes.byteLength&&sha(bytes)===frame.sha)
  // Each authenticated bundle holds GFS followed by compressed chemistry.
  const values=decodeFrame(bytes.subarray(0,frame.raw),run,frame.lead)
  const valid=run+frame.lead*HOUR
  return stations.map(({id,lat,lon})=>{
    const at=k=>sample(geometry,values[k],lat,lon)
    const u=at('u'),v=at('v'),direction=bearing(u,v)
    const row={id,valid,leadHours:frame.lead,c:round(at('c')),kmh:round(Math.hypot(u,v)*3.6),
      direction:Number.isFinite(direction)?round(direction):null}
    validateValues(row)
    return row
  })
}

export function validateForecast(f) {
  check(f?.format==='forecast/1'&&f.model===model&&validTime(f.issue)&&f.issue%(6*HOUR)===0&&
    validTime(f.archived)&&f.issue<=f.archived&&digest(f.baselineSha256))
  check(JSON.stringify(f.stations)===JSON.stringify(stations))
  check(Array.isArray(f.frames)&&f.frames.length>0&&f.frames.length<=13)
  check(Array.isArray(f.rows)&&f.rows.length===stations.length*f.frames.length)
  const expected=new Set()
  f.frames.forEach(({lead,sha},i)=>{
    check(digest(sha)&&integer(lead)&&lead>=0&&lead<=120&&(!i||lead===f.frames[i-1].lead+3))
    for(const s of stations)expected.add(s.id+'/'+lead)
  })
  for(const row of f.rows){
    check(integer(row.leadHours)&&expected.delete(row.id+'/'+row.leadHours))
    check(row.valid===f.issue+row.leadHours*HOUR && f.archived<=row.valid-HOUR)
    validateValues(row)
    check(row.kmh===0 || row.direction!==null)
  }
  return f
}

export function validateReading(row) {
  const station=seenStation(row.id)
  check(station&&row.type==='METAR'&&validTime(row.observed)&&validTime(row.received))
  check(validTime(row.collected)&&row.observed<=row.collected&&row.received<=row.collected)
  check(integer(row.qcField)&&row.qcField>=0)
  check(row.lat===station.lat&&row.lon===station.lon&&row.elevationM===station.elevationM)
  validateValues(row)
  return row
}

export function normalize(raw,collected) {
  // Do not substitute the rounded reportTime hour or the later server receipt.
  check(raw?.metarType==='METAR'&&integer(raw.obsTime)&&typeof raw.rawOb==='string')
  const observed=raw.obsTime*1000
  const tokens=raw.rawOb.split(/\s+/)
  const at=tokens.indexOf(raw.icaoId)
  check(at>=0&&at<=2 && tokens[at+1]===hour(observed) && !tokens.includes('NIL'))
  check(typeof raw.receiptTime==='string'&&raw.receiptTime.endsWith('Z'))
  check(validValue(raw.wspd,0,450))
  const variable=raw.wdir==='VRB' || raw.wdir==null || tokens.some(t=>/^\d{3}V\d{3}$/.test(t))
  const direction=variable || raw.wspd===0?null:raw.wdir
  return validateReading({id:raw.icaoId,type:raw.metarType,lat:raw.lat,lon:raw.lon,elevationM:raw.elev,
    observed,received:Date.parse(raw.receiptTime),collected,qcField:raw.qcField,
    c:raw.temp,kmh:round(raw.wspd*1.852),direction})
}
export function observations(raw,now) {
  check(Array.isArray(raw)&&raw.length<=400)
  const rows=[]
  let rejected=0
  for(const item of raw){
    try{rows.push(normalize(item,now))}catch{rejected++}
  }
  return {format:'metar/1',collected:now,rejected,rows}
}
function uniqueReadings(rows) {
  const found=new Map()
  for(const row of rows){
    validateReading(row)
    const key=row.id+'/'+row.observed
    // Preserve ambiguity rather than silently choosing a corrected or duplicate report.
    found.set(key,found.has(key)?null:row)
  }
  return [...found.values()].filter(Boolean)
}
export function baseline(rows,archived) {
  const chosen=new Map()
  for(const r of uniqueReadings(rows)){
    check(r.collected<=archived && r.received<=archived && r.observed<=archived)
    if(archived-r.observed>2*HOUR)continue
    if((chosen.get(r.id)?.observed??0)<r.observed)chosen.set(r.id,r)
  }
  return [...chosen.values()]
}
export function directionError(a,b){
  if(!validValue(a,0,360)||!validValue(b,0,360))return null
  return Math.abs((a-b+540)%360-180)
}
const ratio=(a,b)=>b?round(a/b):null
function score(pairs) {
  let sum=0,absolute=0,sq=0,wind=0,degrees=0,nDirection=0
  let hits=0,miss=0,falseAlarms=0,correctNegatives=0
  for(const [f,o] of pairs) {
    const err=f.c-o.c
    sum+=err; absolute+=Math.abs(err); sq+=err**2
    wind+=Math.abs(f.kmh-o.kmh)
    const d=directionError(f.direction,o.direction)
    if(d!=null){degrees+=d;nDirection++}
    const event=o.kmh>=windEventKmh
    if(f.kmh>=windEventKmh)event?hits++:falseAlarms++
    else event?miss++:correctNegatives++
  }
  const n=pairs.length
  return {n,temperatureMaeC:ratio(absolute,n),rmseC:n?round(Math.sqrt(sq/n)):null,biasC:ratio(sum,n),
    windMaeKmh:ratio(wind,n),directionN:nDirection,directionMaeDeg:ratio(degrees,nDirection),
    windEventKmh,hits,miss,falseAlarms,correctNegatives,pod:ratio(hits,hits+miss),
    falseAlarmRatio:ratio(falseAlarms,hits+falseAlarms),csi:ratio(hits,hits+miss+falseAlarms)}
}
export function evaluate(forecast,initial,observed,now){
  validateForecast(forecast)
  check(validTime(now)&&now>=forecast.archived)
  const persist=new Map(baseline(initial,forecast.archived).map(r=>[r.id,r]))
  const actual=new Map()
  for(const r of uniqueReadings(observed)){
    check(r.collected<=now)
    actual.set(r.id+'/'+r.observed,r)
  }
  const groups=new Map()
  let pending=0,missing=0,paired=0
  for(const f of forecast.rows){
    if(f.valid>now){pending++;continue}
    const o=actual.get(f.id+'/'+f.valid)
    if(!o || o.received<=forecast.archived || o.collected<=forecast.archived){missing++;continue}
    paired++
    const key=[f.id,f.leadHours,o.qcField].join('/')
    if(!groups.has(key))groups.set(key,{id:f.id,leadHours:f.leadHours,qcField:o.qcField,pairs:[],reference:[]})
    const g=groups.get(key)
    g.pairs.push([f,o])
    if(persist.has(f.id))g.reference.push([persist.get(f.id),o])
  }
  return {model,issued:forecast.issue,archived:forecast.archived,evaluated:now,
    planned:forecast.rows.length,pending,missing,paired,quality:'unreviewed METAR, grouped by source qcField',
    probabilityMetrics:null,groups:[...groups.values()].map(g=>({
      id:g.id,leadHours:g.leadHours,qcField:g.qcField,forecast:score(g.pairs),
      persistence:g.reference.length===g.pairs.length?score(g.reference):null
    }))}
}
