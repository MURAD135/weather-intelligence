// Approximate geocentric ephemeris, level sea horizon, conventional refraction.
// Formula sources (not runtime dependencies):
// https://aa.usno.navy.mil/faq/sun_approx  https://aa.usno.navy.mil/faq/GAST
// https://aa.usno.navy.mil/faq/RST_defs   https://aa.usno.navy.mil/faq/moon_phases
// https://www.stjarnhimlen.se/comp/ppcomp.html (lunar elements and major periodic terms)
// https://www.photopills.com/sites/default/files/ebooks/photopills-magic-hours-en.pdf
// All public event times are Unix milliseconds, never shifted local timestamps.
const RAD = Math.PI / 180
const DAY = 86400000
const J2000 = Date.UTC(2000, 0, 1, 12)
const CIRCLE = 2 * Math.PI
const {sin,cos,asin,atan2} = Math
const clamp = n => Math.min(1,Math.max(-1,n))
const wrap = a => ((a % CIRCLE) + CIRCLE) % CIRCLE

// Solve for boundaries of the requested civil day, including non-hour offsets
// and 23/25-hour days. Reject skipped dates rather than aliasing another day.
function civilDay(date, zone) {
  if (typeof zone !== 'string' || !zone || typeof date !== 'string' ||
    !/^20\d\d-\d\d-\d\d$/.test(date)) throw new RangeError('Invalid ephemeris input')
  const utc = Date.parse(date+'T00:00:00Z')
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0,10)!==date)
    throw new RangeError('Invalid date')
  const formatter = new Intl.DateTimeFormat('en-GB-u-ca-gregory-nu-latn',{
    timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'
  })
  function boundary(target) {
    let lo=utc-DAY, hi=utc+2*DAY
    while (hi-lo>1000) {
      const mid=Math.floor((hi+lo)/2000)*1000
      const parts=formatter.formatToParts(mid)
      const fields={}
      for(const p of parts) fields[p.type]=p.value
      const key=fields.year+'-'+fields.month+'-'+fields.day+'T'+fields.hour
      if (key<target) lo=mid
      else hi=mid
    }
    return hi
  }
  const start=boundary(date+'T00'), end=boundary(date+'T24')
  if(start>=end) throw new RangeError('Skipped date')
  return {start,end,noon:boundary(date+'T12')}
}

function sun(d) {
  const anomaly=RAD*(357.529+0.98560028*d)
  const mean=RAD*(280.459+0.98564736*d)
  return {anomaly,mean,longitude:mean+RAD*(1.915*sin(anomaly)+0.020*sin(2*anomaly))}
}

function moon(d,solar) {
  // Schlyter elements use 1999-12-31T00:00Z as epoch, 1.5 days before J2000.
  const day=d+1.5, node=RAD*(125.1228-0.0529538083*day)
  const perigee=RAD*(318.0634+0.1643573223*day)
  const m=wrap(RAD*(115.3654+13.0649929509*day)), e=0.0549
  const i=5.1454*RAD, f=m+perigee, elong=node+f-solar.mean, twice=2*elong
  const s=solar.anomaly
  let eccentric=m
  for (let k=0;k<4;k++) eccentric-=(eccentric-e*sin(eccentric)-m)/(1-e*cos(eccentric))
  const u=perigee+atan2(Math.sqrt(1-e*e)*sin(eccentric),cos(eccentric)-e)
  const longitude=node+atan2(cos(i)*sin(u),cos(u))+RAD*(
    1.274*sin(twice-m)+0.658*sin(twice)-0.186*sin(s)-0.059*sin(2*m-twice)
    -0.057*sin(m-twice+s)+0.053*sin(m+twice)+0.046*sin(twice-s)
    +0.041*sin(m-s)-0.035*sin(elong)-0.031*sin(m+s)-0.015*sin(2*f-twice)
    +0.011*sin(m-2*twice))
  const latitude=asin(sin(i)*sin(u))+RAD*(
    -0.173*sin(f-twice)-0.055*sin(m-f-twice)-0.046*sin(m+f-twice)
    +0.033*sin(f+twice)+0.017*sin(2*m+f))
  const earthRadii=60.2666*(1-e*cos(eccentric))-0.58*cos(m-twice)-0.46*cos(twice)
  return {longitude,latitude,earthRadii}
}

