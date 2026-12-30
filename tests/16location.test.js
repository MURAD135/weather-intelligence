import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as flow from '../web/flow.js'
import {regionalChanges} from '../web/cycles.js'
import {decodeFile,decodeSupplement} from '../web/grid-data.js'
import {joinFrames} from '../web/grib.js'
import {snapshot} from '../web/snapshot.js'
import * as explorer from '../web/explorer.js'
import * as graphics from '../web/flowDraw.js'
import * as charts from '../web/charts.js'
import {changeText} from '../web/atlas.js'

const H=3600000,run=Date.UTC(2026,11,28,18)
const raw=name=>readFileSync(new URL('../web/'+name+'.bin',import.meta.url))
const row=(...v)=>Float32Array.from(v)
const west={lat:44,lon:30},east={lat:44,lon:30.25},mid={lat:43.875,lon:30.125}
function specimen(){
  const sequence=(...values)=>Array.from({length:5},(_,i)=>row(...values.map(n=>n+i)))
  return {north:44,south:43.75,west:30,east:30.25,nx:2,ny:2,run,source:'test',
    times:[6,9,12,15,18].map(h=>run+h*H),fields:{
      u:sequence(3,-3,3,-3),v:sequence(4,-4,4,-4),c:sequence(0,8,16,24),msl:sequence(1000,1001,1002,1003),
      rate:sequence(0,0,5,12),total:sequence(0,0,6,16),swe:sequence(0,NaN,2,3),humidity:sequence(80,66,51,60)}}
}
const compare=(grid,key,anchor=west,point=east,time=grid.times[0],now=run+H)=>
  explorer.pairReading(grid,flow.frameAt(grid,time),key,anchor,point,now)
const near=(a,b,tol=1e-7)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol,a+' vs '+b)
const tagged=(r,t)=>r.flags.includes(t)
const file=snapshot.frames[0]
const firstGrid=async()=>{
  const extra=await decodeSupplement(raw('hydro'))
  const frames=await Promise.all(snapshot.frames.slice(0,2).map(async(m,i)=>({
    ...await decodeFile(raw('f'+String(m.lead).padStart(3,'0')),m),...extra[i]
  })))
  return joinFrames(snapshot.run,snapshot.leads.slice(0,2),frames)
}

