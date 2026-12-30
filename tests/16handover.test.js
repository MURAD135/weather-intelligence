import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {weather,latest,baghdad} from '../web/application.js'
import {installSearchEscape} from '../web/view.js'
import {workspace,preferences} from '../web/workspace.js'

const source=readFileSync(new URL('../web/ui.js',import.meta.url),'utf8')
const piece=(a,b)=>{
  const i=source.indexOf(a),j=b===undefined?source.length:source.indexOf(b,i+1)
  assert(i>0&&i<j)
  return source.slice(i,j)
}
const code=[piece('const get=','const forecast=openMeteo'),'globalThis.callGet=get',piece('function resetComparison()','function comparisons()'),
  piece('function dismiss()','function suggestions()'),
  piece('function update(force','function choose(loc)'),piece('function boot(writable,coordinated=true)')].join('\n')
const flush=()=>new Promise(resolve=>setImmediate(resolve))
const noop=()=>{}
const key='wi:2:settings'
// Use exactly the shipping dispatcher, boot, subscribers and storage. Simulate
// fetches which deliberately ignore abort, plus the queued native lock callback.
function session({pending=false,fail=false,competing=false}={}){
  const callbacks={},windows={},nodes={},calls=[],events=[],network=[],objects=new Map()
  // Exercise real outstanding work after an explicit saved online choice.
  if(!pending&&!competing&&!fail){
    objects.set(key,JSON.stringify({networkPaused:false,connectionChosen:true}))
    objects.set('wi:2:online','1')
  }
  const addEventListener=(k,handle)=>{(callbacks[k]??=[]).push(handle)}
  const store={getItem:k=>objects.get(k)??null,setItem:(k,v)=>{objects.set(k,v);events.push('write')},
    removeItem:k=>{objects.delete(k);events.push('remove')},key:i=>[...objects.keys()][i],get length(){return objects.size}}
  const grant=Promise.withResolvers()
  const locks={request:async (name,options,handler)=>{
    if(pending)await grant.promise
    if(fail)throw Error('no coordination')
    await handler(competing?null:{name})
    events.push('handover')
  }}
  function channel(id){
    return {id,forecast:async (place,signal)=>{
      const result=Promise.withResolvers()
      signal.addEventListener('abort',()=>events.push('abort-'+id),{once:true})
      calls.push({id,signal,result})
      return result.promise
    },decode:(raw,location,retrieved)=>({raw,location,retrieved,current:{time:retrieved}})}
  }
  const context={forecast:channel('temperature'),atmosphere:channel('air'),weather,latest,workspace,preferences,
    localStorage:store,addEventListener,window:{addEventListener:(k,cb)=>windows[k]=cb,navigator:{onLine:true}},
    navigator:{locks},location:{reload:()=>events.push('reload')},matchMedia:()=>({addEventListener:noop}),system:{},
    locked:false,clearing:false,geocode:1,current:{},pollution:{},page:'home',serial:0,comparing:false,comparison:[],
    comparisonAbort:new AbortController(),search:latest(),stopPage:()=>events.push('dispose'),
    document:{hidden:false,addEventListener:noop,querySelector:()=>({addEventListener:noop}),querySelectorAll:()=>[]},
    $:id=>nodes[id]??={setAttribute:noop},installWeatherTicks:noop,installSearchEscape,tick:noop,controls:noop,colors:noop,saveHere:noop,suggestions:noop,navigate:noop,
    setInterval:()=>11,clearInterval:t=>{assert.equal(t,11);events.push('timer')},
    valid:()=>null,render:()=>events.push('publish'),send:url=>network.push(url),queueMicrotask}
  const promise=runInNewContext(code,context,{timeout:750})
  return {context,grant,objects,events,calls,promise,windows,network,
    fire:(event,data)=>{for(const cb of callbacks[event]??[])cb(data)}}
}
for(const persisted of [false,true])test('R11 writer aborts before handover, ignores late weather and air, persisted '+persisted,async()=>{
  const h=session(),{context:c,calls,objects,events}=h
  assert.equal(calls.length,2)
  assert.equal(c.cache.write('settings',{networkPaused:false}),true)
  const comparison=c.comparisonAbort.signal,search=Promise.withResolvers()
  let query
  const searching=c.search(signal=>{query=signal;return search.promise},()=>events.push('found'),()=>events.push('error'))
  assert(!query.aborted)
  events.length=0
  h.fire('pagehide',{persisted})
  await h.promise
  assert.deepEqual(calls.map(x=>x.signal.aborted),[true,true])
  assert(query.aborted&&comparison.aborted)
  assert.equal(events.at(-1),'handover')
  assert.deepEqual(events.slice(0,-1).sort(),['abort-air','abort-temperature','dispose','timer'])
  objects.delete('wi:2:online')
  objects.set(key,JSON.stringify({networkPaused:true}))
  // A late direct write, clear, reconnect, or even a successful old response cannot
  // overwrite a new writer's choice. This includes a receiver ignoring AbortSignal.
  assert.equal(c.cache.write('settings',{networkPaused:false}),false)
  assert.equal(c.cache.clear(true),false)
  const expected=[...events],old=[c.current,c.pollution]
  for(const {result} of calls)result.resolve({valid:true})
  h.windows.online()
  c.update(true)
  search.resolve(['late'])
  await searching
  await flush()
  assert.deepEqual([...objects],[[key,'{"networkPaused":true}']])
  assert.deepEqual([c.current,c.pollution],old)
  assert.deepEqual(events,expected)
  assert.equal(calls.length,2)
  c.s.networkPaused=false
  await assert.rejects(c.callGet('https://offline.invalid/'),/paused/)
  assert.equal(h.network.length,0)
  h.fire('pageshow',{persisted})
  assert.equal(events.includes('reload'),persisted)
})
for(const fail of [false,true])test('R11 departure before lock result never boots the discarded page '+fail,async()=>{
  const h=session({pending:true,fail})
  assert.equal(h.calls.length,0)
  h.fire('pagehide',{persisted:true})
  h.grant.resolve()
  await flush()
  assert.equal(h.calls.length,0)
  assert.equal(h.context.cache,undefined)
  assert(!h.events.includes('publish'))
  h.fire('pageshow',{persisted:true})
  assert.deepEqual(h.events.filter(x=>x==='reload'),['reload'])
})
test('R11 cancellation revokes only its subscriber, including same-turn resolutions',async()=>{
  const run=latest(),values=[],signals=[]
  const load=()=>run(async signal=>{signals.push(signal);return 5},x=>values.push(x),()=>values.push('error'))
  const prior=load()
  run.cancel()
  run.cancel()
  await prior
  assert.deepEqual(values,[])
  assert(signals[0].aborted)
  await load()
  assert.deepEqual(values,[5])
  const channel=weather({id:'x',forecast:async()=>{throw Error('late')}},{read:()=>null},v=>values.push(v.error||v.busy))
  const doomed=channel(baghdad)
  channel.cancel()
  await doomed
  assert.deepEqual(values,[5,true])
})
test('R11 secondary and uncoordinated sessions retire without touching the current writer',async()=>{
  for(const mode of [{fail:true},{competing:true}]){
    const h=session(mode)
    await h.promise
    assert(h.context.cache.reader)
    h.events.length=0
    h.fire('pagehide',{persisted:false})
    await flush()
    assert.equal(h.context.cache.retired,true)
    assert.deepEqual(h.events.sort(),['dispose','timer'])
    assert.equal(h.objects.size,0)
    assert.equal(h.calls.length,0)
  }
})

