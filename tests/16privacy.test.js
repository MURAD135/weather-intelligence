import {installSearchEscape} from '../web/view.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import * as local from '../web/workspace.js'
import {baghdad,latest,weather} from '../web/application.js'
import {openMeteo} from '../web/open-meteo.js'
import {airProvider} from '../web/air.js'
import {transport} from '../web/network.js'
const src=readFileSync(new URL('../web/ui.js',import.meta.url),'utf8').replaceAll('\r','')
function section(from,to){
  const a=src.indexOf(from),b=src.indexOf(to,a+1)
  assert(a>=0&&b>a,from)
  return src.slice(a,b)
}
const wait=()=>new Promise(f=>setImmediate(f))
const key='wi:2:settings',id=local.identity(baghdad),label='Quiet Orchard'
function database(){
  const data=new Map()
  const store={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),
    get length(){return data.size},key:i=>[...data.keys()][i]}
  function save(name,options={}){
    store.setItem('wi:2:online','1')
    store.setItem(key,JSON.stringify(local.preferences({networkPaused:false,connectionChosen:true,favorites:[baghdad],nicknames:{[id]:name},...options})))
  }
  return {store,data,save}
}
const noop=()=>{}
async function view(store,writer,locks=true){
  const sent=[],events={},results=[],nodes={query:{value:''},search:{},results:{
    hidden:true,replaceChildren(){results.length=0}
  }}
  const ctx={...local,URL,latest,weather,transport,openMeteo,airProvider,
    localStorage:store,navigator:locks?{locks:{}}:{},clearing:false,current:{},pollution:{},
    popup:'',s:null,locked:false,comparing:false,requests:0,geocode:0,search:latest(),
    valid:()=>null,word:k=>k,t:(a,b)=>b,city:p=>p.name,localName:p=>ctx.s.nicknames[local.identity(p)],
    addEventListener:(k,f)=>events[k]=f,window:{addEventListener:noop,scrollTo:noop},
    document:{addEventListener:noop,hidden:false,querySelector:()=>({addEventListener:noop})},
    matchMedia:()=>({addEventListener:noop}),system:{},location:{reload(){ctx.reloaded=true}},
    el:()=>({}),button:(parent,text)=>{results.push(text);return {}},
    fetch:async(url)=>{sent.push(url);return new Response('{"generationtime_ms":1}',{headers:{'Content-Type':'application/json'}})},
    $:id=>Object.assign(nodes[id]??={},{setAttribute:noop,addEventListener:noop}),
    setInterval:noop,saveHere:noop,tick:noop,colors:noop,installWeatherTicks:noop,installSearchEscape,render:noop,controls:noop,status:noop,resetComparison:noop,
    page:'home',navigate:noop}
  ctx.persist=()=>{ctx.failed=!ctx.cache.write('settings',ctx.s)}
  const code=[section('function decideConnection(','function connectionPanel('),section('const send=transport','const system=matchMedia'),section('function update(force','function choose(loc)'),
    section('function dismiss()','function ageKey('),section('function boot(writable,coordinated=true)','async function startSession()')].join('\n')
  runInNewContext(code,ctx)
  ctx.boot(writer,locks)
  await wait()
  return {ctx,events,nodes,results,sent,submit:async q=>{nodes.query.value=q;ctx.submit();await wait()},
    notify:()=>events.storage({key,newValue:store?.getItem(key)}),reload:()=>ctx.reloaded}
}
async function enable(v){
  assert.equal(v.sent.length,0)
  assert.equal(v.ctx.s.networkPaused,true)
  assert.equal(v.ctx.s.connectionChosen,false)
  assert.equal(v.ctx.decideConnection(true,{isConnected:true}),true)
  await wait()
}
test('R11 genuinely missing settings retain initial startup and writer can submit a city',async()=>{
  const {store}=database()
  const v=await view(store,true)
  await v.submit('Helsinki')
  assert.equal(v.sent.length,0)
  await enable(v)
  assert.equal(v.sent.length,2)
  await v.submit('Helsinki')
  assert.equal(v.sent.length,3)
  assert.equal(new URL(v.sent.at(-1)).searchParams.get('name'),'Helsinki')
})
test('R11 storage read exceptions and unavailable storage start paused without an implicit request',async()=>{
  for(const store of [undefined,{getItem(){throw Error('denied')}},null])for(const writer of [true,false]){
    const v=await view(store,writer)
    assert.equal(v.sent.length,0)
    assert.equal(v.ctx.s.networkPaused,true)
    assert.equal(v.ctx.cache.settingsBlocked,true)
    await v.submit(label)
    assert.equal(v.sent.length,0)
  }
})
test('R11 invalid settings pause, cannot be overwritten and allow explicit clearing or a clean re-read',async()=>{
  for(const raw of ['{','null','2','true','"x"','[]','',JSON.stringify({a:'B'.repeat(524290)}),
    '{"networkPaused":"false"}','{"privacySearch":1}','{"nicknames":[]}','{"favorites":"text"}']){
    const {store,data}=database()
    data.set(key,raw)
    const v=await view(store,true)
    assert.equal(v.sent.length,0)
    const {cache,s}=v.ctx
    assert.equal(s.networkPaused,true)
    assert.equal(s.privacySearch,true)
    assert.equal(cache.settingsBlocked,true)
    assert.equal(cache.write('settings',local.preferences()),false)
    assert.equal(cache.clear(false),true)
    assert.equal(data.get(key),raw)
    s.networkPaused=false
    await v.submit('Helsinki')
    assert.equal(v.sent.length,0)
    assert.equal(cache.clear(true),true)
    assert.equal(cache.settingsBlocked,false)
    assert.equal(data.has(key),false)
    const reset=await view(store,true)
    await enable(reset)
    assert.equal(reset.sent.length,2)
    assert.equal((await view(store,true)).sent.length,2)
  }
})
test('R11 competing reader cannot dispatch before storage delivery, on deletion, pause, hide or reconnect',async()=>{
  const {store,save}=database()
  save(null)
  const v=await view(store,false)
  assert.equal(v.sent.length,0)
  assert.equal(v.ctx.cache.reader,true)
  save(label)
  await v.submit(label)
  assert.equal(v.sent.length,0)
  v.notify()
  v.ctx.suggestions()
  assert(v.results.some(x=>x.includes(label)))
  save(label,{privacySearch:true})
  v.ctx.suggestions()
  assert.equal(v.results.length,0)
  v.notify()
  v.ctx.suggestions()
  assert.equal(v.results.length,0)
  assert(v.nodes.results.hidden)
  save(label)
  v.notify()
  v.ctx.suggestions()
  assert.equal(v.results.length,1)
  save(null)
  v.notify()
  assert.equal(v.results.length,0)
  assert.equal(v.ctx.s.nicknames[id],undefined)
  await v.submit(label)
  await v.submit('Helsinki')
  await v.submit('33.34,44.4')
  save(null,{networkPaused:true})
  v.notify()
  v.ctx.update(true)
  assert.equal(v.sent.length,0)
  assert.equal(v.ctx.s.networkPaused,true)
  assert.equal(v.reload(),undefined)
  assert.equal(v.ctx.cache.write('settings',{}),false)
})
test('R11 saved local words and Arabic diacritics never reach a provider, unrelated words remain searchable',async()=>{
  for(const [name,terms] of [[label,['Quiet','ORCHARD','Quiet Orchard Baghdad','Back / Quiet Orchard']],
     ['مكتبي',['مَكْتَبِي','مكتبي في بغداد','مكان مَكْتَبِي']]]){
    const {store,save}=database()
    save(name,{privacySearch:true})
    const v=await view(store,true)
    assert.equal(v.sent.length,2)
    for(const term of terms){
      assert.equal(local.localTerm(v.ctx.s,term),true,term)
      await v.submit(term)
    }
    assert.equal(v.sent.length,2)
    await v.submit('Vienna')
    assert.equal(v.sent.length,3)
    assert.equal(v.sent.some(url=>decodeURIComponent(url).includes(name)),false)
  }
  const s={nicknames:{k:'A'}}
  assert.equal(local.localTerm(s,'Madrid'),false)
})
test('R11 legacy settings lacking optional pause and labels retain the old stated behavior',async()=>{
  const {store}=database()
  store.setItem(key,JSON.stringify({city:baghdad,favorites:[baghdad],ar:false}))
  const v=await view(store,true)
  assert(!v.ctx.cache.settingsBlocked)
  assert.equal(v.ctx.s.ar,false)
  await enable(v)
  assert.equal(v.sent.length,2)
  assert.equal(v.ctx.s.favorites.length,1)
})

