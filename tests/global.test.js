import test from 'node:test'
import assert from 'node:assert/strict'
import {HOUR} from '../web/domain.js'
import {sites,sha,json,productIds,slots,modelPoint,freeze,validate,persistence,decodeReports,normalizeMetar} from '../science/global.js'
import {assessment,calendar,observationWindow} from '../science/global-score.js'

// Fully synthetic. No live requests, no access to the captured evaluation cohort.
const base=Date.UTC(2026,11,14,10),archived=base+1200000
const times=slots(archived),first=times[0],last=times.at(-1)
function source(id,t=archived-1000){
  return {retrieved:t,httpDate:t-500,sha256:sha(String(id))}
}
function metar(s=sites[0],observed=base){
  const stamp=new Date(observed).toISOString().replace(/[-:T]/g,'').slice(6,12)+'Z'
  return {icaoId:s.id,metarType:'METAR',obsTime:observed/1000,reportTime:new Date(observed+HOUR).toISOString(),
    receiptTime:new Date(observed+60000).toISOString(),temp:10,wspd:10,wdir:340,qcField:0,lat:s.lat,lon:s.lon,elev:s.elevationM,
    rawOb:'METAR '+s.id+' '+stamp+' AUTO 34010G15KT 9999 BKN040 10/05 Q1013'}
}
function wire(s){
  const time=Array.from({length:49},(_,i)=>base/1000+i*3600)
  const hourly={time},hourly_units={time:'unixtime'}
  for(const [i,id] of productIds.entries()){
    for(const [field,unit,value] of [['temperature_2m','°C',10+i],['wind_speed_10m','km/h',18.52],
      ['precipitation','mm',0],['precipitation_probability','%',10]]){
      hourly[field+'_'+id]=time.map(()=>value)
      hourly_units[field+'_'+id]=unit
    }
  }
  return {hourly,hourly_units,timezone:'GMT',utc_offset_seconds:0,latitude:s.lat,longitude:s.lon,elevation:s.elevationM}
}
function fixture(){
  const b=persistence(decodeReports(sites.map(s=>metar(s)),source('metar',archived-30000)))
  const f=freeze(sites.map(s=>modelPoint(s,wire(s),source(s.id),times)),b,archived)
  return {f,b}
}
function reference(s=sites[0],observed=first,hours=1){
  return decodeReports([{...metar(s,observed),temp:12,qcField:16}],source('obs',observed+hours*HOUR))
}