test('R11 an erase waiting for a database handle cannot start after the writer has left',async t=>{
  const {clearCycles}=await import('../web/updates.js')
  const saved=Object.getOwnPropertyDescriptor(globalThis,'indexedDB')
  t.after(()=>{if(saved)Object.defineProperty(globalThis,'indexedDB',saved);else delete globalThis.indexedDB})
  let active=true,opens=0,closes=0,transactions=0
  const request={result:{close:()=>closes++,transaction(){transactions++;throw Error('unexpected')}}}
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){opens++;return request}}})
  const clear=clearCycles(()=>active)
  active=false
  request.onsuccess()
  await assert.rejects(clear,/retired/)
  await assert.rejects(clearCycles(()=>active),/retired/)
  assert.deepEqual({opens,closes,transactions},{opens:1,closes:1,transactions:0})
})

test('R11 active writer retires on settings loss and cannot refresh or rewrite from the old view',async()=>{
  for(const changed of [key,'wi:2:online',null]){
    const h=session()
    const {context:c,objects,calls,events}=h
    assert.equal(calls.length,2)
    if(changed===null)objects.clear()
    else objects.delete(changed)
    assert(!c.cache.permitsRequests())
    assert(!c.cache.write('settings',c.s))
    h.fire('storage',{key:changed,newValue:null})
    assert(c.cache.retired)
    assert(calls.every(x=>x.signal.aborted))
    assert(events.includes('reload'))
    h.windows.online()
    c.update(true)
    assert.equal(calls.length,2)
    assert(!c.cache.write('settings',c.s))
    h.fire('pagehide',{persisted:false})
    await h.promise
    assert.equal(events.filter(x=>x==='dispose').length,1)
  }
})
