// Offline cross-check of the site, source reader and bundled GFS streams.
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {snapshot} from '../web/snapshot.js'
import {dataset} from '../docs/data/archive.js'
import {decodeAtlas,pointAt} from '../docs/atlas.js'
import {cities} from '../web/flowDraw.js'
import {places} from '../docs/places.js'

const read=file=>readFile(new URL('../'+file,import.meta.url))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
if(!['--verify','--planes'].includes(process.argv[2]))throw Error('Use --verify to compare the bundled files')
for(const f of ['flow.js','grib.js','region.js','Vazirmatn.ttf','Vazirmatn-OFL.txt']){
  assert.equal(digest(await read('docs/'+f)),digest(await read('web/'+f)),f)
}
const selected=cities.filter(([lat,lon])=>lat>=20&&lat<=44&&lon>=30&&lon<=62)
assert.equal(places.length,50)
assert.equal(JSON.stringify(selected)===JSON.stringify(places),true)
assert.equal(dataset.run,snapshot.run)
const streams=[]
for(const [i,f] of dataset.frames.entries()){
  const entry=snapshot.frames[i]
  const file='web/f'+String(f.lead).padStart(3,'0')+'.bin'
  const bytes=await read(file)
  assert.equal(digest(bytes),entry.sha)
  assert.equal(entry.lead,f.lead)
  assert.equal(entry.raw,f.length)
  const stream=bytes.subarray(0,f.length)
  assert.equal(digest(stream),entry.inputs[0])
  assert.equal(digest(stream),f.sha256)
  streams.push(stream)
}
const data=await read('docs/data/'+dataset.asset)
assert.equal(digest(Buffer.concat(streams)),digest(data))
const g=await decodeAtlas(dataset,data,Date.now())
if(process.argv[2]==='--planes'){
  const frames=g.times.map((time,i)=>{
    const planes=Object.fromEntries(Object.entries(g.fields).map(([k,list])=>{
      const bytes=Buffer.alloc(list[i].length*4)
      list[i].forEach((n,j)=>bytes.writeFloatLE(n,j*4))
      return [k,digest(bytes)]
    }))
    const locations=[[33.32,44.37],[44,30],[20,62],[30.51,47.78]]
    return {time,planes,points:locations.map(([lat,lon])=>pointAt(g,i,lat,lon))}
  })
  console.log(JSON.stringify({sha256:digest(data),frames}))
}else console.log({frames:g.times.length,grid:[g.nx,g.ny],fields:Object.keys(g.fields).length,sha256:digest(data)})
