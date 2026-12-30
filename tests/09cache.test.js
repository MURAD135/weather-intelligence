import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {getEventListeners} from 'node:events'
import {loadGrid,loadBundledGrid,clearBundledGrid} from '../web/grid-data.js'
import {snapshot} from '../web/snapshot.js'
import {hydro} from '../web/hydro-meta.js'

const signal=()=>new AbortController().signal
const fresh=()=>loadBundledGrid(signal())
function offline(t){
  let calls=0
  clearBundledGrid()
  t.after(clearBundledGrid)
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.equal(options.mode,'same-origin')
    assert.match(url.pathname,/\/(hydro|f\d{3})\.bin$/)
    calls++
    return new Response(readFileSync(url))
  })
  return ()=>calls
}
function worker(t){
  const old=Object.getOwnPropertyDescriptor(globalThis,'Worker')
  const jobs=[]
  class Probe{
    constructor(){jobs.push(this)}
    terminate(){this.done=true}
    send(data){this.onmessage({data})}
  }
  Object.defineProperty(globalThis,'Worker',{value:Probe,configurable:true})
  t.after(()=>{if(old)Object.defineProperty(globalThis,'Worker',old);else delete globalThis.Worker})
  return jobs
}

test('R7 real static grid: uncached default, independent readers, original arrays and expiry untouched',async t=>{
  const calls=offline(t)
  const ref=await loadGrid(signal())
  assert.equal(calls(),14)
  const c=new AbortController()
  const [a,b]=await Promise.all([loadBundledGrid(c.signal),fresh()])
  assert.equal(calls(),28)
  assert.deepEqual(a,ref)
  assert.deepEqual(b,ref)
  assert.equal(getEventListeners(c.signal,'abort').length,0)
  assert.equal(Object.values(a.fields).flat().reduce((n,v)=>n+v.byteLength,0),18*13*129*97*4)
  a.fields.u[0][10]=NaN
  a.times[0]=0
  a.run=1
  structuredClone(b.fields.c[1],{transfer:[b.fields.c[1].buffer]})
  c.abort()
  assert.deepEqual(await fresh(),ref)
  assert.equal(calls(),28)
  assert.deepEqual(await loadGrid(signal()),ref)
  assert.equal(calls(),42)
  clearBundledGrid()
  assert.deepEqual(await fresh(),ref)
  assert.equal(calls(),56)
})

test('R7 cache identity mismatch, expiry at 90 s even with a delayed timer, renewal, eviction',async t=>{
  const calls=offline(t)
  let now=0
  t.mock.method(performance,'now',()=>now)
  t.mock.timers.enable({apis:['setTimeout']})
  await fresh()
  now=89999
  t.mock.timers.tick(89999)
  await fresh()
  t.mock.timers.tick(1)
  assert.equal(calls(),14)
  now=179999
  await fresh()
  assert.equal(calls(),28)
  t.mock.timers.tick(90000)
  await fresh()
  assert.equal(calls(),42)
  for(const [obj,k] of [[snapshot,'run'],[snapshot.frames[0],'sha'],[hydro,'sha']]){
    const orig=obj[k]
    try{
      obj[k]=null
      await assert.rejects(fresh(),/Invalid regional forecast/)
    }finally{obj[k]=orig}
    const before=calls()
    await fresh()
    assert.equal(calls(),before+14)
  }
})

test('R7 cache subscriber abort, all aborted, clear, stale completion and bad metadata',async t=>{
  const calls=offline(t)
  const grid=await loadGrid(signal())
  const jobs=worker(t)
  await assert.rejects(loadBundledGrid(AbortSignal.abort()),{name:'AbortError'})
  const x=new AbortController(),y=new AbortController()
  const a=loadBundledGrid(x.signal),b=loadBundledGrid(y.signal)
  x.abort()
  await assert.rejects(a,{name:'AbortError'})
  assert.equal(jobs.length,1)
  assert(!jobs[0].done)
  y.abort()
  await assert.rejects(b,{name:'AbortError'})
  assert(jobs[0].done)
  const pending=fresh()
  clearBundledGrid()
  const user=new AbortController()
  const cancelled=loadBundledGrid(user.signal),win=fresh()
  user.abort()
  await assert.rejects(cancelled,{name:'AbortError'})
  jobs[1].send(grid)
  await assert.rejects(pending,{name:'AbortError'})
  jobs[2].send(grid)
  assert.deepEqual(await win,grid)
  assert(jobs[2].done)
  const hit=fresh()
  clearBundledGrid()
  await assert.rejects(hit,{name:'AbortError'})
  for(const bad of [null,{...grid,run:0},{...grid,nx:1},{...grid,fields:{}},{...grid,times:[]},
    {...grid,fields:{...grid.fields,c:Array(13).fill(new Float32Array(1))}}]){
    const p=fresh()
    jobs.at(-1).send(bad)
    await assert.rejects(p,/regional/)
    assert(jobs.at(-1).done)
  }
  assert.equal(calls(),14)
})

test('R7 corrupt bytes fail before retention and a clean retry can recover',async t=>{
  const calls=offline(t)
  const normal=globalThis.fetch
  globalThis.fetch=async (url,opts)=>url.pathname.endsWith('/hydro.bin')?new Response(new Uint8Array([1])):normal(url,opts)
  try{await assert.rejects(fresh(),/Invalid regional forecast/)}finally{globalThis.fetch=normal}
  assert.equal((await fresh()).run,snapshot.run)
  assert.equal(calls(),14)
})
