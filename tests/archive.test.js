import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {snapshot} from '../web/snapshot.js'
import {HOUR} from '../web/domain.js'
import {evaluate,validateForecast,normalize,observations,extract,model,stations,baseline,directionError} from '../science/archive.js'

const issue=Date.UTC(2026,11,14),archived=issue+9*HOUR,valid=issue+12*HOUR,now=valid+HOUR
const digest='a'.repeat(64)
const forecast=()=>({format:'forecast/1',issue,model,stations,archived,baselineSha256:digest,
  frames:[{lead:12,sha:digest}],rows:stations.map(({id})=>({id,leadHours:12,valid,c:19,kmh:36,direction:350}))})
function report(observed=valid,n=0){
  const {id,lat,lon,elevationM:elev}=stations[n]
  const ts=new Date(observed).toISOString().replace(/[-:T]/g,'').slice(6,12)
  return {icaoId:id,lat,lon,elev,metarType:'METAR',temp:17,wspd:20,wdir:10,qcField:16,
    obsTime:observed/1000,receiptTime:new Date(observed+60000).toISOString(),
    rawOb:'METAR '+id+' '+ts+'Z 01020KT',reportTime:new Date(valid).toISOString()}
}
test('extract verified instantaneous frame and reject even a modified chemistry tail or guessed split',()=>{
  const frame=snapshot.frames.find(x=>x.lead===12)
  const bytes=readFileSync(new URL('../web/f012.bin',import.meta.url))
  const values=extract(bytes,snapshot.run,frame)
  assert.equal(values.length,6)
  assert.ok(values.every(r=>r.valid===snapshot.run+12*HOUR&&Number.isFinite(r.c)))
  assert.throws(()=>extract(bytes,snapshot.run,{...frame,raw:frame.raw-1}))
  bytes[bytes.length-1]^=1
  assert.throws(()=>extract(bytes,snapshot.run,frame))
})
test('one hour guard including boundary, target uniqueness and geography cannot be bypassed',()=>{
  assert.ok(validateForecast({...forecast(),archived:valid-HOUR}))
  for(const mutate of [
    f=>f.archived=valid-HOUR+1,f=>f.archived=issue-1,f=>f.rows[1].id=f.rows[0].id,
    f=>f.rows[1].valid+=1,f=>f.rows.pop(),f=>f.frames[0].sha='invalid',
    f=>f.stations[0].lat+=1,f=>f.rows[1].c=NaN,f=>f.rows[1].direction=null
  ]){
    const f=structuredClone(forecast())
    mutate(f)
    assert.throws(()=>evaluate(f,[],[],now))
  }
})
test('receipt, observed timestamp, raw day and station metadata validated, knots and calm handled',()=>{
  const r=report()
  assert.equal(normalize(r,now).kmh,37.04)
  for(const bad of [{temp:null},{qcField:null},{wspd:undefined},{rawOb:'METAR ORBI 151200Z'},
    {lat:33.4},{icaoId:'NONE'},{receiptTime:'bad'},{metarType:'SPECI'},{obsTime:now/1000+60}])
    assert.throws(()=>normalize({...r,...bad},now))
  for(const v of [{wdir:'VRB'},{wspd:0},{rawOb:r.rawOb+' 360V100'}])
    assert.equal(normalize({...r,...v},now).direction,null)
  assert.equal(observations([r,null,{}],now).rejected,2)
})
test('no hindsight, no nominal-hour substitution, no duplicate or receipt-time substitution',()=>{
  const f=forecast(), o=normalize(report(),now)
  const early=normalize(report(valid-10*60000),now)
  assert.equal(evaluate(f,[],[early],now).paired,0)
  assert.equal(evaluate(f,[],[o,o],now).paired,0)
  assert.equal(evaluate(f,[],[{...o,received:archived}],now).paired,0)
  assert.throws(()=>evaluate(f,[],[o],valid))
  assert.throws(()=>baseline([o],archived))
  const pending=evaluate(f,[],[],archived)
  assert.deepEqual([pending.paired,pending.pending,pending.groups.length],[0,6,0])
})
test('paired temperature, wind and persistence labels are separated by station, lead and QC',()=>{
  const initial=normalize(report(archived-HOUR),archived)
  const observed=normalize(report(),now)
  const scored=evaluate(forecast(),[initial],[observed],now)
  const {forecast:f,persistence:p,qcField,id,leadHours}=scored.groups[0]
  assert.deepEqual([scored.pending,scored.missing,scored.paired,scored.probabilityMetrics],[0,5,1,null])
  assert.deepEqual([id,leadHours,qcField],['ORBI',12,16])
  assert.deepEqual([f.temperatureMaeC,f.rmseC,f.biasC,f.windMaeKmh,f.directionMaeDeg],[2,2,2,1.04,20])
  assert.deepEqual([f.hits,f.pod,f.falseAlarmRatio,f.csi],[1,1,0,1])
  assert.equal(p.rmseC,0)
  assert.equal(directionError(359,1),2)
  assert.equal(directionError(180,0),180)
  assert.equal(directionError(null,1),null)
})
test('false alarms, missing persistence and empty event denominators stay distinct',()=>{
  const o=normalize({...report(),wspd:0},now)
  const group=evaluate(forecast(),[],[o],now).groups[0]
  const f=group.forecast
  assert.equal(group.persistence,null)
  assert.deepEqual([f.falseAlarms,f.falseAlarmRatio,f.csi,f.pod,f.directionMaeDeg],[1,1,0,null,null])
  const dry=forecast()
  dry.rows[0].kmh=30
  const result=evaluate(dry,[],[o],now).groups[0].forecast
  assert.deepEqual([result.csi,result.pod,result.falseAlarmRatio],[null,null,null])
})
