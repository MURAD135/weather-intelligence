import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {preferences,workspace,identity} from '../web/workspace.js'
import {baghdad} from '../web/application.js'

const key='wi:2:settings'
const other={name:'Basra',lat:30.51,lon:47.81,zone:'Asia/Baghdad'}
const legacy={city:other,favorites:[other],recent:[baghdad],nicknames:{[identity(other)]:'Example'},interval:15,ar:false}
const src=readFileSync(new URL('../web/ui.js',import.meta.url),'utf8').replaceAll('\r','')
function readPart(a,b){
  const from=src.indexOf(a),until=src.indexOf(b,from+1)
  assert.ok(from>0&&until>from,a)
  return src.slice(from,until)
}
function open(raw,reader=false,marker){
  const files=new Map()
  if(marker!==undefined)files.set('wi:2:online',marker)
  if(raw!==undefined)files.set(key,JSON.stringify(raw))
  const store={getItem:k=>files.get(k)??null,setItem:(k,v)=>files.set(k,v),removeItem:k=>files.delete(k),
    get length(){return files.size},key:i=>[...files.keys()][i]}
  const cache=workspace(store,!reader,reader)
  return {store,files,cache,s:cache.loadSettings()}
}
const noop=()=>{}
function active(raw,readOnly=false){
  const state=open(raw,readOnly),calls=[],query={value:'a private draft'},source={isConnected:true,disabled:false}
  const ctx={...state,failed:false,clearing:false,locked:readOnly,popup:'',page:'home',
    resetComparison:noop,controls:noop,render:noop,dismiss:noop,status:noop,
    t:(_,b)=>b,$:id=>id==='query'?query:null,
    persist:()=>{ctx.failed=!state.cache.write('settings',ctx.s)},
    update:()=>{if(!ctx.s.networkPaused)calls.push(ctx.s.city);source.isConnected=false}}
  runInNewContext(readPart('function decideConnection(','function connectionPanel('),ctx)
  return {ctx,calls,source,query,choose:(online,el=source)=>ctx.decideConnection(online,el)}
}
test('First visit, inherited defaults and partial decisions never trigger an implicit opt-in',()=>{
  for(const raw of [undefined,{},legacy,{...legacy,networkPaused:false},{connectionChosen:true},
    {networkPaused:false,connectionChosen:false},{networkPaused:true,connectionChosen:false}]){
    const {s,cache}=open(raw)
    assert.equal(s.networkPaused,true)
    assert.equal(s.connectionChosen,false)
    assert.equal(cache.settingsBlocked,false)
    if(raw?.favorites){
      assert.equal(s.city.name,other.name)
      assert.equal(s.nicknames[identity(other)],'Example')
      assert.equal(s.recent.length,1)
    }
    // A theme or language write cannot be mistaken for a choice.
    s.ar=!s.ar;s.theme='dark'
    assert(cache.write('settings',s))
    const after=cache.loadSettings()
    assert.equal(after.networkPaused,true)
    assert.equal(after.connectionChosen,false)
  }
})
test('Only an explicit, coherent affirmative grants access and old pauses remain pauses',()=>{
  for(const networkPaused of [false,true,undefined,null,1,0,'true','false',[],{}]){
    for(const connectionChosen of [false,true,undefined,null,1,0,'true','false',[],{}]){
      for(const marker of ['1',undefined,'true','0','{"1":true}',' 1'])for(const reader of [true,false]){
        const {s,cache}=open({networkPaused,connectionChosen},reader,marker)
        assert.equal(!s.networkPaused,!reader&&networkPaused===false&&connectionChosen===true&&marker==='1')
        assert.equal(cache.permitsRequests(),!s.networkPaused)
        const bad=[networkPaused,connectionChosen].some(x=>x!==undefined&&typeof x!=='boolean')
        assert.equal(cache.settingsBlocked,bad)
      }
    }
  }
  const old=open({...legacy,networkPaused:true})
  assert.equal(old.s.connectionChosen,true)
  assert.equal(old.s.networkPaused,true)
  assert.equal(old.s.city.name,'Basra')
})
test('Both explicit decisions survive restart without recording a search or reusing old callbacks',()=>{
  for(const initial of [undefined,{...legacy,networkPaused:false}]){
    for(const online of [false,true]){
      const {ctx,calls,query,choose}=active(initial)
      const target=ctx.s.city.name
      assert.equal(choose(online),true)
      assert.equal(query.value,'')
      assert.equal(choose(!online),false)
      assert.equal(choose(online),false)
      const next=workspace(ctx.store).loadSettings()
      assert.equal(next.networkPaused,!online)
      assert.equal(next.connectionChosen,true)
      assert.equal(next.city.name,target)
      assert.equal(next.rememberRecent,false)
      assert.deepEqual(calls.map(t=>t.name),online?[target]:[])
      assert(!ctx.files.get(key).includes('private draft'))
    }
  }
})
test('A stale, denied or non-boolean action cannot initiate a request',()=>{
  for(const failure of ['clear','reader','retired','disabled','detached','bad','write','blocked']){
    const {ctx,calls,source,choose}=active(failure==='blocked'?{connectionChosen:2}:legacy,failure==='reader')
    const bytes=ctx.files.get(key)
    if(failure==='clear')ctx.clearing=true
    if(failure==='retired')ctx.cache.retire()
    if(failure==='disabled')source.disabled=true
    if(failure==='detached')source.isConnected=false
    if(failure==='write')ctx.store.setItem=()=>{throw Error('quota')}
    assert.equal(choose(failure==='bad'?'yes':true),false,failure)
    assert.equal(ctx.s.networkPaused,true)
    assert.deepEqual(calls,[])
    assert.equal(ctx.files.get(key),bytes)
    if(failure==='write'){
      assert.equal(ctx.s.connectionChosen,false)
      assert(ctx.failed)
    }
  }
})
test('Reset restores a paused first view. Remembering recent places is an independent decision',()=>{
  const {cache,s}=open({networkPaused:false,connectionChosen:true,rememberRecent:true},false,'1')
  assert.equal(s.networkPaused,false)
  assert.equal(s.rememberRecent,true)
  assert(cache.clear(false))
  assert.equal(cache.loadSettings().networkPaused,false)
  assert(cache.clear(true))
  const clean=cache.loadSettings()
  assert.equal(clean.networkPaused,true)
  assert.equal(clean.connectionChosen,false)
  assert.equal(clean.rememberRecent,false)
  assert.equal(clean.city.name,baghdad.name)
  assert.equal(preferences({connectionChosen:true}).connectionChosen,false)
})

