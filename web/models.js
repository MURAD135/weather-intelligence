import {check, HOUR, place} from './domain.js'
import {series, matchGrid, columnNames} from './open-meteo.js'

// Surface product, nominal grid and native interval during the first 48 hours.
// Open-Meteo may interpolate, post-process and serve different runs by field.
export const products = [
  {id:'gfs_global', name:'GFS', agency:'NOAA', grid:'0.11° / 0.25°', step:1, days:16},
  {id:'icon_global', name:'ICON', agency:'DWD', grid:'13 km', step:1, days:7.5},
  {id:'ecmwf_ifs025', name:'IFS', agency:'ECMWF', grid:'0.25°', step:3, days:15},
  {id:'ecmwf_aifs025_single', name:'AIFS', agency:'ECMWF', grid:'0.25°', step:6, days:15}
]
const fields = {
  c:['temperature_2m','°C',-120,80], wind:['wind_speed_10m','km/h',0,600],
  precip:['precipitation','mm',0,5000], pop:['precipitation_probability','%',0,100],
  humidity:['relative_humidity_2m','%',0,100],
  msl:['pressure_msl','hPa',700,1200]
}
export const levels=[200,300,500,700,850,925,1000]
const vertical={
  c:['temperature','°C',-150,100], wind:['wind_speed','km/h',0,800],
  bearing:['wind_direction','°',0,360], humidity:['relative_humidity','%',0,100],
  height:['geopotential_height','m',-1000,18000]
}
function suffix(schema,end) {
  return Object.fromEntries(Object.entries(schema).map(([key,[field,...args]])=>[key,[field+end,...args]]))
}
const layers=levels.map(p=>suffix(vertical,'_'+p+'hPa'))
const surface={surface:['surface_pressure','hPa',100,1200]}
export function labURL(location,kind) {
  check(['models','profile'].includes(kind))
  const {lat,lon}=place(location)
  const compare=kind==='models'
  const query=new URLSearchParams({
    latitude:lat,longitude:lon,timezone:'GMT',timeformat:'unixtime',forecast_hours:49,
    temperature_unit:'celsius',wind_speed_unit:'kmh',precipitation_unit:'mm',
    models:compare ? products.map(p=>p.id).join(',') : products[0].id,
    hourly:compare ? columnNames(fields) : [surface,...layers].map(columnNames).join(',')
  })
  return 'https://api.open-meteo.com/v1/forecast?'+query
}
export function validateBlock(raw,loc,retrieved) {
  matchGrid(raw,place(loc),'GMT')
  check(raw.utc_offset_seconds==null||raw.utc_offset_seconds===0)
  const t=raw.hourly?.time
  check(Number.isSafeInteger(retrieved) && Array.isArray(t) && t.length>0 && t.length<=49)
  check(t.every(s=>Number.isSafeInteger(s) && s%3600===0))
  // Tolerate capture across the hour but never relabel a shifted block.
  const start=Math.floor(retrieved/HOUR)*HOUR
  check(t[0]*1000===start || (retrieved-start<60000 && t[0]*1000===start-HOUR))
  check(t.at(-1)*1000>retrieved)
}
export function decodeModels(raw,loc,retrieved) {
  validateBlock(raw,loc,retrieved)
  // Reject physically impossible hourly amounts without erasing unrelated
  // columns. Keep the wire response untouched and preserve unit/shape checks.
  const excluded=[]
  const models=products.map(product=>{
    const column='precipitation_'+product.id, amounts=raw.hourly[column]
    let input=raw
    if(Array.isArray(amounts)){
      check(amounts.length===raw.hourly.time.length)
      const values=amounts.map((value,i)=>{
        if(Number.isFinite(value)&&value<0){
          excluded.push({model:product.name,field:'precip',time:raw.hourly.time[i]*1000})
          return null
        }
        return value
      })
      input={...raw,hourly:{...raw.hourly,[column]:values}}
    }
    const hours=series(input,'hourly',suffix(fields,'_'+product.id))
    return {...product,hours,run:null}
  })
  check(models.some(m=>m.hours.some(r=>Object.keys(fields).some(k=>Number.isFinite(r[k])))))
  return {models,retrieved,location:place(loc),excluded,at:{lat:raw.latitude,lon:raw.longitude,elevation:raw.elevation}}
}
export function decodeProfile(raw,loc,retrieved) {
  validateBlock(raw,loc,retrieved)
  const all=layers.map(layer=>series(raw,'hourly',layer))
  const hours=series(raw,'hourly',surface).map((r,i)=>({
    ...r,
    // Mask extrapolated pressure levels below the terrain. Without a surface
    // pressure we cannot reliably decide which levels are above ground.
    layers:levels.map((p,k)=>r.surface!=null && p<=r.surface ? all[k][i] : null)
  }))
  check(hours.some(h=>h.layers.some(r=>r && Object.keys(vertical).some(k=>Number.isFinite(r[k])))))
  return {hours,retrieved,location:place(loc),run:null,at:{lat:raw.latitude,lon:raw.longitude,elevation:raw.elevation}}
}
export function timeline(now,count) {
  check(Number.isSafeInteger(now) && [12,24,48].includes(count))
  return Array.from({length:count},(_,i)=>(Math.floor(now/HOUR)+1+i)*HOUR)
}
export function aligned(hours,times) {
  const index=new Map(hours.map(r=>[r.time,r]))
  check(index.size===hours.length)
  return times.map(time=>index.get(time)??{time})
}
export function spread(values) {
  const numbers=values.filter(Number.isFinite)
  return numbers.length<2?null:Math.max(...numbers)-Math.min(...numbers)
}
export function windRose(rows) {
  const bins=Array.from({length:16},()=>[0,0,0,0])
  let calm=0,missing=0
  for (const {wind,bearing} of rows) {
    if (wind===0) {calm++;continue}
    if (!Number.isFinite(wind)||wind<0||!Number.isFinite(bearing)||bearing<0||bearing>360) {missing++;continue}
    const sector=Math.floor((bearing+11.25)/22.5)%16
    bins[sector][wind<10?0:wind<20?1:wind<40?2:3]++
  }
  return {bins,calm,missing,valid:rows.length-missing}
}

// Same validated response, requested point, UTC slot and physical quantity.
// Use the full precision of converted values. A missing operand invalidates the pair.
export function relativeValues(lines,index,reference){
  const ref=lines.find(l=>l.name===reference)
  check(ref&&Number.isInteger(index)&&index>=0&&new Set(lines.map(l=>l.name)).size===lines.length)
  return lines.map(line=>{
    check(line.unit===ref.unit)
    const x=line.values[index],y=ref.values[index]
    return Number.isFinite(x)&&Number.isFinite(y)?x-y:null
  })
}
