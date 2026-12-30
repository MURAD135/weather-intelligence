import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {geometry} from '../docs/grib.js'
import {viewport} from '../docs/flow.js'
import {places} from '../docs/places.js'
import {dataset} from '../docs/data/archive.js'
import {decodeAtlas,loadGrid,pointAt,format,scale,unit,degree,field,comparePoints,legend,age,search,validTime,validate,lookup} from '../docs/atlas.js'

const file=name=>readFileSync(new URL('../'+name,import.meta.url))
const bytes=file('docs/data/archive.bin')
const grid=await decodeAtlas(dataset,bytes)
const time=dataset.run
const H=3600000
test('Published reader and projection use the reviewed core, with the original archive blocks unchanged',()=>{
  const sum=x=>createHash('sha256').update(x).digest('hex')
  for(const f of ['flow.js','grib.js','Vazirmatn.ttf','Vazirmatn-OFL.txt','region.js'])
    assert.equal(sum(file('docs/'+f)),sum(file('web/'+f)),f)
  assert.equal(sum(bytes),'73f13099d666a64991cbe0a978a688ab903cc647a1cc4c723140975d7e5379e8')
  assert.equal(grid.times.length,13)
  assert.equal(grid.nx*grid.ny,12513)
  for(const [i,t] of grid.times.entries()){
    assert.equal(t,time+(9+3*i)*H)
    const f=dataset.frames[i],src=file('web/f'+String(f.lead).padStart(3,'0')+'.bin')
    assert.equal(sum(src.subarray(0,f.length)),f.sha256)
  }
})
test('Reject missing, wrong-cycle, altered, reordered or future records without a best-effort value',async()=>{
  for(const key of ['run','version','source','model','profile','sha256','length','publication','sourceKind','asset']){
    const spec=structuredClone(dataset)
    spec[key]=key==='length'?bytes.length-1:'invalid'
    await assert.rejects(decodeAtlas(spec,bytes))
  }
  for(const alter of [x=>x.frames.pop(),x=>x.frames.reverse(),x=>x.frames[2].lead+=3,
    x=>x.frames[2].length--,x=>x.frames[0].retrieved=time-1,x=>x.frames[0].sha256='1'.repeat(64),
    x=>x.frames[1].retrieved=time+4*H,x=>x.frames[0].other=true]){
    const s=structuredClone(dataset);alter(s)
    await assert.rejects(decodeAtlas(s,bytes))
  }
  const copy=Buffer.from(bytes)
  copy[5893]^=64
  await assert.rejects(decodeAtlas(dataset,copy))
  await assert.rejects(decodeAtlas(dataset,bytes.subarray(0,-1)))
  await assert.rejects(decodeAtlas(dataset,bytes,time-1))
  assert.equal(age(dataset,0,time-1),'invalid')
  assert.equal(age(dataset,0,time+9*H),'model')
  assert.equal(age(dataset,0,time+9*H+1),'historical')
  assert.equal(age(dataset,3,time+12*H),'stale')
  assert.equal(age(dataset,13,time+12*H),'invalid')
})
test('A same-origin size-limited read accepts the pinned binary without sending credentials',async()=>{
  let calls=0
  const data=await loadGrid(dataset,async(url,opts)=>{
    calls++
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.mode,'same-origin')
    assert(url.pathname.endsWith('/docs/data/archive.bin'))
    return new Response(bytes)
  })
  assert.equal(calls,1)
  assert.equal(data.times[4],grid.times[4])
  for(const r of [new Response('missing',{status:404}),new Response('wrong'),new Response(bytes,{headers:{'content-length':'8000000'}})]){
    await assert.rejects(loadGrid(dataset,async()=>r))
  }
  await assert.rejects(loadGrid({...dataset,asset:'https://example.org/'},()=>{calls++}))
  assert.equal(calls,1)
})
test('Baghdad reference cells are sampled from the same 2 m, 10 m and MSL GRIB fields',()=>{
  for(const [i,c,v,h,p,d] of [[0,15.9326569244,9.7369337752,58.794720471,1017.19227197,353.31168735],
    [5,11.3827293854,15.24657184,75.344159595,1019.4793362,297.02869661],[12,13.0761386627,5.988073,63.4384001953,1017.7344432,306.40753302]]){
    const obs=pointAt(grid,i,33.32,44.37)
    assert(obs.spatial)
    assert.equal(obs.time,grid.times[i])
    for(const [k,expected] of Object.entries({c,wind:v/3.6,humidity:h,msl:p,from:d}))
      assert(Math.abs(obs[k]-expected)<1e-6,k)
  }
  assert.equal(pointAt(grid,0,33.25,44.5).spatial,false)
  for(const args of [[13,33,44],[-1,33,44],[.1,33,44],[0,NaN,44],[0,33,29.999],[0,44.001,40]])assert.throws(()=>pointAt(grid,...args))
  for(const i of [-1,13,0.1,NaN])assert.throws(()=>validTime(dataset,i))
})
test('Every point uses a matched hour and co-located vectors in both units',()=>{
  for(const [y,x] of places){
    for(let t=0;t<13;t++){
      const a=pointAt(grid,t,y,x)
      assert.equal(a.time,grid.times[t])
      assert.equal(a.wind,Math.hypot(a.u,a.v))
      for(const k of ['c','wind','humidity','msl']){
        assert.equal(a[k],field(grid,t,k,y,x))
        assert(Number.isFinite(scale(k,a[k],true)))
        assert.notEqual(format(k,a[k],false),'—')
      }
    }
  }
  assert.equal(places.length,50)
  assert.equal(new Set(places.map(p=>p[3])).size,50)
  assert.equal(scale('c',0,true),32)
  assert.equal(scale('wind',1,false),3.6)
  assert(Math.abs(scale('wind',1,true)-2.236936292)<1e-8)
  assert.equal(unit('humidity',true),'%')
  assert.equal(unit('msl',false),'hPa')
  assert.equal(format('c',null,true),'—')
  assert.equal(format('wind',NaN,false),'—')
  assert.equal(degree(0,0),'—')
  assert.equal(degree(NaN,1),'—')
  assert.equal(degree(1,0),'270°')
  assert.equal(degree(0,-1),'0°')
})
test('Position differences use the unrounded input, reject mixed times, retain sub-decimal signs and omit missing support',()=>{
  const a=pointAt(grid,0,33.32,44.37),b=pointAt(grid,0,36.19,44.01)
  assert(Math.abs(comparePoints('c',b,a,true)-(b.c-a.c)*1.8)<1e-8)
  assert.throws(()=>comparePoints('c',pointAt(grid,1,36.19,44.01),a,false))
  assert.throws(()=>comparePoints('c',{...b,run:b.run+1},a,false))
  assert.equal(comparePoints('c',{...b,c:null},a,false),null)
  assert.equal(comparePoints('c',a,a,false),0)
  assert.equal(format('c',.00001,false,true),'0 < Δ < 0.1')
  assert.equal(format('wind',-.0001,true,true),'−0.1 < Δ < 0')
  assert.equal(format('c',0,true,true),'0')
})
test('Map inverse projection, native markers, endpoint colours and city search are data-dependent',()=>{
  for(const [w,h] of [[320,370],[880,500],[720,400]])for(const z of [1,2,4,8]){
    const cam=viewport(geometry,w,h,z,33.32,44.37)
    for(const [x,y] of [[0,0],[w,h],[w/2,h/2],[11,81]]){
      assert(Math.abs(cam.x(cam.lon(x))-x)<1e-8)
      assert(Math.abs(cam.y(cam.lat(y))-y)<1e-8)
      assert(cam.lat(y)>=20-1e-8&&cam.lat(y)<=44+1e-8&&cam.lon(x)>=30-1e-8&&cam.lon(x)<=62+1e-8)
    }
  }
  for(const [k,v] of Object.entries(legend)){
    assert.equal(v.stops.length,v.colors.length)
    assert.equal(lookup(k,null),null)
    for(const [i,n] of v.stops.entries())assert.deepEqual(lookup(k,n),v.colors[i])
    assert.deepEqual(lookup(k,-9999),v.colors[0])
    assert.deepEqual(lookup(k,19999),v.colors.at(-1))
  }
  assert.equal(search('بَغـداد')[0][3],'Baghdad')
  assert.equal(search('اربيل')[0][3],'Erbil')
  assert.equal(search('  MuSCat ')[0][2],'مسقط')
  assert.equal(search('unknown-x-000').length,0)
  assert.equal(search('"><script>').length,0)
  assert.throws(()=>validate({...dataset,frames:null}))
})
