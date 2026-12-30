import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as cycle from '../web/cycles.js'
import * as atlas from '../web/atlas.js'
import {mapFlags} from '../web/provenance.js'
const run=Date.UTC(2026,11,28,18)
const H=3600000,now=run+4*H
function grid(start,temperature,wind=[3,4]){
  const series=t=>Array.from({length:5},(_,i)=>new Float32Array(129*97).fill(t+(t===temperature?i:0)))
  return {nx:129,ny:97,west:30,east:62,north:44,south:20,profile:'R',upper:false,run:start,
    retrieved:start+3*H+5*60000,firstFetch:start+3*H,source:'NOAA · GFS 0.25°',
    times:[6,9,12,15,18].map(h=>start+h*H),fields:{c:series(temperature),u:series(wind[0]),v:series(wind[1])}}
}
const query=(older,newer,field='c',lat=33.263,lon=44.235,clock=now)=>
  cycle.regionalChanges(older,newer,field,lat,lon,clock)

test('R11 compares the same UTC valid time across 6 or 12 hour GFS run gaps, no temporal interpolation',()=>{
  const a=grid(run-6*H,12), b=grid(run,9)
  const result=query(a,b)
  assert.deepEqual(result.map(r=>[r.time,r.prior,r.latest,r.delta]),[
    [run+6*H,14,9,-5],[run+9*H,15,10,-5],[run+12*H,16,11,-5]])
  assert.ok(result.every(r=>r.spatial))
  assert.deepEqual(query(grid(run-12*H,2),b).map(r=>[r.time,r.prior,r.latest,r.delta]),[[run+6*H,6,9,3]])
  for(const h of [-6,0,3,9,18,24])assert.deepEqual(query(grid(run-h*H,2),b),[],String(h))
  assert.deepEqual(query(b,a),[])
  assert.deepEqual(query(null,b),[])
})
test('R11 previous window requires a verified regional identity, geometry, fields, lead times and receipt interval',()=>{
  const a=grid(run-6*H,12),b=grid(run,9)
  const errors=[{profile:'A'},{source:'NOAA · GFS 1°'},{upper:true},{west:30.01},{east:63},{ny:98},{nx:128},
    {north:43},{south:19},{firstFetch:a.run-1},{retrieved:a.firstFetch-1},{retrieved:now+1},
    {firstFetch:null},{run:a.run+1},{times:a.times.slice(1)},{times:a.times.map((t,i)=>i===3?t+1:t)},
    {fields:{c:a.fields.c}},{fields:{...a.fields,u:a.fields.u.slice(0,4)}},
    {fields:{...a.fields,c:Array(5).fill(new Float32Array(129*97-1))}},
    {fields:{...a.fields,v:Array(5).fill(new Float64Array(129*97))}}]
  for(const bad of errors)assert.deepEqual(query({...a,...bad},b),[],Object.keys(bad)[0])
  for(const bad of [{retrieved:b.run-1},{firstFetch:NaN},{profile:'W'},{source:'NOAA · GEFS-Chem 0.25°'},{times:b.times.toReversed()}])
    assert.deepEqual(query(a,{...b,...bad}),[])
  for(const field of ['total','rate','dew','u','direction','pressure','dust','__proto__',null,0])assert.deepEqual(query(a,b,field),[])
  for(const [lat,lon] of [[NaN,40],[20,null],[32,'41'],[null,0],[44.01,62],[20,62.1],[19.9,30]])assert.deepEqual(query(a,b,'c',lat,lon),[])
  assert.deepEqual(query(a,b,'c',32,40,NaN),[])
})
test('R11 bilinear components precede wind magnitude and an unsupported corner never becomes zero',()=>{
  const a=grid(run-6*H,12),b=grid(run,10)
  // NW cell centre. Four opposing vectors cancel exactly.
  for(const index of [0,1,129,130]){
    b.fields.u[0][index]=index%2?3:-3
    b.fields.v[0][index]=index%2?4:-4
  }
  let change=query(a,b,'wind',43.875,30.125)[0]
  assert.deepEqual([change.prior,change.latest,change.delta,change.spatial],[5,0,-5,true])
  b.fields.v[0][130]=NaN
  change=query(a,b,'wind',43.875,30.125)[0]
  assert.deepEqual([change.prior,change.latest,change.delta],[5,null,null])
  const corner=query(a,b,'wind',44,30)[0]
  assert.deepEqual([corner.prior,corner.latest,corner.delta,corner.spatial],[5,5,0,false])
  assert.equal(query(a,b,'c',20,62)[0].spatial,false)
  a.fields.c[2].fill(NaN)
  assert.equal(query(a,b,'c')[0].delta,null)
  assert.equal(query(a,b,'wind')[0].latest,5)
})
test('R11 change uses unrounded native values and °F differences have no 32 degree offset',()=>{
  const format=atlas.changeText
  assert.deepEqual(format('c',{prior:9,latest:4,delta:-5},true),['48.2','39.2','-9','°F'])
  assert.deepEqual(format('wind',{prior:0,latest:5,delta:5},false),['0','18','+18','km/h'])
  assert.deepEqual(format('wind',{prior:5,latest:0,delta:-5},true),['11.2','0','-11.2','mph'])
  assert.deepEqual(format('c',{prior:null,latest:0,delta:null},true),['—','32','—','°F'])
  assert.deepEqual(format('c',{prior:7,latest:7,delta:0},false),['7','7','0','°C'])
  assert.equal(format('c',{prior:1.049,latest:1.051,delta:.002},false)[2],'<0.01')
  assert.equal(format('c',{prior:1.051,latest:1.049,delta:-.002},false)[2],'>−0.01')
  assert.equal(format('c',{prior:1.04,latest:1.06,delta:.02},false)[2],'+0.02')
})
test('R11 archived forecast changes stay historical and older cycles remain stale across the boundary',()=>{
  const a=grid(run-6*H,12),b=grid(run,9)
  const t=run+6*H
  assert(!mapFlags(a.run,t,true,t-1).includes('Stale'))
  assert(mapFlags(a.run,t,true,t).includes('Stale'))
  assert(!mapFlags(b.run,t,true,t).includes('Historical'))
  assert(mapFlags(b.run,t,true,t+1).includes('Historical'))
  assert.equal(query(a,b,'c',33,40,t+1)[0].time,t)
})
test('R11 a thousand random probe sites use co-valid cells and linear deltas, including signed values',()=>{
  const a=grid(run-6*H,0),b=grid(run,0)
  for(const g of [a,b])for(const [i,values] of g.fields.c.entries())for(let j=0;j<values.length;j++)
    values[j]=(j%129)/8-Math.floor(j/129)/4+3*i+(g===b?2:0)
  let seed=320078
  const next=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
  for(let i=0;i<1000;i++){
    const lat=20+24*next(),lon=30+32*next()
    const result=query(a,b,'c',lat,lon)
    assert.equal(result.length,3)
    for(const [ix,item] of result.entries()){
      const base=0.5*(lon-30)+lat-44
      assert.ok(Math.abs(item.latest-(base+3*ix+2))<1e-8)
      assert.ok(Math.abs(item.prior-(base+3*ix+6))<1e-8)
      assert.ok(Math.abs(item.delta+4)<1e-8)
    }
  }
})

