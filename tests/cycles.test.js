import {layerTitle} from '../web/provenance.js'
import {mapLayers} from '../web/flowDraw.js'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {seed} from '../web/seed.js'
import {assemble,decode,digest,hour,stamp,validate} from '../web/cycles.js'
import {candidates} from '../web/updates.js'
import {valueAt,frameAt,bearing,sample} from '../web/flow.js'
import {displayMetric} from '../web/flowDraw.js'
const rows=seed.map(f=>({...f,bytes:readFileSync(new URL('../web/world'+f.lead+'.bin',import.meta.url))}))
const grid=await assemble(rows,'W'),run=rows[0].run
test('world registration and entire date-line seam agree for 5430 pairs',()=>{
  assert.equal(stamp(run),'2026121406')
  assert.deepEqual(grid.times,[6,9,12,15,18].map(h=>run+h*hour))
  assert.deepEqual(Object.keys(grid.fields).sort(),['c','humidity','pressure','skin','u','v'])
  for(const frames of Object.values(grid.fields))for(const a of frames)for(let i=0;i<181;i++){
    assert.equal(a[i*361],a[i*361+360])
    assert(Number.isFinite(a[i*361]))
  }
  assert(Number.isNaN(sample(grid,grid.fields.c[0],90.001,0)))
})
test('independent Python Baghdad lookup, speed conversion, north row and temporal weights',()=>{
  const f=frameAt(grid,grid.times[0]),point=[33.341,44.401]
  assert(Math.abs(valueAt(grid,f,'c',...point)-17.2299882714)<1e-6)
  assert(Math.abs(displayMetric('wind',false)[1](valueAt(grid,f,'wind',...point))-12.839672254)<1e-6)
  assert.equal(valueAt(grid,f,'c',90,-180),-31.524335861206055)
  const m=frameAt(grid,grid.times[0]+hour)
  for(let i=0;i<grid.nx*grid.ny;i+=139)assert(Math.abs(m.u[i]-(2*f.u[i]+grid.fields.u[1][i])/3)<1e-5)
  assert(Number.isNaN(bearing(0,0)))
})
test('no promotion on truncated, duplicate, reordered, mixed generation or missing forecast',async()=>{
  for(const broken of [rows.slice(0,4),[rows[1],...rows.slice(1)],rows.slice().reverse(),rows.map((r,i)=>i===3?{...r,run:run-6*hour}:r)]){
    await assert.rejects(assemble(broken,'W'))
  }
  await assert.rejects(assemble(rows,'850'))
  await assert.rejects(assemble(rows,'R'))
  assert.equal(grid.run,run)
})
test('critical GRIB header mutations fail despite new transport digest',async()=>{
  for(const i of [0,7,15,20,22,25,26,30,32,43,51,67,83,91,108,116,119,122,130,131,147,152,169,174,rows[0].bytes.length-1]){
    const bytes=Buffer.from(rows[0].bytes);bytes[i]^=1
    await assert.rejects(validate({...rows[0],bytes,hash:await digest(bytes)},'W',run,6),'accepted '+i)
  }
  const bytes=Buffer.from(rows[0].bytes);bytes[175]^=1
  await assert.rejects(validate({...rows[0],bytes},'W',run,6))
  bytes[175]^=1;bytes[200]^=1
  await assert.rejects(validate({...rows[0],bytes},'W',run,6))
})
test('bounded parser rejects malformed and random truncation, stamps never move back',()=>{
  for(let n=0;n<120;n++)assert.throws(()=>decode(rows[0].bytes.subarray(0,(n*73571)%rows[0].bytes.length),'W',run,6))
  assert.deepEqual(candidates(run+hour,run),[])
  assert.deepEqual(candidates(run+6*hour,run),[run+6*hour])
  assert.deepEqual(candidates(run+13*hour,run),[run+12*hour,run+6*hour])
})
test('actual UI declares unavailable pressure cells and does not label upper winds as 10 m',()=>{
  const s=readFileSync(new URL('../web/explorer.js',import.meta.url),'utf8')
  const shared=readFileSync(new URL('../web/provenance.js',import.meta.url),'utf8')
  const quality=readFileSync(new URL('../web/quality.js',import.meta.url),'utf8')
  assert(s.includes('layerTitle(k,grid.upper,ar,layers[k])'))
  assert(shared.includes("upper&&field==='wind'")&&shared.includes("upper&&field==='c'"))
  assert(quality.includes('layerTitle(k,')&&quality.includes('.test(id),ar,mapLayers[k])'))
  for(const [k,en,ar] of [['wind','Wind','الرياح'],['c','Temperature','الحرارة']]){
    assert.equal(layerTitle(k,true,false,mapLayers[k]),en)
    assert.equal(layerTitle(k,true,true,mapLayers[k]),ar)
    for(const lang of [false,true])assert.equal(layerTitle(k,false,lang,mapLayers[k]),mapLayers[k][lang?0:1])
  }
  assert(s.includes("info.requested==='webgl2'&&info.active!=='webgl2'"))
  assert(s.includes("grid.profile&&!grid.upper"))
})