test('R11 partial corruption cannot discard the only evidence of a local name and enable search',async()=>{
  const consistent={favorites:[baghdad],nicknames:{[id]:label}}
  const cases=[{},{favorites:[]},{favorites:[{...baghdad,lat:String(baghdad.lat)}]},
    {favorites:[baghdad],nicknames:{[id]:[label]}},{favorites:[baghdad],nicknames:{[id]:null}},
    {favorites:[baghdad],nicknames:{[id]:label,orphan:'Second name'}}]
  for(const partial of cases){
    const {store,data}=database()
    const raw=JSON.stringify({nicknames:consistent.nicknames,...partial})
    data.set(key,raw)
    const v=await view(store,true)
    await v.submit(label)
    assert.equal(v.sent.length,0)
    assert(v.ctx.cache.settingsBlocked)
    assert.equal(data.get(key),raw)
  }
})
test('R11 two-window verifier requires a fresh archive-only profile; the secondary controller denies outbound requests',()=>{
  const body=f=>readFileSync(new URL('../windows/'+f,import.meta.url),'utf8')
  const host=body('Host.cs'),main=host.slice(host.indexOf('static void Main'))
  assert.match(main.split('else if(args.Length==1')[0],/--privacy/)
  assert.doesNotMatch(main.split('else if(args.Length==1')[1],/--privacy/)
  const testCode=body('PairedViews.cs')
  for(const s of ['BrowserProcessId','UserDataFolder','CoreWebView2WebResourceRequestSourceKinds.All','403,"Offline reader"','requests!=0','baseline!=File.ReadAllText(trace)'])assert(testCode.includes(s),s)
})

