import test from 'node:test'
import assert from 'node:assert/strict'
import {workspace,preferences,move,parseCoords,due} from '../web/workspace.js'
import {baghdad,weather} from '../web/application.js'
const memory=()=>{
  const m=new Map()
  return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),key:i=>Array.from(m.keys())[i],get length(){return m.size}}
}
test('two locations, damaged preferences, reordering and deduplication',()=>{
  const other={...baghdad,lat:34}
  const settings=preferences({city:{},favorites:[null,baghdad,other,{...baghdad}],order:['hours','hours','bad'],theme:'bogus',interval:1})
  assert.deepEqual(settings.favorites,[baghdad,other])
  assert.deepEqual(move(settings.favorites,1,-1),[other,baghdad])
  assert.deepEqual(move(settings.favorites,0,-1),[baghdad,other])
  assert.equal(settings.order.length,5)
  assert.equal(settings.theme,'system')
  assert.equal(settings.interval,0)
})
test('Arabic and decimal coordinate input, signs and bounds',()=>{
  assert.deepEqual(parseCoords('٣٣٫٣ ، ٤٤٫٤'),[33.3,44.4])
  assert.deepEqual(parseCoords('−90,+180'),[-90,180])
  for(const bad of ['0,','0,0,0','0x10,1','1,181','-90.1,90','NaN,-8','1e4,5'])assert.throws(()=>parseCoords(bad),/coords/)
})
test('cache budget, scoped deletion, other versions, competing writer',()=>{
  const store=memory(), cache=workspace(store)
  store.setItem('wi:1:settings','preserve')
  assert.equal(store.getItem('wi:2:settings'),null)
  assert.equal(cache.write('settings',{city:baghdad}),true)
  for(let i=0;i<8;i++)assert.ok(cache.write('item'+i,{retrieved:i,body:'v'.repeat(125000)}))
  assert.ok(cache.bytes()<=1048576)
  assert.ok(!cache.read('item0')&&cache.read('item7'))
  assert.equal(workspace(store,false).clear(true),false)
  assert.equal(workspace(store,false).write('settings',{}),false)
  assert.ok(cache.clear() && cache.read('settings').city.name===baghdad.name)
  assert.ok(cache.clear(true))
  assert.equal(store.length,1)
  assert.equal(store.getItem('wi:1:settings'),'preserve')
})
test('no scheduled requests while hidden, busy, disabled or before interval',()=>{
  for(const args of [[15,0,899999,false,false],[0,0,999999,false,false],[15,0,900000,false,true],[15,0,900000,true,false]])assert.equal(due(...args),false)
  assert.ok(due(15,0,900000,false,false))
})
test('language aliases reuse a validated snapshot, different coordinates or zone cannot',async()=>{
  const store=workspace(memory()),key=store.key('demo',baghdad),now=Date.now()
  const provider={id:'demo',forecast:async()=>{throw Error('network')},
    decode:(_,location,retrieved)=>({location,retrieved,current:{time:retrieved}})}
  let state
  const load=weather(provider,store,row=>{state=row},()=>now)
  for(const patch of [{name:'Baghdad'},{lat:32},{zone:'Asia/Tokyo'}]){
    store.write(key,{location:{...baghdad,...patch},retrieved:now})
    await load(baghdad)
    if(patch.name){assert.ok(state.local);assert.equal(state.data.location.name,baghdad.name);assert.equal(state.error,undefined)}
    else{assert.equal(state.error,'network');assert.equal(state.data,null)}
  }
})
