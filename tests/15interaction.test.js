import {test} from 'node:test'
import assert from 'node:assert/strict'
import {HOUR,fogConflict} from '../web/domain.js'
import {format} from '../web/view.js'
import {watchForecast,hourlyRevision} from '../web/guide.js'
import {chartSeries} from '../web/charts.js'
import {advect,advance} from '../web/flow.js'
import {releaseRegionalCopy} from '../web/grid-data.js'

const now=Date.UTC(2026,10,1,4,15)
const loc={name:'Test',lat:40.7,lon:-74,zone:'America/New_York'}
const first=Date.UTC(2026,10,1,5)
const report=()=>({provider:'Open-Meteo',model:'best_match',location:loc,current:{time:now-900000},
  retrieved:now-1000,grid:[40.75,-74],elevation:9,hours:Array.from({length:6},(_,i)=>({
    time:first+i*HOUR,visibility:15860,code:45,c:17+i,gust:14,precip:0,pop:6,pm25:10}))})
test('R10 visibility conflicts are one-way, local and independent of rounded units',()=>{
  for(const code of [0,3,45,48,51,99,null,'45'])for(const visibility of [undefined,null,NaN,Infinity,0,999,1000,1000.1,15860,1e6,1e6+1,'5000']){
    const warning=[45,48].includes(code)&&[1000.1,15860,1e6].includes(visibility)
    const row=Object.freeze({code,visibility})
    assert.equal(fogConflict(row),warning)
    for(const ar of [true,false])for(const imperial of [true,false]){
      const f=format({ar,imperial,city:loc})
      assert.equal(f.rowName(row),warning?(ar?'تعارض · رمز ضباب':'Conflict · fog code'):f.conditionName(code))
    }
  }
})
test('R10 chart conflicts follow the city and UTC sample and preserve the original magnitude',()=>{
  const a=report(),b=report()
  b.location={...loc,name:'B',lat:40}
  b.hours[0].code=0
  b.hours[2].visibility=null
  const {lines}=chartSeries({mode:'compare',data:a,comparison:[b],period:6,now},'visibility')
  assert.equal(lines.length,2)
  assert.deepEqual(lines[1].conflicts,[false,true,false,true,true,true])
  assert.equal(lines[0].values[0],15.86)
  assert.equal(lines[1].values[2],null)
  assert.equal(a.hours[0].visibility,15860)
})
test('R10 uncertain visibility cannot reassure or trigger a watch',()=>{
  const data=report()
  const go=limit=>watchForecast(data,null,loc,{field:'visibility',limit,period:6},now)
  assert.equal(go(20000).state,'unavailable')
  assert.equal(go(500).state,'unavailable')
  data.hours[3].visibility=200
  assert.equal(go(500).count,1)
  assert.equal(go(500).partial,true)
})
test('R10 PM2.5 watch accepts measured units from the specified CAMS product only',()=>{
  const air={...report(),standard:'US AQI',model:'CAMS Global'}
  const go=r=>watchForecast(report(),r,loc,{field:'pm25',limit:10,period:6},now)
  assert.equal(go(report()).state,'unavailable')
  assert.equal(go(null).state,'unavailable')
  assert.equal(go(air).count,6)
  air.hours[0].pm25=null
  assert.equal(go(air).count,5)
  assert.equal(go(air).first.time,first+HOUR)
  assert.equal(go({...air,provider:'Other'}).state,'unavailable')
})
test('R10 distinguish both 01:00 forecasts across DST and do not compare misaligned revisions',()=>{
  const prev={...report(),retrieved:now-60000},cur=report()
  cur.hours[1].c=0
  const pair=hourlyRevision(prev,cur,now,first+HOUR)
  assert.deepEqual(pair.pair.map(x=>x.c),[18,0])
  assert.equal(hourlyRevision(prev,cur,now,first).pair[0].c,17)
  for(const patch of [{provider:'other'},{grid:[40,-74]},{grid:null},{location:{...loc,lat:39}},
    {location:{...loc,zone:'UTC'}},{model:'gfs_global'},{elevation:null},{elevation:9.01},{retrieved:cur.retrieved},
    {retrieved:now-24*HOUR},{hours:[]},{hours:[...prev.hours,prev.hours[0]]}]){
    assert.equal(hourlyRevision({...prev,...patch},cur,now,first),null)
  }
  prev.hours[0].precip=-.03
  cur.hours[0].pop=null
  assert.deepEqual(hourlyRevision(prev,cur,now,first).keys,['c','gust'])
  assert.equal(hourlyRevision(prev,cur,now,first+1),null)
  assert.equal(hourlyRevision(prev,cur,now+HOUR,first),null)
})
test('R10 transfer retires only the private copy, including repeated disposal',()=>{
  const a={fields:{u:[new Float32Array([2,3])],v:[new Float32Array([4,5])]}}
  const b=structuredClone(a)
  for(let i=0;i<2;i++)releaseRegionalCopy(b)
  for(const key of ['u','v']){
    assert.equal(b.fields[key][0].byteLength,ArrayBuffer.prototype.transfer?0:8)
    assert.equal(a.fields[key][0].byteLength,8)
  }
})
test('R10 reusable wind steps match midpoint integration on nonuniform fields',()=>{
  const grid={south:-70,north:70,west:-170,east:170,nx:2,ny:2}
  const frame={u:[2,4,6,8],v:[-7,2,-1,5]},out=new Float64Array(2)
  const interp=(f,y,x)=>{const a=(x+170)/340,b=(70-y)/140
    return (1-b)*(f[0]*(1-a)+a*f[1])+b*(f[2]*(1-a)+a*f[3])}
  const move=(y,x,my,mx,t)=>advance(y,x,interp(frame.u,my,mx),interp(frame.v,my,mx),t)
  for(let i=0;i<1000;i++){
    const y=-65+i*13%130,x=-160+i*43%320,t=i%100+1
    const mid=move(y,x,y,x,t/2),expected=move(y,x,...mid,t)
    assert.equal(advect(grid,frame,y,x,t,out),out)
    for(const k of [0,1])assert.ok(Math.abs(out[k]-expected[k])<1e-11)
  }
  assert.equal(advect(grid,frame,85,0,5,out),null)
})
