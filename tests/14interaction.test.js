import assert from 'node:assert/strict'
import test from 'node:test'
import {HOUR} from '../web/domain.js'
import {airWindow} from '../web/guide.js'
import {trailPlan,windClock} from '../web/flowDraw.js'
import {installWeatherTicks} from '../web/view.js'
import {preferences} from '../web/workspace.js'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const city={name:'Baghdad',lat:33.34,lon:44.4,zone:'Asia/Baghdad'}
const t=Date.UTC(2026,11,15,23)
function report(){
  return {model:'CAMS Global',provider:'Open-Meteo',standard:'US AQI',location:city,
    retrieved:t,current:{time:t},hours:Array.from({length:25},(_,i)=>({time:t+i*HOUR,
      dust:i?0:999,pm25:i%5,aqi:200-i}))}
}
test('R9 forecast peaks exclude the current sample, retain zero, select earliest tie and split series',()=>{
  const a=report()
  for(const n of [6,12,24]){
    const r=airWindow(a,city,t+1,n)
    assert.equal(r.start,t+HOUR)
    assert.equal(r.end,t+n*HOUR)
    assert.deepEqual(r.peaks.dust,{time:t+HOUR,value:0,count:n})
    assert.equal(r.peaks.pm25.time,t+4*HOUR)
    assert.equal(r.peaks.aqi.time,t+HOUR)
  }
  for(const invalid of [undefined,null,NaN,-1,Infinity,1000001,'0']){
    a.hours[3].dust=invalid
    const p=airWindow(a,city,t).peaks
    assert.equal(p.dust,null)
    assert.equal(p.pm25.value,4)
  }
  a.hours[1].aqi=12.3
  assert.equal(airWindow(a,city,t).peaks.aqi,null)
})
test('R9 summaries reject wrong origin, mismatched city, stale and shifted sampling',()=>{
  const a=report()
  for(const changes of [{model:'best_match'},{provider:'unknown'},{standard:'EU AQI'},{hours:[]},
    {retrieved:t+1},{location:{...city,lat:33.4}},{location:{...city,zone:'UTC'}}]){
    assert.equal(airWindow({...a,...changes},city,t),null)
  }
  assert.equal(airWindow(a,city,t+HOUR/2),null)
  assert.ok(airWindow(a,city,t+HOUR/2-1))
  for(const mutate of [h=>h.reverse(),h=>h.splice(3,1),h=>h[1].time++,h=>h[2]=h[3]]){
    const r=report()
    mutate(r.hours)
    assert.equal(airWindow(r,city,t),null)
  }
  assert.equal(airWindow(a,city,t,7),null)
})
test('R9 every missing position blocks only its own peak across horizons',()=>{
  for(const n of [6,12,24])for(let i=1;i<=n;i++)for(const k of ['dust','pm25','aqi']){
    const a=report()
    a.hours[i][k]=null
    const p=airWindow(a,city,t,n).peaks
    assert.deepEqual(Object.keys(p).filter(x=>!p[x]),[k])
  }
})
test('R9 automatic trail allocation is bounded on wide and low-power displays',()=>{
  const small={fps:20,dpr:1},normal={fps:30,dpr:undefined}
  assert.equal(trailPlan(0,normal,319999).fps,30)
  for(const area of [320000,1280*950,3840*2160]){
    const p=trailPlan(0,normal,area)
    assert.deepEqual([p.fps,p.dpr,p.pixels],[20,1,480000])
    assert.equal(trailPlan(0,small,area).pixels,320000)
    assert.equal(trailPlan(3,normal,area).pixels,900000)
    assert.equal(trailPlan(3,normal,area).fps,30)
    assert.equal(trailPlan(1,normal,area).density,0.5)
  }
  const c=windClock(trailPlan(0,normal,350000).fps)
  assert.equal(c.advance(0),0);assert.equal(c.advance(50),.05)
  c.reset();assert.equal(c.advance(50000),0)
})
test('R9 hour inspector limits trusted slider input without feedback on scroll, pause or cancel',()=>{
  const listeners={},ticks=[]
  const doc={hidden:false,addEventListener:(k,v)=>listeners[k]=v}
  doc.defaultView=doc
  let now=0
  const target={type:'range',isConnected:true,min:'0',max:'71',valueAsNumber:0,
    matches:sel=>sel.split(',').includes('.hour-slider')}
  installWeatherTicks(doc,{postMessage:v=>ticks.push(v)},()=>true,()=>now)
  const event={target,isTrusted:true,isPrimary:true,pointerType:'touch',pointerId:2}
  const step=(v,t,props={})=>{now=t;target.valueAsNumber=v;listeners.input({...event,...props})}
  step(1,0)
  listeners.pointerdown(event);step(2,100);step(2,200);step(3,201,{isTrusted:false})
  step(4,210);step(5,289);step(6,290)
  assert.deepEqual(ticks,['time','time','time'])
  listeners.pointercancel(event);step(7,500)
  listeners.pointerdown(event);doc.hidden=true;step(8,650)
  assert.equal(ticks.length,3)
})
test('R9 search privacy preference survives storage and rejects nonboolean values',()=>{
  for(const v of [null,'true',1,[],false])assert.equal(preferences({privacySearch:v}).privacySearch,false)
  assert.equal(preferences(JSON.parse(JSON.stringify(preferences({privacySearch:true})))).privacySearch,true)
})
test('R9 rerender replaces the section credit while preserving the nested hourly source',()=>{
  const ui=readFileSync(new URL('../web/ui.js',import.meta.url),'utf8')
  const start=ui.indexOf("for(const id of ['timeline','week'])")
  const stop=ui.indexOf("hourlyDetails(data,hours)",start)
  assert.ok(start>0&&stop>start)
  const nodes=Object.fromEntries(['timeline','week'].map(k=>[k,{direct:[],nested:{remove(){throw Error('nested credit removed')}},
    querySelector(selector){return selector==='.wi-origin'?this.nested:null},
    querySelectorAll(selector){assert.equal(selector,':scope > .wi-origin');return this.direct.slice()}}]))
  const doc={$:id=>nodes[id],origin:()=>'',t:x=>x,data:{},el(root){
    const e={remove(){root.direct.splice(root.direct.indexOf(e),1)}}
    root.direct.push(e)
  }}
  for(let i=0;i<20;i++){
    runInNewContext(ui.slice(start,stop),doc)
    assert.ok(Object.values(nodes).every(n=>n.direct.length===1))
  }
})
