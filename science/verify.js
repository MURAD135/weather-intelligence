import {check} from '../web/domain.js'

// Each call covers one station, lead-time bin, model and observation series.
export function verify(pairs) {
  check(Array.isArray(pairs) && pairs.length > 0)
  const seen = new Set()
  let abs=0, square=0, bias=0, wind=0, brier=0, hits=0, misses=0, falseAlarms=0, dry=0
  const bins = Array.from({length:10},()=>({n:0,sum:0,events:0}))
  for (const {issue,archived,valid,c,actualC,kmh,actualKmh,probability,mm} of pairs) {
    check([issue,archived,valid].every(Number.isSafeInteger) && issue <= archived &&
      archived <= valid-3600000 && !seen.has(valid))
    seen.add(valid)
    check([c,actualC,kmh,actualKmh,probability,mm].every(Number.isFinite))
    check(kmh>=0 && actualKmh>=0 && probability>=0 && probability<=1 && mm>=0)
    const diff = c-actualC, event = Number(mm > 0.1)
    abs += Math.abs(diff); square += diff**2; bias += diff
    wind += Math.abs(kmh-actualKmh); brier += (probability-event)**2
    const bin = bins[Math.min(9,Math.floor(probability*10))]
    bin.n++; bin.sum += probability; bin.events += event
    if (probability >= 0.5) event ? hits++ : falseAlarms++
    else event ? misses++ : dry++
  }
  const n = pairs.length
  check([abs,square,bias,wind,brier].every(Number.isFinite))
  return {n,mae:abs/n,rmse:Math.sqrt(square/n),bias:bias/n,windMae:wind/n,brier:brier/n,
    hits,misses,falseAlarms,dry,calibration:bins.map(b=>b.n ? {n:b.n,p:b.sum/b.n,rate:b.events/b.n} : null)}
}
