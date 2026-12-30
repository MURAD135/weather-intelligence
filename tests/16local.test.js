import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import * as local from '../web/workspace.js'
import {weather,baghdad} from '../web/application.js'
import {freshness,HOUR} from '../web/domain.js'
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8').replaceAll('\r','')
const ui=read('web/ui.js')
const zone={...baghdad,zone:'UTC'}
const other={...baghdad,lat:33.33}
const key=local.identity(baghdad)
const name='حديقة ١'
const sample=()=>({favorites:[baghdad,other,zone],nicknames:{[key]:name,[local.identity(other)]:'Home Base'}})
test('local labels stay attached to an exact favorite, never to same name, positions or recent places',()=>{
  const prefs=local.preferences(sample())
  assert.equal(prefs.nicknames[key],name)
  assert.equal(prefs.nicknames[local.identity(zone)],undefined)
  assert.deepEqual(local.localPlaces(prefs,'حَـدِيقَة'),[{place:baghdad,saved:true}])
  assert.deepEqual(local.localPlaces(prefs,'home ba'),[{place:other,saved:true}])
  const changed=local.preferences({...prefs,favorites:local.move(prefs.favorites,0,1)})
  assert.equal(changed.nicknames[key],name)
  const removed=local.preferences({...prefs,favorites:[other],recent:[baghdad]})
  assert.equal(removed.nicknames[key],undefined)
  assert.deepEqual(local.localPlaces(removed,'حديقة'),[])
  assert.deepEqual(local.preferences().nicknames,{})
  assert.deepEqual(prefs.city,baghdad)
  assert(!Object.hasOwn(prefs.favorites[0],'nickname'))
})
test('labels reject directional override, controls, hostile markup, mixed field types and unbounded lengths',()=>{
  const labels=[new Array(33).fill('x').join(''),'\u202eWeather','x\u2066','x\u200b','x<svg>','\na\t',42,NaN,{},['city'],'       ','--','33.34,44.40']
  for(const v of labels){
    assert.equal(local.nickname(v),null)
    assert.deepEqual(local.preferences({...sample(),nicknames:{[key]:v}}).nicknames,{})
  }
  assert.equal(local.nickname(' Home    1 '),'Home 1')
  assert.equal(local.nickname('مكتب أربيل'),'مكتب أربيل')
})
test('hidden alias search is never promoted to geocoding and matching is normalization aware',()=>{
  // A non-local search is actionable only with an existing affirmative grant.
  const data=new Map([['wi:2:settings',JSON.stringify({...sample(),privacySearch:true,
    connectionChosen:true,networkPaused:false})],['wi:2:online','1']])
  const cache=local.workspace({getItem:k=>data.get(k)??null})
  const s=cache.loadSettings()
  assert.equal(cache.permitsNameSearch(),true)
  for(const term of ['حَـدِيقَة ١','حدي','HOME base','Home    Base','base'])assert.equal(local.localTerm(s,term),true)
  assert.equal(local.localTerm(s,'Lisbon'),false)
  let calls=0
  const nodes={query:{value:''},results:{replaceChildren(){}}}
  const code=ui.slice(ui.indexOf('function submit(pair='),ui.indexOf('function ageKey('))
  const env={s,...local,cache,clearing:false,word:k=>k,t:(a,b)=>b,$:id=>nodes[id],geocode:0,
    popup:'',status:()=>{},suggestions:()=>{},dismiss:()=>{},window:{scrollTo(){}},search:()=>{calls++}}
  runInNewContext(code,env)
  nodes.query.value='Home Base';env.submit();assert.equal(calls,0)
  s.networkPaused=true
  for(const text of ['Lisbon','33.34,44.40']){nodes.query.value=text;env.submit()}
  assert.equal(calls,0)
  s.networkPaused=false
  nodes.query.value='Lisbon';env.submit();assert.equal(calls,1)
  data.delete('wi:2:online')
  env.submit();assert.equal(calls,1)
})
test('pause has no vendor fetch, cache writes or freshness promotion for fresh, stale, expired or absent',async()=>{
  const now=Date.UTC(2026,11,28,17)
  for(const age of [0,1800000,24*HOUR,null]){
    const data=age===null?null:{location:baghdad,retrieved:now-age,raw:{}}
    const cache={read:()=>data,write:()=>assert.fail('cache mutated')}
    let count=0,last
    const provider={id:'p',forecast:async()=>{count++;throw Error('network')},
      decode:(_,location,retrieved)=>({location,retrieved,current:{time:retrieved}})}
    const start=weather(provider,cache,x=>last=x,()=>now)
    await start(baghdad,true,true)
    assert.equal(count,0)
    assert.equal(last.busy,false)
    if(age===0||age===1800000){
      assert.equal(last.local,true)
      assert.equal(freshness(last.data,now),age?'stale':'recent')
      assert.equal(last.data.retrieved,now-age)
    }else assert(!last.data)
  }
})
test('a pause detaches a running request and ignores its later completion',async()=>{
  const prior=Promise.withResolvers(),messages=[]
  let signal,requests=0
  const provider={id:'weather',decode:()=>({}),forecast:(_,s)=>{requests++;signal=s;return prior.promise}}
  const cache={read:()=>null,write:()=>assert.fail('stale response written')}
  const start=weather(provider,cache,state=>messages.push(state))
  const pending=start(baghdad,true)
  const first=signal
  const paused=start(baghdad,false,true)
  prior.resolve({})
  await Promise.all([pending,paused])
  assert(first.aborted)
  assert.equal(requests,1)
  assert.equal(messages.length,2)
  assert(!messages.at(-1).busy&&!messages.at(-1).data)
})
test('pause is opt in, applies to both channels and prevents the online recovery race',()=>{
  for(const networkPaused of [true,false,1,'true',null])assert.equal(local.preferences({networkPaused}).networkPaused,networkPaused===true)
  const state=local.preferences({networkPaused:true})
  const code=ui.slice(ui.indexOf('function update(force'),ui.indexOf('function choose(loc)'))
  const seen=[],onLoad=(city,force,paused)=>seen.push([force,paused])
  const env={s:state,cache:{reader:false},attempted:0,clearing:false,locked:false,document:{hidden:false},window:{navigator:{onLine:true}},
    current:{error:'network'},pollution:{error:'network'},popup:'',loadWeather:onLoad,loadAir:onLoad}
  runInNewContext(code+';update(true);pendingSite=s.city;retryPending()',env)
  assert.deepEqual(seen,[[true,true],[true,true]])
  assert.match(ui,/get readOnly\(\)\{return locked\|\|s\.networkPaused\|\|!cache\.permitsRequests\(\)\}/)
})
test('cart and advancing survey accept pinned replay only and never swallow failed subsections',()=>{
  const cart=read('windows/Cart.cs'),offline=read('windows/OfflineReplay.cs'),survey=read('windows/Survey.cs')
  assert.match(cart,/args\.Length==3&&args\[2\]=="--offline-corpus"/)
  assert.match(cart,/args\[1\]=="--cart"/)
  assert.match(offline,/4cc6a459b48ab14c67dda78c9556c399648362003bea349a1ccb3e0d0a6889ba/)
  assert.match(offline,/performance.now\(\)/)
  assert.match(survey,/Object.keys\(window\.r6\.errors\)\.length===0/)
})
