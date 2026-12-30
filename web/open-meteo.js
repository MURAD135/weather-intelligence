import {astronomy} from './astronomy.js'
import {check, place, point, dayKey, HOUR} from './domain.js'
import {transport} from './network.js'

const endpoint = 'https://api.open-meteo.com/v1/forecast'
const celsius = ['°C',-120,80]
const speed = ['km/h',0,600]
const depth = ['mm',0,5000]
const conditions = {
  c:['temperature_2m',...celsius], feels:['apparent_temperature','°C',-160,130],
  humidity:['relative_humidity_2m','%',0,100], wind:['wind_speed_10m',...speed],
  bearing:['wind_direction_10m','°',0,360], code:['weather_code','wmo code',0,999],
  daylight:['is_day','',0,1], gust:['wind_gusts_10m',...speed],
  surface:['surface_pressure','hPa',100,1200], msl:['pressure_msl','hPa',700,1200],
  dew:['dew_point_2m','°C',-160,80], visibility:['visibility','m',0,1000000],
  cloud:['cloud_cover','%',0,100], precip:['precipitation',...depth],
  rain:['rain',...depth], snow:['snowfall','cm',0,1000], uv:['uv_index','',0,100]
}
const hourly = {...conditions,pop:['precipitation_probability','%',0,100]}
const daily = {
  high:['temperature_2m_max',...celsius], low:['temperature_2m_min',...celsius], code:conditions.code,
  sunrise:['sunrise','unixtime',0,1e10], sunset:['sunset','unixtime',0,1e10],
  daylightSeconds:['daylight_duration','s',0,86400], sunshineSeconds:['sunshine_duration','s',0,86400],
  rain:['rain_sum',...depth], precip:['precipitation_sum',...depth], snow:['snowfall_sum','cm',0,1500],
  pop:['precipitation_probability_max','%',0,100], uv:['uv_index_max','',0,100],
  gust:['wind_gusts_10m_max',...speed]
}
export const columnNames = schema => Object.values(schema).map(def=>def[0]).join(',')

// Open-Meteo weather and air return the same time-indexed wire format.
// Missing columns stay nullable. Malformed units or a shifted column reject the block.
export function series(raw, group, schema) {
  const block = raw[group], units = raw[group+'_units'], single = group === 'current'
  if (block == null && !single) return []
  check(units?.time === 'unixtime' && block && typeof block === 'object' && !Array.isArray(block))
  const times = single ? [block.time] : block.time
  check(Array.isArray(times) && times.length <= (group === 'daily' ? 16 : 400))
  const entries = Object.entries(schema)
  for (const [, [field,unit]] of entries) {
    const col = block[field]
    if (col == null) continue
    check(units[field] === unit)
    if (!single) check(Array.isArray(col) && col.length === times.length)
  }
  return times.map((s,i) => {
    check(Number.isSafeInteger(s) && s > 0 && s < 1e10)
    if (i) check(s > times[i-1] && (group !== 'hourly' || s-times[i-1] === 3600))
    const row = {time:s*1000}
    for (const [key,[field,,min,max]] of entries) {
      const col = block[field]
      const v = single ? col : col?.[i]
      row[key] = null
      if (v == null) continue
      check(Number.isFinite(v) && v >= min && v <= max)
      if (['code','daylight','sunrise','sunset','aqi'].includes(key)) check(Number.isInteger(v))
      row[key] = v
    }
    if (row.high != null && row.low != null) check(row.high >= row.low)
    return row
  })
}
export function matchGrid(raw, location, zone = location.zone) {
  check(raw && !raw.error)
  point(raw.latitude,raw.longitude)
  if(zone==='GMT'&&raw.utc_offset_seconds!=null)check(raw.utc_offset_seconds===0)
  if(raw.elevation!=null)check(Number.isFinite(raw.elevation)&&raw.elevation>=-1000&&raw.elevation<=10000)
  const equivalent = z => new Intl.DateTimeFormat('en',{timeZone:z}).resolvedOptions().timeZone
  try {
    check(typeof raw.timezone === 'string' && equivalent(raw.timezone) === equivalent(zone))
  } catch { throw Error('invalid') }
  const dx = Math.abs(raw.longitude-location.lon)
  check(Math.abs(raw.latitude-location.lat) <= 1 &&
    Math.min(dx,360-dx)*Math.cos(location.lat*Math.PI/180) <= 1)
}
export function checkTime(current,hours,retrieved) {
  check(Number.isSafeInteger(retrieved) && current.time <= retrieved + 900000 &&
    retrieved - current.time < 24*HOUR)
  // Both 73-hour products start on the UTC hour. A request can straddle
  // the boundary, including separate hourly and daily calls in fractional zones.
  const start=Math.floor(retrieved/HOUR)*HOUR
  if(hours.length) {
    const first=hours[0].time
    check(first===start || (first===start-HOUR && retrieved-start<60000))
    check(hours.length<=73 && hours.every(h=>h.time%HOUR===0))
  }
}
// Wire interval is the provider's current block, not a native model step or AQI averaging period.
export function currentInterval(raw) {
  if(raw.current.interval != null) {
    check(raw.current_units.interval === 'seconds' && Number.isInteger(raw.current.interval) &&
      raw.current.interval > 0 && raw.current.interval <= 3600)
  }
  return raw.current.interval ?? null
}

