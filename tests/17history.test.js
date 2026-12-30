import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {baghdad} from '../web/application.js'
import {preferences,workspace,identity,localPlaces} from '../web/workspace.js'
const ui=readFileSync(new URL('../web/ui.js',import.meta.url),'utf8').replaceAll('\r','')
const section=(a,b)=>{
  const x=ui.indexOf(a),y=ui.indexOf(b,x+a.length)
  assert.ok(x!==-1&&y>x,a)
  return ui.slice(x,y)
}
const p=baghdad, name='Private marker', alias=identity(p)
const old={...p,lat:p.lat-.5,name:'South'}
const settings={favorites:[p],nicknames:{[alias]:name},recent:[old],privacySearch:true,networkPaused:true,theme:'dark'}

function fixture(enable=false){
  const values=new Map([['wi:2:settings',JSON.stringify({...settings,rememberRecent:enable})],['wi:2:forecast','untouched']])
  const writes=[]
  let deny=false
  const store={getItem:k=>values.get(k)??null,setItem:(k,v)=>{if(deny)throw Error('quota');writes.push(k);values.set(k,v)}}
  const cache=workspace(store)
  const s=cache.loadSettings()
  const elements={query:{value:'private draft'},accept:{},confirm:{open:false,showModal(){this.open=true},close(){this.open=false}}}
  const result={cache,s,clearing:false,locked:false,failed:false,comparing:false,geocode:0,page:'settings',popup:'',
    document:{querySelector:()=>({focus(){}})},window:{scrollTo(){}},network:0,draws:0,stored:0,
    $:k=>elements[k],text:(k,v)=>{(elements[k]??={}).textContent=v},t:(a,b)=>b,render:()=>result.draws++,status(){},
    dismiss(){result.geocode++},persist(){result.stored++},resetComparison(){},update(){result.network++},
    current:{},pollution:{},detailDay:'',astroDay:0,same:(a,b)=>identity(a)===identity(b)}
  runInNewContext(section('function choose(loc)','function dismiss()')+section('function canChangeRecent()','function clearData(all)'),result)
  return {values,writes,s,elements,cache,store,result,deny(){deny=true},snapshot(){return JSON.parse(values.get('wi:2:settings'))}}
}
test('New history is opt-in. Legacy recents remain unchanged when adding is off',()=>{
  assert.equal(preferences().rememberRecent,false)
  for(const flag of [null,1,'true',false,undefined,{}]){
    const prefs=preferences({...settings,rememberRecent:flag})
    assert.equal(prefs.rememberRecent,false)
    assert.deepEqual(prefs.recent,[old])
  }
  const {result,s}=fixture(false)
  result.choose(p)
  assert.deepEqual(s.recent,[old])
  assert.equal(s.city,p)
  assert.equal(result.network,1)
})
test('History opt-in saves at most six distinct locations without aliasing favourites or zone',()=>{
  const {s,result,snapshot}=fixture()
  assert.equal(result.changeRecentSaving(true),true)
  assert.equal(snapshot().rememberRecent,true)
  assert.equal(result.network,0)
  for(let i=0;i<9;i++)result.choose({...p,lat:p.lat+.1*i})
  result.choose(p)
  result.choose({...p,zone:'UTC'})
  result.choose(p)
  assert.equal(s.recent.length,6)
  assert.equal(new Set(s.recent.map(identity)).size,6)
  assert.equal(s.recent[0].zone,p.zone)
  assert.equal(s.recent[1].zone,'UTC')
  assert.equal(s.nicknames[alias],name)
  const before=JSON.stringify(s.recent)
  assert.equal(result.changeRecentSaving(false),true)
  result.choose({...p,lat:33.123})
  assert.equal(JSON.stringify(s.recent),before)
  assert.equal(snapshot().rememberRecent,false)
})
test('Selective clear needs confirmation and preserves weather, home city, favourite labels and settings',()=>{
  const {result,s,elements,writes,values,cache}=fixture(true)
  const before=JSON.stringify(s)
  result.clearRecent()
  assert.equal(elements.confirm.open,true)
  const stale=elements.accept.onclick
  elements.confirm.close()
  stale()
  assert.equal(writes.length,0)
  assert.equal(JSON.stringify(s),before)
  result.clearRecent()
  stale()
  assert.equal(writes.length,0)
  const accept=elements.accept.onclick
  accept();accept()
  assert.equal(elements.confirm.open,false)
  assert.deepEqual(writes,['wi:2:settings'])
  assert.equal(values.get('wi:2:forecast'),'untouched')
  assert.equal(result.network,0)
  assert.equal(elements.query.value,'')
  const next=cache.loadSettings()
  assert.deepEqual(next,{...JSON.parse(before),recent:[]})
  assert.equal(next.nicknames[alias],name)
  assert.equal(localPlaces(next,'South').length,0)
})
test('Recent actions cannot report success on blocked, retired, competing, or failed storage',()=>{
  for(const event of ['retire','blocked','locked','clearing','reader','quota']){
    const {result,elements,s,values,deny,writes,cache}=fixture(true)
    const saved=values.get('wi:2:settings')
    result.clearRecent()
    if(event==='retire')cache.retire()
    if(event==='blocked'){values.set('wi:2:settings','{');cache.loadSettings()}
    if(event==='locked')result.locked=true
    if(event==='reader')cache.reader=true
    if(event==='clearing')result.clearing=true
    if(event==='quota')deny()
    elements.accept.onclick()
    assert.equal(writes.length,0,event)
    assert.equal(s.recent.length,1)
    assert.equal(values.get('wi:2:settings'),event==='blocked'?'{':saved)
    assert.equal(result.network,0)
    assert.equal(result.changeRecentSaving(false),false)
    if(event==='quota')assert.match(result.popup,/could not|failed|not saved/i)
  }
})
test('Settings propagate to the read-only window without starting an outbound request',()=>{
  const {result,store}=fixture(true)
  const reader=workspace(store,false,true)
  assert.equal(reader.loadSettings().rememberRecent,true)
  assert.equal(result.changeRecentSaving(false),true)
  assert.equal(reader.loadSettings().rememberRecent,false)
  assert.match(section("addEventListener('storage'","$('refresh').onclick"),/rememberRecent/)
  assert.match(ui,/data-pref=rememberRecent|recent-setting/)
  assert.match(ui,/clear-recent/)
  assert.equal(reader.loadSettings().networkPaused,true)
  assert.equal(reader.loadSettings().recent.length,1)
})
test('Damaged privacy switch never opts a user into history',()=>{
  for(const value of [1,'false','true',null,[]]){
    const raw=JSON.stringify({...settings,rememberRecent:value})
    const cache=workspace({getItem(){return raw}})
    const state=cache.loadSettings()
    assert.ok(cache.settingsBlocked)
    assert.equal(state.rememberRecent,false)
    assert.equal(state.networkPaused,true)
  }
})
