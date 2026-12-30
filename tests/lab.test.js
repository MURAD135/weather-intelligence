import test from 'node:test'
import assert from 'node:assert/strict'
import {baghdad} from '../web/application.js'
import {HOUR} from '../web/domain.js'
import {metric} from '../web/charts.js'
import {labURL,decodeModels,decodeProfile,timeline,spread,windRose,aligned,levels} from '../web/models.js'

const start=Date.UTC(2026,10,1,4), now=start+20*60000
function wire(cols){
  const hourly={time:[0,1,2].map(i=>(start+i*HOUR)/1000)}, hourly_units={time:'unixtime'}
  for(const [key,[unit,...values]] of Object.entries(cols)){
    hourly[key]=values
    hourly_units[key]=unit
  }
  return {latitude:33.34,longitude:44.4,timezone:'GMT',hourly,hourly_units}
}
const comparison=()=>wire({
  temperature_2m_icon_global:['°C',0,15,-4],
  temperature_2m_gfs_global:['°C',-10,10,null],
  precipitation_ecmwf_aifs025_single:['mm',0,null,0],
  precipitation_probability_ecmwf_ifs025:['%',100,20,0]
})
const profile=()=>wire({
  surface_pressure:['hPa',1000,850,null],
  temperature_925hPa:['°C',17,10,18],
  relative_humidity_850hPa:['%',0,13,88],
  geopotential_height_850hPa:['m',1560,1590,1560],
  wind_direction_850hPa:['°',0,360,90]
})

