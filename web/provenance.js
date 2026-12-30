// Session-only history. No place names or coordinates leave the page.
export const labels={
  Observed:'مرصود',Forecast:'توقع',Estimated:'تقدير',Derived:'مشتق',
  Interpolated:'مستوفى',Historical:'تاريخي',Stale:'متقادم',Conflicting:'متعارض',
  Invalid:'غير صالح',Unavailable:'غير متاح',Experimental:'تجريبي'
}
export function states(flags){
  const keys=[...new Set(flags.filter(Boolean))]
  if(keys.some(k=>!Object.hasOwn(labels,k))||
     keys.includes('Observed')&&keys.some(k=>['Forecast','Estimated','Interpolated'].includes(k)))throw Error('Inconsistent provenance')
  if(keys.includes('Invalid')&&!keys.includes('Unavailable'))keys.push('Unavailable')
  return keys
}
export function mark(node,ar,...flags){
  const tags=states(flags)
  node.setAttribute('data-quality',tags.join(' '))
  const label=tags.map(k=>ar?labels[k]:k).join(' · ')
  node.setAttribute('aria-description',label)
  node.title=label
  return label
}
export const layersSeen=new Map(), history=[]
export function clearHistory(){
  history.length=0
  layersSeen.clear()
}
export function layerTitle(field,upper,ar,definition){
  if(upper&&field==='wind')return ar?'الرياح':'Wind'
  if(upper&&field==='c')return ar?'الحرارة':'Temperature'
  return definition[ar?0:1]
}
export function logSource(name,run,age){
  const key=[name,run,age].join('|')
  if(history.find(h=>h.name===name)?.key===key)return
  history.unshift({name,run,age,key,at:Date.now()})
  history.length=Math.min(history.length,24)
}
export function rememberLayers(keys,grid){
  for(const k of keys){
    const aerosol=['dust','pm25','pm10'].includes(k)
    const id=grid.profile||'snapshot'
    const run=aerosol?grid.airRun??grid.run:grid.run
    const source=aerosol?'GEFS-Chem':grid.source
    layersSeen.set(id+'/'+k,{k,id,run,source,end:grid.times.at(-1)})
    logSource(source+' · '+id,run,'Forecast')
  }
}
export function mapFlags(run,time,interpolated,now){
  return states(['Forecast','Experimental',interpolated&&'Interpolated',
    now>time&&'Historical',now-run>=43200000&&'Stale'])
}
