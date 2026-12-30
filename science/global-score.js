import {check,HOUR} from '../web/domain.js'
import {sites,productIds,checkMetar,requireSource,validate} from './global.js'

// Each query retrieves at most 11 hours for 12 stations. Reject a truncated batch.
// Only matured target hours are retained, even when the response includes other times.
export function observationWindow(f,now){
  const ready=f.targets.map(t=>t.valid).filter(valid=>valid+HOUR<=now)
  check(ready.length,'first target plus one hour has not elapsed')
  const windows=[]
  while(ready.length){
    const first=ready[0],targets=[]
    while(ready.length&&ready[0]<=first+9*HOUR)targets.push(ready.shift())
    const end=targets.at(-1)+HOUR
    windows.push({end,hours:(end-first)/HOUR+1,targets})
  }
  return windows
}

export function calendar(lat,valid){
  const quarter=Math.floor(((new Date(valid).getUTCMonth()+1)%12)/3)
  if(Math.abs(lat)<10)return 'equatorial-'+['DJF','MAM','JJA','SON'][quarter]
  return (lat>0?'N-':'S-')+['winter','spring','summer','autumn'][(quarter+(lat<0?2:0))%4]
}
const windowId=h=>h<6?'2-<6h':h<12?'6-<12h':h<24?'12-<24h':'24-36h'
const round=x=>Math.round(x*1e5)/1e5
const ratio=(a,b)=>b?round(a/b):null
function errors(pairs,k,model){
  let bias=0,square=0,abs=0
  for(const pair of pairs){
    const error=pair[model][k]-pair.reference[k]
    bias+=error
    square+=error*error
    abs+=Math.abs(error)
  }
  return {mae:round(abs/pairs.length),rmse:round(Math.sqrt(square/pairs.length)),bias:round(bias/pairs.length)}
}
function threshold(pairs,model){
  let hits=0,misses=0,falseAlarms=0,correctNegatives=0
  for(const pair of pairs){
    const event=pair.reference.kmh>=36
    if(pair[model].kmh>=36)event?hits++:falseAlarms++
    else event?misses++:correctNegatives++
  }
  return {hits,misses,falseAlarms,correctNegatives,pod:ratio(hits,hits+misses),far:ratio(falseAlarms,hits+falseAlarms),
    csi:ratio(hits,hits+misses+falseAlarms)}
}

function report(pairs){
  const result={n:pairs.length}
  for(const k of ['c','kmh']){
    const forecast=errors(pairs,k,'forecast'),persistence=errors(pairs,k,'baseline')
    result[k]={forecast,persistence,maeChange:round(forecast.mae-persistence.mae)}
  }
  result.windAtLeast36Kmh={forecast:threshold(pairs,'forecast'),persistence:threshold(pairs,'baseline')}
  return result
}
function grouped(pairs,dimension){
  const sets=new Map()
  for(const pair of pairs){
    const key=pair[dimension]
    if(!sets.has(key))sets.set(key,[])
    sets.get(key).push(pair)
  }
  return Object.fromEntries([...sets].map(([key,group])=>[key,report(group)]))
}

export function assessment(f,b,batches,now){
  validate(f,b)
  check(Number.isSafeInteger(now)&&now>=f.archived,'assessment time')
  const result={asOf:now,eligible:0,pending:0,matched:0,missing:[],models:{},
    quality:'Raw AWC qcField codes, not independently reviewed',unscored:['direction','mm','pop']}
  const reports=new Map()
  const targets=new Set(f.targets.map(t=>t.valid))
  for(const batch of batches){
    requireSource(batch.source)
    check(batch.source.retrieved<=now&&batch.source.retrieved>=f.archived&&Number.isInteger(batch.receivedCount)&&batch.receivedCount<400&&
      batch.rows.length<=batch.receivedCount,'batch metadata')
    if(batch.targets){
      check(Number.isSafeInteger(batch.end)&&batch.end<=batch.source.retrieved,'window end')
      const plan=observationWindow(f,batch.end)
      check(plan.some(w=>w.end===batch.end&&w.hours===batch.hours&&
        JSON.stringify(w.targets)===JSON.stringify(batch.targets)),'window metadata')
    }
    for(const r of batch.rows){
      checkMetar(r)
      const key=r.id+'/'+r.observed
      check(r.retrieved===batch.source.retrieved&&r.retrieved>=r.observed+HOUR&&
        r.received>f.archived&&targets.has(r.observed)&&(!batch.targets||batch.targets.includes(r.observed))&&
        !reports.has(key),'late, unmatched or repeated observation')
      reports.set(key,r)
    }
  }
  const matches=[]
  for(const [i,p] of f.points.entries()){
    const baseline=b.rows[i]
    for(const {valid,forecast} of p.rows){
      if(valid+HOUR>now){result.pending++;continue}
      result.eligible++
      const reference=reports.get(p.id+'/'+valid)
      if(!reference){result.missing.push({id:p.id,valid});continue}
      matches.push({site:p.id,reference,baseline,forecast,season:calendar(sites[i].lat,valid),
        decisionWindow:windowId((valid-f.archived)/HOUR),qualityCode:reference.qcField,
        baselineQuality:baseline.qcField,variableWind:reference.variable})
    }
  }
  result.matched=matches.length
  check(matches.length===reports.size,'unmatched observations')
  if(!matches.length)return result
  // Construct a common site/time mask once. All products and persistence see the same rows.
  for(const id of productIds){
    const pairs=matches.map(p=>({...p,forecast:p.forecast[id]}))
    const summary={all:report(pairs)}
    for(const dimension of ['site','season','decisionWindow','qualityCode','baselineQuality','variableWind']){
      summary[dimension]=grouped(pairs,dimension)
    }
    result.models[id]=summary
  }
  return result
}
