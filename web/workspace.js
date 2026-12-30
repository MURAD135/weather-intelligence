import {ruleOK} from './guide.js'
import {baghdad,storage} from './application.js'
import {freshness,place,point} from './domain.js'

export const identity=p=>[p.lat,p.lon,p.zone].join('/')
export const hourFields=['c','feels','gust','precip','visibility','uv']
export const fields=['feels','humidity','wind','gust','bearing','dew','surface','msl','visibility','cloud','rate','precip','rain','snow','uv','elevation']
export const sections=['summary','chart','hours','conditions','sun']
export function move(list,index,step) {
  const copy=list.slice(),target=index+step
  if (index>=0 && index<list.length && target>=0 && target<list.length)
    [copy[index],copy[target]]=[copy[target],copy[index]]
  return copy
}
function safeCity(p) {
  try {return place(p)} catch {return null}
}
const unique=(list)=>Array.isArray(list)?[...new Set(list)]:[]
// Display labels never mutate a geographical record, provider URL or cache key.
export function nickname(text) {
  if(typeof text!=='string'||text.length>64||/[\p{C}\p{Zl}\p{Zp}<>]/u.test(text))return null
  const value=text.normalize('NFC').trim().replace(/ +/g,' ')
  return Array.from(value).length<=32&&/\p{L}/u.test(value)&&/^[\p{L}\p{M}\p{N} ._'’-]+$/u.test(value)?value:null
}
export function savedNames(favorites,raw) {
  const pairs=[]
  for(const p of favorites){
    const id=identity(p)
    const name=nickname(raw?.[id])
    if(name)pairs.push([id,name])
  }
  return Object.fromEntries(pairs)
}
const fold=x=>String(x??'').normalize('NFKD').toLowerCase()
    .replace(/[\p{M}ـ]/gu,'').replaceAll('ی','ي').replaceAll('ک','ك')
    .replace(/\s+/gu,' ').trim()
export function localTerm(settings,input){
  const q=fold(input)
  return !!q&&Object.values(settings.nicknames??{}).some(alias=>{
    const key=fold(alias)
    if(!key)return false
    if(key.includes(q))return true
    // Do not forward a saved name combined with a city or other search words.
    const boundary=c=>!c||!(/[\p{L}\p{N}]/u.test(c))
    for(let i=q.indexOf(key);i>=0;i=q.indexOf(key,i+1)){
      if(boundary(q[i-1])&&boundary(q[i+key.length]))return true
    }
    return false
  })
}
export function preferences(raw) {
  const s=raw??{}
  const cities=(list)=>[...new Map(unique(list).slice(0,12).map(safeCity).filter(Boolean).map(p=>[identity(p),p])).values()].slice(0,6)
  const rules=[]
  if(Array.isArray(s.rules))for(const item of s.rules){
    if(!ruleOK(item)||typeof item.site!=='string'||!item.site||item.site.length>=150||
       rules.some(r=>r.site===item.site&&r.field===item.field))continue
    const {site,field,limit,period}=item
    rules.push({site,field,limit,period})
    if(rules.length===24)break
  }
  const favorites=cities(s.favorites)
  // Old profiles may record a pause but cannot establish affirmative consent.
  const connectionChosen=(s.connectionChosen===true&&typeof s.networkPaused==='boolean')||
    (!Object.hasOwn(s,'connectionChosen')&&s.networkPaused===true)
  return {connectionChosen,city:safeCity(s.city)||baghdad,ar:s.ar!==false,imperial:s.imperial===true,
    theme:['light','dark'].includes(s.theme)?s.theme:'system',
    localNamesOnly:s.localNamesOnly===true,
    haptics:s.haptics!==false,privacySearch:s.privacySearch===true,rememberRecent:s.rememberRecent===true,
    reduced:s.reduced===true,compact:s.compact===true,advanced:s.advanced===true,
    cityWind:['kt','m/s','km/h','mph'].includes(s.cityWind)?s.cityWind:'auto',
    hour12:s.hour12===true,
    rules,hourField:hourFields.includes(s.hourField)?s.hourField:'c',
    interval:[15,30,60,120].includes(s.interval)?s.interval:0,
    hours:[48,72].includes(s.hours)?s.hours:24,days:[10,14].includes(s.days)?s.days:7,
    mapPrefs:s.mapPrefs&&typeof s.mapPrefs==='object'&&!Array.isArray(s.mapPrefs)?Object.fromEntries(
      Object.entries(s.mapPrefs).filter(([k,v])=>['layer','opacity','density','trail','speed','quality','particles','zoom','lon','lat'].includes(k)
        && (Number.isFinite(v)||typeof v==='boolean'||(k==='layer'&&typeof v==='string'&&v.length<20)))):{},
    favorites,recent:cities(s.recent),nicknames:savedNames(favorites,s.nicknames),networkPaused:s.networkPaused===true,
    order:[...new Set([...unique(s.order).filter(k=>sections.includes(k)),...sections])],
    hide:unique(s.hide).filter(k=>fields.includes(k))}
}
// Local suggestions are ordered by saved status, never by inferred proximity.
// Identity includes the zone. A shared name alone cannot collapse two places.
export function localPlaces({favorites=[],recent=[],nicknames={}},input) {
  const q=fold(input)
  if(input.trim()&&!q || /[,،]/u.test(q))return []
  const found=[],seen=new Set()
  for(const [list,saved] of [[favorites,true],[recent,false]]){
    for(const p of list){
      const id=identity(p)
      if(seen.has(id))continue
      seen.add(id)
      if(q&&![p.name,p.country,p.region,p.zone?.replaceAll('_',' '),saved?nicknames[id]:''].some(x=>fold(x).includes(q)))continue
      found.push({place:p,saved})
    }
  }
  return found.slice(0,6)
}
export function parseCoords(input) {
  const clean=input.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)%16)).replaceAll('٫','.').replace('،',',').replaceAll('−','-')
  const nums=clean.split(',').map(s=>s.trim())
  if(nums.length!==2 || nums.some(s=>!/^[-+]?(?:\d{1,3}(?:\.\d+)?|\.\d+)$/.test(s))) throw Error('coords')
  const pair=nums.map(Number)
  try {point(...pair)} catch {throw Error('coords')}
  return pair
}
// One active writer per origin. A competing window has a read-only cache.
export function workspace(store,writable=true,competing=false) {
  const prefix='wi:2:', base=storage(store,prefix)
  const reader=!writable&&competing
  let blocked=false,retired=false,resetFailed=false,active=false,temporary=false
  const affirmative=value=>value?.connectionChosen===true&&value.networkPaused===false
  function recorded(){
    try{return store.getItem(prefix+'online')==='1'&&affirmative(base.read('settings'))}
    catch{return false}
  }
  // Session edits mutate the label dictionary before persistence. Keep an
  // independent copy of the last settings that actually reached this store.
  let saved={nicknames:{}}
  function remember(settings){saved={nicknames:{...settings?.nicknames},localNamesOnly:settings?.localNamesOnly===true}}
  function loadSettings(){
    active=temporary=false
    if(resetFailed)return preferences({connectionChosen:false,networkPaused:true,privacySearch:true})
    const {status,value}=base.inspect('settings')
    const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x)
    const readable=status==='missing'||status==='stored'&&object(value)
      &&['networkPaused','connectionChosen','privacySearch','rememberRecent','localNamesOnly'].every(k=>!(k in value)||typeof value[k]==='boolean')
      &&(!('favorites' in value)||Array.isArray(value.favorites))
      &&(!('nicknames' in value)||object(value.nicknames))
    // A partially damaged favorite can silently turn its old label into a remote query.
    // Only use it if every stored label survives validation against the exact city key.
    const settings=readable?preferences(value):null
    blocked=!readable||Object.keys(value?.nicknames??{}).some(k=>!Object.hasOwn(settings.nicknames,k))
    if(blocked)return preferences({networkPaused:true,privacySearch:true})
    active=writable&&!reader&&affirmative(settings)&&recorded()
    if(!settings.networkPaused&&!active)settings.connectionChosen=false
    if(!active)settings.networkPaused=true
    remember(settings)
    if(reader){
      settings.networkPaused=true
      settings.interval=0
    }
    return settings
  }
  // A restrictive choice takes effect now, even if storage is full. Only the
  // dedicated switch may relax it, and only after the change is read back.
  let namesHeld=false,nameError='',unconfirmed=null
  function savePreferences(value,explicit=false){
    if(!writable||reader||blocked||retired||resetFailed||!store||!value)return false
    if(active&&!recorded())return false
    const current=base.inspect('settings')
    if(current.status==='unreadable')return false
    if(unconfirmed){
      // Reconcile only our exact candidate or the previous complete record.
      // A competing update is never overwritten while a storage event is pending.
      if(!unconfirmed.includes(JSON.stringify(current.value)))return false
      remember(current.value)
    }
    const local=current.value?.localNamesOnly
    if(local!==undefined&&typeof local!=='boolean')return false
    if((local===true)!==!!saved.localNamesOnly)return false
    if(!explicit&&(local===true||namesHeld)&&value.localNamesOnly!==true)return false
    if(!base.write('settings',value))return false
    if(explicit){
      const expected=JSON.stringify(value)
      let match=base.inspect('settings')
      if(match.status==='unreadable')match=base.inspect('settings')
      if(match.status!=='stored'||JSON.stringify(match.value)!==expected){
        namesHeld=true
        unconfirmed=[JSON.stringify(current.value),expected]
        return false
      }
    }
    unconfirmed=null
    remember(value)
    namesHeld=false
    nameError=''
    return true
  }
  function keys(all=false) {
    const list=[]
    if (store) for (let i=0;i<store.length;i++) {
      const key=store.key(i)
      if(key?.startsWith(prefix) && (all || key!==prefix+'settings'&&key!==prefix+'online'))list.push(key.slice(prefix.length))
    }
    return list
  }
  const cache={
    reader,loadSettings,
    // A second, non-identifying marker lets a pause revoke online access even
    // when a full storage area prevents saving the rest of the preferences.
    permitsRequests(){
      if(retired||reader||resetFailed)return false
      if(blocked)return temporary
      return active&&recorded()
    },
    permitsNameSearch(){
      if(namesHeld||blocked||saved.localNamesOnly||!cache.permitsRequests())return false
      // Recheck the stored restriction before a delayed fallback spelling can leave the device.
      const current=base.read('settings')
      return affirmative(current)&&(!Object.hasOwn(current,'localNamesOnly')||current.localNamesOnly===false)
    },
    get nameSaveError(){return nameError},
    setLocalNamesOnly(next){
      if(typeof next?.localNamesOnly!=='boolean'||!writable||reader||blocked||retired||resetFailed)return false
      if(next.localNamesOnly)namesHeld=true
      const success=savePreferences(next,true)
      if(!success)nameError=unconfirmed?'unconfirmed':next.localNamesOnly?'session':'protected'
      return success
    },
    grantOnline(){
      if(retired||reader||resetFailed)return false
      if(blocked){temporary=true;return true}
      if(!writable||!store||!affirmative(base.read('settings')))return false
      active=base.write('online',1)&&recorded()
      return active
    },
    revokeOnline(){
      active=temporary=false
      if(!writable||!store||retired||reader)return false
      try{store.removeItem(prefix+'online');return true}
      catch{return base.write('online',0)}
    },
    holdAfterReset(){
      active=temporary=false
      blocked=resetFailed=true
    },
    get resetFailed(){return resetFailed},
    protectsName:query=>localTerm(saved,query),
    // The former grantee must never write into a successor's storage.
    retire(){retired=true;writable=false;unconfirmed=null},
    get retired(){return retired},
    get settingsBlocked(){return blocked},
    key:(id,p)=>id+':'+identity(p),
    read:base.read,
    write(k,v) {
      if (!writable || !store || resetFailed || k==='online') return false
      try {
        if(k==='settings')return savePreferences(v)
        const size=JSON.stringify(v).length*2
        if (size>1048576) return false
        const entries=keys().filter(x=>x!==k).map(key=>({key,bytes:store.getItem(prefix+key).length*2,when:base.read(key)?.retrieved||0})).sort((a,b)=>a.when-b.when)
        let total=entries.reduce((s,e)=>s+e.bytes,size)
        if(!base.write(k,v)) return false
        for(const entry of entries) {
          if(total<=1048576) break
          store.removeItem(prefix+entry.key)
          total-=entry.bytes
        }
        return true
      } catch {return false}
    },
    clear(all=false) {
      if (!writable || !store) return false
      try {
        if(all&&!cache.revokeOnline())throw Error('revocation')
        const list=keys(all)
        for(const k of list)if(k!=='settings')store.removeItem(prefix+k)
        if(all){
          if(list.includes('settings'))store.removeItem(prefix+'settings')
          namesHeld=blocked=resetFailed=false
          nameError=''
          unconfirmed=null
          remember(null)
        }
        return true
      } catch {
        if(all)cache.holdAfterReset()
        return false
      }
    },
    bytes(){if(!store)return null;try{return keys().reduce((n,k)=>n+store.getItem(prefix+k).length*2,0)}catch{return null}},
    snapshot(provider,p,now=Date.now()) {
      const row=base.read(cache.key(provider.id,p))
      try {
        if (row && identity(place(row.location))===identity(p)) {
          const data=provider.decode(row.raw,p,row.retrieved)
          if (freshness(data,now)!=='expired')return data
        }
      }catch { /* invalid entries are never reused */ }
      return null
    }
  }
  return cache
}
export function due(interval,at,now,busy,hidden) {
  return interval>0 && !busy && !hidden && now-at>=interval*60000
}