test('only public coordinate and fixed products sent to official endpoint',()=>{
  for(const kind of ['models','profile']){
    const url=new URL(labURL({...baghdad,name:'Private marker'},kind))
    assert.equal(url.origin+url.pathname,'https://api.open-meteo.com/v1/forecast')
    assert.equal(url.searchParams.get('timezone'),'GMT')
    assert.equal(url.searchParams.get('timeformat'),'unixtime')
    assert.equal(url.searchParams.get('forecast_hours'),'49')
    assert.equal(url.searchParams.get('models'),kind==='models'?'gfs_global,icon_global,ecmwf_ifs025,ecmwf_aifs025_single':'gfs_global')
    const columns=url.searchParams.get('hourly').split(',')
    if(kind==='models')assert.deepEqual(columns,['temperature_2m','wind_speed_10m','precipitation','precipitation_probability','relative_humidity_2m','pressure_msl'])
    else assert.equal(columns.length,36)
    assert.ok(!url.href.includes('Private'))
  }
  assert.throws(()=>labURL({...baghdad,lon:190},'models'))
  assert.throws(()=>labURL(baghdad,'models&key=fake'))
})
test('multi-model columns stay assigned by suffix and null precipitation remains unavailable',()=>{
  const {models}=decodeModels(comparison(),baghdad,now)
  assert.deepEqual(models.map(m=>m.name),['GFS','ICON','IFS','AIFS'])
  assert.deepEqual(models.map(m=>m.hours[1].c),[10,15,null,null])
  assert.deepEqual(models.map(m=>m.hours[2].precip),[null,null,null,0])
  assert.deepEqual(models[2].hours.map(r=>r.pop),[100,20,0])
  assert.ok(models.every(m=>m.run===null))
  assert.throws(()=>decodeModels(wire({temperature_2m:['°C',1,2,3]}),baghdad,now))
})
test('Basra IFS negative hourly precipitation is quarantined, never zero or loss of the other fields',()=>{
  const raw=comparison()
  raw.hourly.precipitation_ecmwf_ifs025=[0,-0.03,0.4]
  raw.hourly_units.precipitation_ecmwf_ifs025='mm'
  const original=structuredClone(raw)
  const result=decodeModels(raw,baghdad,now)
  assert.deepEqual(raw,original)
  assert.deepEqual(result.models[2].hours.map(h=>h.precip),[0,null,0.4])
  assert.equal(result.models[2].hours[1].pop,20)
  assert.equal(result.models[0].hours[1].c,10)
  assert.deepEqual(result.excluded,[{model:'IFS',field:'precip',time:start+HOUR}])
  for(const v of [-Infinity,NaN,'-0.03',5001]){
    const altered=structuredClone(raw)
    altered.hourly.precipitation_ecmwf_ifs025[1]=v
    assert.throws(()=>decodeModels(altered,baghdad,now))
  }
  raw.hourly_units.precipitation_ecmwf_ifs025='in'
  assert.throws(()=>decodeModels(raw,baghdad,now))
  assert.throws(()=>decodeModels(wire({precipitation_ecmwf_ifs025:['mm',-1,-2,-3]}),baghdad,now))
})
test('reject mismatched time, shifted UTC blocks, location, malformed unit and incomplete columns',()=>{
  for(const change of [
    d=>d.timezone='Asia/Baghdad',d=>d.longitude=40,
    d=>d.hourly.time[1]+=1,d=>d.hourly.time=d.hourly.time.map(t=>t+3600),
    d=>d.hourly.time=d.hourly.time.map(t=>t-3600),d=>d.hourly.time[1]=d.hourly.time[0],
    d=>d.hourly.time=d.hourly.time.map(t=>t+60),
    d=>d.hourly_units.temperature_2m_icon_global='°F',
    d=>d.hourly.temperature_2m_gfs_global[0]=Infinity,
    d=>d.hourly.precipitation_probability_ecmwf_ifs025[1]=101,
    d=>d.hourly.precipitation_ecmwf_aifs025_single.pop()
  ]){
    const d=comparison()
    change(d)
    assert.throws(()=>decodeModels(d,baghdad,now),/invalid/)
  }
})
test('vertical profile masks below site, absent pressure, retains exact surface and zero humidity',()=>{
  assert.deepEqual(levels,[200,300,500,700,850,925,1000])
  const {hours}=decodeProfile(profile(),baghdad,now)
  assert.equal(hours[0].layers[4].humidity,0)
  assert.equal(hours[0].layers[5].c,17)
  assert.equal(hours[1].layers[4].height,1590)
  assert.equal(hours[1].layers[5],null)
  assert.equal(hours[1].layers[6],null)
  assert.ok(hours[2].layers.every(r=>r===null))
  for(const change of [
    d=>d.hourly_units.geopotential_height_850hPa='ft',
    d=>d.hourly.wind_direction_850hPa[1]=361,
    d=>d.hourly.relative_humidity_850hPa[1]=-1,
    d=>d.hourly.surface_pressure.fill(null)
  ]){
    const d=profile()
    change(d)
    assert.throws(()=>decodeProfile(d,baghdad,now))
  }
})
test('same civil hour two distinct instants, no substitution for a gap or missing horizon',()=>{
  const times=timeline(now,24)
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit'})
  assert.equal(clock.format(times[0]),clock.format(times[1]))
  const rows=aligned([{time:times[1],c:15},{time:times[0]+1000,c:9}],times)
  assert.equal(rows[0].c,undefined)
  assert.equal(rows[1].c,15)
  assert.equal(rows.at(-1).time,start+24*HOUR)
  assert.throws(()=>aligned([{time:start},{time:start}],times))
  assert.throws(()=>timeline(now,500))
})
test('difference uses converted values, never absolute Fahrenheit offset or one-member certainty',()=>{
  assert.equal(spread([-5,-10,null,0]),10)
  assert.equal(spread([1,1]),0)
  assert.equal(spread([null,null,0]),null)
  assert.equal(spread([0,5].map(metric('c',false,true).value)),9)
  assert.equal(spread([0,25.4].map(metric('precip',false,true).value)),1)
})
test('meteorological directions wrap at north and separate calm from unknown, exact speed bins',()=>{
  const w=windRose([[1,360],[10,0],[20,348.75],[40,11.25],[9,90],[1,180],[2,270],[0,null],[5,null],[null,90]]
    .map(([wind,bearing])=>({wind,bearing})))
  assert.deepEqual(w.bins[0],[1,1,1,0])
  assert.deepEqual(w.bins[1],[0,0,0,1])
  for(const i of [4,8,12])assert.equal(w.bins[i][0],1)
  assert.deepEqual([w.calm,w.missing,w.valid],[1,2,8])
})
test('all 36000 hundredth-degree wind samples counted exactly once in 16 balanced sectors',()=>{
  const rows=Array.from({length:36000},(_,i)=>({wind:4,bearing:i/100}))
  const rose=windRose(rows)
  assert.ok(rose.bins.every(b=>b[0]===2250))
  assert.equal(rose.valid,36000)
  assert.equal(rose.missing+rose.calm,0)
})
