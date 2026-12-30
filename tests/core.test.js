import test from 'node:test'
import assert from 'node:assert/strict'
import {temperature,speed,direction,condition,place,dayKey,HOUR,freshness,outlook} from '../web/domain.js'
import {baghdad,weather,storage,latest} from '../web/application.js'
import {openMeteo,decode} from '../web/open-meteo.js'
import {transport} from '../web/network.js'
import {verify} from '../science/verify.js'

const now = Date.UTC(2024,1,29,10), sec=now/1000
const fixture = () => ({
  latitude:33.3, longitude:44.4, timezone:'Asia/Baghdad',
  current_units:{time:'unixtime',temperature_2m:'°C',weather_code:'wmo code'},
  current:{time:sec,temperature_2m:55,weather_code:3},
  hourly_units:{time:'unixtime',temperature_2m:'°C',precipitation_probability:'%'},
  hourly:{time:[sec,sec+3600],temperature_2m:[54,null],precipitation_probability:[null,0]},
  daily_units:{time:'unixtime',temperature_2m_min:'°C',temperature_2m_max:'°C'},
  daily:{time:[sec-13*3600],temperature_2m_min:[-60],temperature_2m_max:[55]}
})
const parse = r=>decode(r,baghdad,now)
test('units, extremes and stationary north',()=>{
  assert.equal(temperature(55,true),131)
  assert.equal(temperature(-40,true),-40)
  assert.equal(temperature(null,true),null)
  assert.equal(speed(1.609344,true),1)
  assert.deepEqual([0,90,180,270,360,null].map(direction),[0,2,4,6,0,null])
  for(let c=-95;c<=60;c++) assert.ok(Math.abs((temperature(c,true)-32)*5/9-c)<1e-10)
})
test('unknown weather does not default to sunshine',()=>{
  assert.deepEqual([0,3,45,61,71,95,999,null].map(condition),['clear','cloud','fog','rain','snow','storm','unknown','unknown'])
})
test('date line, polar coordinates, bad time zones',()=>{
  for(const p of [-1,1]) place({...baghdad,lat:90*p,lon:180*p})
  for(const bad of [{lat:91},{lon:-181},{lat:NaN},{zone:'Invalid/City'},{name:'<svg>'}])
    assert.throws(()=>place({...baghdad,...bad}))
  assert.equal(dayKey(now,'Pacific/Kiritimati'),'2024-03-01')
  assert.equal(dayKey(now,'Pacific/Pago_Pago'),'2024-02-28')
})
test('spring DST jump and fall repeated local hour retain separate instants',()=>{
  const fmt=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'America/New_York'})
  const pair=t=>[t,t+HOUR].map(x=>fmt.format(x))
  assert.deepEqual(pair(Date.UTC(2024,2,10,6)),['01:00','03:00'])
  assert.deepEqual(pair(Date.UTC(2024,10,3,5)),['01:00','01:00'])
})
test('forecast interval, leap day, unavailable vs zero',()=>{
  const data=parse(fixture()), {days,hours}=outlook(data,now)
  assert.equal(data.current.humidity,null)
  assert.equal(days[0].date,'2024-02-29')
  assert.equal(days[0].low,-60)
  assert.equal(hours.length,1)
  assert.equal(hours[0].pop,0)
  assert.equal(hours[0].c,null)
  assert.equal(data.hours[0].pop,null)
})
for (const [name,change] of Object.entries({
  units:r=>r.current_units.temperature_2m='°F', badGrid:r=>r.longitude=11,
  timezone:r=>r.timezone='Asia/Tokyo', malformed:r=>r.hourly.time.pop(),
  clock:r=>r.current.time+=7200, overflow:r=>r.current.temperature_2m=Infinity,
  string:r=>r.current.temperature_2m='55', probability:r=>r.hourly.precipitation_probability[0]=101,
  order:r=>r.daily.temperature_2m_min[0]=56,duplicate:r=>r.hourly.time[1]=sec
})) test('reject '+name,()=>{const r=fixture();change(r);assert.throws(()=>parse(r))})
test('age and model lag expire separately',()=>{
  const data=parse(fixture())
  assert.deepEqual([0,0.5,24,-1].map(n=>freshness(data,now+n*HOUR)),['recent','stale','expired','expired'])
  assert.equal(freshness({...data,current:{time:now-HOUR}},now),'stale')
})
test('Arabic variants and homonyms retain global results',async()=>{
  const p=openMeteo(async url=>{
    const q=new URL(url).searchParams.get('name')
    return {results:[{name:q,latitude:33,longitude:44,timezone:q==='البصرة'?'Africa/Cairo':'Asia/Baghdad'}]}
  })
  for (const v of ['اربيل','أربيل','اربیل']) assert.equal((await p.search(v,'ar'))[0].name,'أربيل')
  assert.deepEqual((await p.search('البصرة','ar')).map(r=>r.name),['Basra','البصرة'])
  await assert.rejects(p.search('<script>','en'),/query/)
})
test('only the final A can publish after A B A even when cancellation ignored',async()=>{
  const run=latest(), deliveries=[], pending=[]
  const jobs=['A1','B','A2'].map(v=>run(()=>new Promise(r=>pending.push(()=>r(v))),x=>deliveries.push(x),assert.fail))
  pending.reverse().forEach(f=>f())
  await Promise.all(jobs)
  assert.deepEqual(deliveries,['A2'])
})
test('offline reopen, wrong city, invalid storage, expiry, retry and write denial',async()=>{
  const map=new Map(), cache=storage({getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)})
  let state,time=now,calls=0,online=true
  const provider={id:'t',decode,forecast:async()=>{calls++; if(!online)throw Error('network'); return fixture()}}
  const start=()=>weather(provider,cache,x=>state=x,()=>time)
  await start()(baghdad)
  assert.equal(state.data.current.c,55)
  online=false
  await start()(baghdad)
  assert.ok(state.local && !state.busy && calls===1)
  time+=HOUR
  await start()(baghdad)
  assert.ok(state.local && state.error==='network' && state.data.current.c===55)
  await start()({...baghdad,lat:33.2})
  assert.equal(state.data,null)
  time+=24*HOUR
  await start()(baghdad)
  assert.equal(state.data,null)
  map.set('wi:1:t','{')
  time=now
  await start()(baghdad)
  assert.equal(state.data,null)
  online=true
  await weather(provider,storage(null),s=>state=s,()=>now)(baghdad)
  assert.ok(state.saveFailed && state.data.current.c===55)
})
const url='https://example.invalid/search'
test('429 cooldown and no implicit retry',async()=>{
  let calls=0,time=0
  const get=transport(async()=>{calls++;return new Response('',{status:429,headers:{'Retry-After':'120'}})},()=>time)
  await assert.rejects(get(url),/limited/)
  time=90000
  await assert.rejects(get(url),/limited/)
  assert.equal(calls,1)
  time=120001
  await assert.rejects(get(url),/limited/)
  assert.equal(calls,2)
})
test('dedup, HTTPS request privacy options',async()=>{
  let calls=0
  const get=transport(async(_,opts)=>{calls++;assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');return Response.json({a:5})})
  assert.deepEqual(await Promise.all([get(url),get(url)]),[{a:5},{a:5}])
  assert.equal(calls,1)
})
test('network, invalid JSON, oversize, HTTP and timeout',async()=>{
  for(const [response,error] of [[new Response('<html>'),/invalid/],[new Response('{',{headers:{'Content-Type':'application/json'}}),/invalid/],
    [Response.json('x'.repeat(524289)),/invalid/],[new Response('',{status:503}),/service/]])
    await assert.rejects(transport(async()=>response)(url),error)
  await assert.rejects(transport(async()=>{throw Error('test-private-marker')})(url),/^Error: network$/)
  await assert.rejects(transport(async(_,o)=>{await new Promise(r=>setTimeout(r,20));o.signal.throwIfAborted()},Date.now,5)(url),/timeout/)
})
const pair={issue:0,archived:1000,valid:2*HOUR,c:12,actualC:10,kmh:9,actualKmh:11,probability:0.75,mm:0.2}
test('independent synthetic verification arithmetic',()=>{
  const v=verify([pair,{...pair,valid:3*HOUR,c:9,probability:0.25,mm:0.1}])
  assert.deepEqual([v.mae,v.rmse,v.bias,v.windMae,v.brier,v.hits,v.dry],[1.5,Math.sqrt(2.5),0.5,2,0.0625,1,1])
  assert.deepEqual(v.calibration[7],{n:1,p:0.75,rate:1})
  assert.equal(v.calibration[2].rate,0)
  assert.deepEqual([verify([{...pair,probability:0}]).misses,verify([{...pair,probability:1,mm:0}]).falseAlarms],[1,1])
})
test('no hindsight, duplicate, missing, invalid or empty observations',()=>{
  for(const rows of [[],[pair,pair],...[{archived:pair.valid},{mm:null},{probability:1.01},{actualC:Infinity}].map(o=>[{...pair,...o}])])
    assert.throws(()=>verify(rows))
})
