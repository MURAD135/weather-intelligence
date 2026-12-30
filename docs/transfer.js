import {validate,decodeAtlas} from './atlas.js'

// Progress refers only to verified archive frames. Bytes never leave this page.
// No frame is offered to the map until the *whole* original archive passes decodeAtlas.
const requireValid=ok=>{if(!ok)throw Error('Invalid archive transfer')}
const file=new URL('./data/archive.bin',import.meta.url)
const length=2724862
async function checkFrame(bytes,expected){
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  const hex=Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')
  requireValid(hex===expected)
}

function checkResponse(res,offset){
  requireValid(res?.ok&&!res.redirected&&res.body&&(res.status===200||res.status===206))
  if(res.url)requireValid(res.url===file.href)
  const type=res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const coding=(res.headers.get('content-encoding')??'identity').toLowerCase()
  const size=res.headers.get('content-length')
  const range=res.headers.get('content-range')
  requireValid(type==='application/octet-stream')
  if(res.status===206){
    // Range indexes the representation on the wire. Never splice compressed bytes.
    requireValid(offset>0&&coding==='identity'&&size===String(length-offset))
    requireValid(range==='bytes '+offset+'-'+(length-1)+'/'+length)
    return
  }
  requireValid(range===null&&['identity','gzip','br','deflate','zstd'].includes(coding))
  if(size!==null){
    requireValid(/^[1-9]\d{0,6}$/.test(size)&&Number(size)<=length)
    if(coding==='identity')requireValid(Number(size)===length)
  }
}

export function createTransfer(d,request=fetch){
  let saved=null,count=0,busy=false,attempted=false
  function clear(){saved=null;count=0}
  async function read(resume=false,progress=()=>{}){
    requireValid(!busy&&typeof resume==='boolean'&&typeof progress==='function')
    requireValid(!resume||saved!==null)
    busy=true
    let res,reader,interrupted=false
    try{
      if(!resume)clear()
      validate(d)
      requireValid(d.length===length&&d.asset==='archive.bin')
      const offset=saved?.length??0
      const options={mode:'same-origin',credentials:'omit',redirect:'error',
        referrerPolicy:'no-referrer',signal:AbortSignal.timeout(35000)}
      // A deliberate retry must not reuse an incomplete or rejected cached response.
      if(attempted)options.cache='no-store'
      if(offset)options.headers={Range:'bytes='+offset+'-'}
      attempted=true
      // An interrupted request can keep the previously checked prefix. A bad response cannot.
      interrupted=true
      res=await request(new URL(file),options)
      interrupted=false
      checkResponse(res,offset)
      if(res.status===200&&offset){
        clear() // The host ignored Range. Replace the prefix instead of appending to it.
        progress({frames:0,verified:0,total:d.frames.length,restarted:true})
      }
      const bytes=new Uint8Array(length)
      let checked=saved?.length??0,at=checked,index=count
      if(saved)bytes.set(saved)
      reader=res.body.getReader()
      try{
        for(;;){
          interrupted=true
          const {done,value}=await reader.read()
          if(done)break
          interrupted=false
          requireValid(value instanceof Uint8Array&&value.length>0&&at+value.length<=length)
          bytes.set(value,at)
          at+=value.length
          while(index<d.frames.length&&checked+d.frames[index].length<=at){
            const frame=d.frames[index],end=checked+frame.length
            await checkFrame(bytes.subarray(checked,end),frame.sha256)
            checked=end
            index++
            if(index<d.frames.length)progress({frames:index,verified:checked,total:d.frames.length})
          }
        }
        if(at!==length)throw Error('Incomplete archive')
        interrupted=false
        options.signal.throwIfAborted()
        requireValid(checked===length&&index===d.frames.length)
        const grid=await decodeAtlas(d,bytes)
        // A stream can still fail after its last chunk. Announce the final part only now.
        progress({frames:index,verified:checked,total:d.frames.length})
        clear()
        return grid
      }catch(error){
        if(interrupted&&checked>0&&checked<length&&at<length){
          saved=bytes.slice(0,checked)
          count=index
        }else clear()
        throw error
      }
    }catch(error){
      if(!interrupted)clear()
      throw error
    }finally{
      try{
        if(reader)await reader.cancel()
        else if(res?.body)await res.body.cancel()
      }catch{ /* A failed network stream may already have closed. */ }
      busy=false
    }
  }
  return Object.freeze({read,get verified(){return saved?.length??0},get frames(){return count},get busy(){return busy}})
}