test('Restart requires both decision and removable marker, including lost writes and cache eviction',()=>{
  const {ctx,calls,choose}=active()
  assert(choose(true))
  assert.equal(ctx.files.get('wi:2:online'),'1')
  assert(ctx.cache.permitsRequests())
  for(let i=0;i<7;i++){
    assert(ctx.cache.write('test'+i,{retrieved:i,text:'x'.repeat(120000)}))
    assert(ctx.cache.permitsRequests())
  }
  assert(ctx.cache.clear(false))
  assert.equal(ctx.files.get('wi:2:online'),'1')
  assert(ctx.cache.permitsRequests())
  ctx.files.delete('wi:2:online')
  assert.equal(ctx.cache.permitsRequests(),false)
  assert.equal(ctx.cache.write('settings',ctx.s),false)
  const after=workspace(ctx.store).loadSettings()
  assert.equal(after.networkPaused,true)
  assert.equal(after.connectionChosen,false)
  assert.equal(calls.length,1)
  for(const fail of ['marker','settings']){
    const x=active()
    const set=x.ctx.store.setItem
    x.ctx.store.setItem=(k,v)=>{
      if(k===(fail==='marker'?'wi:2:online':key))throw Error('quota')
      return set(k,v)
    }
    assert(!x.choose(true))
    assert.deepEqual(x.calls,[])
    assert.equal(x.ctx.s.networkPaused,true)
    assert(!x.ctx.cache.permitsRequests())
    assert(workspace(x.ctx.store).loadSettings().networkPaused)
  }
})
test('Pause removes the grant first and stale switches cannot resume even after re-render',()=>{
  const {ctx,calls,choose,query}=active()
  assert(choose(true))
  ctx.page='settings'
  let current={isConnected:true,disabled:false,checked:true}
  ctx.document={querySelector:()=>current}
  const saved=ctx.store.setItem
  ctx.store.setItem=()=>{throw Error('denied')}
  assert(ctx.decideConnection(false,current,false))
  assert.equal(ctx.files.has('wi:2:online'),false)
  assert.equal(JSON.parse(ctx.files.get(key)).networkPaused,false)
  assert(workspace(ctx.store).loadSettings().networkPaused)
  const stale=current
  current={...current,checked:false}
  stale.checked=false
  assert(!ctx.decideConnection(true,stale,false))
  assert(!ctx.decideConnection(true,current,false))
  assert.equal(ctx.s.networkPaused,true)
  assert.equal(calls.length,1)
  ctx.store.setItem=saved
  current.disabled=true
  assert(!ctx.decideConnection(true,current,false))
  current.disabled=false
  query.value='not submitted'
  assert(ctx.decideConnection(true,current,false))
  assert.equal(query.value,'')
  assert(!ctx.decideConnection(true,current,false))
  assert.equal(calls.length,2)
  assert.equal(ctx.cache.permitsRequests(),true)
})
test('Partial clear and revoked settings keep the current writer from restoring a prior decision',()=>{
  for(const failure of [1,2,3]){
    const {ctx,choose}=active({...legacy,networkPaused:false})
    assert(choose(true))
    ctx.cache.write('one',{retrieved:1})
    ctx.cache.write('two',{retrieved:2})
    const remove=ctx.store.removeItem
    const order=[]
    ctx.store.removeItem=k=>{
      order.push(k)
      if(order.length===failure+1)throw Error('interrupted')
      remove(k)
    }
    assert.equal(ctx.cache.clear(true),false)
    assert.equal(order[0],'wi:2:online')
    assert(ctx.cache.resetFailed)
    assert(!ctx.cache.permitsRequests())
    assert.equal(ctx.cache.write('settings',ctx.s),false)
    assert.equal(ctx.cache.grantOnline(),false)
    assert(workspace(ctx.store).loadSettings().networkPaused)
    ctx.store.removeItem=remove
    assert(ctx.cache.clear(true))
    assert.equal(ctx.files.size,0)
    assert(!ctx.cache.resetFailed)
  }
})
test('An unreadable profile never gains a persistent grant from temporary access',()=>{
  const {ctx,calls,choose}=active({networkPaused:'yes'})
  assert(!choose(true))
  const current={isConnected:true,disabled:false,checked:false}
  ctx.document={querySelector:()=>current};ctx.page='settings'
  assert(ctx.decideConnection(true,current,false))
  assert.equal(ctx.cache.permitsRequests(),true)
  assert.equal(ctx.files.has('wi:2:online'),false)
  assert.equal(ctx.files.get(key),'{"networkPaused":"yes"}')
  assert(workspace(ctx.store).loadSettings().networkPaused)
  ctx.cache.retire()
  assert.equal(ctx.cache.permitsRequests(),false)
  assert.equal(calls.length,1)
})
