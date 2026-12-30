// Opt-in isolated verification only. No automatic execution, WebView bridge,
// network, storage, identifiers or persistent DOM references.
import {frameAt,viewport,clamp} from './flow.js'
import {renderer,windEngine,resizeCanvas,mapLayers} from './flowDraw.js'

export function seededRandom(seed){
  let s=seed>>>0
  return ()=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return s/4294967296}
}
export function comparePixels(a,b,field=false){
  const n=a.length/4
  if(!n||!Number.isInteger(n)||a.length!==b.length)throw Error('Pixel geometry')
  let changed=0,over3=0,max=0,alpha=0,visible=0,nonuniform=false
  for(let i=0;i<a.length;i+=4){
    const delta=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))
    if(delta>0)changed++
    if(delta>3)over3++
    if(a[i+3]!==b[i+3])alpha++
    if(a[i+3])visible++
    if(a[i]!==a[0]||a[i+1]!==a[1]||a[i+2]!==a[2]||a[i+3]!==a[3])nonuniform=true
    max=Math.max(max,delta)
  }
  return {n,changed,over3,alpha,max,visible,nonuniform,
    pass:visible>0&&!alpha&&(field?changed<=n*.0005&&max<=2:nonuniform&&over3<=n*.0005)}
}
const pixels=ctx=>ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height).data
function fieldPixels(canvas){
  const copy=document.createElement('canvas')
  copy.width=canvas.width;copy.height=canvas.height
  try{
    const ctx=copy.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(canvas,0,0)
    return pixels(ctx)
  }finally{copy.width=copy.height=0}
}
function next(){
  return new Promise((resolve,reject)=>{
    const handle=requestAnimationFrame(ms=>{clearTimeout(timer);resolve(ms)})
    const timer=setTimeout(()=>{cancelAnimationFrame(handle);reject(Error('Animation suspended'))},3000)
  })
}
function signal(canvas,name,trigger){
  return new Promise(resolve=>{
    function finish(ok){clearTimeout(timer);canvas.removeEventListener(name,receive);resolve(ok)}
    function receive(){finish(true)}
    const timer=setTimeout(()=>finish(false),5000)
    canvas.addEventListener(name,receive)
    try{trigger()}catch{finish(false)}
  })
}
async function recover(paint,probe,layer){
  const canvas=paint.contextCanvas(),gl=canvas?.getContext('webgl2')
  const ext=gl?.getExtension('WEBGL_lose_context')
  if(!ext)return {pass:false,reason:'extension-unavailable'}
  const start=performance.now()
  const lost=await signal(canvas,'webglcontextlost',()=>ext.loseContext())
  if(!lost||!gl.isContextLost()||paint.status().active!=='canvas')return {pass:false,reason:'loss-not-observed'}
  // Render another time AND layer during the outage. Check the identical choice
  // again after recovery to detect a stale texture or stale program state.
  const alternate=layer==='wind'?'c':'wind'
  const fallback=probe(alternate,1)
  // Let the loss event finish dispatching before asking the extension to restore.
  await new Promise(resolve=>setTimeout(resolve,32))
  const recovered=await signal(canvas,'webglcontextrestored',()=>ext.restoreContext())
  if(!recovered||gl.isContextLost()||paint.status().active!=='webgl2')
    return {pass:false,reason:'restore-not-observed',fallback}
  const restored=probe(alternate,1)
  return {pass:fallback.pass&&restored.pass,fallback,restored,elapsedMs:performance.now()-start}
}

