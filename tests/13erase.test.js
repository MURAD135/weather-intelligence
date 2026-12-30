import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {workspace,preferences,due} from '../web/workspace.js'
import {weather,baghdad} from '../web/application.js'

// Test the production event handlers with delayed in-memory storage. No user data,
// real network, browser profile or service credentials are touched.
const src=readFileSync(new URL('../web/ui.js',import.meta.url),'utf8')
function slice(a,b){
  const start=src.indexOf(a),end=src.indexOf(b,start)
  assert.ok(start>=0&&end>start)
  return src.slice(start,end)
}
const ui=[slice('function clearData(all)','function aboutLinks'),
  slice('function update(force','function choose(loc)'),slice('function tick()', 'function boot('),
  slice("window.addEventListener('online'", "document.addEventListener('keydown',event=>")].join('\n')
  .replace("import('./updates.js')","Promise.resolve({clearCycles})")
  .replace("import('./grid-data.js')","Promise.resolve({clearBundledGrid})")
const turn=()=>new Promise(resolve=>setImmediate(resolve))

function fixture(){
  const map=new Map(),fake={
    getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),
    get length(){return map.size},key:i=>[...map.keys()][i]
  }
  const cache=workspace(fake,true)
  const city={name:'Test',lat:0,lon:0,zone:'UTC'}
  cache.write('settings',{city})
  const grid=Promise.withResolvers(),request=Promise.withResolvers()
  const nodes={},events={},loads=[]
  const noop=()=>{}
  const ctx={window:{addEventListener:(n,f)=>events[n]=f},document:{hidden:false},
    s:preferences({city,interval:15}),status:noop,current:{error:'network'},pollution:{},
    locked:false,comparing:false,clearing:false,attempted:0,loadAir:noop,controls:noop,
    resetComparison:noop,dismiss:noop,render:noop,preferences,cache,due,text:noop,t:(a,b)=>b,
    clearCycles:()=>grid.promise,clearBundledGrid:noop,clearHistory:noop,
    $:k=>nodes[k]??={close:noop,showModal:noop,replaceChildren:noop}}
  ctx.loadWeather=weather({
    id:'mock',forecast:async loc=>{loads.push(loc.zone);return request.promise},
    decode:(raw,location,retrieved)=>({location,retrieved,current:{time:retrieved}})
  },cache,state=>{ctx.current=state})
  runInNewContext(ui+'\nclearData(true)',ctx)
  return {ctx,grid,request,loads,nodes,events,map}
}
for(const wake of ['online','tick']){
  test('Delayed erase prevents previous-city data returning after '+wake, async()=>{
    const {ctx,grid,request,loads,nodes,events,map}=fixture()
    const erase=nodes.accept.onclick()
    await turn()
    assert.equal(nodes.accept.disabled,true)
    if(wake==='online')events.online()
    else ctx.tick()
    grid.resolve()
    await erase
    assert.equal(map.size,0)
    request.resolve({})
    await turn()
    assert.deepEqual(loads,[])
    assert.equal(ctx.s.city.zone,baghdad.zone)
    assert.equal(ctx.current.location,undefined)
    assert.equal(map.size,0)
    assert.equal(nodes.accept.disabled,false)
    ctx.update(true)
    await turn()
    assert.deepEqual(loads,[baghdad.zone])
    assert.equal(ctx.current.location.zone,baghdad.zone)
  })
}
test('Grid erasure failure keeps previous settings, reports failure and unblocks retry', async()=>{
  const {ctx,grid,nodes,events,loads}=fixture()
  const erase=nodes.accept.onclick()
  await turn()
  grid.reject(Error('storage'))
  await erase
  assert.equal(ctx.cache.read('settings').city.zone,'UTC')
  assert.equal(ctx.popup,'Clearing was incomplete.')
  assert.equal(nodes.accept.disabled,false)
  events.online()
  assert.deepEqual(loads,['UTC'])
})
