import test from 'node:test'
import assert from 'node:assert/strict'
import * as map from '../web/explorer.js'
import * as view from '../web/view.js'
import * as lab from '../web/lab.js'

const settings={zoom:8,opacity:55,layer:'c',quality:2,density:2,speed:1,trail:1,particles:false}
const city={lat:33.34058,lon:44.40088,zone:'Asia/Baghdad'}
const anchor={lat:33.34058,lon:44.65088}
const cursor={lat:33.59058,lon:44.65088}
const center={lat:33.34058,lon:44.40088}
const tests=(initial,actions)=>{
  const commits=[]
  const save=map.rememberMap(initial,x=>commits.push(x))
  for(const [position,pan] of actions)save({...settings,...position,anchor,cursor,ar:true},pan)
  return commits
}

test('A8 no hidden latitude or longitude in settings for a pin, swap or display change',()=>{
  for(const raw of [{},{lat:3},{lon:4},{lat:0,lon:NaN},{lat:true,lon:true},{lat:'1',lon:0},null,undefined]){
    const snapshots=tests(raw,[[cursor],[anchor],[cursor,false],[anchor,{type:'change'}]])
    for(const panel of snapshots)assert.deepEqual(panel,settings)
  }
  for(const panel of tests(center,[[anchor],[cursor],[anchor,false],[cursor,1]]))assert.deepEqual(panel,{...settings,...center})
})

test('A8 saved map centre changes on an intentional pan only and survives a fresh preferences binding',()=>{
  const first=Object.freeze({...center}),moved={lat:0,lon:0}
  const snaps=tests(first,[[anchor],[moved,true],[cursor],[{lat:5,lon:NaN},true]])
  assert.deepEqual(snaps[0],{...settings,...first})
  for(const panel of snaps.slice(1))assert.deepEqual(panel,{...settings,...moved})
  assert.deepEqual(tests(snaps.at(-1),[[anchor]])[0],{...settings,...moved})
  snaps[1].lat=42
  assert.equal(snaps[3].lat,0)
  assert.equal(first.lat,center.lat)
  assert.doesNotThrow(()=>map.rememberMap(undefined,undefined)({...cursor,...settings}))
})

test('A8 public point forecast preview has the precision of the existing request at both longitude signs',()=>{
  const cases=[[33.34058,44.40088],[0,0],[-12.345678,-123.456789],[-.00001,.000002],[0,180],[90,-180]]
  for(const [lat,lon] of cases){
    const result=map.queryPoint({lat,lon})
    assert.deepEqual([result.lat,result.lon],[Number(lat.toFixed(4))||0,Number(lon.toFixed(4))||0])
    assert.equal(result.text,result.lat.toFixed(4)+'°, '+result.lon.toFixed(4)+'°')
    assert(!Object.is(result.lat,-0)&&!Object.is(result.lon,-0))
  }
  for(const lat of [91,-91,NaN,Infinity,'4',null])assert.throws(()=>map.queryPoint({lat,lon:10}))
  for(const lon of [180.01,-180.01,NaN,Infinity,null])assert.throws(()=>map.queryPoint({lat:10,lon}))
})

function escape({open=true,dialog=false,compose=false,cancelable=false,kind='Escape',code=0,held=false}={}){
  const seen=[]
  let listener,focused=false,stopped=false,prevented=false
  const doc={
    querySelector:k=>k==='dialog[open]'&&dialog?{}:null,
    addEventListener:(name,fn,options)=>{
      assert.equal(name,'keydown')
      assert(options===true||options.capture===true)
      listener=fn
    }
  }
  const results={hidden:!open}
  const input={focus:o=>{assert.deepEqual(o,{preventScroll:true});focused=true;seen.push('input')}}
  view.installSearchEscape(doc,input,results,()=>{results.hidden=true;seen.push('closed')})
  const event={key:kind,keyCode:code,isComposing:compose,cancelable,repeat:held,
    preventDefault(){if(cancelable)prevented=true},stopImmediatePropagation(){stopped=true}}
  listener(event)
  if(!stopped)seen.push('underlying')
  return {seen,focused,stopped,prevented,hidden:results.hidden}
}

test('A8 non-cancelable Android back and physical Escape dismiss only the list and restore focus before clearing',()=>{
  for(const cancelable of [true,false]){
    assert.deepEqual(escape({cancelable}),{seen:['input','closed'],focused:true,stopped:true,prevented:cancelable,hidden:true})
    assert.deepEqual(escape({open:false,cancelable}).seen,['underlying'])
    assert.deepEqual(escape({dialog:true,cancelable}).seen,['underlying'])
    assert.deepEqual(escape({kind:'Enter',cancelable}).seen,['underlying'])
  }
})

test('A8 Escape in IME composition leaves both search and map intact without preventing composition',()=>{
  for(const extra of [{compose:true},{code:229}]){
    assert.deepEqual(escape({cancelable:true,...extra}),{seen:[],focused:false,stopped:true,prevented:false,hidden:false})
  }
})

test('A8 visible trip accepts only same city publication context even with different display aliases',()=>{
  const current={city,ar:true,imperial:false,location:{...city},data:{location:{...city}}}
  const compatible=entry=>lab.sameTripContext(city,true,false,entry)
  assert(compatible(current))
  assert(compatible({...current,location:{...city,name:'Baghdad'},data:null}))
  for(const key of ['city','location','data'])for(const site of [null,{...city,zone:'UTC'},{...city,lat:33.34},{...city,lon:44.40}]){
    assert(!compatible({...current,[key]:key==='data'?{location:site}:site}),key)
  }
  for(const mod of [{ar:false},{imperial:true},{imperial:0},{data:{}},{location:null},{city:null}])assert(!compatible({...current,...mod}))
})
