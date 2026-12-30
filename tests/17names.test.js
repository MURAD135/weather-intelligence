import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {latest,baghdad} from '../web/application.js'
import {openMeteo} from '../web/open-meteo.js'
import {airProvider} from '../web/air.js'
import {transport} from '../web/network.js'
import * as api from '../web/workspace.js'

const source=readFileSync(new URL('../web/ui.js',import.meta.url),'utf8').replaceAll('\r','')
const key='wi:2:settings',flag='wi:2:online'
const flush=()=>new Promise(r=>setImmediate(r))
const noop=()=>{}
function slice(a,b){
  const at=source.indexOf(a),end=source.indexOf(b,at+1)
  assert.ok(at>0&&end>at,a)
  return source.slice(at,end)
}
function profile(extra={}){
  const initial={connectionChosen:true,networkPaused:false,city:baghdad,favorites:[baghdad],recent:[],...extra}
  const data=new Map([[flag,'1'],[key,JSON.stringify(initial)]])
  return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),
    key:i=>Array.from(data.keys())[i],get length(){return data.size}}
}
function run(store,options={}){
  const {reader=false,fetcher}=options
  const cache=api.workspace(store,!reader,reader),s=cache.loadSettings()
  const hits=[],matches=[],query={value:''}
  const results={hidden:true,replaceChildren(){matches.length=0}}
  const control={isConnected:true,disabled:false,checked:s.localNamesOnly,focus:noop}
  const ctx={...api,s,cache,reader,latest,openMeteo,airProvider,transport,URL,failed:false,popup:'',
    page:'settings',clearing:false,locked:reader,requests:0,geocode:0,search:latest(),city:p=>p.name,
    status:noop,controls:noop,render:noop,word:k=>k,t:(a,b)=>b,
    $:id=>id==='query'?query:results,
    button:(_,text)=>{matches.push(text);return {}},el:()=>({}),choose:noop,
    document:{querySelector:selector=>selector==='.local-names-setting input'?control:null},
    window:{scrollTo:noop},
    fetch:async(url,init)=>{
      hits.push({url,init})
      return fetcher?fetcher(url,init):Response.json({generationtime_ms:1})
    }}
  runInNewContext([
    slice('const send=transport','const system=matchMedia'),
    slice('function changeLocalNamesOnly(','function decideConnection('),
    slice('function dismiss()','function ageKey(')
  ].join('\n'),ctx)
  return {ctx,s,cache,hits,control,matches,query,results,
    async submit(name){query.value=name;ctx.submit();await flush()},
    toggle(enabled){control.checked=enabled;return ctx.changeLocalNamesOnly(enabled,control)}}
}
test('A separate name switch keeps the weather grant without sending drafts or future name queries',async()=>{
  const store=profile(),a=run(store)
  assert.equal(a.s.localNamesOnly,false)
  assert.equal(a.cache.permitsNameSearch(),true)
  a.query.value='Paris'
  assert.ok(a.toggle(true))
  assert.equal(a.query.value,'')
  assert.equal(a.cache.permitsRequests(),true)
  assert.equal(a.cache.permitsNameSearch(),false)
  assert.equal(JSON.parse(store.getItem(key)).localNamesOnly,true)
  assert.equal(store.getItem(flag),'1')
  for(const name of ['Tokyo','البصرة','München','75001','بغداد'])await a.submit(name)
  assert.equal(a.hits.length,0)
  assert.ok(a.matches.some(name=>name.includes('بغداد')))
  const again=run(store)
  assert.ok(again.s.localNamesOnly)
  await again.submit('Tokyo')
  assert.equal(again.hits.length,0)
  assert.ok(again.toggle(false))
  assert.equal(again.hits.length,0)
  assert.equal(again.query.value,'')
  await again.submit('Tokyo')
  assert.equal(again.hits.length,1)
  assert.equal(new URL(again.hits[0].url).searchParams.get('name'),'Tokyo')
})
test('Coordinate input remains an explicit weather request and never becomes a name search',async()=>{
  const a=run(profile({localNamesOnly:true}))
  await a.submit('33.32, 44.37')
  assert.equal(a.hits.length,1)
  const u=new URL(a.hits[0].url)
  assert.equal(u.host,'api.open-meteo.com')
  assert.equal(u.searchParams.get('latitude'),'33.32')
  assert.equal(u.searchParams.get('longitude'),'44.37')
  assert.equal(u.searchParams.has('name'),false)
  a.s.networkPaused=true
  await a.submit('34, 44')
  assert.equal(a.hits.length,1)
})
test('Restricting during lookup cancels an alternate spelling and rejects delayed suggestions',async()=>{
  let resolve
  const a=run(profile(),{fetcher:()=>new Promise(r=>{resolve=r})})
  await a.submit('البصرة')
  assert.equal(a.hits.length,1)
  assert.ok(a.toggle(true))
  assert.ok(a.hits[0].init.signal.aborted)
  resolve(Response.json({results:[{name:'Basra',latitude:30.51,longitude:47.81,timezone:'Asia/Baghdad'}]}))
  await flush();await flush()
  assert.equal(a.hits.length,1)
  assert.equal(a.matches.length,0)
  assert.ok(a.results.hidden)
})
test('A restrictive preference takes effect in memory on quota failure and cannot be relaxed by another write',async()=>{
  for(const start of [false,true]){
    const store=profile({localNamesOnly:start})
    const a=run(store)
    const saved=store.setItem
    store.setItem=()=>{throw Error('quota')}
    assert.equal(a.toggle(!start),false)
    assert(a.ctx.failed)
    assert.equal(a.cache.nameSaveError,start?'protected':'session')
    assert(a.s.localNamesOnly)
    assert.equal(JSON.parse(store.getItem(key)).localNamesOnly,start)
    assert.equal(a.cache.permitsNameSearch(),false)
    assert.equal(a.cache.permitsRequests(),true)
    await a.submit('Paris')
    assert.equal(a.hits.length,0)
    store.setItem=saved
    assert.equal(a.cache.write('settings',{...a.s,localNamesOnly:false}),false)
    assert.equal(a.cache.write('settings',a.s),true)
    assert.equal(a.cache.nameSaveError,'')
    assert(run(store).s.localNamesOnly)
    assert(a.toggle(false))
    assert.equal(a.cache.permitsNameSearch(),true)
  }
})
test('A delayed storage event cannot let an old writer send or overwrite a newer name block',async()=>{
  const store=profile(),a=run(store)
  const changed=JSON.parse(store.getItem(key))
  changed.localNamesOnly=true
  store.setItem(key,JSON.stringify(changed))
  await a.submit('Tokyo')
  assert.equal(a.hits.length,0)
  assert.equal(a.cache.permitsNameSearch(),false)
  assert.equal(a.cache.write('settings',a.s),false)
  assert.equal(JSON.parse(store.getItem(key)).localNamesOnly,true)
})
test('A settings change while paused cannot create a connection or unhide saved places',async()=>{
  const store=profile({networkPaused:true,privacySearch:true}),a=run(store)
  assert.ok(a.toggle(true))
  assert.equal(a.cache.permitsRequests(),false)
  assert.equal(a.s.privacySearch,true)
  await a.submit('بغداد')
  assert.equal(a.results.hidden,true)
  assert.ok(a.toggle(false))
  assert.equal(a.hits.length,0)
  assert.equal(a.cache.permitsNameSearch(),false)
  assert(run(store).s.networkPaused)
})
test('Malformed and competing profiles fail closed for both name dispatch and control changes',async()=>{
  for(const bad of [null,'false',1,{},[]]){
    const store=profile({localNamesOnly:bad}),cache=api.workspace(store)
    assert.ok(cache.loadSettings().networkPaused)
    assert.equal(cache.settingsBlocked,true)
    assert.equal(cache.permitsNameSearch(),false)
    assert.equal(cache.setLocalNamesOnly({localNamesOnly:false}),false)
  }
  const a=run(profile({localNamesOnly:true}),{reader:true})
  assert.equal(a.toggle(false),false)
  await a.submit('Tokyo')
  assert.equal(a.hits.length,0)
  assert(a.s.localNamesOnly)
})
test('Stale switches, invalid arguments and write retirement cannot restore external lookup',async()=>{
  for(const mutate of [
    a=>a.control.isConnected=false,a=>a.control.disabled=true,a=>a.ctx.page='cities',
    a=>a.ctx.clearing=true,a=>a.ctx.locked=true,a=>a.cache.retire(),a=>a.cache.holdAfterReset()
  ]){
    const store=profile({localNamesOnly:true}),a=run(store)
    mutate(a)
    assert.equal(a.toggle(false),false)
    assert.equal(a.cache.permitsNameSearch(),false)
    assert.equal(JSON.parse(store.getItem(key)).localNamesOnly,true)
  }
  const a=run(profile({localNamesOnly:true}))
  assert.equal(a.ctx.changeLocalNamesOnly(false,{...a.control,checked:false}),false)
  assert.equal(a.ctx.changeLocalNamesOnly('false',a.control),false)
  assert.equal(a.ctx.changeLocalNamesOnly(false,a.control),false)
  assert.equal(a.hits.length,0)
})

