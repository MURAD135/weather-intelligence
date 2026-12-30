import {snapshot} from './snapshot.js'
import {hydro} from './hydro-meta.js'
import {decodeFrame,decodeHydro,geometry,joinFrames} from './grib.js'

function check(valid){if(!valid)throw Error('Invalid regional forecast')}
async function verify(bytes,sha){
  check(bytes instanceof Uint8Array && bytes.length<=524288)
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  check(Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')===sha)
}
async function bounded(stream,limit,exact=false){
  check(Number.isSafeInteger(limit)&&limit>0&&limit<=2097152)
  const data=new Uint8Array(limit)
  const reader=stream.getReader()
  let offset=0
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      check(offset+value.length<=data.length)
      data.set(value,offset)
      offset+=value.length
    }
  }finally{await reader.cancel()}
  check(!exact||offset===limit)
  return data.subarray(0,offset)
}
function inflate(bytes,size){
  return bounded(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),size,true)
}
export async function decodeFile(bytes,frame){
  await verify(bytes,frame.sha)
  check(frame.raw<bytes.length)
  const fields=decodeFrame(bytes.subarray(0,frame.raw),snapshot.run,frame.lead)
  const size=geometry.nx*geometry.ny
  const data=await inflate(bytes.subarray(frame.raw),3*size*4)
  const view=new DataView(data.buffer)
  let i=0
  for(const key of ['dust','pm25','pm10']){
    const values=fields[key]=new Float32Array(size)
    for(let j=0;j<size;j++,i+=4){
      const x=view.getFloat32(i,true)
      check(Number.isFinite(x)&&x>=0&&x<=100000)
      values[j]=x
    }
  }
  return fields
}
export async function decodeSupplement(bytes){
  check(hydro.run===snapshot.run&&hydro.inputs.length===snapshot.leads.length)
  await verify(bytes,hydro.sha)
  const raw=await inflate(bytes,hydro.inputs.reduce((acc,m)=>acc+m.length,0))
  let offset=0
  return hydro.inputs.map(({lead,length},i)=>{
    check(lead===snapshot.leads[i])
    const chunk=raw.subarray(offset,offset+length)
    offset+=length
    return decodeHydro(chunk,hydro.run,lead)
  })
}
async function asset(name,signal){
  const url=new URL('./'+name+'.bin',import.meta.url)
  const r=await fetch(url,{signal,mode:'same-origin',credentials:'omit',redirect:'error'})
  check(r.ok && Number(r.headers.get('content-length'))<=524288)
  return bounded(r.body,524288)
}
export async function readGrid(signal){
  const frames=[]
  check(snapshot.frames.length===snapshot.leads.length && snapshot.frames.length<=13)
  const extra=await decodeSupplement(await asset('hydro',signal))
  for(const frame of snapshot.frames){
    signal?.throwIfAborted()
    check(frame.lead===snapshot.leads[frames.length]&&Number.isInteger(frame.lead))
    const buf=await asset('f'+String(frame.lead).padStart(3,'0'),signal)
    frames.push({...await decodeFile(buf,frame),...extra[frames.length]})
  }
  return joinFrames(snapshot.run,snapshot.leads,frames)
}
export async function loadGrid(signal){
  signal.throwIfAborted()
  let worker,onAbort
  try{
    return await new Promise((resolve,reject)=>{
      worker=new Worker(new URL('./grid-worker.js',import.meta.url),{type:'module'})
      onAbort=()=>reject(signal.reason)
      signal.addEventListener('abort',onAbort,{once:true})
      worker.onmessage=e=>e.data?.fields?resolve(e.data):reject(Error('regional data'))
      worker.onerror=()=>reject(Error('worker unavailable'))
    })
  }catch(e){
    signal.throwIfAborted()
    if(e.message==='regional data')throw e
    return readGrid(signal)
  }finally{
    if(onAbort)signal.removeEventListener('abort',onAbort)
    worker?.terminate()
  }
}

