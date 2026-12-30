export const HOUR = 3600000
export function check(value, code = 'invalid') {
  if (!value) throw Error(code)
}
export function point(lat, lon) {
  check(Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180)
}
export function label(value) {
  check(typeof value === 'string' && value.trim() && value.length <= 120 &&
    !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069<>]/u.test(value))
  return value.trim()
}
export function place({name, country, region, lat, lon, zone}) {
  point(lat, lon)
  check(typeof zone === 'string' && /^[A-Za-z0-9_+/-]{1,80}$/.test(zone))
  try { new Intl.DateTimeFormat('en', {timeZone: zone}) } catch { throw Error('invalid') }
  return {name:label(name), country:country ? label(country) : '', region:region ? label(region) : '', lat, lon, zone}
}
// Daily validation checks both solar events on each day. Reuse formatters,
// but bound the number retained when exploring many cities.
const calendars = new Map()
export function dayKey(time, timeZone) {
  let formatter = calendars.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('sv-SE-u-ca-gregory-nu-latn', {
      timeZone, year:'numeric', month:'2-digit', day:'2-digit'
    })
    if (calendars.size >= 16) calendars.delete(calendars.keys().next().value)
    calendars.set(timeZone,formatter)
  }
  return formatter.format(time)
}
export function temperature(c, imperial) {
  return c == null ? null : imperial ? c * 9 / 5 + 32 : c
}
// Preserve one decimal for city winds except where light wind needs two.
// A small positive sample must never imply zero or calm.
export function readingText(v,wind=false) {
  if(!Number.isFinite(v))return '—'
  if(v>0&&v<.01)return '<0.01'
  if(v<0&&v>-.01)return '>−0.01'
  return Math.abs(v)>0&&Math.abs(v)<(wind ? .1 : 1)?String(+v.toFixed(2)):v.toFixed(1)
}
export function speed(kmh, imperial) {
  return kmh == null ? null : imperial ? kmh / 1.609344 : kmh
}
export function windReading(kmh,imperial,preference){
  const unit=['m/s','kt','mph','km/h'].includes(preference)?preference:imperial?'mph':'km/h'
  const divisor={'m/s':3.6,kt:1.852,mph:1.609344,'km/h':1}[unit]
  return {unit,value:Number.isFinite(kmh)?kmh/divisor:null}
}
export function direction(deg) {
  return deg == null ? null : Math.round(deg / 45) % 8
}
export function condition(code) {
  if ([0,1,2,3].includes(code)) return ['clear','fair','partly','cloud'][code]
  if ([45,48].includes(code)) return 'fog'
  if ([51,53,55].includes(code)) return 'drizzle'
  if ([56,57,66,67].includes(code)) return 'ice'
  if ([61,63,65,80,81,82].includes(code)) return 'rain'
  if ([71,73,75,77,85,86].includes(code)) return 'snow'
  if ([95,96,99].includes(code)) return 'storm'
  return 'unknown'
}
export function freshness(data, now) {
  if(![now,data?.retrieved,data?.current?.time].every(Number.isFinite))return 'expired'
  const age = now - data.retrieved
  const lag = now - data.current.time
  if (age < 0 || lag < -15*60000 || age >= 24*HOUR || lag >= 24*HOUR) return 'expired'
  return age >= 30*60000 || lag >= HOUR ? 'stale' : 'recent'
}
export function outlook(data, now, hourCount=24, dayCount=7) {
  check(Number.isInteger(hourCount) && hourCount >= 0 && Number.isInteger(dayCount) && dayCount >= 0)
  const today = dayKey(now, data.location.zone)
  // Subtract calendar labels in UTC. A local day itself may span 23 or 25 hours.
  const last = Date.parse(today+'T00:00:00Z') + dayCount*24*HOUR
  return {
    hours:data.hours.filter(h => h.time > now && h.time <= now+hourCount*HOUR).slice(0,hourCount),
    days:(data.days || []).filter(d => d.date >= today &&
      Date.parse(d.date+'T00:00:00Z') < last).slice(0,dayCount)
  }
}

// Point estimates only. Never infer fog from low visibility or compare daily extrema.
export function fogConflict(row) {
  return (row?.code===45||row?.code===48)&&Number.isFinite(row.visibility)&&
    row.visibility>1000&&row.visibility<=1000000
}

export function amountConflict(row,key){
  return row?.amountConflict===true&&['rain','precip','rate'].includes(key)
}
export function amountNotice(ar){
  return ar?'تعارض محتمل في الكميات. المطر يتجاوز إجمالي الهطول للفترة نفسها. حُجبت الكميتان دون افتراض الصفر.':
    'Possible amount conflict. Rain exceeds total precipitation for the same interval. Both amounts are withheld. A gap does not mean zero.'
}

export function unknownAmountPeriod(ar){
  return ar?'مدة التجميع غير متاحة. حُجبت كميات الهطول الحالية والمعدل حتى تتحدد الفترة.':
    'The current accumulation interval is unknown. Amounts and the derived rate are unavailable.'
}

export function amountText(n){
  if(!Number.isFinite(n)||n<0)return '—'
  return n>0&&n<.01?'<0.01':String(Number(n.toFixed(2)))
}