test('R11 pin coordinate provenance follows real support including tiny positive weights at all four edges',()=>{
  const g=specimen()
  for(const lat of [g.north,g.south])for(const lon of [g.west,g.east]){
    assert.equal(flow.betweenNodes(g,lat,lon),false)
    const sX=lon===g.west?1:-1,sY=lat===g.north?-1:1
    for(const [dx,dy] of [[1,0],[0,1],[1,1]]){
      for(const [frac,expected] of [[1e-11,false],[1e-9,true],[.25,true]]){
        const y=lat+sY*dy*frac/4,x=lon+sX*dx*frac/4
        const f=row(NaN,NaN,NaN,NaN)
        f[+(lon===g.east)+2*(lat===g.south)]=7
        const value=flow.sample(g,f,y,x)
        assert.equal(flow.betweenNodes(g,y,x),expected)
        assert.equal(Object.is(value,7),!expected)
      }
    }
  }
  for(const [lat,lon] of [[45,30],[44,29],[NaN,30],[44,Infinity],[null,30],['44',30]]){
    assert.equal(flow.betweenNodes(g,lat,lon),null)
  }
  const unit={...g,west:0,east:1}
  assert.equal(flow.betweenNodes(unit,44,1e-10),true)
  assert.equal(flow.betweenNodes(unit,44,1e-10-1e-18),false)
})
test('R11 run-change marks the same support as the regional point used for the value',()=>{
  const make=t=>{
    const series=()=>Array.from({length:5},()=>new Float32Array(129*97))
    return {...specimen(),profile:'R',source:'NOAA · GFS 0.25°',upper:false,nx:129,ny:97,east:62,south:20,
      run:t,retrieved:t+4*H,firstFetch:t+3*H,fields:{u:series(),v:series(),c:series()},
      times:[6,9,12,15,18].map(h=>t+h*H)}
  }
  const a=make(run-6*H),b=make(run)
  for(const [lat,lon,spatial] of [[33.25,44.5,false],[33.25,44.50000000025,true],
    [33.25000000025,44.5,true],[20,37.00000000025,true],[20,37.000000000002,false]]){
    for(const k of ['c','wind']){
      const points=regionalChanges(a,b,k,lat,lon,run+5*H)
      assert.equal(points.length,3)
      assert(points.every(p=>p.spatial===spatial),[lat,lon,k].join(','))
    }
  }
})
test('R11 precipitation and snow never acquire synthetic hour values in the shared grid frame or point',()=>{
  const g=specimen(),scratch={}
  for(const offset of [1,2,4,7,11]){
    const frame=flow.frameAt(g,g.times[0]+offset*H,scratch)
    for(const key of ['rate','swe','total']){
      assert(Number.isNaN(flow.valueAt(g,frame,key,44,30)),key)
      assert.equal(frame[key],undefined)
      assert.equal(scratch[key],undefined)
    }
    near(flow.valueAt(g,frame,'c',44,30),offset/3,1e-6)
  }
  for(const key of ['rate','swe','total']){
    const f=flow.frameAt(g,g.times[0],scratch)
    assert.equal(flow.valueAt(g,f,key,44,30),0)
    assert.equal(f[key],g.fields[key][0])
  }
  const gap={...g,times:g.times.map((t,i)=>t+(i?6*H:0))}
  assert.equal(flow.frameAt(gap,gap.times[0]+H),null)
  assert.deepEqual(flow.timeAxis(gap.times,'total',gap.times[0]+H).steps,gap.times)
})
test('R11 both sides retain their own support and difference uses the union in either order',()=>{
  const g=specimen()
  for(const [a,b] of [[mid,east],[east,mid],[west,east],[mid,mid]]){
    const r=compare(g,'c',a,b)
    assert.deepEqual([r.time,r.run],[run+6*H,run])
    assert.deepEqual([r.anchor.value,r.cursor.value],[a===mid?12:a===west?0:8,b===mid?12:8])
    assert.equal(r.delta.value,r.cursor.value-r.anchor.value)
    assert.equal(tagged(r.anchor,'Interpolated'),a===mid)
    assert.equal(tagged(r.cursor,'Interpolated'),b===mid)
    assert.equal(tagged(r.delta,'Interpolated'),a===mid||b===mid)
    for(const item of [r.anchor,r.cursor,r.delta]){
      assert(tagged(item,'Experimental')&&tagged(item,'Forecast')&&!tagged(item,'Observed'))
      assert.equal(tagged(item,'Derived'),item===r.delta)
      assert(!tagged(item,'Unavailable'))
    }
  }
})
test('R11 forecast provenance follows the selected product and raw time at exact age boundaries',()=>{
  const g=specimen()
  g.airRun=run-6*H
  for(const [i,k] of ['dust','pm25','pm10'].entries())g.fields[k]=g.times.map(()=>row(i+1,0,1,1))
  for(const key of ['c','wind','dust','pm25','pm10']){
    const air=!['c','wind'].includes(key)
    for(const dt of [-1,0,1,6*H-1,6*H,6*H+1]){
      const t=g.times[0], r=compare(g,key,west,east,t,t+dt)
      assert.equal(r.run,air?g.airRun:g.run)
      for(const item of [r.anchor,r.cursor,r.delta]){
        assert.equal(tagged(item,'Historical'),dt>0)
        assert.equal(tagged(item,'Stale'),dt>=(air?0:6*H))
        assert.equal(tagged(item,'Derived'),key==='wind'||item===r.delta)
      }
    }
  }
  const midTime=compare(g,'c',west,east,g.times[0]+H)
  near(midTime.anchor.value,1/3,1e-6)
  near(midTime.delta.value,8,1e-6)
  for(const r of [midTime.cursor,midTime.anchor,midTime.delta])assert(tagged(r,'Interpolated')&&tagged(r,'Derived'))
})
test('R11 masked support is not dry weather, a real zero is preserved, and a partial pair cannot produce a delta',()=>{
  const g=specimen()
  for(const p of [east,mid,{lat:44,lon:30.00000000025}]){
    const r=compare(g,'swe',west,p)
    assert.deepEqual([r.anchor.value,r.cursor.value,r.delta.value],[0,null,null])
    assert(!tagged(r.anchor,'Unavailable'))
    assert(tagged(r.cursor,'Unavailable')&&tagged(r.delta,'Unavailable'))
    assert.equal(tagged(r.delta,'Interpolated'),p!==east)
    const reversed=compare(g,'swe',p,west)
    assert.deepEqual([reversed.anchor.value,reversed.cursor.value,reversed.delta.value],[null,0,null])
    assert(tagged(reversed.anchor,'Unavailable')&&!tagged(reversed.cursor,'Unavailable'))
  }
  for(const k of ['rate','total','swe']){
    const r=compare(g,k,west,east,g.times[0]+H)
    for(const p of [r.anchor,r.cursor,r.delta])assert(p.value===null&&tagged(p,'Unavailable'))
  }
})
test('R11 two-point wind is the difference of vector magnitudes after interpolation',()=>{
  const g=specimen(),r=compare(g,'wind',west,mid)
  assert.deepEqual([r.anchor.value,r.cursor.value,r.delta.value],[5,0,-5])
  assert(tagged(r.cursor,'Derived')&&!tagged(r.cursor,'Unavailable'))
  assert.equal(compare(g,'wind',west,east).delta.value,0)
  const trans=compare(g,'wind',west,mid,g.times[0]+H)
  near(trans.cursor.value,Math.SQRT2/3,1e-6)
  near(trans.anchor.value,Math.hypot(3+1/3,4+1/3),1e-6)
  g.fields.u[0][1]=NaN
  const bad=compare(g,'wind',west,mid)
  assert.equal(bad.cursor.value,null)
  assert.equal(bad.delta.value,null)
  assert.equal(bad.anchor.value,5)
})
test('R11 signed differences keep their scale, sign and point units across maps, runs and the laboratory',()=>{
  const format=explorer.mapDifference
  for(const key of ['c','skin','dew','apparent']){
    assert.deepEqual(format(key,5,true,false),['+9','°F'])
    assert.deepEqual(format(key,-5,true,true),['-9','°F'])
    assert.deepEqual(format(key,0,true,true),['0','°F'])
    assert.deepEqual(format(key,5,false,true),['+5','°C'])
  }
  for(const key of ['cloud','humidity','low','mid','high']){
    assert.deepEqual(format(key,1,false,false),['+1','pp'])
    assert.deepEqual(format(key,-1,true,true),['-1','نقطة مئوية'])
  }
  for(const key of ['msl','pressure']){
    assert.deepEqual(format(key,-.3,true,true),['−0.01 < Δ < 0','inHg'])
    assert.deepEqual(format(key,.3,true,false),['0 < Δ < 0.01','inHg'])
    assert.deepEqual(format(key,0,true,false),['0.00','inHg'])
  }
  assert.deepEqual(format('total',-.032,true,true),['−0.01 < Δ < 0','in'])
  assert.deepEqual(format('rate',.00288,false,true),['0 < Δ < 0.01','mm/h'])
  assert.deepEqual(format('visibility',1609.344,true,false),['+1','mi'])
  assert.deepEqual(format('gust',5,false,true),['+18','km/h'])
  assert.deepEqual(format('wind',5,true,false),['+11.2','mph'])
  assert.deepEqual(format('dust',0.01,true,false),['+0.01','µg/m³'])
  assert.deepEqual(format('dust',-0.01,true,false),['-0.01','µg/m³'])
  for(const val of [NaN,null,undefined,Infinity,-Infinity])assert.equal(format('c',val,true,false)[0],'—')
  for(const v of [.002,-.002,0,-.1,5]){
    const prior=10,latest=prior+v
    const token=changeText('c',{prior,latest,delta:v},false)[2]
    assert.equal(charts.deltaRange(token),format('c',v,false,false)[0])
  }
})
test('R11 native series consists solely of real model steps and keeps the original precipitation definition',async()=>{
  assert.equal(file.lead,9)
  const g=await firstGrid()
  const base={lat:33.32,lon:44.37},target={lat:33.25,lon:44.5}
  const expected={msl:-.0049099792,c:.30842622,humidity:-3.394719,cloud:.298238,wind:-.60876762}
  for(const [k,n] of Object.entries(expected)){
    const list=explorer.nativePairs(g,k,base,target,g.run+H)
    assert.deepEqual(list.map(p=>p.time),g.times)
    const [r]=list
    const displayed=graphics.displayMetric(k,k==='msl')[1]
    near(displayed(r.delta.value),n,1e-4)
    assert(tagged(r.anchor,'Interpolated')&&!tagged(r.cursor,'Interpolated')&&tagged(r.delta,'Interpolated'))
    assert.equal(r.run,g.run)
  }
  const high={lat:42,lon:42}
  for(const [k,n] of [['rate',.01152],['total',11.875],['swe',2.736]]){
    near(compare(g,k,base,high).cursor.value,n,1e-4)
  }
  const missing=compare(g,'swe',{lat:20,lon:37},{lat:20,lon:37.00000000025})
  assert.equal(missing.anchor.value,0)
  assert.equal(missing.cursor.value,null)
  assert(tagged(missing.cursor,'Interpolated')&&tagged(missing.delta,'Unavailable'))
})
test('R11 randomized grid pairs use one UTC and unrounded subtraction symmetrically',()=>{
  const g=specimen()
  let seed=733026
  const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32)
  for(let i=0;i<400;i++){
    const point=()=>({lat:44-rand()/4,lon:30+rand()/4})
    const a=point(),b=point(),index=i%5
    const expected=p=>8*(p.lon-30)*4+16*(44-p.lat)*4+index
    const forward=compare(g,'c',a,b,g.times[index])
    const back=compare(g,'c',b,a,g.times[index])
    near(forward.cursor.value,expected(b))
    near(forward.anchor.value,expected(a))
    near(forward.delta.value,expected(b)-expected(a))
    near(back.delta.value,-forward.delta.value)
    assert.deepEqual(forward.delta.flags,back.delta.flags)
    assert.equal(forward.time,g.times[index])
  }
})