test('R11 an isolated history reader requests only the prior index and terminates on every completion',async()=>{
  for(const payload of [{missing:true},{failed:true},{grid:42},null,{grid:1,failed:true}]){
    const input=new AbortController(),sent=[]
    let killed=0
    const worker={postMessage:m=>sent.push(m),terminate:()=>killed++}
    const task=atlas.priorRun(run,input.signal,()=>worker)
    assert.deepEqual(sent,[{mode:'previous',profile:'R',readOnly:true,previous:run}])
    const handler=worker.onmessage
    handler({data:payload})
    handler({data:{grid:{}}})
    if(payload?.missing)assert.equal(await task,null)
    else if(payload?.grid===42)assert.equal(await task,42)
    else await assert.rejects(task)
    assert.equal(killed,1)
    assert.equal(worker.onmessage,null)
    input.abort()
    assert.equal(killed,1)
  }
  const input=new AbortController()
  let stopped=0
  const worker={postMessage(){},terminate(){stopped++}}
  const request=atlas.priorRun(run,input.signal,()=>worker)
  const late=worker.onmessage
  input.abort()
  late({data:{grid:{}}})
  await assert.rejects(request,/cancelled/)
  assert.equal(stopped,1)
  await assert.rejects(atlas.priorRun(run,input.signal,()=>assert.fail('aborted worker created')),/cancelled/)
  await assert.rejects(atlas.priorRun(run,new AbortController().signal,()=>{throw Error('factory')}),/unavailable/)
})
test('R11 historical comparison returns no grid on absent prior, cannot request or overwrite one',async t=>{
  const {previousRegional}=await import('../web/updates.js')
  const reads=[],traffic=[]
  const restore=(key,value)=>{
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key])
  }
  restore('fetch',(...args)=>{traffic.push(args);throw Error('unwanted fetch')})
  let result
  restore('indexedDB',{open(name,version){
    assert.equal(name,'weather-public-grids-v4')
    assert.equal(version,1)
    const r={result:{
      transaction(store,mode){
        assert.deepEqual([store,mode],['cache','readonly'])
        const tx={objectStore:s=>({get(key){
          assert.equal(s,'cache')
          reads.push(key)
          queueMicrotask(()=>tx.oncomplete())
          return {result}
        }})}
        return tx
      },close(){}
    }}
    queueMicrotask(()=>r.onsuccess())
    return r
  }})
  t.mock.method(Date,'now',()=>now)
  assert.equal(await previousRegional(run),null)
  result=[{profile:'R',run:run-6*H}]
  await assert.rejects(previousRegional(run),/Invalid GFS cycle/)
  for(const invalid of [run+6*H,run+1,NaN,null,'0'])await assert.rejects(previousRegional(invalid))
  assert.deepEqual(reads,['previous:R','previous:R'])
  assert.deepEqual(traffic,[])
})
function fakeView(){
  class Node {
    children=[]
    attrs={}
    dataset={}
    classList={toggle:(name,state)=>{this[name]=state}}
    append(x){this.children.push(x)}
    focus(){doc.activeElement=this}
    replaceChildren(...items){this.children=items}
    setAttribute(k,v){this.attrs[k]=String(v)}
    removeAttribute(k){delete this.attrs[k]}
    nodes(){return [this,...this.children.flatMap(x=>x.nodes())]}
  }
  const doc={createElement:tag=>Object.assign(new Node(),{tag})}
  const parent=doc.createElement('main')
  return {doc,parent,find:name=>parent.nodes().find(x=>x.className===name),all:name=>parent.nodes().filter(x=>x.className===name)}
}
test('R11 comparison is lazy, survives selection, responds to age and never renders an outdated job',async t=>{
  const {doc,parent,find,all}=fakeView()
  const before=Object.getOwnPropertyDescriptor(globalThis,'document')
  Object.defineProperty(globalThis,'document',{value:doc,configurable:true})
  t.after(()=>before?Object.defineProperty(globalThis,'document',before):delete globalThis.document)
  let at=now
  t.mock.method(Date,'now',()=>at)
  const jobs=[],picked=[]
  function load(stamp,signal){
    assert.equal(stamp,run)
    const job=Promise.withResolvers()
    jobs.push({...job,signal})
    return job.promise
  }
  const ui=atlas.compareRuns(parent,grid(run,9),{ar:false,imperial:false},(...item)=>picked.push(item),load)
  ui.observe(33.263,44.235,run+6*H,'c')
  const box=find('run-history')
  assert.equal(jobs.length,0)
  box.open=true
  const first=box.ontoggle()
  box.open=false
  await box.ontoggle()
  assert.equal(jobs[0].signal.aborted,true)
  box.open=true
  const second=box.ontoggle()
  jobs[1].resolve(grid(run-6*H,12))
  await second
  jobs[0].resolve(grid(run-6*H,24))
  await first
  assert.equal(all('run-choose').length,3)
  assert.equal(find('run-choose').attrs['aria-current'],'time')
  assert.deepEqual(all('run-delta').map(v=>v.textContent),['-5','-5','-5'])
  assert.deepEqual(all('run-latest').map(v=>v.textContent),['9','10','11'])
  assert(find('run-delta').attrs['data-quality'].includes('Derived'))
  assert(find('run-delta').attrs['data-quality'].includes('Interpolated'))
  assert(!find('run-delta').attrs['data-quality'].includes('Observed'))
  all('run-choose')[1].onclick()
  assert.deepEqual(picked,[['c',run+9*H]])
  const retained=all('run-choose')[1]
  ui.observe(33.263,44.235,run+9*H,'c')
  assert.equal(all('run-choose')[1],retained)
  assert.equal(retained.attrs['aria-current'],'time')
  assert.equal(find('run-choose').attrs['aria-current'],undefined)
  find('run-field').value='wind'
  find('run-field').onchange()
  assert.equal(find('run-delta').textContent,'0')
  ui.observe(44,30,run+9*H,'wind')
  assert(!find('run-prior').attrs['data-quality'].includes('Interpolated'))
  all('run-choose')[1].focus()
  at=run+6*H+1
  ui.update()
  assert.equal(doc.activeElement,all('run-choose')[1])
  assert.equal(all('run-choose')[1].title,new Date(run+9*H).toISOString().slice(0,16).replace('T',' ')+' UTC')
  find('run-field').focus()
  at=run+6*H+2
  ui.observe(40,34,run+9*H,'wind')
  assert.equal(doc.activeElement,find('run-field'))
  assert(find('run-prior').attrs['data-quality'].includes('Historical'))
  assert(find('run-prior').attrs['data-quality'].includes('Stale'))
  assert(!find('run-latest').attrs['data-quality'].includes('Stale'))
  for(const outcome of [null,grid(run,9),new Error('invalid')]){
    box.open=false;await box.ontoggle()
    box.open=true;const waiting=box.ontoggle()
    const job=jobs.at(-1)
    if(outcome instanceof Error)job.reject(outcome);else job.resolve(outcome)
    await waiting
    assert.equal(all('run-choose').length,0)
    assert.ok(find('run-result').textContent.length>5)
    const marker=find('run-result')
    assert.equal(marker.attrs['data-quality'],'Unavailable')
    assert.equal(marker.attrs['aria-description'],'Unavailable')
    assert.equal(marker.title,'Unavailable')
  }
  const last=box.ontoggle()
  ui.stop()
  assert.equal(jobs.at(-1).signal.aborted,true)
  jobs.at(-1).resolve(grid(run-6*H,10))
  await last
  assert.equal(all('run-choose').length,0)
  assert.equal(box.ontoggle,null)
})

