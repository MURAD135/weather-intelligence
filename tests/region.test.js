import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {snapshot} from '../web/snapshot.js'
import {hydro} from '../web/hydro-meta.js'
import {decodeFile,decodeSupplement,readGrid} from '../web/grid-data.js'
import {decodeHydro,geometry,joinFrames} from '../web/grib.js'
import {sample,frameAt,extreme,bearing} from '../web/flow.js'
import {layers,displayMetric} from '../web/flowDraw.js'
import {region} from '../web/region.js'

const sha=b=>createHash('sha256').update(b).digest('hex')
const bin=name=>readFileSync(new URL('../web/'+name+'.bin',import.meta.url))
const payload=bin('hydro')
const source=gunzipSync(payload,{maxOutputLength:2097152})
const close=(a,b,tol=1e-4)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b)

test('all grid frames and digests, bounded memory and chronological data',async()=>{
  const records=await decodeSupplement(payload)
  const frames=[]
  let total=payload.length,at=0
  for(const [i,meta] of snapshot.frames.entries()){
    const raw=bin('f'+String(meta.lead).padStart(3,'0'))
    total+=raw.length
    assert.equal(sha(raw.subarray(0,meta.raw)),meta.inputs[0])
    const other=hydro.inputs[i]
    assert.equal(sha(source.subarray(at,at+other.length)),other.sha)
    at+=other.length
    frames.push({...await decodeFile(raw,meta),...records[i]})
  }
  assert.equal(at,source.length)
  assert.ok(total<=4*1024**2)
  const g=joinFrames(snapshot.run,snapshot.leads,frames)
  assert.equal(Object.keys(layers).length,17)
  assert.equal(Object.keys(g.fields).length,18)
  assert.equal(Object.values(g.fields).flat().reduce((sum,f)=>sum+f.byteLength,0),11712168)
  for(const [i,d] of records.entries()){
    assert.equal(d.swe.filter(Number.isFinite).length,10018)
    assert.ok(d.rate.every(x=>x>=0)&&d.cin.every(x=>x<=.5))
    if(i)assert.ok(d.total.every((x,j)=>x>=records[i-1].total[j]))
  }
  assert.equal(g.times[12]-g.times[0],36*3600000)
  const last=frameAt(g,g.times.at(-1)), peak=extreme(g,last,'total')
  assert.deepEqual(peak,{lat:36.25,lon:34,value:84.0625})
  close(sample(g,last.total,peak.lat,peak.lon),peak.value)
  assert.equal(extreme(g,last,'cin').value,Math.min(...last.cin))
  assert.equal(extreme(g,last,'visibility').value,Math.min(...last.visibility))
  const mixed=frameAt(g,g.times[0]+3600000)
  close(mixed.u[500],(frames[0].u[500]*2+frames[1].u[500])/3)
  close(mixed.v[500],(frames[0].v[500]*2+frames[1].v[500])/3)
  assert.ok(Number.isFinite(bearing(mixed.u[500],mixed.v[500])))
})
test('NOAA supplemental planes agree with independent bitstream samples, surface mask, units and timing',async()=>{
  const d=await decodeSupplement(payload)
  assert.ok(Number.isNaN(d[0].swe[0]))
  assert.ok(Number.isNaN(sample(geometry,d[0].swe,44,30)))
  close(d[0].swe[433],70.216)
  close(d[0].rate[4276],2.46528)
  close(d[0].cin[9608],-159.03302)
  close(d[1].total[4408],27.25)
  close(d[4].rate[4971],5.29056)
  close(d[12].swe[433],69.712)
  close(d[12].cin[0],.239868)
  close(d[12].rate[4014],8.64576)
  assert.equal(displayMetric('rate',true)[0],'in/h')
  for(const k of ['swe','rate','total'])close(displayMetric(k,true)[1](25.4),1)
})
test('supplement rejects changed scan, bitmap, shifted accumulation origin and truncated end',()=>{
  const first=source.subarray(0,hydro.inputs[0].length)
  const decode=b=>decodeHydro(b,snapshot.run,9)
  for(const n of [108,169,170,first.length-2]){
    const copy=Buffer.from(first)
    copy[n]^=1
    assert.throws(()=>decode(copy))
  }
  let found=false
  for(let at=0;at<first.length;at+=first.readUInt32BE(at+12)){
    if(first[at+119]!==8||first.readUInt32BE(at+127)!==0)continue
    const copy=Buffer.from(first)
    copy.writeUInt32BE(1,at+127)
    copy.writeUInt32BE(8,at+158)
    assert.throws(()=>decode(copy))
    found=true
  }
  assert.ok(found)
})
test('compressed files fail closed on SHA mutation, oversize, missing bytes and invalid numeric content',async()=>{
  const raw=bin('f009'), meta=snapshot.frames[0]
  // MTIME is outside the DEFLATE stream and payload CRC. Gzip alone will accept this change.
  const changedHeader=Buffer.from(payload)
  changedHeader[4]^=1
  assert.deepEqual(gunzipSync(changedHeader),source)
  await assert.rejects(()=>decodeSupplement(changedHeader),/Invalid regional forecast/)
  const weatherHeader=Buffer.from(raw)
  weatherHeader[meta.raw+4]^=1
  await assert.rejects(()=>decodeFile(weatherHeader,meta),/Invalid regional forecast/)
  for(const f of [raw,payload]){
    for(let i=0;i<33;i++){
      const b=Buffer.from(f)
      b[(i*104729)%b.length]^=1<<(i%8)
      await assert.rejects(()=>f===raw?decodeFile(b,meta):decodeSupplement(b))
    }
  }
  const head=raw.subarray(0,meta.raw)
  const chemistry=gunzipSync(raw.subarray(meta.raw))
  for(const n of [1,chemistry.length-1,chemistry.length+1,2097152]){
    const bad=Buffer.concat([head,gzipSync(Buffer.alloc(n))])
    await assert.rejects(()=>decodeFile(bad,{...meta,sha:sha(bad)}))
  }
  chemistry.writeFloatLE(NaN,1000)
  const bad=Buffer.concat([head,gzipSync(chemistry)])
  await assert.rejects(()=>decodeFile(bad,{...meta,sha:sha(bad)}))
  await assert.rejects(()=>readGrid(AbortSignal.abort()))
})
test('regional paths are numeric only, within crop, and retain disjoint linework',()=>{
  assert.equal(Object.keys(region).length,7)
  for(const path of Object.values(region)){
    assert.doesNotMatch(path,/[^0-9MZ ,\-]/)
    assert.ok(path.split('M').length>15)
    for(const [,x,y] of path.matchAll(/(-?\d+),(-?\d+)/g)){
      assert.ok(+x>=-1000 && +x<=33000 && +y>=-1000 && +y<=25000)
    }
  }
  assert.ok(JSON.stringify(region).length<400000)
})
