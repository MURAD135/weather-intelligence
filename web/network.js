import {check} from './domain.js'

const maxBytes=524288
// A complete provider document is mandatory. The separate static atlas has its own range protocol.
async function readWeatherJSON(response,signal){
  let reader,finished=false
  try{
    check(response.status===200&&!response.redirected&&!response.headers.has('Content-Range'))
    const mime=response.headers.get('Content-Type')||''
    check(/^application\/json(?:[ \t]*;[ \t]*charset[ \t]*=[ \t]*(?:utf-8|"utf-8"))?$/i.test(mime))
    const size=response.headers.get('Content-Length')
    // HTTP can expose the encoded size while fetch() delivers decoded bytes.
    if(size!==null)check(/^[0-9]{1,9}$/.test(size)&&Number(size)>0&&Number(size)<=maxBytes)
    check(response.body)
    reader=response.body.getReader()
    const decoder=new TextDecoder('utf-8',{fatal:true})
    let count=0,text=''
    for(;;){
      const {done,value}=await reader.read()
      signal.throwIfAborted()
      if(done){finished=true;break}
      check(value instanceof Uint8Array&&(count+=value.byteLength)<=maxBytes)
      try { text+=decoder.decode(value,{stream:true}) } catch { throw Error('invalid') }
    }
    try { return JSON.parse(text+decoder.decode()) } catch { throw Error('invalid') }
  }finally{
    if(!finished){
      // A cleanup failure must not turn a known invalid body into a retryable network error.
      try { await (reader||response.body)?.cancel() } catch {}
    }
    reader?.releaseLock()
  }
}

export function transport(fetcher = fetch, clock = Date.now, timeout = 12000) {
  const pending = new Map(), blocked = new Map()
  async function request(url, signal) {
    const host = new URL(url).origin
    check(clock() >= (blocked.get(host) || 0), 'limited')
    const timer = AbortSignal.timeout(timeout)
    try {
      const active=AbortSignal.any([signal,timer])
      const response = await fetcher(url, {signal:active,
        cache:'no-store', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer'})
      active.throwIfAborted()
      if (response.status === 429) {
        const retry = response.headers.get('Retry-After')
        const until = /^\d+$/.test(retry) ? clock()+Number(retry)*1000 : Date.parse(retry)
        blocked.set(host, Math.max(blocked.get(host)||0, clock()+60000, until || 0))
        throw Error('limited')
      }
      check(response.ok, 'service')
      return await readWeatherJSON(response,active)
    } catch (e) {
      if (timer.aborted) throw Error('timeout')
      if (['limited','invalid','service'].includes(e?.message)) throw e
      throw Error('network')
    }
  }
  // A request owns its fetch. Cancelling one screen only detaches its subscriber.
  return (url, signal) => {
    if(signal?.aborted)return Promise.reject(Error('network'))
    let job=pending.get(url)
    if(!job){
      job={control:new AbortController(), subscribers:new Set()}
      pending.set(url,job)
      const complete=(error,value)=>{
        if(pending.get(url)===job)pending.delete(url)
        for(const settle of job.subscribers)settle(error,value)
      }
      request(url,job.control.signal).then(value=>complete(null,value),error=>complete(error))
    }
    return new Promise((resolve,reject)=>{
      const settle=(error,value)=>{
        signal?.removeEventListener('abort',cancel)
        job.subscribers.delete(settle)
        if(error)reject(error)
        else resolve(value)
      }
      const cancel=()=>{
        settle(Error('network'))
        if(!job.subscribers.size){
          if(pending.get(url)===job)pending.delete(url)
          job.control.abort()
        }
      }
      job.subscribers.add(settle)
      if(signal?.aborted)cancel()
      else signal?.addEventListener('abort',cancel,{once:true})
    })
  }
}
