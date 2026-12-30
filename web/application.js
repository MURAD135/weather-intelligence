import {freshness, place} from './domain.js'

export const baghdad = place({name:'بغداد',country:'العراق',lat:33.34058,lon:44.40088,zone:'Asia/Baghdad'})
export function storage(store, prefix='wi:1:') {
  // Missing settings allow first use. Unreadable settings may contain an opt-out.
  function inspect(key) {
    try {
      const raw=store.getItem(prefix+key)
      if(raw===null)return {status:'missing',value:null}
      if(typeof raw==='string'&&raw.length<=524288)return {status:'stored',value:JSON.parse(raw)}
    } catch { /* inaccessible storage or malformed JSON */ }
    return {status:'unreadable',value:null}
  }
  return {
    inspect,
    read:key=>inspect(key).value,
    write(key,value) {
      try { store.setItem(prefix+key,JSON.stringify(value)); return true } catch { return false }
    }
  }
}
export function latest() {
  let generation = 0, control
  const run = async (work, deliver, failed) => {
    const mine = ++generation
    control?.abort()
    control = new AbortController()
    try {
      const value = await work(control.signal)
      if (mine === generation) deliver(value)
    } catch (error) {
      if (mine === generation) failed(error.message)
    }
  }
  // Invalidate even a result queued before the abort, or a provider that
  // cannot cancel its work. No replacement request is needed on teardown.
  run.cancel = () => {
    generation++
    const pending = control
    control = null
    pending?.abort()
  }
  return run
}
export function weather(provider, cache, publish, clock = Date.now) {
  const run = latest()
  const load = (city, force = false, cacheOnly = false) => {
    if (cache.retired) return
    const location = place(city), key = cache.key?.(provider.id,location) ?? provider.id
    let cached = null
    try {
      const item = cache.read(key)
      const stored = item && place(item.location)
      if (stored && stored.lat===location.lat && stored.lon===location.lon && stored.zone===location.zone) {
        const data = provider.decode(item.raw,location,item.retrieved)
        if (freshness(data,clock()) !== 'expired') cached = data
      }
    } catch { /* invalid cache cannot prevent a fresh request */ }
    // Also cancel prior in-flight subscribers on entering the persisted pause.
    // Cached timestamps and stale flags remain those of the original packet.
    const reuse = cacheOnly || !force && cached && freshness(cached,clock()) === 'recent'
    publish({location,data:cached,local:!!cached,busy:!reuse})
    return run(async signal => {
      if (reuse) return null
      const raw = await provider.forecast(location,signal)
      const retrieved = clock()
      return {raw,retrieved,data:provider.decode(raw,location,retrieved)}
    }, result => {
      if (!result) return
      const {raw,retrieved,data} = result
      const saved = cache.write(key,{raw,retrieved,location})
      publish({location,data,saveFailed:!saved,previous:saved?cached:null})
    }, error => publish({location,data:cached,local:!!cached,error}))
  }
  load.cancel = run.cancel
  return load
}