test('R11 anchor marker tracks a real projected location, never the nearest edge or a second probe',()=>{
  const g={west:30,east:62,south:20,north:44}
  const cursor={lat:33,lon:44}
  const anchor={lat:35,lon:46}
  for(const [w,h] of [[286,380],[1180,420],[810,660]]){
    const cam=flow.viewport(g,w,h,1,cursor.lat,cursor.lon)
    const marker=flow.anchorMarker(cam,anchor,cursor)
    assert.equal(marker.status,'shown')
    near(cam.lat(marker.y),anchor.lat)
    near(cam.lon(marker.x),anchor.lon)
    assert.equal(flow.anchorMarker(cam,cursor,cursor).status,'near')
    assert.equal(flow.anchorMarker(cam,{lat:cursor.lat+.0002,lon:cursor.lon},cursor).status,'near')
    for(const [lat,lon] of [[cam.lat(-1),44],[cam.lat(h+1),44],[33,cam.lon(-1)],[33,cam.lon(w+1)]]){
      assert.deepEqual(flow.anchorMarker(cam,{lat,lon},cursor),{status:'outside'})
    }
    assert.deepEqual(flow.anchorMarker(cam,null,cursor),{status:'absent'})
  }
})
test('R11 native table never selects a time outside the grid or replaces an absent frame',()=>{
  const g=specimen()
  g.times=g.times.map((t,i)=>t+(i>1?6*H:0))
  g.fields.c[2].fill(NaN)
  const fields=explorer.nativePairs(g,'c',west,east,run+5*H)
  assert.deepEqual(fields.map(f=>f.time),g.times)
  assert.equal(fields[2].cursor.value,null)
  assert.equal(fields[2].anchor.value,null)
  assert.equal(fields[2].delta.value,null)
  assert(tagged(fields[2].delta,'Unavailable'))
  assert.equal(fields[3].cursor.value,11)
  for(const [key,a,b] of [['c',null,east],['c',west,null],['c',{lat:20,lon:31},east],['missing',west,east]]){
    assert.deepEqual(explorer.nativePairs(g,key,a,b,run+H),[])
  }
})