test('R11 removing a favorite also clears its draft label from the search field',()=>{
  const s=local.preferences({favorites:[baghdad],nicknames:{[id]:label}})
  const q={value:label},written=[]
  const env={...local,s,$:k=>{assert.equal(k,'query');return q},failed:false,
    dismiss:()=>written.push('dismiss'),cache:{write:(k,v)=>{written.push(k);return !Object.keys(v.nicknames).length}}}
  runInNewContext(section('function persist()', 'const localName='),env)
  s.favorites=[]
  env.persist()
  assert.equal(q.value,'')
  assert.deepEqual(written,['dismiss','settings'])
  assert.equal(env.failed,false)
})
test('R11 a reader cannot be told to resume a network operation it cannot perform',async()=>{
  const {format}=await import('../web/view.js')
  for(const ar of [true,false]){
    const {word}=format(local.preferences({ar}))
    assert.ok(word('reader').includes(ar?'النافذة الأولى':'first window'))
    assert.doesNotMatch(word('reader'),/استئناف|Resume/)
    assert.match(word('paused'),/استئناف|Resume/)
  }
  const {store}=database()
  const v=await view(store,false)
  assert.equal(v.ctx.s.interval,0)
  assert.equal(v.ctx.s.networkPaused,true)
  assert.equal(v.ctx.cache.reader,true)
})