// The v1 API fixes daily boundaries to the offset at request time, even across
// DST. Validate that offset against the named zone, never the host's timezone.
const civilClocks=new Map()
function offsetAt(zone,ms) {
  if(!civilClocks.has(zone)){
    if(civilClocks.size>=16)civilClocks.delete(civilClocks.keys().next().value)
    civilClocks.set(zone,new Intl.DateTimeFormat('en-GB-u-ca-gregory-nu-latn',{
      timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',
      hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'
    }))
  }
  const p={}
  for(const {type,value} of civilClocks.get(zone).formatToParts(ms))if(type!=='literal')p[type]=Number(value)
  return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-Math.floor(ms/1000)*1000
}
function dailyWindow(raw,rows,zone,retrieved) {
  const supplied=raw.utc_offset_seconds
  if(supplied==null&&!rows.length)return rows
  check(supplied==null||Number.isSafeInteger(supplied))
  const offset=supplied==null?offsetAt(zone,retrieved):supplied*1000
  const day=24*HOUR
  const first=rows[0]?.time+offset
  // Some fractional zones start on the date selected by the provider's
  // whole-hour read clock. Only admit it where those two dates actually differ.
  // Keep the same one-minute crossing allowance as the hourly contract.
  const readOffset=Math.trunc(offset/HOUR)*HOUR
  const matches=ms=>offsetAt(zone,ms)===offset&&(!rows.length||
    [offset,readOffset].some(o=>Math.floor((ms+o)/day)*day===first))
  const valid=matches(retrieved)||matches(retrieved-60000)
  // Without a declared offset an ambiguous daily block cannot be dated.
  // Independent current and UTC-hourly values may still be usable.
  if(!valid&&supplied==null)return []
  check(valid)
  check(rows.length<=14||(rows.length===15&&raw.hourlyUTC&&offset!==readOffset))
  for(const [i,row] of rows.entries()){
    const date=first+i*day
    check(row.time+offset===date)
    row.date=new Date(date).toISOString().slice(0,10)
    check(row.date===dayKey(row.time+12*HOUR,zone))
  }
  return rows
}
// Best-match components can differ after postprocessing. Compare only
// millimetre sums in a single validated interval. Keep the wire object for
// evidence, and withhold both amounts when neither can be selected safely.
function validateAmounts(row,periodKnown=true) {
  if(!periodKnown){
    if([row.rain,row.precip,row.snow].some(Number.isFinite))row.amountPeriodUnknown=true
    row.rain=row.precip=row.snow=null
  }else if(Number.isFinite(row.rain)&&Number.isFinite(row.precip)&&row.rain>row.precip){
    row.amountConflict=true
    row.rain=row.precip=null
  }
}