test('R11 two-location QA is package-local only with a new empty disconnected profile and real host clock',()=>{
  const code=name=>readFileSync(new URL('../windows/'+name,import.meta.url),'utf8')
  const entry=code('Host.cs'),main=entry.slice(entry.indexOf('static void Main'))
  const [local,online]=main.split('else if(args.Length==1')
  assert.match(local,/args\.Length==2&&args\[1\]=="--offline-corpus"/)
  assert(local.includes('"--locations"'))
  assert(!online.includes('"--locations"'))
  const guard=entry.indexOf('await CheckEmptyStorage()')
  assert(guard>0&&entry.slice(0,guard).includes('mode=="--locations"'))
  assert(entry.slice(0,guard).match(/new OfflineReplay\(profile,[^;]+mode=="--locations"/))
  assert(entry.slice(guard).includes('mode=="--locations"'))
  const probes=code('Probes.cs')
  assert(probes.includes('mode=="--locations"')&&probes.includes('LocationChecks(window,dpi)'))
  const check=code('LocationChecks.cs')
  for(const token of ['args[1]!="--locations"','args[2]!="--offline-corpus"','EMPTY STORAGE','before!=File.ReadAllText(trace)',
    'ARCHIVED NOAA REGIONAL / no transport / no clock override','ex-across','ex-exchange'])assert(check.includes(token),token)
  assert.doesNotMatch(check,/Date\.now\s*=|Date\.prototype|HttpClient|Noaa\.Serve|\.fetch\(|Process\.Start|SetSystemTime|\.eval\(|setTimeout\(|addHostObject/i)
  assert(code('build.ps1').includes('LocationChecks.cs'))
})

test('R11 time profile follows the two opposing wind vectors instead of drawing the native magnitude at all hours',()=>{
  const g=specimen()
  g.fields.u[0].fill(3);g.fields.u[1].fill(-6)
  g.fields.v[0].fill(4);g.fields.v[1].fill(-8)
  const points=flow.pointSeries(g,'wind',mid)
  assert.deepEqual(points.slice(0,4).map(p=>p.time),[6,7,8,9].map(h=>run+h*H))
  assert.deepEqual(points.slice(0,4).map(p=>p.value),[5,0,5,10])
  assert.deepEqual(points.slice(0,4).map(p=>p.native),[true,false,false,true])
  assert(points.every(r=>Number.isFinite(r.value)))
})
test('R11 two series follow one clock, one shared range, true equalities, zero and gaps without extrapolation',()=>{
  const g=specimen()
  g.times=g.times.map((v,i)=>i<2?v:v+3*H)
  g.fields.c[3].fill(NaN)
  const result=flow.profileSeries(g,'c',west,mid)
  assert.deepEqual([result.min,result.max,result.discrete],[0,16,false])
  assert.deepEqual(result.cursor.map(x=>x.time),result.anchor.map(x=>x.time))
  assert.deepEqual(result.cursor.map(x=>(x.time-run)/H),[6,7,8,9,15,16,17,18,19,20,21])
  assert.equal(result.cursor[4].join,false)
  assert.equal(result.cursor[10].join,false)
  assert.equal(result.cursor[3].join,true)
  assert.deepEqual(result.cursor.slice(5,10).map(p=>p.value),Array(5).fill(null))
  assert.equal(result.cursor[0].value,0)
  const single=flow.profileSeries(g,'c',west,null)
  assert.deepEqual([single.min,single.max,single.anchor],[0,4,[]])
  for(const plane of g.fields.c)plane.fill(7)
  const flat=flow.profileSeries(g,'c',west,east)
  assert.deepEqual([flat.min,flat.max],[7,7])
  for(const plane of g.fields.c)plane.fill(NaN)
  const blank=flow.profileSeries(g,'c',west,east)
  assert.deepEqual([blank.min,blank.max],[null,null])
  assert(blank.cursor.every(r=>r.value===null&&!r.join))
})
test('R11 model-only amounts have no synthetic mark or connecting segment in either profile',()=>{
  const g=specimen()
  for(const key of ['rate','total','swe']){
    const profile=flow.profileSeries(g,key,west,east)
    assert.equal(profile.discrete,true)
    for(const series of [profile.cursor,profile.anchor]){
      assert.deepEqual(series.map(p=>p.time),g.times)
      assert(series.every(p=>p.native&&!p.join))
    }
    assert.equal(profile.cursor[0].value,0)
    if(key==='swe')assert(profile.anchor.every(p=>p.value===null))
  }
})
test('R11 profile corners reproduce Float32 time planes before bilinear interpolation and speed',async()=>{
  const g=await firstGrid()
  let seed=27015
  const next=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32)
  const points=[{lat:44,lon:30},{lat:44,lon:62},{lat:20,lon:30},{lat:20,lon:62},
    {lat:20,lon:37.00000000025},{lat:33.25,lon:44.50000000025},
    ...Array.from({length:15},()=>({lat:20+24*next(),lon:30+32*next()}))]
  for(const key of ['c','msl','wind','humidity','dust','pm10','rate','total','swe','cloud']){
    const {steps,stride}=flow.timeAxis(g.times,key)
    const instants=steps.filter((_,i)=>!(i%stride))
    const full=instants.map(t=>flow.frameAt(g,t))
    for(const p of points){
      const series=flow.pointSeries(g,key,p)
      assert.deepEqual(series.map(r=>r.time),instants)
      for(const [i,frame] of full.entries()){
        const v=flow.valueAt(g,frame,key,p.lat,p.lon)
        assert.equal(series[i].value,Number.isFinite(v)?v:null,key+' '+i)
        assert.equal(series[i].native,frame.exact)
      }
    }
  }
})
test('R11 time profile only reads each point support, without allocating interpolated raster planes',()=>{
  const g=specimen()
  const size=129*97,counters={c:0,u:0,v:0}
  const fields=Object.fromEntries(Object.keys(counters).map(k=>[k,g.times.map((_,i)=>new Proxy(
    {length:size},{get(o,key){if(key==='length')return size;assert.ok(/^\d+$/.test(key)&&+key<size)
      counters[k]++;return i-1}}))]))
  const grid={...g,fields,nx:129,ny:97,south:20,east:62}
  const site={lat:33.263,lon:44.235}
  assert.equal(flow.pointSeries(grid,'wind',site).length,13)
  assert.equal(counters.c,0)
  for(const k of ['u','v'])assert(counters[k]>0&&counters[k]<=(5*4+8*8))
})

test('R11 simultaneous GFS comparison is disconnected, pinned and independent from the original station collection',()=>{
  const code=name=>readFileSync(new URL('../windows/'+name,import.meta.url),'utf8')
  const host=code('Host.cs'),parts=host.slice(host.indexOf('static void Main')).split('else if(args.Length==1')
  assert(parts[0].includes('"--contrast"'))
  assert(!parts[1].includes('"--contrast"'))
  assert(host.includes('mode=="--locations"||mode=="--contrast"'))
  assert.match(host,/new OfflineReplay\(profile,[^;]+mode=="--contrast"/)
  assert(code('Probes.cs').includes('mode=="--contrast"'))
  assert(code('build.ps1').includes('ContrastChecks.cs'))
  const c=code('ContrastChecks.cs')
  for(const k of ['--offline-corpus','EMPTY STORAGE','FileAttributes.ReparsePoint','SHA256.Create()','FileShare.Read',
    'active:R','pref11().networkPaused','OpenRunAtlas()','if(before!=File.ReadAllText(trace))','weather.example/index.html'])assert(c.includes(k),k)
  assert.doesNotMatch(c,/Date\.now\s*=|Date\.prototype|HttpClient|\.Serve\(|\.fetch\(|Process\.Start|SetSystemTime|\.eval\(|addHostObject|previous:R/i)
})

test('R11 a boundary exactly at the bottom or top remains in view despite sub-pixel floating point residue',()=>{
  const g={west:30,east:62,south:20,north:44}
  for(const lat of [20,44]){
    const cam=flow.viewport(g,1014,485,1,lat,37.25),point={lat,lon:37.25}
    const ref={lat,lon:37}
    assert.equal(flow.anchorMarker(cam,ref,point).status,'near')
    const far=flow.anchorMarker(cam,{lat,lon:40},point)
    assert.equal(far.status,'shown')
    assert.equal(far.y,lat===20?485:0)
    const outside={lat:cam.lat(lat===20?485+1e-6:-1e-6),lon:37}
    assert.deepEqual(flow.anchorMarker(cam,outside,point),{status:'outside'})
  }
  for(const lon of [30,62]){
    const cam=flow.viewport(g,263,559,1,34,lon),point={lat:34,lon}
    const marker=flow.anchorMarker(cam,{lat:30,lon},point)
    assert.equal(marker.status,'shown')
    assert.equal(marker.x,lon===30?0:263)
    const hidden={lat:30,lon:cam.lon(lon===30?-1e-6:263+1e-6)}
    assert.deepEqual(flow.anchorMarker(cam,hidden,point),{status:'outside'})
  }
})

test('R11 map label and city marker avoid the ruler, time badge, navigation and adjacent names without moving the city',()=>{
  const spot=(x,y,width,blocks)=>graphics.cityLabel(x,y,width,360,240,blocks)
  assert.equal(spot(80,100,18,[]).y,83)
  const clear=spot(80,100,18,[[10,68,92,91]])
  assert.equal(clear.y,117)
  assert.deepEqual(clear.box,[62,93,98,130])
  assert.equal(spot(80,100,18,[[10,68,92,91],[72,126,180,160]]),null)
  assert.equal(spot(122,133,21,[[70,131,140,158]]),null)
  assert.equal(spot(165,8,20,[]).y,25)
  assert.equal(spot(165,231,20,[]).y,214)
  assert.equal(spot(350,99,20,[]),null)
  assert.equal(spot(26,244,9,[]),null)
  assert.equal(spot(280,38,20,[[295,4,356,160]]),null)
})
test('R11 circular profile dots account for the actual width of a stretched SVG without changing the chart data',()=>{
  for(const width of [164,257,409.5,617,820]){
    const height=30
    const ratio=explorer.profileMarkerScale(width,height)
    near(width/360*ratio,height/32)
  }
  for(const width of [NaN,0,-1,Infinity])assert.equal(explorer.profileMarkerScale(width,30),1)
})