export async function benchmarkMap(grid,{root,ar=true,dark=true,width=960,height=480,dpr=window.devicePixelRatio||1,
  frames=48,warmup=8,seed=4370,backend='canvas',loss=true,layer='wind',allLayers=false}={}){
  if(!root?.isConnected||root.childNodes.length||document.hidden)throw Error('Visible empty test mount required')
  if(![width,height,frames,warmup,seed].every(Number.isInteger)||width<200||width>4096||height<160||height>2160||
    !(dpr>0&&dpr<=5)||frames<2||frames>240||warmup<1||warmup>32||!['canvas','webgl2'].includes(backend)||
    !Object.hasOwn(mapLayers,layer)||grid.times.length<2)throw Error('Benchmark parameters')
  const report={ok:false,backend,ar,dark,width,height,dpr,frames,warmup,seed,layer,
    run:grid.run,nx:grid.nx,ny:grid.ny,lang:document.documentElement.lang,
    submitMs:[],readMs:[],intervalMs:[],validation:[],loss:null}
  const shell=document.createElement('div')
  shell.className='wx-explorer';shell.dir=ar?'rtl':'ltr'
  const stage=document.createElement('div');stage.className='ex-stage'
  const map=document.createElement('canvas'),flow=document.createElement('canvas')
  map.className='ex-map';flow.className='ex-flow'
  stage.append(map,flow);shell.append(stage);root.append(shell)
  const reference=document.createElement('canvas')
  let paint,compare
  try{
    await document.fonts.ready
    await next()
    const bounds=stage.getBoundingClientRect()
    report.css=[bounds.width,bounds.height]
    if(!bounds.width||!bounds.height||bounds.top>=window.innerHeight||bounds.bottom<=0||
      bounds.left>=window.innerWidth||bounds.right<=0||document.hidden){
      report.reason='not-visible';return report
    }
    // Fix CPU readback policy for all composite planes before the first getContext.
    // Only the weather field switches backends. Keep production canvas defaults.
    for(const c of [map,flow,reference])c.getContext('2d',{willReadFrequently:true})
    const base=resizeCanvas(map,width,height,1600000,dpr)
    const ink=resizeCanvas(flow,width,height,900000,dpr)
    const cpu=resizeCanvas(reference,width,height,1600000,dpr)
    report.pixels=[map.width,map.height,flow.width,flow.height]
    const pin={lat:clamp(33.32,grid.south,grid.north),lon:clamp(44.37,grid.west,grid.east)}
    const cam=viewport(grid,width,height,1.45,pin.lat,pin.lon)
    const prefs={layer,opacity:84,zoom:1.45}
    paint=renderer(grid,ar,{backend})
    compare=renderer(grid,ar)
    function probe(key,index,offset=0){
      const t=grid.times[index]+offset,frame=frameAt(grid,t),p={...prefs,layer:key}
      compare.draw(cpu,cam,frame,p,pin,dark)
      paint.draw(base,cam,frame,p,pin,dark)
      const field=comparePixels(fieldPixels(compare.fieldCanvas()),fieldPixels(paint.fieldCanvas()),true)
      const composite=comparePixels(pixels(cpu),pixels(base))
      return {key,t,field,composite,actual:paint.status().active,pass:field.pass&&composite.pass}
    }
    if(paint.status().active!==backend){report.reason='backend-unavailable';return report}
    report.validation.push(probe(layer,0),probe(layer,grid.times.length-1))
    if(grid.fields.swe)report.validation.push(probe('swe',0))
    if(allLayers){
      for(const key of Object.keys(mapLayers)){
        if(key!=='wind'&&!Object.hasOwn(grid.fields,key))continue
        const offset=['total','swe','rate'].includes(key)?0:3600000
        report.validation.push(probe(key,1),probe(key,offset?1:2,offset))
      }
    }
    if(report.validation.some(v=>!v.pass||v.actual!==backend)){
      report.reason='preflight-mismatch';return report
    }
    // Keep all reference image readback and comparison work outside the timed loop.
    compare.dispose();compare=null;reference.width=reference.height=0
    const engine=windEngine(grid,{random:seededRandom(seed)})
    engine.reset(ink,cam,2)
    report.particles=engine.count()
    let prev=await next()
    for(let i=0;i<warmup+frames;i++){
      const now=await next()
      if(document.hidden||!stage.isConnected||paint.status().active!==backend){
        report.reason='interrupted';return report
      }
      const time=grid.times[i%grid.times.length]
      const started=performance.now()
      const frame=frameAt(grid,time)
      paint.draw(base,cam,frame,prefs,pin,dark)
      engine.tick(ink,cam,frame,1/30,2)
      const submitted=performance.now()
      const mapData=pixels(base),flowData=pixels(ink)
      const ended=performance.now()
      if(i>=warmup){
        report.submitMs.push(+(submitted-started).toFixed(3))
        report.readMs.push(+(ended-started).toFixed(3))
        report.intervalMs.push(+(now-prev).toFixed(3))
      }
      if(i===warmup+frames-1){
        let hash=2166136261,lit=0
        for(let j=3;j<flowData.length;j+=4){
          if(flowData[j])lit++
          hash=Math.imul(hash^flowData[j],16777619)
        }
        report.flow={lit,alphaHash:hash>>>0}
        report.lastTime=time
        report.readbackBytes=mapData.byteLength+flowData.byteLength
      }
      prev=now
    }
    if(paint.status().active!==backend){report.reason='backend-changed';return report}
    if(loss&&backend==='webgl2'){
      compare=renderer(grid,ar)
      resizeCanvas(reference,width,height,1600000,dpr)
      report.loss=await recover(paint,probe,layer)
    }
    report.ok=report.flow.lit>0&&report.readMs.length===frames&&(!report.loss||report.loss.pass)
    return report
  }finally{
    report.status=paint?.status()
    paint?.dispose();compare?.dispose()
    report.disposed=paint?.status()
    if(report.disposed?.textures||report.disposed?.programs||report.disposed?.stagingBytes)report.ok=false
    shell.remove()
    for(const canvas of [map,flow,reference])canvas.width=canvas.height=0
  }
}
