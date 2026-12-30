import test from 'node:test'
import assert from 'node:assert/strict'
import {baghdad} from '../web/application.js'
import {decode} from '../web/open-meteo.js'
import {mapValue,mapColor} from '../web/map.js'
import {chartSeries} from '../web/charts.js'
import {hourlyRevision,watchForecast,windowStats} from '../web/guide.js'
import {workspace,preferences} from '../web/workspace.js'
import {format} from '../web/view.js'
import {HOUR} from '../web/domain.js'

const now=Date.UTC(2026,11,16,8)
const uniform=v=>Array(16).fill(v)
const raw=()=>({
  timezone:baghdad.zone,elevation:34,latitude:33.34,longitude:44.4,
  current_units:{time:'unixtime',interval:'seconds',temperature_2m:'°C',rain:'mm',precipitation:'mm',snowfall:'cm'},
  current:{time:now/1000,interval:900,rain:1,precipitation:3,snowfall:2,temperature_2m:15},
  hourly_units:{time:'unixtime',temperature_2m:'°C',rain:'mm',precipitation:'mm',snowfall:'cm',precipitation_probability:'%'},
  hourly:{time:uniform(0).map((_,i)=>(now+HOUR*i)/1000),temperature_2m:uniform(12),rain:uniform(0),
    precipitation:uniform(0),snowfall:uniform(0),precipitation_probability:uniform(40)},
  daily_units:{time:'unixtime',temperature_2m_max:'°C',precipitation_sum:'mm',rain_sum:'mm',snowfall_sum:'cm'},
  daily:{time:[(now-11*HOUR)/1000],temperature_2m_max:[18],rain_sum:[1],precipitation_sum:[3],snowfall_sum:[2]}
})
function conflict(){
  const a=raw()
  a.current.rain=3.001
  a.hourly.rain[1]=1.6
  a.daily.rain_sum[0]=4
  return a
}
test('R11 liquid component above total withholds both amounts before rounding and keeps independent fields',()=>{
  const a=conflict(),original=structuredClone(a)
  const d=decode(a,baghdad,now)
  assert.deepEqual(a,original)
  for(const row of [d.current,d.hours[1],d.days[0]]){
    assert.equal(row.amountConflict,true)
    assert.equal(row.rain,null)
    assert.equal(row.precip,null)
    if(row!==d.days[0])assert.equal(row.rate,null)
    for(const ar of [false,true])for(const imperial of [false,true]){
      const model=format(preferences({ar,imperial}))
      for(const k of ['precip','rain','rate'])assert.equal(model.value(k,row),'—')
    }
  }
  assert.equal(d.hours[1].pop,40)
  assert.equal(d.hours[1].c,12)
  assert.equal(d.current.snow,2)
  assert.equal(d.days[0].snow,2)
  assert.equal(d.days[0].high,18)
  assert.equal(d.hours[2].precip,0)
  assert.equal(d.hours[2].rain,0)
})
test('R11 unverified interval cannot imply a current accumulation, rate or categorical contradiction',()=>{
  for(const interval of [undefined,null]){
    const a=conflict()
    a.current.interval=interval
    const {current:r}=decode(a,baghdad,now)
    assert.equal(r.amountPeriodUnknown,true)
    assert.notEqual(r.amountConflict,true)
    assert.deepEqual([r.precip,r.rain,r.snow,r.rate],[null,null,null,null])
    assert.equal(r.c,15)
    assert.equal(a.current.precipitation,3)
  }
})
test('R11 crossing a duration, using snowfall depth, missing liquid or ordinary equality cannot invent a conflict',()=>{
  for(const [r,p] of [[0,0],[1,1],[2,null],[null,3],[null,null],[.1,.11],[0,1]]){
    const src=raw()
    src.current.rain=r
    src.current.precipitation=p
    src.current.snowfall=999
    const value=decode(src,baghdad,now).current
    assert.equal(value.precip,p)
    assert.equal(value.rain,r)
    assert.notEqual(value.amountConflict,true)
    assert.equal(value.rate,p===null?null:p*4)
  }
  for(const mutate of [x=>x.current.rain=-.03,x=>x.hourly.precipitation[1]=-.03,x=>x.daily_units.rain_sum='cm',
      x=>x.hourly_units.rain='in',x=>x.current.interval=-900]){
    const a=raw()
    mutate(a)
    assert.throws(()=>decode(a,baghdad,now))
  }
})
test('R11 statement of conflicting input propagates through snapshot recovery, watches, plot, map, history and sums',()=>{
  const data=conflict()
  const record={location:baghdad,raw:data,retrieved:now}
  const copy=JSON.stringify(record)
  const stored=workspace({getItem:()=>copy},false,true)
  const d=stored.snapshot({id:'Open-Meteo',decode},baghdad,now)
  assert.equal(d.hours[1].amountConflict,true)
  const t=now+HOUR
  const watch={period:6,field:'precip',limit:.5}
  assert.equal(mapValue(d,'precip',t,now),null)
  assert.notEqual(mapColor('precip',null),mapColor('precip',0))
  assert.equal(windowStats(d,now).total,null)
  assert.equal(watchForecast(d,null,baghdad,watch,now).state,'unavailable')
  const good=decode(raw(),baghdad,now)
  const prev={...good,retrieved:now-1}
  const revision=hourlyRevision(prev,d,now,t)
  assert(revision.keys.includes('c')&&revision.keys.includes('pop')&&!revision.keys.includes('precip'))
  for(const mode of ['daily','weather','compare'])for(const field of ['rain','precip']){
    const {lines}=chartSeries({mode,data:d,ar:false,imperial:true,now,comparison:[]},field)
    assert.equal(lines[0].values[0],null)
    assert.equal(lines[0].conflicts[0],true)
    if(mode!=='daily')assert.equal(lines[0].values[1],0)
  }
  const untouched=chartSeries({mode:'weather',data:d,ar:false,imperial:false,now},'pop')
  assert.equal(untouched.lines[0].values[0],40)
  assert.equal(untouched.lines[0].conflicts,undefined)
  d.hours[2].precip=.5
  const hit=watchForecast(d,null,baghdad,watch,now)
  assert.equal(hit.state,'hit')
  assert.equal(hit.partial,true)
  assert.equal(hit.count,1)
  assert.equal(stored.read('test').raw.hourly.rain[1],1.6)
})
test('R11 deterministic property sweep of nonnegative amounts includes sub-display differences and cross-hour independence',()=>{
  let seed=16731
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)
  for(let j=0;j<100;j++){
    const a=raw()
    for(let i=0;i<16;i++){
      const p=+(random()*300).toFixed(3)
      a.hourly.precipitation[i]=p
      a.hourly.rain[i]=[p,p+.0001,p/2,null][i%4]
    }
    const d=decode(a,baghdad,now)
    for(let i=0;i<16;i++){
      const row=d.hours[i],p=a.hourly.precipitation[i]
      assert.equal(row.amountConflict===true,i%4===1)
      assert.equal(row.precip,i%4===1?null:p)
      assert.equal(row.rain,i%4===1?null:a.hourly.rain[i])
    }
  }
})