export function decode(raw, location, retrieved) {
  location = place(location)
  matchGrid(raw, location)
  const [current] = series(raw,'current',conditions)
  current.interval = currentInterval(raw)
  validateAmounts(current,current.interval!=null)
  current.rate = current.interval && current.precip != null ? current.precip * 3600 / current.interval : null
  // The wire offset is fixed for the whole response. Fractional zones use a UTC hourly series.
  if (raw.hourlyUTC) {
    matchGrid(raw.hourlyUTC,location,'GMT')
    if(raw.elevation!=null&&raw.hourlyUTC.elevation!=null)check(raw.hourlyUTC.elevation===raw.elevation)
    check(!raw.hourly && raw.hourlyUTC.hourly &&
      raw.hourlyUTC.latitude === raw.latitude && raw.hourlyUTC.longitude === raw.longitude)
  }
  const hours = series(raw.hourlyUTC || raw,'hourly',hourly)
  checkTime(current,hours,retrieved)
  const days = dailyWindow(raw,series(raw,'daily',daily),location.zone,retrieved)
  for(const h of hours)validateAmounts(h)
  for(const d of days)validateAmounts(d)
  const useful=(row,schema)=>Object.keys(schema).some(k=>k!=='daylight' && Number.isFinite(row[k]))
  check(useful(current,conditions)||hours.some(row=>useful(row,hourly))||days.some(row=>useful(row,daily)))
  for (const row of hours) row.rate = row.precip
  for (const d of days) {
    check(Math.abs(d.time-current.time) < 17*24*HOUR)
    // Keep missing and contradictory daily totals distinct from measured zero.
    if (d.sunshineSeconds != null && d.daylightSeconds != null &&
        d.sunshineSeconds > d.daylightSeconds) d.sunshineSeconds = null
    // Polar night and midnight sun can be encoded as two identical midnights.
    const noCrossing = d.sunrise === d.sunset || d.daylightSeconds === 0 || d.daylightSeconds === 86400
    for (const key of ['sunrise','sunset']) {
      const t = d[key] * 1000
      d[key] = !noCrossing && t > 0 && dayKey(t,location.zone) === d.date ? t : null
    }
    // A civil day may begin in daylight. For inverted order, require a local
    // evening crossing before the morning crossing, never swap source values.
    if (d.sunrise != null && d.sunset != null && d.sunrise > d.sunset) {
      let supported = false
      try {
        const sky = astronomy(location,d.date)
        supported = sky.sunrise != null && sky.sunset != null && sky.sunrise > sky.sunset
      } catch { /* uncertain event order, withhold both */ }
      if (!supported) d.sunrise = d.sunset = null
    }
  }
  return {provider:'Open-Meteo', model:'best_match', kind:'model-derived', attribution:'Open-Meteo · CC BY 4.0',
    location, retrieved, grid:[raw.latitude,raw.longitude],
    elevation:Number.isFinite(raw.elevation) ? raw.elevation : null,
    current, hours, days, run:null, resolution:null, uncertainty:null}
}
const aliases = new Map([
  ['اربيل','أربيل'],['إربيل','أربيل'],['البصره','البصرة'],['بصره','البصرة'],
  ['الناصريه','الناصرية'],['السليمانيه','السليمانية'],['الحله','الحلة'],
  ['الفلوجه','الفلوجة'],['كربلا','كربلاء'],['الديوانيه','الديوانية']
])
function queryName(input) {
  check(typeof input === 'string' && input.length <= 80,'query')
  const typed = input.trim().normalize('NFC').replace(/[\u0640\u064b-\u0652\u0670]/gu,'')
    .replaceAll('ی','ي').replaceAll('ک','ك').replace(/\s+/gu,' ')
  check(typed.length >= 2 && /^[\p{L}\p{M}\p{N} .,'’()-]+$/u.test(typed),'query')
  return aliases.get(typed) || typed
}
export function openMeteo(get = transport()) {
  return {id:'open-meteo-v2', decode,
    async coordinates(lat,lon,signal) {
      point(lat,lon)
      const coords = {latitude:lat,longitude:lon,timezone:'auto'}
      const raw = await get(endpoint+'?'+new URLSearchParams(coords),signal)
      const loc = place({name:lat.toFixed(4)+', '+lon.toFixed(4),lat,lon,zone:raw?.timezone})
      matchGrid(raw,loc)
      return loc
    },
    async search(input, language, signal) {
      const name = queryName(input)
      const params = new URLSearchParams({name, language, count:8})
      const data = await get('https://geocoding-api.open-meteo.com/v1/search?'+params, signal)
      check(data && typeof data === 'object' && !Array.isArray(data) && !data.error)
      if (!('results' in data)) check(Number.isFinite(data.generationtime_ms))
      const results='results' in data ? data.results : []
      check(Array.isArray(results) && results.length <= 8)
      const valid = []
      for (const r of results) {
        try { valid.push(place({name:r.name, country:r.country, region:r.admin1,
          lat:r.latitude, lon:r.longitude, zone:r.timezone})) } catch { /* isolate corrupt rows */ }
      }
      check(!results.length || valid.length)
      if (name === 'البصرة') {
        try {
          const extra = await this.search('Basra',language,signal)
          check(!signal?.aborted,'network')
          const merged=[...extra.filter(r=>r.zone==='Asia/Baghdad'),...valid]
          return merged.filter((r,i)=>merged.findIndex(p=>
            p.zone===r.zone && p.lat===r.lat && p.lon===r.lon)===i)
        } catch(error) {
          if(signal?.aborted || !valid.length)throw error
          // The alternate spelling is optional. Keep independently valid matches.
        }
      }
      return valid
    },
    async forecast(city, signal) {
      const {lat,lon,zone} = place(city)
      const common = {latitude:lat, longitude:lon, timeformat:'unixtime',
        temperature_unit:'celsius', wind_speed_unit:'kmh', precipitation_unit:'mm'}
      const local = {...common, timezone:zone, forecast_days:14,
        current:columnNames(conditions), daily:columnNames(daily)}
      const hours = {forecast_hours:73, hourly:columnNames(hourly)}
      const request = p => get(endpoint+'?'+new URLSearchParams(p), signal)
      // Issue 2163: hourly sample times may be shifted in non-integral offset zones.
      // Query the UTC series instead of guessing how many minutes to add.
      const now = new Date()
      const minute = new Intl.DateTimeFormat('en-GB',{minute:'2-digit',timeZone:zone}).format(now)
      if (Number(minute) !== now.getUTCMinutes()) {
        const [raw,hourlyUTC] = await Promise.all([request(local),request({...common,...hours,timezone:'GMT'})])
        // Some fractional zones still start their daily block on yesterday
        // shortly after local midnight. Never shift timestamps or pad a missing day.
        const first=raw.daily?.time?.[0]
        if(raw.daily?.time?.length===14 && Number.isSafeInteger(first) &&
            dayKey(first*1000+12*HOUR,zone)<dayKey(Date.now(),zone)){
          // Validate the initial response as well. Replace the entire local block,
          // retaining only the separately validated UTC series at the same grid.
          const initial={...raw,hourlyUTC}
          const decoded=decode(initial,city,Date.now())
          const today=dayKey(Date.now(),zone)
          if(decoded.days[1]?.date===today){
            const extended={...await request({...local,forecast_days:15}),hourlyUTC}
            const result=decode(extended,city,Date.now())
            const start=Date.parse(today+'T00:00:00Z')
            const available=new Set(result.days.map(d=>d.date))
            check(Array.from({length:14},(_,i)=>new Date(start+i*24*HOUR).toISOString().slice(0,10)).every(d=>available.has(d)))
            return extended
          }
        }
        return {...raw,hourlyUTC}
      }
      return request({...local,...hours})
    }
  }
}
