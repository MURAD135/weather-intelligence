import {test} from 'node:test'
import assert from 'node:assert/strict'
import {windowStats,ruleOK,watchForecast,revision,describe,closestStep} from '../web/guide.js'
import {HOUR,freshness,dayKey} from '../web/domain.js'
import {preferences} from '../web/workspace.js'
import {chartSeries} from '../web/charts.js'
import {labURL,products,decodeModels} from '../web/models.js'
const base=Date.UTC(2026,11,15,0),now=base+15*60000
const loc={name:'Baghdad',lat:33.34,lon:44.4,zone:'Asia/Baghdad'}
const make=()=>({provider:'Open-Meteo',model:'best_match',location:loc,grid:[33.31,44.42],elevation:33,
  current:{time:base},retrieved:now,days:[{date:'2026-12-16',high:16}],hours:Array.from({length:73},(_,i)=>({
    time:base+i*HOUR,precip:i===1?99:i===3||i===4||i===7?1.5:0,visibility:5000,msl:1010-i,humidity:50,c:12
  }))})

test('Point metadata never substitutes receipt for model issue or observation, invalid clocks expire',()=>{
  const a=make()
  const r=describe(a,now+1)
  assert.deepEqual([r.lead,r.run,r.observation,r.valid,r.retrieved,r.rendered],[null,null,null,base,now,now+1])
  assert.equal(describe({...a,run:now},now).lead,null)
  for(const key of ['current','retrieved'])assert.equal(freshness({...a,[key]:undefined},now),'expired')
  for(const grid of [[NaN,0],[91,44],[-90,-181]])assert.throws(()=>describe({...a,grid},now))
})
test('Twelve complete future hourly buckets exclude the in-progress period and preserve separate first wet episode',()=>{
  const a=make()
  const stats=windowStats(a,now)
  assert.equal(stats.total,4.5)
  assert.deepEqual(stats.first,[base+2*HOUR,base+4*HOUR])
  assert.deepEqual(stats.pressure,{from:base+2*HOUR,to:base+5*HOUR,delta:-3})
  for(const v of [-1,null,NaN,undefined]){
    a.hours[8].precip=v
    assert.equal(windowStats(a,now).total,null)
    assert.equal(windowStats(a,now).first,null)
  }
  a.hours.splice(3,1)
  assert.equal(windowStats(a,now),null)
})
test('Revisions require same requested site, grid, elevation, product, real earlier retrieval and next civil day',()=>{
  const a=make(),b=make()
  b.retrieved+=10000
  b.days[0].high=12
  assert.equal(revision(a,b,b.retrieved).delta,-4)
  for(const patch of [{location:{...loc,zone:'UTC'}},{grid:[33,44]},{model:'other'},{provider:'other'},{elevation:20},{days:[]},{retrieved:b.retrieved}])
    assert.equal(revision({...a,...patch},b,b.retrieved),null)
  assert.equal(revision(a,b,now+HOUR),null)
  for(const zone of ['Pacific/Kiritimati','Pacific/Pago_Pago','Asia/Kathmandu','Australia/Eucla','America/New_York']){
    a.location=b.location={...loc,zone}
    a.days[0].date=b.days[0].date=dayKey(now+24*HOUR,zone)
    assert.equal(revision(a,b,b.retrieved).delta,-4)
  }
})
test('Watches reject synthetic fields, non-finite limits, stale input, wrong sites and false all-clear',()=>{
  const a=make(),r={field:'precip',limit:1.5,period:6,site:'x'}
  for(const patch of [{limit:NaN},{limit:null},{field:'constructor'},{period:0}])assert.equal(ruleOK({...r,...patch}),false)
  const watch=(rule=r)=>watchForecast(a,null,loc,rule,now)
  assert.equal(watch().first.time,base+HOUR)
  assert.equal(watch().count,3)
  assert.equal(watch({...r,field:'visibility',limit:5000}).count,6)
  assert.equal(watch({...r,field:'aqi'}).state,'unavailable')
  assert.equal(watchForecast(a,null,{...loc,lat:10},r,now).state,'unavailable')
  assert.equal(watchForecast(a,null,loc,r,now+HOUR).state,'unavailable')
  a.hours[4].precip=null
  assert.ok(watch().partial)
  assert.equal(watch({...r,limit:300}).state,'unavailable')
  a.hours[3].time=a.hours[2].time
  assert.equal(watch().state,'unavailable')
})
test('Saved 72-hour preference uses exact instants, daily chart does not replace a missing day with day eight',()=>{
  const a=make()
  const s=preferences({hours:72,hour12:true,rules:[null,{field:'bad'}]})
  assert.equal(s.hours,72);assert.ok(s.hour12);assert.deepEqual(s.rules,[])
  const hours=chartSeries({data:a,period:s.hours,now},'c')
  assert.equal(hours.rows.length,72)
  assert.equal(hours.instants[71],base+72*HOUR)
  a.days.push({date:'2026-12-22',high:30})
  assert.equal(chartSeries({data:a,period:7,mode:'daily',now},'high').rows.length,1)
})
test('Nearest map step never wraps an expired grid or interpolates an accumulation',()=>{
  const times=Array.from({length:13},(_,i)=>base+i*HOUR)
  assert.equal(closestStep(times,base-1,1),null)
  assert.equal(closestStep(times,base+12*HOUR+1,3),null)
  for(const stride of [1,3])for(let i=0;i<=720;i++){
    const index=closestStep(times,base+i*60000,stride)
    assert.equal(index%stride,0)
    assert.ok(Math.abs(times[index]-(base+i*60000))<=stride*HOUR/2)
  }
})
test('Humidity is attached to exact model suffixes without recycling missing values or impossible percentages',()=>{
  assert.ok(new URL(labURL(loc,'models')).searchParams.get('hourly').includes('relative_humidity_2m'))
  const raw={latitude:loc.lat,longitude:loc.lon,timezone:'GMT',hourly:{time:[base/1000,base/1000+3600]},hourly_units:{time:'unixtime'}}
  for(const [i,p] of products.entries()){
    const key='relative_humidity_2m_'+p.id
    raw.hourly[key]=[i*10,i===1?null:100]
    raw.hourly_units[key]='%'
  }
  const values=decodeModels(raw,loc,now).models.map(m=>m.hours.map(r=>r.humidity))
  assert.deepEqual(values,[[0,100],[10,null],[20,100],[30,100]])
  raw.hourly.relative_humidity_2m_gfs_global[0]=101
  assert.throws(()=>decodeModels(raw,loc,now))
})