test('R11 city chart and point amounts round exactly as cards without changing the grid legend',async()=>{
  const charts=await import('../web/charts.js')
  assert.equal(charts.printed(1.23,'mm'),'1.2')
  for(const ar of [true,false])for(const imperial of [true,false]){
    const model=format(preferences({ar,imperial}))
    for(const key of ['precip','rain','snow']){
      const m=charts.metric(key,ar,imperial)
      for(const n of [null,0,.000001,.009,.01,.011,.1,1,1.23,31.2,100.855,241]){
        const card=model.value(key,{[key]:n}).split(' ')[0]
        assert.equal(charts.pointText(m.value(n),m.unit),card)
      }
    }
  }
})
test('R11 plot extrema select the first eligible duplicate even if earlier times conflict',async()=>{
  const {extremaOf}=await import('../web/charts.js')
  assert.deepEqual(extremaOf({values:[18,16,3,16,null,2],conflicts:[true,true,false,false,false,true]}),
    {n:2,minIndex:2,maxIndex:3})
  assert.deepEqual(extremaOf({values:[3,3,3]}),{n:3,minIndex:0,maxIndex:0})
  assert.equal(extremaOf({values:[null,10],conflicts:[false,true]}),null)
})
test('R11 affected UTC intervals merge exact adjacent hours only, through a calendar boundary',async()=>{
  const {amountIntervals}=await import('../web/quality.js')
  const t=Date.UTC(2026,11,31,23)
  const rows=[0,1,2,3,6].map(x=>({time:t+x*HOUR,amountConflict:x!==2}))
  assert.deepEqual(amountIntervals(rows),[[t-HOUR,t+HOUR],[t+2*HOUR,t+3*HOUR],[t+5*HOUR,t+6*HOUR]])
  assert.deepEqual(amountIntervals([]),[])
})

test('R11 source on a weather layer cannot be CAMS and an air layer cannot borrow a forecast stamp',async()=>{
  const {pointProvider}=await import('../web/map.js')
  const wx=decode(raw(),baghdad,now)
  const air={...wx,model:'CAMS Global',standard:'US AQI',retrieved:now-1000}
  for(const key of ['c','wind','gust','humidity','cloud','precip','uv']){
    assert.equal(pointProvider(wx,air,key,now),wx)
    assert.equal(pointProvider(air,wx,key,now),null)
    assert.equal(pointProvider({...wx,provider:'unverified'},air,key,now),null)
    assert.equal(pointProvider({...wx,model:'unverified'},air,key,now),null)
  }
  for(const key of ['aqi','dust']){
    assert.equal(pointProvider(wx,air,key,now),air)
    for(const input of [null,wx,{...air,standard:'other'},{...air,location:{...baghdad,lat:34.875}}])
      assert.equal(pointProvider(wx,input,key,now),null)
  }
  assert.equal(pointProvider(wx,air,'precip',now+24*HOUR),null)
  assert.equal(pointProvider(wx,air,'dust',now+24*HOUR),null)
  assert.equal(pointProvider(wx,air,'__proto__',now),null)
})