function geometry(lat,lon) {
  const north=sin(lat*RAD), equator=cos(lat*RAD)
  return function sky(ms) {
    const d=(ms-J2000)/DAY, solar=sun(d), lunar=moon(d,solar)
    const tilt=RAD*(23.439-0.00000036*d)
    const meridian=RAD*(lon+15*(18.697375+24.065709824279*d))
    function body(longitude,latitude) {
      const x=cos(latitude)*cos(longitude)
      const y=cos(latitude)*sin(longitude)*cos(tilt)-sin(latitude)*sin(tilt)
      const z=cos(latitude)*sin(longitude)*sin(tilt)+sin(latitude)*cos(tilt)
      const alt=asin(clamp(north*z+equator*(x*cos(meridian)+y*sin(meridian))))/RAD
      return {alt,hour:wrap(meridian-atan2(y,x)+Math.PI)-Math.PI}
    }
    const solarPosition=body(solar.longitude,0)
    const lunarAltitude=body(lunar.longitude,lunar.latitude).alt
    const parallax=asin(1/lunar.earthRadii)/RAD
    const radius=asin(0.2725/lunar.earthRadii)/RAD
    return {time:ms,sun:solarPosition.alt,hour:solarPosition.hour,
      moon:lunarAltitude+34/60+radius-parallax}
  }
}

// Major phases are longitude crossings. Label the civil day containing the
// event, including the 360° wrap. Illumination remains an instant at local noon.
function lunarDay(start,end,noon) {
  function quarter(ms){
    const d=(ms-J2000)/DAY, solar=sun(d)
    return Math.floor(wrap(moon(d,solar).longitude-solar.longitude)*4/CIRCLE)
  }
  const before=quarter(start-1),after=quarter(end-1)
  const moonPhase=before===after?2*after+1:2*after
  const d=(noon-J2000)/DAY, solar=sun(d), lunar=moon(d,solar)
  const separation=wrap(lunar.longitude-solar.longitude)
  const cosElongation=clamp(cos(separation)*cos(lunar.latitude))
  const ratio=lunar.earthRadii/23455 // approximation of Moon/Earth distance over 1 AU
  const cosPhase=(ratio-cosElongation)/Math.sqrt(1+ratio*ratio-2*ratio*cosElongation)
  return {moonPhase,illumination:50*(1+clamp(cosPhase))}
}

// Detect sign changes, then refine only those brackets. A missing, ambiguous
// or grazing event remains null. Numeric precision is not physical accuracy.
function crossings(samples,sky,key,angle) {
  const up=[], down=[]
  for (let i=1;i<samples.length;i++) {
    const a=samples[i-1], b=samples[i]
    const rising=a[key]<angle && b[key]>=angle
    if(!rising && !(a[key]>=angle && b[key]<angle)) continue
    if(key==='hour' && Math.abs(b.hour-a.hour)>Math.PI) continue
    if(key==='moon' && Math.abs(b.moon-a.moon)*60000/(b.time-a.time)<0.025) continue
    let left=a.time,right=b.time
    while(right-left>1000) {
      const mid=Math.floor((left+right)/2)
      if((sky(mid)[key]>=angle)===rising) right=mid
      else left=mid
    }
    ;(rising?up:down).push(Math.round((left+right)/2))
  }
  return [up.length===1?up[0]:null,down.length===1?down[0]:null]
}
const interval=(a,b)=>a!==null && b!==null && b>a?[a,b]:null

export function astronomy({lat,lon,zone},date) {
  if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180)
    throw new RangeError('Invalid coordinates')
  const {start,end,noon}=civilDay(date,zone)
  const sky=geometry(lat,lon), samples=[]
  for(let ms=start;ms<end;ms+=300000) samples.push(sky(ms))
  samples.push(sky(end-1))
  const level=angle=>crossings(samples,sky,'sun',angle)
  const [solarNoon]=crossings(samples,sky,'hour',0)
  const [sunrise,sunset]=level(-50/60)
  const [civilDawn,civilDusk]=level(-6)
  const [nauticalDawn,nauticalDusk]=level(-12)
  const [astronomicalDawn,astronomicalDusk]=level(-18)
  const [dawnGold,duskBlue]=level(-4),[morningEnd,eveningStart]=level(6)
  const [moonrise,moonset]=crossings(samples,sky,'moon',0)
  const polar=samples.every(p=>p.sun>-50/60+0.01)?'day':
    samples.every(p=>p.sun< -50/60-0.01)?'night':null
  return {solarNoon,sunrise,sunset,civilDawn,civilDusk,nauticalDawn,nauticalDusk,
    astronomicalDawn,astronomicalDusk,moonrise,moonset,polar,...lunarDay(start,end,noon),
    goldenMorning:interval(dawnGold,morningEnd),goldenEvening:interval(eveningStart,duskBlue),
    blueMorning:interval(civilDawn,dawnGold),blueEvening:interval(duskBlue,civilDusk)}
}
