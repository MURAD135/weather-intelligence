import {check} from './domain.js'

export function transport(fetcher = fetch, clock = Date.now, timeout = 12000) {
  const pending = new Map(), blocked = new Map()
  async function request(url, signal) {
    const host = new URL(url).origin
    check(clock() >= (blocked.get(host) || 0), 'limited')
    const timer = AbortSignal.timeout(timeout)
    try {
      const response = await fetcher(url, {signal:AbortSignal.any([signal, timer]),
        cache:'no-store', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer'})
      signal.throwIfAborted()
      if (response.status === 429) {
        const retry = response.headers.get('Retry-After')
        const until = /^\d+$/.test(retry) ? clock()+Number(retry)*1000 : Date.parse(retry)
        blocked.set(host, Math.max(blocked.get(host)||0, clock()+60000, until || 0))
        throw Error('limited')
      }
      check(response.ok, 'service')
      check(response.headers.get('Content-Type')?.toLowerCase().includes('application/json'))
      const reader = response.body.getReader(), decoder = new TextDecoder('utf-8',{fatal:true})
      let size = 0, text = ''
      while (true) {
        const {done,value} = await reader.read()
        if (done) break
        size += value.length
        if (size > 524288) { await reader.cancel(); throw Error('invalid') }
        text += decoder.decode(value, {stream:true})
      }
      try { return JSON.parse(text + decoder.decode()) } catch { throw Error('invalid') }
    } catch (e) {
      if (timer.aborted) throw Error('timeout')
      if (['limited','invalid','service'].includes(e.message)) throw e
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
