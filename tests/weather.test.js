import test from 'node:test'
import assert from 'node:assert/strict'
import {baghdad} from '../web/application.js'
import {HOUR,dayKey,outlook} from '../web/domain.js'
import {decode,openMeteo} from '../web/open-meteo.js'
import {airLevel,airProvider,decodeAir} from '../web/air.js'
import {insights} from '../web/insights.js'

const now=Date.UTC(2026,11,14,8), day=now-11*HOUR
const grid={latitude:33.34,longitude:44.4}
const times=(n,start=now,step=HOUR)=>Array.from({length:n},(_,i)=>(start+i*step)/1000)
const wx=()=>({
  ...grid,timezone:'Asia/Baghdad',
  current_units:{time:'unixtime',interval:'seconds',precipitation:'mm',rain:'mm',snowfall:'cm',
    surface_pressure:'hPa',pressure_msl:'hPa',uv_index:'',visibility:'m',dew_point_2m:'°C'},
  current:{time:now/1000,interval:900,precipitation:2.5,rain:1,snowfall:0,surface_pressure:950,
    pressure_msl:1000,uv_index:5.8,visibility:2500,dew_point_2m:-11.2},
  hourly_units:{time:'unixtime',precipitation_probability:'%',temperature_2m:'°C',wind_gusts_10m:'km/h'},
  hourly:{time:times(73),temperature_2m:times(73).map((_,i)=>i===3?54:37),
    precipitation_probability:times(73).map((_,i)=>i===6?70:20),wind_gusts_10m:Array(73).fill(50)},
  daily_units:{time:'unixtime',temperature_2m_max:'°C',sunrise:'unixtime',sunset:'unixtime',daylight_duration:'s'},
  daily:{time:times(14,day,24*HOUR),temperature_2m_max:times(14).map((_,i)=>i?52:54),
    sunrise:times(14,day+6*HOUR,24*HOUR),sunset:times(14,day+18*HOUR,24*HOUR),daylight_duration:Array(14).fill(43200)}
})
const air=()=>({
  ...grid,timezone:'GMT',
  current_units:{time:'unixtime',us_aqi:'USAQI',dust:'μg/m³',pm2_5:'μg/m³'},
  current:{time:now/1000,us_aqi:125,dust:35.3,pm2_5:null},
  hourly_units:{time:'unixtime',us_aqi:'USAQI'},
  hourly:{time:times(73),us_aqi:times(73).map((_,i)=>i===8?170:123)}
})
test('expanded weather units, interval mean, solar instants and selectable horizons',()=>{
  const d=decode(wx(),baghdad,now), r=d.current
  assert.deepEqual([r.precip,r.rain,r.snow,r.interval,r.rate],[2.5,1,0,900,10])
  assert.deepEqual([r.surface,r.msl,r.uv,r.visibility,r.dew],[950,1000,5.8,2500,-11.2])
  assert.equal(d.days[0].sunrise,day+6*HOUR)
  assert.equal(d.days[0].sunset,day+18*HOUR)
  for(const [n,m] of [[24,7],[48,10],[48,14]]) {
    const {hours,days}=outlook(d,now,n,m)
    assert.deepEqual([hours.length,days.length,hours[0].time],[n,m,now+HOUR])
  }
  assert.throws(()=>outlook(d,now,-1,14))
})
test('reject unit confusion and invalid weather, nulls remain unavailable',()=>{
  for(const change of [
    x=>x.current_units.surface_pressure='Pa',x=>x.current_units.snowfall='mm',
    x=>x.current_units.interval='min',x=>x.current.interval=0,x=>x.current.visibility=-1,
    x=>x.current.precipitation=-0.1,x=>x.daily.daylight_duration[0]=86401,
    x=>x.daily_units.sunrise='iso8601',x=>x.hourly.wind_gusts_10m.pop()
  ]) {
    const raw=wx()
    change(raw)
    assert.throws(()=>decode(raw,baghdad,now),/invalid/)
  }
  const p=wx()
  p.current.precipitation=null
  assert.equal(decode(p,baghdad,now).current.rate,null)
  p.current.precipitation=1
  p.current.interval=null
  assert.equal(decode(p,baghdad,now).current.rate,null)
})
test('never label polar midnight sentinels or wrong-day solar events as crossings',()=>{
  const p=wx()
  p.daily.daylight_duration[0]=0
  p.daily.daylight_duration[1]=86400
  p.daily.sunrise[2]=p.daily.sunset[2]=p.daily.time[2]
  p.daily.sunrise[3]=p.daily.sunrise[2]
  const d=decode(p,baghdad,now)
  for (const row of d.days.slice(0,3)) assert.deepEqual([row.sunrise,row.sunset],[null,null])
  assert.equal(d.days[3].sunrise,null)
  assert.ok(Number.isFinite(d.days[3].sunset))
})
test('preserve every absolute hourly instant across DST in either direction',()=>{
  const city={...baghdad,zone:'America/New_York'}
  for(const [start,offset] of [[Date.UTC(2026,2,8,6),-5],[Date.UTC(2026,10,1,5),-4]]) {
    const p=wx()
    p.timezone=city.zone
    p.utc_offset_seconds=offset*3600
    p.current.time=start/1000
    p.hourly.time=times(73,start)
    p.daily.time=times(14,start-HOUR,24*HOUR)
    const data=decode(p,city,start)
    assert.deepEqual(data.hours.map(r=>r.time),p.hourly.time.map(t=>t*1000))
    assert.equal(new Set(data.days.map(d=>d.date)).size,14)
    assert.equal(data.days[0].date,dayKey(start,city.zone))
  }
})
test('fractional offsets request independent UTC hourly data while daily blocks remain local',async t=>{
  t.mock.method(Date,'now',()=>now)
  for(const [zone,minute,calls] of [['Asia/Baghdad',0,1],['Asia/Kolkata',30,2],['Asia/Kathmandu',45,2],['America/St_Johns',30,2]]) {
    const requests=[]
    const p=openMeteo(async url=>{
      const params=new URL(url).searchParams
      requests.push(params)
      const r=wx()
      r.timezone=params.get('timezone')
      if(!params.has('hourly')) {r.hourly=undefined;r.hourly_units=undefined}
      return r
    })
    const loc={...baghdad,zone}, raw=await p.forecast(loc)
    assert.equal(requests.length,calls)
    assert.equal(requests.find(r=>r.has('daily')).get('forecast_days'),'14')
    assert.equal(requests.find(r=>r.has('hourly')).get('timezone'),calls===2?'GMT':zone)
    const data=p.decode(raw,loc,now)
    assert.equal(data.hours[0].time,now)
    assert.equal(Number(new Intl.DateTimeFormat('en-GB',{timeZone:zone,minute:'2-digit'}).format(now)),minute)
    if(calls===2) {
      raw.hourlyUTC.longitude=40
      assert.throws(()=>p.decode(raw,loc,now))
    }
  }
})
test('calendar keys remain city-specific after switching more than 16 zones',()=>{
  const zones=['Pacific/Kiritimati','Asia/Tokyo','Europe/London','Asia/Baghdad','Asia/Kolkata',
    'Asia/Kathmandu','Asia/Dubai','Europe/Paris','Europe/Madrid','Europe/Oslo','Europe/Rome',
    'Australia/Adelaide','Australia/Sydney','Asia/Seoul','Asia/Bangkok','America/New_York',
    'America/Los_Angeles','Pacific/Pago_Pago','Pacific/Kiritimati']
  const epoch=Date.UTC(2026,11,31,10,30)
  const keys=zones.map(z=>dayKey(epoch,z))
  assert.equal(keys[0],'2027-01-01')
  assert.equal(keys.at(-2),'2026-12-30')
  assert.equal(keys.at(-1),keys[0])
})
test('coordinate lookup rejects invalid input before transmission and binds requested point',async()=>{
  const requests=[]
  const p=openMeteo(async url=>{ requests.push(new URL(url));return {...grid,timezone:baghdad.zone} })
  await assert.rejects(p.coordinates(91,0))
  await assert.rejects(p.coordinates('',0))
  assert.equal(requests.length,0)
  const city=await p.coordinates(33.34,44.4)
  assert.equal(city.lat,33.34)
  assert.equal(city.zone,baghdad.zone)
  assert.equal(requests[0].searchParams.get('timezone'),'auto')
  await assert.rejects(p.coordinates(31,43))
})
test('Arabic city orthography survives diacritics, Kashida and regional keyboard variants',async()=>{
  const p=openMeteo(async url=>({results:[{...grid,timezone:baghdad.zone,name:new URL(url).searchParams.get('name')}]}))
  for(const [typed,target] of [['بَــغداد','بغداد'],['إربیل','أربيل'],['کربلا','كربلاء'],['الناصريه','الناصرية']])
    assert.equal((await p.search(typed,'ar'))[0].name,target)
})
test('US AQI category edges and empty air fields do not manufacture good conditions',()=>{
  assert.deepEqual([0,50,51,100,101,150,151,200,201,300,301,502,null,-1].map(v=>airLevel(v,false)),
    ['Good','Good','Moderate','Moderate','Unhealthy for sensitive groups','Unhealthy for sensitive groups',
      'Unhealthy','Unhealthy','Very unhealthy','Very unhealthy','Hazardous','Hazardous','Unavailable','Unavailable'])
  assert.equal(airLevel(101,true),'غير صحي للفئات الحساسة')
  const d=decodeAir(air(),baghdad,now)
  assert.equal(d.current.dust,35.3)
  assert.equal(d.current.pm25,null)
  assert.equal(d.current.pm10,null)
  assert.equal(d.standard,'US AQI')
  assert.equal(d.kind,'model-derived')
})
test('air contract pins global CAMS and UTC and rejects mixed units/time/grid',async()=>{
  let params
  const p=airProvider(async url=>{params=new URL(url).searchParams;return air()})
  p.decode(await p.forecast(baghdad),baghdad,now)
  assert.equal(params.get('domains'),'cams_global')
  assert.equal(params.get('timezone'),'GMT')
  for(const change of [x=>x.current_units.us_aqi='European AQI',x=>x.current_units.dust='ppm',
    x=>x.current.dust=-0.1,x=>x.hourly.time[2]=x.hourly.time[1],x=>x.latitude=52,
    x=>x.current.time+=3600,x=>x.current.us_aqi=-1]) {
    const r=air();change(r);assert.throws(()=>decodeAir(r,baghdad,now))
  }
})
test('deterministic daily highlights use complete windows, physical units and matching city',()=>{
  const weather=decode(wx(),baghdad,now), aq=decodeAir(air(),baghdad,now)
  const list=insights(weather,aq,now,false,false)
  assert.equal(list.length,5)
  assert.match(list[0].text,/54.0°C at 14:00/)
  assert.match(list[1].text,/70%.*17:00/)
  assert.match(list[2].text,/50.0 km\/h/)
  assert.match(list[3].text,/2.0°C lower/)
  assert.match(list[4].text,/170.*19:00/)
  const arabic=insights(weather,aq,now,true,true)
  assert.match(arabic[3].text,/3.6°F/)
  assert.match(arabic[2].text,/ميل/)
  assert.deepEqual(insights(weather,aq,now+HOUR),[])
  aq.location.lon=2
  assert.equal(insights(weather,aq,now).length,4)
  weather.hours[5].pop=null
  assert.equal(insights(weather,aq,now).length,3)
  weather.hours.length=10
  assert.equal(insights(weather,aq,now).length,1)
  weather.days[1].date='2026-12-16'
  assert.deepEqual(insights(weather,aq,now),[])
})

test('impossible solar durations withheld without losing unrelated weather or zero',()=>{
  const p=wx()
  p.daily_units.sunshine_duration='s'
  p.daily.sunshine_duration=[80000,43200,0,null,...Array(10).fill(43201)]
  const {days}=decode(p,baghdad,now)
  assert.deepEqual(days.map(x=>x.sunshineSeconds),[null,43200,0,null,...Array(10).fill(null)])
  assert.equal(days[0].high,54)
})
test('inverted Baghdad sunrise and sunset are never silently swapped',()=>{
  const p=wx()
  const a=p.daily.sunrise[0]
  p.daily.sunrise[0]=p.daily.sunset[0]
  p.daily.sunset[0]=a
  const {days}=decode(p,baghdad,now)
  assert.deepEqual([days[0].sunrise,days[0].sunset],[null,null])
  assert.ok(days[1].sunrise < days[1].sunset)
})