test('R11 absent storage plus a competing lock stays offline even after explicit refresh or coordinates',async()=>{
  for(const store of [undefined,null,{getItem(){throw Error('denied')}}]){
    const v=await view(store,false,true)
    assert(v.ctx.cache.reader)
    assert(v.ctx.cache.settingsBlocked)
    v.ctx.s.networkPaused=false
    v.ctx.update(true)
    await v.submit('33.34,44.40')
    await v.submit('Quiet Orchard')
    assert.equal(v.sent.length,0)
  }
})
test('R11 unavailable Web Locks cannot create two independent writers or bypass pause',async()=>{
  const {store,save}=database()
  save(label)
  for(const profile of [store,null]){
    const v=await view(profile,false,false)
    assert.equal(v.ctx.s.networkPaused,true)
    assert.equal(v.ctx.cache.reader,true)
    await v.submit('Helsinki')
    assert.equal(v.sent.length,0)
  }
})

test('R11 a no-data companion disables its save control before any hero is drawn',async()=>{
  for(const locks of [true,false]){
    const v=await view(undefined,false,locks)
    assert.equal(v.ctx.cache.reader,true)
    assert.equal(v.nodes.star.disabled,true)
    assert.equal(v.sent.length,0)
  }
  const writer=await view(database().store,true)
  assert.equal(writer.nodes.star.disabled,false)
})

test('R11 no-storage writer never reports empty cache size or recommends closing another window',async()=>{
  for(const store of [undefined,null]){
    const v=await view(store,true)
    assert.equal(v.ctx.cache.reader,false)
    assert.equal(v.ctx.cache.bytes(),null)
    assert.equal(v.ctx.s.networkPaused,true)
    assert.equal(v.sent.length,0)
  }
  assert.equal(local.workspace(database().store).bytes(),0)
  assert(!src.includes('Close the other window and reopen to save.'))
})

test('R11 failed label edits keep the durable name private across forecast-only clearing',async()=>{
  for(const ar of [true,false])for(const privacySearch of [false,true])for(const action of ['rename','remove','unpin']){
    for(const failure of ['QuotaExceededError','SecurityError']){
      const {store,data,save}=database()
      const old=ar?'بستان هادئ':label,other=ar?'المحطة المجاورة':'Second stop'
      save(old,{privacySearch,ar})
      const v=await view(store,true),{s,cache}=v.ctx
      const set=store.setItem
      store.setItem=()=>{throw new DOMException('write failed',failure)}
      if(action==='rename')s.nicknames[id]=other
      else delete s.nicknames[id]
      if(action==='unpin')s.favorites=[]
      assert.equal(cache.write('settings',s),false)
      assert.equal(JSON.parse(data.get(key)).nicknames[id],old)
      assert.equal(cache.clear(false),true)
      for(const typed of [old,old.slice(0,4),old+' Baghdad',...(action==='rename'?[other]:[])]){
        await v.submit(typed)
        assert.equal(v.sent.length,2,[ar,privacySearch,action,failure,typed].join(' '))
      }
      await v.submit('Helsinki')
      assert.equal(v.sent.length,3)
      store.setItem=set
      assert.equal(cache.write('settings',s),true)
      await v.submit(old)
      assert.equal(v.sent.length,4)
      if(action==='rename'){
        delete s.nicknames[id]
        await v.submit(other)
        assert.equal(v.sent.length,4)
      }
      assert.equal(cache.clear(true),true)
      await v.submit(other)
      assert.equal(v.sent.length,4)
      assert.equal(cache.permitsRequests(),false)
      const reset=await view(store,true)
      await enable(reset)
      await reset.submit(other)
      assert.equal(reset.sent.length,3)
    }
  }
})
test('R11 durable labels are checked after geocoder normalization and fallback spellings',async()=>{
  for(const saved of ['البصرة','Basra']){
    const {store,save}=database()
    save(saved)
    const v=await view(store,true)
    const {s,cache}=v.ctx
    delete s.nicknames[id]
    store.setItem=()=>{throw Error('storage')}
    assert.equal(cache.write('settings',s),false)
    await v.submit('البصره')
    const requests=v.sent.slice(2).map(url=>new URL(url).searchParams.get('name'))
    assert.deepEqual(requests,saved==='Basra'?['البصرة']:[])
  }
})