test('global exact METAR time and coded speed control matching, variable direction is not archived',()=>{
  const raw=metar()
  const r=normalizeMetar({...raw,rawOb:raw.rawOb.replace('9999','270V040 9999')},archived)
  assert.equal(r.observed,base)
  assert.equal(r.kt,10)
  assert.equal(r.kmh,18.52)
  assert.equal(r.variable,true)
  assert.equal('direction' in r,false)
  assert.equal(normalizeMetar({...raw,rawOb:raw.rawOb.replace('34010G15KT','VRB10KT'),wdir:'VRB'},archived).variable,true)
  for(const invalid of [{obsTime:base/1000-60},{lat:null},{metarType:'SPECI'},{qcField:null},{temp:null},
    {wspd:15},{rawOb:raw.rawOb.replace('KT','MPS')},{rawOb:raw.rawOb.replace('1000Z','1100Z')}]){
    assert.throws(()=>normalizeMetar({...raw,...invalid},archived))
  }
})
test('global reports exclude ambiguous corrections, off-hour and truncated cohorts',()=>{
  const other=metar(sites[1],base-60000)
  const batch=decodeReports([metar(),metar(),other],source('obs'))
  assert.deepEqual(batch.rows,[])
  assert.equal(batch.excluded.ambiguous,2)
  assert.equal(batch.excluded['not exact hour'],1)
  assert.throws(()=>persistence(batch))
  assert.throws(()=>decodeReports(Array(400).fill(metar()),source('obs')))
})
test('global snapshot requires all 384 product records and specific UTC units and point',()=>{
  const {f}=fixture()
  assert.equal(f.points.flatMap(p=>p.rows).flatMap(r=>Object.keys(r.forecast)).length,384)
  assert.equal(f.issueTime,null)
  assert.equal(f.targets[0].horizonMs,first-archived)
  assert.ok(first>=archived+2*HOUR&&last<=archived+36*HOUR)
  const s=sites[0]
  for(const mutate of [r=>r.hourly.time[1]++,r=>r.utc_offset_seconds=3600,r=>r.latitude+=0.5,
    r=>r.hourly_units.wind_speed_10m_icon_global='mph',r=>r.hourly.precipitation_ecmwf_ifs025[3]=null,
    r=>delete r.hourly.precipitation_probability_gfs_global]){
    const raw=wire(s)
    mutate(raw)
    assert.throws(()=>modelPoint(s,raw,source('failed'),times))
  }
})
test('global capture rejects timing leaks even if the persistence digest is recomputed',()=>{
  for(const change of [
    (f,b)=>b.rows[0].received=first,
    (f,b)=>b.rows[1].observed=first,
    (f,b)=>b.rows[0].observed=base-2*HOUR,
    f=>f.archived=first-HOUR,
    f=>f.issueTime=base,
    f=>f.points[0].source.retrieved=first,
    f=>f.points[1].source=f.points[0].source,
    f=>f.points[0].rows[0].valid+=HOUR,
    f=>f.points[0].rows[0].forecast.icon_global.kmh=null,
    f=>f.points[0].rows.pop()
  ]){
    const {f,b}=fixture()
    change(f,b)
    f.baselineSha256=sha(json(b))
    assert.throws(()=>validate(f,b))
  }
  const {f,b}=fixture()
  b.rows[0].c++
  assert.throws(()=>validate(f,b),/fingerprint/)
})
test('negative precipitation is excluded across all products, never converted to zero or left in the cohort',()=>{
  const {f,b}=fixture(),s=sites[2],raw=wire(s)
  const get=()=>modelPoint(s,raw,source(s.id),times)
  const mm=raw.hourly.precipitation_ecmwf_ifs025
  mm[46]=-0.03
  assert.equal(get().rows.length,8)
  mm[3]=-0.03
  f.points[2]=get()
  const filtered=freeze(f.points,b,archived)
  assert.equal(raw.hourly.precipitation_ecmwf_ifs025[3],-0.03)
  assert.equal(filtered.points[2].rejected.length,2)
  assert.equal(filtered.targets.length,7)
  assert.ok(filtered.points.every(p=>p.rows.length===7&&p.rows[0].valid===times[1]))
  for(const i of [5,8,11])mm[i]=-0.03
  f.points[2]=get()
  assert.throws(()=>freeze(f.points,b,archived),/insufficient/)
})
test('global observations wait for the full one-hour guard and never overlap target partitions',()=>{
  const {f,b}=fixture()
  assert.throws(()=>observationWindow(f,first+HOUR-1))
  assert.deepEqual(observationWindow(f,first+HOUR)[0].targets,[first])
  const plan=observationWindow(f,last+HOUR)
  assert.deepEqual(plan.flatMap(w=>w.targets),times)
  assert.ok(plan.every(w=>w.hours<=11&&w.end<=last+HOUR))
  const pending=assessment(f,b,[],archived)
  assert.equal(pending.pending,96)
  assert.equal(pending.matched,0)
  assert.deepEqual(pending.models,{})
  const miss=assessment(f,b,[],first+HOUR)
  assert.equal(miss.missing.length,12)
  assert.deepEqual(miss.models,{})
})
test('global reference rejects off-target, pre-capture receipt, duplicate and premature observations',()=>{
  const {f,b}=fixture(),now=first+HOUR,r=reference()
  const leakage=structuredClone(r)
  leakage.rows[0].received=archived
  for(const batches of [[r,r],[leakage],[reference(sites[0],first-HOUR)],[reference(sites[0],first,0.5)]]){
    assert.throws(()=>assessment(f,b,batches,now))
  }
  assert.throws(()=>assessment(f,b,[r],now-1))
})
test('global scores compare identical valid rows against persistence and stratify both hemispheres',()=>{
  const {f,b}=fixture(),now=last+HOUR
  const result=assessment(f,b,[reference(),reference(sites[6],last),reference(sites[9],times[5])],now)
  assert.equal(result.matched,3)
  assert.equal(result.missing.length,93)
  assert.deepEqual(Object.keys(result.models),productIds)
  for(const [i,id] of productIds.entries()){
    const m=result.models[id]
    assert.equal(m.all.n,3)
    assert.equal(m.all.c.forecast.mae,Math.abs(i-2))
    assert.equal(m.all.c.forecast.rmse,Math.abs(i-2))
    assert.equal(m.all.c.forecast.bias,i-2)
    assert.equal(m.all.c.persistence.mae,2)
    assert.equal(m.all.kmh.forecast.mae,0)
    assert.equal(m.all.windAtLeast36Kmh.forecast.pod,null)
    assert.equal(m.qualityCode[16].n,3)
    assert.equal(m.baselineQuality[0].n,3)
    assert.equal(m.site.ORBI.n,1)
    assert.equal(m.season['S-summer'].n,1)
    assert.equal(m.season['N-winter'].n,1)
    assert.equal(m.season['equatorial-DJF'].n,1)
    assert.equal(m.decisionWindow['24-36h'].n,1)
    assert.equal(m.decisionWindow['2-<6h'].n,1)
    assert.equal(m.all.pop,undefined)
  }
  assert.equal(calendar(-30,Date.UTC(2026,5,2)),'S-winter')
})
test('global observation windows bind every station/time, including a request crossing a maturity boundary',()=>{
  const {f,b}=fixture()
  const windows=observationWindow(f,last+HOUR)
  const batches=windows.map(w=>({...decodeReports(w.targets.map(t=>metar(sites[0],t)),source(w.end,last+HOUR)),...w}))
  assert.equal(assessment(f,b,batches,last+HOUR).matched,times.length)
  const early={...reference(sites[1],first,4),...observationWindow(f,first+HOUR)[0]}
  assert.equal(assessment(f,b,[early],first+4*HOUR).matched,1)
  batches[0].rows.push(batches[1].rows[0])
  batches[0].receivedCount++
  assert.throws(()=>assessment(f,b,batches,last+HOUR),/unmatched/)
})
test('global 36 km/h inclusive event uses scalar speed, with one hit, miss, false alarm and correct negative',()=>{
  const {f,b}=fixture(),now=first+HOUR
  const refs=sites.slice(0,4).map((s,i)=>{
    const r=metar(s,first)
    if(i<2){r.wspd=20;r.rawOb=r.rawOb.replace('34010G15KT','34020KT')}
    if(i%2===0)f.points[i].rows[0].forecast.icon_global.kmh=36
    return r
  })
  const result=assessment(f,b,[decodeReports(refs,source('event',now))],now)
  const {forecast,persistence}=result.models.icon_global.all.windAtLeast36Kmh
  assert.deepEqual(forecast,{hits:1,misses:1,falseAlarms:1,correctNegatives:1,pod:.5,far:.5,csi:.33333})
  assert.equal(persistence.misses,2)
  assert.equal(persistence.far,null)
})
