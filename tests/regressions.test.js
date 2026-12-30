import test from 'node:test'
import assert from 'node:assert/strict'
import {baghdad} from '../web/application.js'
import {transport} from '../web/network.js'
import {HOUR,outlook} from '../web/domain.js'
import {decode,openMeteo} from '../web/open-meteo.js'
import {decodeAir} from '../web/air.js'

const url='https://example.invalid/forecast'
function mock(){
  const jobs=[]
  const get=transport((_,{signal})=>new Promise(resolve=>jobs.push({signal,resolve})))
  return {jobs,get}
}
for(const cancel of [0,1])test('shared transport isolates cancellation of subscriber '+cancel,async()=>{
  const {get,jobs}=mock()
  const owners=[new AbortController(),new AbortController()]
  const calls=owners.map(c=>get(url,c.signal))
  assert.equal(jobs.length,1)
  owners[cancel].abort(Error('private'))
  jobs[0].resolve(Response.json({ok:true}))
  const done=await Promise.allSettled(calls)
  assert.equal(jobs[0].signal.aborted,false)
  assert.equal(done[cancel].status,'rejected')
  assert.equal(done[cancel].reason.message,'network')
  assert.deepEqual(done[1-cancel].value,{ok:true})
})
test('last subscriber cancels, ignored abort cannot poison later request or future cooldown',async()=>{
  const {get,jobs}=mock(),a=new AbortController(),b=new AbortController()
  const calls=Promise.allSettled([get(url,a.signal),get(url,b.signal)])
  b.abort()
  assert.ok(!jobs[0].signal.aborted)
  a.abort()
  assert.ok(jobs[0].signal.aborted)
  const next=get(url)
  assert.equal(jobs.length,2)
  jobs[0].resolve(new Response('',{status:429}))
  jobs[1].resolve(Response.json({generation:2}))
  assert.deepEqual((await calls).map(x=>x.status),['rejected','rejected'])
  assert.deepEqual(await next,{generation:2})
  const last=get(url)
  assert.equal(jobs.length,3)
  jobs[2].resolve(Response.json({generation:3}))
  assert.deepEqual(await last,{generation:3})
})
test('pre-cancelled subscriber makes no request, and cancellation after success is inert',async()=>{
  const jobs=[]
  const get=transport(async(_,options)=>{jobs.push(options.signal);return Response.json({ok:true})})
  await assert.rejects(get(url,AbortSignal.abort()),/network/)
  assert.equal(jobs.length,0)
  const controller=new AbortController()
  assert.deepEqual(await get(url,controller.signal),{ok:true})
  controller.abort()
  assert.equal(jobs[0].aborted,false)
})
const now=Date.UTC(2026,11,14,8,35),sec=Math.floor(now/HOUR)*3600
const raw=()=>({
  latitude:33.34,longitude:44.4,timezone:baghdad.zone,
  current_units:{time:'unixtime',temperature_2m:'°C'},
  current:{time:sec+1800,temperature_2m:10},
  hourly_units:{time:'unixtime',temperature_2m:'°C'},
  hourly:{time:[sec,sec+3600],temperature_2m:[10,12]}
})
test('reject shifted hourly blocks for weather and air even if the intervals remain regular',()=>{
  for(const shift of [-86400,1,900,3600*24*10]){
    const w=raw()
    w.hourly.time=w.hourly.time.map(t=>t+shift)
    assert.throws(()=>decode(w,baghdad,now),/invalid/)
    w.timezone='GMT'
    w.current_units.us_aqi='USAQI'
    w.current.us_aqi=50
    assert.throws(()=>decodeAir(w,baghdad,now),/invalid/)
  }
  const justBefore=raw()
  justBefore.current.time=sec+2700
  assert.equal(decode(justBefore,baghdad,(sec+3601)*1000).hours.length,2)
  const justAfter=raw()
  justAfter.current.time=sec+3600
  assert.equal(decode(justAfter,baghdad,(sec+3601)*1000).hours.length,2)
})
test('reject empty weather snapshots, retain a useful partial forecast without fabricating current conditions',()=>{
  const r=raw()
  r.current.temperature_2m=null
  assert.equal(decode(r,baghdad,now).current.c,null)
  r.hourly.temperature_2m=[null,null]
  assert.throws(()=>decode(r,baghdad,now),/invalid/)
})
test('a hole is never backfilled from outside the requested hourly or civil date horizon',()=>{
  const data={location:{...baghdad,zone:'America/New_York'},
    hours:[1,2,24,25,26].map(h=>({time:now+h*HOUR})),
    days:['2026-12-14','2026-12-16','2026-12-17'].map(date=>({date}))}
  const {hours,days}=outlook(data,now,24,3)
  assert.deepEqual(hours.map(h=>(h.time-now)/HOUR),[1,2,24])
  assert.deepEqual(days.map(d=>d.date),['2026-12-14','2026-12-16'])
  const dst=Date.UTC(2026,10,1,4,15)
  data.days=['2026-11-01','2026-11-02'].map(date=>({date}))
  assert.equal(outlook(data,dst,0,1).days.length,1)
})
const iraq={name:'بصرة',latitude:30.51,longitude:47.78,timezone:'Asia/Baghdad'}
test('Basra retains primary matches on optional lookup failure, propagates cancellation and empty failure',async()=>{
  let results=[iraq],controller
  const p=openMeteo(async url=>{
    if(new URL(url).searchParams.get('name')==='Basra'){
      controller?.abort()
      throw Error('network')
    }
    return {results}
  })
  assert.equal((await p.search('البصرة','ar'))[0].name,iraq.name)
  controller=new AbortController()
  await assert.rejects(p.search('البصرة','ar',controller.signal))
  results=[]
  await assert.rejects(p.search('البصرة','ar'),/network/)
})
test('Basra alternate works for omitted primary results, and deduplicates the same point',async()=>{
  for(const primary of [{generationtime_ms:.01},{results:[iraq]}]){
    const p=openMeteo(async url=>new URL(url).searchParams.get('name')==='Basra'?{results:[iraq]}:primary)
    assert.equal((await p.search('البصرة','ar')).length,1)
  }
})