// Opt-in diagnostic only. The live atlas has different run and freshness rules.
// Pin the shipped manifest, including the individual frame and supplement digests.
const manifest=()=>JSON.stringify([geometry,snapshot,hydro])
const shipped=manifest()
const idleMs=90000
let bundled=null

export function clearBundledGrid(){
  const old=bundled
  bundled=null
  if(!old)return
  clearTimeout(old.timer)
  old.control.abort()
}
function checkManifest(){
  if(manifest()!==shipped){
    clearBundledGrid()
    check(false)
  }
}
function checkBundle(grid){
  // readGrid (also in the worker) already checked SHA-256 and decoded GRIB.
  // Check the returned object against this realm's fixed snapshot before reuse.
  const n=snapshot.leads.length
  const keys='msl visibility gust skin c dew humidity u v cape cloud swe rate total cin dust pm25 pm10'.split(' ')
  check(n===13&&hydro.run===snapshot.run&&grid.run===snapshot.run&&grid.source==='NOAA · GFS 0.25°')
  check(Object.keys(grid).length===10&&Object.entries(geometry).every(([k,v])=>grid[k]===v))
  check(Array.isArray(grid.times)&&grid.times.length===n&&
    snapshot.leads.every((lead,i)=>grid.times[i]===grid.run+lead*3600000))
  check(Object.keys(grid.fields).length===keys.length)
  for(const k of keys){
    const series=grid.fields[k]
    check(Array.isArray(series)&&series.length===n)
    for(const values of series){
      check(values instanceof Float32Array&&values.length===geometry.nx*geometry.ny&&
        values.buffer instanceof ArrayBuffer&&values.byteLength===values.buffer.byteLength)
    }
  }
}
function startBundle(){
  const control=new AbortController()
  const entry={control,waiters:0,timer:null,expires:null}
  bundled=entry
  entry.ready=loadGrid(control.signal).then(grid=>{
    control.signal.throwIfAborted()
    checkManifest()
    checkBundle(grid)
    return grid
  }).catch(error=>{
    if(bundled===entry)clearBundledGrid()
    throw error
  })
  return entry
}
export async function loadBundledGrid(signal){
  signal.throwIfAborted()
  checkManifest()
  // A backgrounded WebView can defer timer delivery past the deadline.
  if(bundled?.expires!=null&&performance.now()>=bundled.expires)clearBundledGrid()
  const entry=bundled??startBundle()
  entry.waiters++
  let onAbort
  try{
    const grid=await new Promise((resolve,reject)=>{
      onAbort=()=>reject(signal.reason)
      signal.addEventListener('abort',onAbort,{once:true})
      entry.ready.then(resolve,reject)
    })
    signal.throwIfAborted()
    entry.control.signal.throwIfAborted()
    checkManifest()
    // A frozen JS object cannot protect Float32Array contents. Never let a
    // renderer mutate or transfer the private cached buffers.
    const reader=structuredClone(grid)
    clearTimeout(entry.timer)
    entry.expires=performance.now()+idleMs
    const timer=setTimeout(()=>{
      if(bundled===entry&&entry.timer===timer)clearBundledGrid()
    },idleMs)
    entry.timer=timer
    return reader
  }finally{
    signal.removeEventListener('abort',onAbort)
    if(--entry.waiters===0&&entry.expires===null&&bundled===entry)clearBundledGrid()
  }
}

// Only the regional view owns these planes. Never detach the cache, the live atlas or another reader.
export function releaseRegionalCopy(grid){
  if(typeof ArrayBuffer.prototype.transfer!=='function')return
  for(const series of Object.values(grid.fields))for(const plane of series){
    if(plane.byteLength&&plane.buffer instanceof ArrayBuffer&&plane.byteLength===plane.buffer.byteLength)
      plane.buffer.transfer(0)
  }
}
