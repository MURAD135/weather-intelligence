import {assemble,validate,stamp,digest,leads,hour,levels} from './cycles.js'
import {seed} from './seed.js'

const name='weather-public-grids-v4'
const db=()=>new Promise((resolve,reject)=>{
  const r=indexedDB.open(name,1)
  r.onupgradeneeded=()=>r.result.createObjectStore('cache')
  r.onblocked=r.onerror=()=>reject(Error('storage'))
  r.onsuccess=()=>resolve(r.result)
})
async function access(key,data,backup){
  const handle=await db()
  try{
    return await new Promise((resolve,reject)=>{
      const t=handle.transaction('cache',data?'readwrite':'readonly'),s=t.objectStore('cache')
      const q=s.get(key)
      if(data)q.onsuccess=()=>{
        if(key.startsWith('active:')&&q.result?.[0]?.run>data[0].run){t.abort();return}
        if(backup)s.put(backup,'previous:'+data[0].profile)
        s.put(data,key)
        if(key.startsWith('active:'))s.delete('partial')
      }
      t.oncomplete=()=>resolve(q.result)
      t.onabort=()=>reject(Error('storage'))
    })
  }finally{handle.close()}
}
export async function clearCycles(active=()=>true){
  if(!active())throw Error('retired')
  const handle=await db()
  try{
    if(!active())throw Error('retired')
    await new Promise((resolve,reject)=>{
      const t=handle.transaction('cache','readwrite')
      t.objectStore('cache').clear()
      t.oncomplete=resolve;t.onabort=reject
    })
  }finally{handle.close()}
}
async function get(path){
  const desktop=path.startsWith('./noaa/')&&location.origin==='https://weather.example'
  const r=await fetch(new URL(path,desktop?'https://forecast.invalid/':import.meta.url),{credentials:'omit',redirect:'error',mode:desktop?'cors':'same-origin',cache:'no-store',signal:AbortSignal.timeout(16000)})
  if(!r.ok||Number(r.headers.get('content-length'))>1048576)throw Error('unavailable')
  const rd=r.body.getReader(),all=new Uint8Array(1048576)
  let n=0
  try{for(;;){
    const {value,done}=await rd.read()
    if(done)break
    if(n+value.length>all.length)throw Error('size')
    all.set(value,n);n+=value.length
  }}finally{await rd.cancel()}
  return all.slice(0,n)
}
export async function recover(profile){
  for(const prefix of ['active:','previous:'])try{const cached=await access(prefix+profile)
    if(cached&&(profile!=='W'||cached[0].run>=seed[0].run))return await assemble(cached,profile)
  }catch{/* never render unverified storage */}
  if(profile==='W'){
    const rows=[]
    for(const frame of seed)rows.push({...frame,bytes:await get('./world'+frame.lead+'.bin')})
    return {...await assemble(rows,'W'),embedded:true}
  }
  return null
}
// This path is only for a user-opened regional comparison. Never fetch a fallback.
// The worker validates every stored byte and transfers just the three needed fields.
export async function previousRegional(run){
  if(!Number.isSafeInteger(run)||run%(6*hour)!==0||run>Date.now())throw Error('invalid')
  const records=await access('previous:R')
  if(records===undefined)return null
  const grid=await assemble(records,'R')
  if(grid.run>=run||run-grid.run>12*hour)return null
  const {c,u,v}=grid.fields
  return {...grid,fields:{c,u,v}}
}
export function candidates(now,previous){
  const latest=Math.floor(now/(6*hour))*6*hour
  return [latest,latest-6*hour,latest-12*hour].filter(t=>t>previous)
}
// Each transaction stores one immutable generation. The single staging lane is resumable at file boundaries.
export async function refresh(profile,previous,notify){
  if(!['R','W','A',...levels].includes(profile))throw Error('profile')
  return navigator.locks.request('wi-forecast-04',{ifAvailable:true},async lock=>{
    if(!lock)throw Error('busy')
    let retry=Number(await access('notBefore'))||0
    retry=Math.min(Date.now()+11500,retry)
    const partial=await access('partial')
    for(const run of candidates(Date.now(),previous)){
      let batch=[]
      try{
        // Last lead first. Incomplete cycles must not evict a validated run.
        for(const lead of [18,6,9,12,15]){
          let item=partial?.find(r=>r.run===run&&r.profile===profile&&r.lead===lead)
          if(item)try{await validate(item,profile,run,lead)}catch{item=null}
          if(!item){
            notify(run,batch.length)
            await new Promise(resolve=>setTimeout(resolve,Math.max(0,retry-Date.now())))
            await access('notBefore',Date.now()+11300)
            try{
              const bytes=await get('./noaa/'+profile+'/'+stamp(run)+'/'+String(lead).padStart(3,'0'))
              item={profile,run,lead,bytes,at:Date.now(),hash:await digest(bytes)}
              await validate(item,profile,run,lead)
            }finally{retry=Date.now()+11100}
          }
          batch.push(item)
          await access('partial',batch)
        }
        batch.sort((a,b)=>a.lead-b.lead)
        const grid=await assemble(batch,profile)
        let prior=await access('active:'+profile)
        if(prior)try{await assemble(prior,profile)}catch{prior=null}
        await access('active:'+profile,batch,prior&&prior[0].run<run?prior:null)
        return grid
      }catch(err){if(batch.length||err.message==='storage')throw err}
    }
    throw Error('unavailable')
  })
}