test('Changing language or units reuses the pending grid worker for every supported level and restores its actual selector',t=>{
  const started=[],ended=new Set(),requests=[]
  class LocalWorker{
    constructor(){started.push(this)}
    postMessage(m){requests.push(m)}
    terminate(){assert(!ended.has(this));ended.add(this)}
  }
  const global=(key,value)=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  const view=fakeView()
  global('document',Object.assign(new EventTarget(),view.doc,{hidden:false}))
  global('window',new EventTarget())
  global('Worker',LocalWorker)
  const intervals=new Set()
  global('setInterval',fn=>{intervals.add(fn);return fn})
  global('clearInterval',fn=>intervals.delete(fn))
  let close,cleared=0
  t.after(()=>{if(close&&!cleared)close()})
  for(const desired of ['R','W','A',...cycle.levels]){
    for(const readOnly of [false,true]){
      const {parent,find}=fakeView()
      const options={ar:true,imperial:false,initialProfile:'W',readOnly}
      close=atlas.atlas(parent,options)
      const level=cycle.levels.includes(desired)
      if(desired!=='W'){
        const box=find(level?'atlas-level':'atlas-region')
        box.value=desired
        box.onchange()
      }
      const active=started.at(-1),old=active.onmessage
      const count=requests.length
      assert.deepEqual(requests.at(-1),{profile:desired,mode:'open',readOnly,previous:0})
      assert.equal(intervals.size,1)
      const hold=close.take()
      close()
      assert(!ended.has(active))
      assert.equal(intervals.size,0)
      const next=fakeView()
      close=atlas.atlas(next.parent,{...options,ar:false,imperial:true},hold)
      assert.equal(hold.worker,null)
      assert.equal(next.find('atlas-region').value,level?'W':desired)
      assert.equal(next.find('atlas-level').value,level?desired:'surface')
      assert.equal(next.find('atlas-level').disabled,!level&&desired!=='W')
      assert.equal(next.find('atlas-check').disabled,true)
      assert.equal(requests.length,count)
      old({data:{done:true}})
      assert(!ended.has(active))
      active.onmessage({data:{done:true}})
      assert(ended.has(active))
      assert.equal(next.find('atlas-check').disabled,readOnly)
      const noGrid=close.take()
      close()
      const last=fakeView()
      close=atlas.atlas(last.parent,options,noGrid)
      assert.equal(last.find('atlas-region').value,level?'W':desired)
      assert.equal(last.find('atlas-level').value,level?desired:'surface')
      assert.equal(requests.length,count)
      close()
      assert.equal(intervals.size,0)
      assert.equal(started.length,ended.size)
    }
  }
  cleared++
})
test('An open run comparison carries the verified grid once and drops it on explicit dismissal',async t=>{
  const first=fakeView(),second=fakeView()
  const old=Object.getOwnPropertyDescriptor(globalThis,'document')
  Object.defineProperty(globalThis,'document',{value:first.doc,configurable:true})
  t.after(()=>old?Object.defineProperty(globalThis,'document',old):delete globalThis.document)
  const latest=grid(run,9),prior=grid(run-6*H,13)
  let calls=0
  const load=async()=>{calls++;return prior}
  const a=atlas.compareRuns(first.parent,latest,{ar:true,imperial:false},()=>{},load)
  a.observe(33.263,44.235,run+6*H,'c')
  first.find('run-history').open=true
  await first.find('run-history').ontoggle()
  first.find('run-field').value='wind';first.find('run-field').onchange()
  const state=a.selection()
  assert.equal(state.field,'wind')
  assert.equal(state.prior,prior)
  a.stop()
  assert.equal(a.selection(),null)
  const b=atlas.compareRuns(second.parent,latest,{ar:false,imperial:true},()=>{},load,state)
  b.observe(33.263,44.235,run+6*H,'c')
  const details=second.find('run-history')
  assert.equal(details.open,true)
  await details.ontoggle()
  assert.equal(calls,1)
  assert.equal(second.find('run-field').value,'wind')
  assert.equal(second.all('run-choose').length,3)
  details.open=false;await details.ontoggle()
  assert.equal(b.selection(),null)
  assert.equal(second.all('run-choose').length,0)
  details.open=true;await details.ontoggle()
  assert.equal(calls,2)
  assert.equal(second.find('run-field').value,'c')
  b.stop()
})
