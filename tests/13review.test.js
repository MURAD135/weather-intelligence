// Independent R8 integration review. Synthetic input only, no provider calls.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {preferences,identity} from '../web/workspace.js'
import {quality} from '../web/quality.js'
import {format} from '../web/view.js'
import {HOUR} from '../web/domain.js'
import {closestStep,criteria,revision,ruleOK,watchForecast,windowStats} from '../web/guide.js'

const city={name:'New York',lat:40.7,lon:-74,zone:'America/New_York'}
const base=Date.UTC(2026,10,1,4),now=base+HOUR/2
const watch={field:'precip',limit:1,period:6,site:identity(city)}
const report=()=>({location:city,grid:[40.7,-74],provider:'Open-Meteo',model:'best_match',elevation:0,
  current:{time:now},retrieved:now,hours:Array.from({length:16},(_,i)=>({time:base+i*HOUR,precip:i===2?1:0}))})
// Exercise local production function bodies with short-lived, deterministic clock
// and DOM substitutes. This checks the wiring, not rendered or physical behaviour.
const code=file=>readFileSync(new URL('../web/'+file+'.js',import.meta.url),'utf8').replaceAll('\r','')
function fragment(file,start,end){
  const data=code(file),a=data.indexOf(start),b=data.indexOf(end,a+start.length)
  assert.ok(a>=0&&b>a,'review integration point '+start)
  return data.slice(a,b)
}
test('R8 review: corrupt JSON fields cannot prevent startup or masquerade as valid watches',()=>{
  const bad=[['c'],{toString:null}, {valueOf:'dust',toString:0},'__proto__','constructor',1,false,null]
  const rules=bad.map(field=>({...watch,field})).concat(watch)
  const saved=preferences(JSON.parse(JSON.stringify({rules})))
  assert.deepEqual(saved.rules,[watch])
  for(const field of bad)assert.equal(ruleOK({...watch,field}),false)
})
test('R8 review: impossible values neither trigger a watch nor create a false clear',()=>{
  for(const [field,v] of Object.entries({c:81,gust:-2,visibility:-1,precip:-0.01,dust:-2,uv:101,aqi:1.5})){
    const r=report(),rule={...watch,field,limit:1}
    for(const row of r.hours)row[field]=v
    const result=()=>watchForecast(r,r,city,rule,now)
    assert.equal(result().state,'unavailable',field)
    r.hours[3][field]=1
    assert.equal(result().state,'hit',field)
    assert.equal(result().count,1)
    assert.equal(result().partial,true)
    assert.equal(result().first.time,base+3*HOUR)
  }
  assert.equal(closestStep([base,base+HOUR],NaN,1),null)
})
test('R8 review: repeated 01:00 periods, wet episode and personal watch resolve to the correct offsets',()=>{
  const r=report()
  const stamps=windowStats(r,now).first
  assert.deepEqual(stamps,[Date.UTC(2026,10,1,5),Date.UTC(2026,10,1,6)])
  for(const ar of [true,false])for(const hour12 of [true,false]){
    const s={city,ar,hour12,rules:[watch]}
    const env={s,identity,criteria,watchForecast,...format(s)}
    const src=fragment('ui','function instant(','function watchSettings(')
    const {first,last,notice}=runInNewContext(src+';({first:instant(a),last:instant(b),notice:watchLine(r,null,now)})',
      {...env,a:stamps[0],b:stamps[1],r,now},{timeout:500})
    assert.notEqual(first,last)
    assert.ok(notice.includes(last))
    assert.ok(!notice.includes(first))
    if(!ar){assert.match(first,/GMT-4/);assert.match(last,/GMT-5/)}
  }
})
test('R8 review: tomorrow follows civil midnight across DST and the date line',()=>{
  for(const [zone,utc,tomorrow] of [
    ['America/New_York',Date.UTC(2026,10,1,4,30),'2026-11-02'],
    ['America/New_York',Date.UTC(2026,2,9,3,30),'2026-03-09'],
    ['Pacific/Kiritimati',Date.UTC(2026,11,31,10),'2027-01-02'],
    ['Asia/Kathmandu',Date.UTC(2026,11,31,18,15),'2027-01-02'],
    ['Pacific/Pago_Pago',Date.UTC(2027,0,1,10,59),'2027-01-01']
  ]){
    const a={...report(),location:{...city,zone},current:{time:utc},retrieved:utc,days:[{date:tomorrow,high:10}]}
    const b={...a,retrieved:utc+10,days:[{date:tomorrow,high:11}]}
    assert.equal(revision(a,b,utc+10).date,tomorrow)
    assert.equal(revision(a,b,utc+10).delta,1)
  }
})
test('R8 review: model change redraw is due at the older retrieval expiry even inside one UTC hour',()=>{
  const tick=fragment('lab','function tick(){','const watch=new ResizeObserver(')
  for(const [delta,expected] of [[1799999,0],[1800000,1],[1800001,1],[-1,1]]){
    let count=0
    const env={document:{hidden:false},stopped:false,Date:{now:()=>base+delta},draw:()=>count++,
      last:base+600000,previous:{retrieved:base},loaded:{models:{retrieved:base+600000}}}
    runInNewContext(tick+';tick()',env,{timeout:500})
    assert.equal(count,expected)
  }
})
test('R8 review: quality center hides negative ages and minute update refreshes visible age and city time',()=>{
  const node=()=>({children:[],dataset:{},append(n){this.children.push(n)},replaceChildren(){this.children=[]},setAttribute(){}})
  const root=node(),prior=globalThis.document,clock=Date.now
  let span
  try{
    globalThis.document={createElement:node}
    Date.now=()=>now-60000
    quality(root,false,city,report(),null)
    const card=root.children[0]
    const weather=()=>card.children[1].children[0]
    card.open=true;card.ontoggle()
    assert.ok(weather().children.some(n=>n.textContent==='Unavailable'))
    assert.ok(!weather().children.some(n=>n.textContent?.includes('Since retrieval')))
    Date.now=()=>now+60000;card.ontoggle()
    span=weather().children.find(n=>n.textContent?.includes('Since retrieval')).children[0]
    assert.equal(span.textContent,'1 min')
  }finally{
    Date.now=clock
    if(prior===undefined)delete globalThis.document
    else globalThis.document=prior
  }
  const s={favorites:[city],ar:false,city},cityClock={dataset:{index:0}}
  const at=now+120000
  const env={s,...format(s),clearing:false,locked:true,Date:{now:()=>at},page:'cities',lastMinute:0,lastAge:1,
    ageKey:()=>1,document:{hidden:false,querySelectorAll:q=>q==='.city-clock'?[cityClock]:[span]}}
  runInNewContext(fragment('ui','function tick(){','function boot(')+';tick()',env,{timeout:500})
  assert.equal(span.textContent,'2 min')
  assert.equal(cityClock.textContent,'Local time · '+format(s).when(at,city))
})