function intermittent(extra,failures){
  const store=profile(extra)
  const get=store.getItem,set=store.setItem
  let pending=0
  store.setItem=(k,v)=>{
    set(k,v)
    if(k===key)pending=failures
  }
  store.getItem=k=>{
    if(k===key&&pending>0){pending--;throw Error('readback')}
    return get(k)
  }
  return {store,recover(){store.getItem=get;store.setItem=set}}
}
test('A single failed read after saving cannot strand the preference or misreport a confirmed choice',async()=>{
  for(const initial of [true,false]){
    const {store,recover}=intermittent({localNamesOnly:initial},1)
    const a=run(store)
    assert.ok(a.toggle(!initial))
    assert.equal(a.cache.nameSaveError,'')
    assert.equal(a.s.localNamesOnly,!initial)
    recover()
    assert.equal(run(store).s.localNamesOnly,!initial)
    assert(a.cache.write('settings',{...a.s,hour12:true}))
    assert(a.toggle(initial))
    assert.equal(a.cache.permitsNameSearch(),!initial)
    assert.equal(run(store).s.localNamesOnly,initial)
    assert.equal(a.hits.length,0)
  }
})
test('Persistent readback errors keep a session block and recover only against a known record',async()=>{
  for(const initial of [true,false]){
    const {store,recover}=intermittent({localNamesOnly:initial},Infinity)
    const a=run(store)
    assert.equal(a.toggle(!initial),false)
    assert.equal(a.cache.nameSaveError,'unconfirmed')
    assert(a.s.localNamesOnly)
    assert.match(a.ctx.popup,/verify/)
    recover()
    await a.submit('Tokyo')
    assert.equal(a.hits.length,0)
    assert.equal(a.cache.permitsNameSearch(),false)
    assert.equal(a.cache.write('settings',{...a.s,localNamesOnly:false}),false)
    assert(a.cache.write('settings',{...a.s,theme:'dark'}))
    assert.equal(a.cache.nameSaveError,'')
    assert.equal(run(store).s.localNamesOnly,true)
    assert(a.toggle(false))
    assert(run(store).cache.permitsNameSearch())
    assert.equal(a.hits.length,0)
  }
  const {store,recover}=intermittent({localNamesOnly:true},Infinity)
  const a=run(store)
  assert.equal(a.toggle(false),false)
  recover()
  const foreign={...JSON.parse(store.getItem(key)),theme:'dark',recent:[baghdad]}
  store.setItem(key,JSON.stringify(foreign))
  assert.equal(a.cache.write('settings',a.s),false)
  assert.equal(a.cache.setLocalNamesOnly({...a.s,localNamesOnly:false}),false)
  assert.equal(store.getItem(key),JSON.stringify(foreign))
  assert.equal(a.cache.permitsNameSearch(),false)
})
