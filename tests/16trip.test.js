import test from 'node:test'
import assert from 'node:assert/strict'
import {decodeTrip,tripURL} from '../web/trip.js'

// All times are literal UTC examples. The second stop lies exactly at the
// 23:30 tie on New Year's Eve. Arrival and the selected sample must differ.
const t=s=>Date.parse(s+'Z')
const anchor=t('2026-12-31T22:13')
const stops=[
  {lat:33.32,lon:44.37,name:'Point 1',zone:'GMT',eta:t('2026-12-31T23:15'),distance:0},
  {lat:33.47,lon:44.37,name:'Point 2',zone:'GMT',eta:t('2026-12-31T23:30'),distance:16.68}
]
const dates=['2026-12-31T22:00','2026-12-31T23:00','2027-01-01T00:00','2027-01-01T01:00','2027-01-01T02:00','2027-01-01T03:00']
const fixtures=()=>stops.map(({lat,lon},i)=>({
  latitude:lat+.001,longitude:lon-.001,location_id:i,timezone:'GMT',timezone_abbreviation:'GMT',utc_offset_seconds:0,elevation:15+i,
  hourly_units:{time:'unixtime',temperature_2m:'°C',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',precipitation:'mm'},
  hourly:{time:dates.map(d=>t(d)/1000),temperature_2m:i?[7,8,9,10,null,12]:[1,2,3,4,5,6],
    wind_speed_10m:[2,3,5,6,7,8],wind_gusts_10m:[9,14,6,10,20,13],precipitation:[0,0,1.2,-.01,null,0]}
}))
test('Trip delay shifts every ETA across midnight and keeps the exact half-hour tie forward',()=>{
  const raw=fixtures(),before=structuredClone({stops,raw})
  const rows=decodeTrip(raw,stops,anchor,1)
  assert.deepEqual(rows.map(r=>r.eta),[t('2027-01-01T00:15'),t('2027-01-01T00:30')])
  assert.deepEqual(rows.map(r=>r.time),[t('2027-01-01T00:00'),t('2027-01-01T01:00')])
  assert.deepEqual(rows.map(r=>r.reading.c),[3,10])
  assert.deepEqual(rows.map(r=>r.reading.gust),[6,10])
  assert.deepEqual(rows.map(r=>r.distance),[0,16.68])
  assert.deepEqual({stops,raw},before)
  assert.equal(tripURL(rows),tripURL(stops))
  assert.equal(decodeTrip(raw,stops,anchor,0)[1].reading.c,9)
})
test('Trip comparisons retain a valid zero and withhold only the malformed or missing amount for that slot',()=>{
  const raw=fixtures()
  const selected=[1,2,3].map(delta=>decodeTrip(raw,stops,anchor,delta)[1])
  assert.deepEqual(selected.map(s=>s.reading.precip),[null,null,0])
  assert.deepEqual(selected.map(s=>s.precipInvalid),[true,false,false])
  assert.deepEqual(selected.map(s=>s.reading.c),[10,null,12])
  assert.deepEqual(selected.map(s=>s.reading.wind),[6,7,8])
  assert.equal(raw[1].hourly.precipitation[3],-.01)
})
test('A shortened trip forecast does not backfill a later stop with its last earlier reading',()=>{
  const raw=fixtures()
  for(const column of Object.values(raw[1].hourly))column.pop()
  const [a,b]=decodeTrip(raw,stops,anchor,3)
  assert.equal(a.reading.c,5)
  assert.equal(b.reading,null)
  assert.equal(b.time,t('2027-01-01T03:00'))
  assert.equal(b.precipInvalid,false)
})
test('Route delay rejects fractional hours, type coercion and requests outside the three offered alternatives',()=>{
  for(const invalid of [NaN,Infinity,-1,.5,1.5,3.1,4,48,'1',null,false,[],{}])
    assert.throws(()=>decodeTrip(fixtures(),stops,anchor,invalid),/delay/)
})
test('Last arrival, not departure, enforces the original 48-hour horizon before rounding',()=>{
  const edge=structuredClone(stops)
  edge[1].eta=t('2027-01-02T21:00')
  assert.equal(decodeTrip(fixtures(),edge,anchor,1)[1].eta,t('2027-01-02T22:00'))
  edge[1].eta++
  assert.throws(()=>decodeTrip(fixtures(),edge,anchor,1),/horizon/)
  edge[1].eta=NaN
  assert.throws(()=>decodeTrip(fixtures(),edge,anchor,1))
})
test('Trip hour comparison samples without interpolation on either side of the nearest-hour boundary',()=>{
  const original=structuredClone(stops),raw=fixtures()
  for(const [skew,time,amount] of [[-1,'2027-01-01T01:00',null],[0,'2027-01-01T02:00',null],[1,'2027-01-01T02:00',null]]){
    original[1].eta=stops[1].eta+skew
    const row=decodeTrip(raw,original,anchor,2)[1]
    assert.equal(row.time,t(time))
    assert.equal(row.reading.precip,amount)
    assert.equal(row.precipInvalid,skew<0)
    assert.equal(row.reading.gust,skew<0?10:20)
  }
})
test('Trip UTC alternatives preserve all point identities and hourly fields over a 49-slot forecast',()=>{
  const raw=fixtures(),begin=t('2026-12-31T22:00')
  for(const [j,r] of raw.entries()){
    const column=fn=>Array.from({length:49},(_,k)=>fn(k))
    r.hourly={time:column(k=>begin/1000+3600*k),temperature_2m:column(k=>k-j),wind_speed_10m:column(k=>k+j),
      wind_gusts_10m:column(k=>50+k+j),precipitation:column(k=>k%4===0?null:k%4===1?0:k%4===2?k*.1:-1)}
  }
  let samples=0
  for(let h=2;h<45;h++)for(const minute of [0,1,29,30,31,59])for(const change of [1,2,3]){
    const eta=begin+(h*60+minute)*60000
    const row=decodeTrip(raw,[stops[0],{...stops[1],eta}],anchor,change)[1]
    const expected=h+change+(minute>=30?1:0)
    assert.equal(row.time,begin+expected*3600000)
    assert.equal(row.reading.time,row.time)
    assert.equal(row.reading.c,expected-1)
    assert.equal(row.reading.gust,51+expected)
    assert.equal(row.precipInvalid,expected%4===3)
    assert.equal(row.reading.precip,[null,0,expected*.1,null][expected%4])
    samples++
  }
  assert.equal(samples,774)
})
