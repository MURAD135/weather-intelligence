// Regional rectilinear fields. Coordinates in degrees. UTC instants in milliseconds.
// North row first. Missing support is never replaced by a neighbouring valid cell.
export const clamp=(value,lo,hi)=>Math.max(lo,Math.min(hi,value))
export const inside=(grid,lat,lon)=>lat>=grid.south && lat<=grid.north && lon>=grid.west && lon<=grid.east
// Keep the fallback explicit in the full-screen explorer as well as the atlas.
export function initialProbe(grid,place) {
  const placed=Number.isFinite(place?.lat)&&Number.isFinite(place?.lon)&&inside(grid,place.lat,place.lon)
  return placed?{lat:place.lat,lon:place.lon,fallback:false}:
    {lat:clamp(33.32,grid.south,grid.north),lon:clamp(44.37,grid.west,grid.east),fallback:true}
}
export const wrap=lon=>((lon+180)%360+360)%360-180
const RAD=Math.PI/180
const DEG_M=6371000*RAD

export function checkGrid(g) {
  if(!g || ![g.west,g.east,g.south,g.north,g.run].every(Number.isFinite) ||
      g.west < -180 || g.east > 180 || g.south < -90 || g.north > 90 ||
      !(g.east>g.west && g.north>g.south) ||
      ![g.nx,g.ny].every(n=>Number.isInteger(n)&&n>=2&&n<=4096) ||
      !Array.isArray(g.times) || !g.times.length || g.times.length>512 ||
      !g.times.every((t,i)=>Number.isSafeInteger(t)&&t>=g.run&&t<=8640000000000000&&(!i||t>g.times[i-1])) ||
      (g.profile==='A'?(!g.fields?.pm25||!g.fields.pm10||!g.fields.dust||Object.keys(g.fields).length!==3):
        (!g.fields?.u||!g.fields.v||!g.fields.c))) return false
  return Object.values(g.fields).every(s=>Array.isArray(s)&&s.length===g.times.length&&
    s.every(a=>a instanceof Float32Array && a.length===g.nx*g.ny))
}

const blend=(a,b,f)=> f===0?a:f===1?b:a+(b-a)*f
const snap=x=>Math.abs(x-Math.round(x))<1e-10?Math.round(x):x

// Keep projection and the numeric snap identical for provenance and sampling.
// Separate scalar helpers keep the hot raster path free of allocations.
const columnAt=(g,lon)=>snap((lon-g.west)*(g.nx-1)/(g.east-g.west))
const rowAt=(g,lat)=>snap((g.north-lat)*(g.ny-1)/(g.north-g.south))
export function betweenNodes(g,lat,lon){
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||!inside(g,lat,lon))return null
  return !Number.isInteger(columnAt(g,lon))||!Number.isInteger(rowAt(g,lat))
}

export function sample(g,field,lat,lon) {
  if(!field||!inside(g,lat,lon)) return NaN
  const x=columnAt(g,lon),y=rowAt(g,lat)
  const i=Math.min(g.nx-2,Math.floor(x)),j=Math.min(g.ny-2,Math.floor(y))
  const k=j*g.nx+i, b=k+g.nx
  const n=blend(blend(field[k],field[k+1],x-i),blend(field[b],field[b+1],x-i),y-j)
  return Number.isFinite(n)?n:NaN
}

const nativeOnly=k=>k==='rate'||k==='total'||k==='swe'

// The slider, cursor, vector field and text must resolve to one validity.
export function timeAxis(times,key,target){
  const H=3600000
  const discrete=nativeOnly(key)
  const regular=times.length>1&&times.every((t,i)=>!i||t-times[i-1]===3*H)
  const steps=discrete&&!regular?times.slice():times.flatMap((t,i)=>
    i&&t-times[i-1]===3*H?[t-2*H,t-H,t]:[t])
  const stride=discrete&&regular?3:1
  let index=0
  if(Number.isFinite(target))for(let i=stride;i<steps.length;i+=stride){
    if(Math.abs(steps[i]-target)<Math.abs(steps[index]-target))index=i
  }
  return {steps,stride,index}
}

// A display preference may re-render the same forecast. Do not let the
// initial nearest-step rule silently change the chosen sample in that case.
export function readingSelection(grid,city,keys,selection){
  const valid=p=>Number.isFinite(p?.lat)&&Number.isFinite(p?.lon)&&inside(grid,p.lat,p.lon)
  const s=selection
  if(!s||!city||!s.city||city.lat!==s.city.lat||city.lon!==s.city.lon||city.zone!==s.city.zone||
    grid.source!==s.source||grid.profile!==s.profile||grid.run!==s.run||grid.airRun!==s.airRun||
    !keys.includes(s.layer)||!Number.isSafeInteger(s.time)||!valid(s.pin)||
    (s.anchor!==null&&!valid(s.anchor)))return null
  const {steps,index}=timeAxis(grid.times,s.layer,s.time)
  return steps[index]===s.time?s:null
}

// Reuse scratch planes during playback. Never interpolate across a missing GFS cycle.
export function frameAt(g,time,cache={}) {
  if(!Number.isFinite(time) || time<g.times[0]) return null
  const i=g.times.findIndex(t=>t>=time)
  if(i<0) return null
  const exact=g.times[i]===time, dt=exact?0:g.times[i]-g.times[i-1]
  if(dt>3*3600000) return null
  const f=exact?0:(time-g.times[i-1])/dt
  const frame={time,exact}
  for(const [key,series] of Object.entries(g.fields)) {
    const b=series[i]
    if(exact) frame[key]=b
    else if(!nativeOnly(key)){
      const a=series[i-1]
      if(cache[key]?.length!==a.length) cache[key]=new Float32Array(a.length)
      const out=cache[key]
      for(let j=0;j<a.length;j++) out[j]=blend(a[j],b[j],f)
      frame[key]=out
    }
  }
  return frame
}

export function valueAt(g,frame,key,lat,lon) {
  if(key!=='wind') return sample(g,frame[key],lat,lon)
  return Math.hypot(sample(g,frame.u,lat,lon),sample(g,frame.v,lat,lon))
}

// Match frameAt without constructing a complete time plane for each hour
// of a point graph. Temporal plane values are Float32 before spatial blending.
export function pointSeries(g,key,point){
  if(!point||betweenNodes(g,point.lat,point.lon)===null)return []
  const x=columnAt(g,point.lon),y=rowAt(g,point.lat)
  const i=Math.min(g.nx-2,Math.floor(x)),j=Math.min(g.ny-2,Math.floor(y))
  const k=j*g.nx+i,b=k+g.nx,dx=x-i,dy=y-j
  function sampleAt(series,index,f){
    if(!series)return NaN
    const right=series[index]
    if(f===0)return sample(g,right,point.lat,point.lon)
    const left=series[index-1]
    const at=n=>Math.fround(blend(left[n],right[n],f))
    return blend(blend(at(k),at(k+1),dx),blend(at(b),at(b+1),dx),dy)
  }
  const {steps,stride}=timeAxis(g.times,key)
  const out=[],native=nativeOnly(key)
  let index=0
  for(let n=0;n<steps.length;n+=stride){
    const time=steps[n]
    while(g.times[index]<time)index++
    const exact=g.times[index]===time
    const f=exact?0:(time-g.times[index-1])/(g.times[index]-g.times[index-1])
    const v=key==='wind'?Math.hypot(sampleAt(g.fields.u,index,f),sampleAt(g.fields.v,index,f)):
      sampleAt(g.fields[key],index,f)
    const value=Number.isFinite(v)?v:null,prev=out.at(-1)
    const join=!native&&value!==null&&!!prev&&prev.value!==null&&time-prev.time===3600000
    out.push({time,value,native:exact,join})
  }
  return out
}
export function profileSeries(grid,key,pin,anchor){
  const cursor=pointSeries(grid,key,pin),fixed=anchor?pointSeries(grid,key,anchor):[]
  const data=cursor.concat(fixed).map(r=>r.value).filter(Number.isFinite)
  return {cursor,anchor:fixed,discrete:nativeOnly(key),
    min:data.length?Math.min(...data):null,max:data.length?Math.max(...data):null}
}

// Locate a node, never a peak inferred from the interpolated colour image.
export function extreme(g,frame,key) {
  let peak=null
  for(let i=0;i<g.nx*g.ny;i++){
    const value=key==='wind'?Math.hypot(frame.u[i],frame.v[i]):frame[key]?.[i]
    if(!Number.isFinite(value)||peak && (key==='visibility'||key==='cin'?peak.value<=value:peak.value>=value))continue
    peak={value,lat:g.north-Math.floor(i/g.nx)*(g.north-g.south)/(g.ny-1),
      lon:g.west+(i%g.nx)*(g.east-g.west)/(g.nx-1)}
  }
  return peak
}

// Meteorological direction is FROM. Motion follows +u east / +v north.
export function bearing(u,v) {
  return Number.isFinite(u)&&Number.isFinite(v)&&(u||v)?(Math.atan2(-u,-v)/RAD+360)%360:NaN
}

export function advance(lat,lon,u,v,seconds,out=[]) {
  const next=lat+v*seconds/DEG_M
  if(Math.abs(lat)>=89.99 || Math.abs(next)>=89.99 || !Number.isFinite(next)) return null
  const east=lon+u*seconds/(DEG_M*Math.cos((lat+next)*RAD/2))
  if(!Number.isFinite(east)) return null
  out[0]=next;out[1]=east>=-180&&east<180?east:wrap(east)
  return out
}

// Midpoint integration in geographical space. Exits (including seams) are reseeded, never joined.
export function advect(g,f,lat,lon,seconds,out=[]) {
  const mid=advance(lat,lon,sample(g,f.u,lat,lon),sample(g,f.v,lat,lon),seconds/2,out)
  if(!mid||Math.abs(mid[1]-lon)>180) return null
  const next=advance(lat,lon,sample(g,f.u,mid[0],mid[1]),sample(g,f.v,mid[0],mid[1]),seconds,out)
  return next&&inside(g,next[0],next[1])&&Math.abs(next[1]-lon)<180?next:null
}

// Plate carrée with true scale on the central parallel. Camera fills the viewport.
// At 1× at least one complete dimension is displayed, with panning along the other.
export function viewport(g,width,height,zoom,lat,lon) {
  const ratio=Math.cos((g.north+g.south)*RAD/2)
  const sy=Math.max(height/(g.north-g.south),width/(g.east-g.west)/ratio)*zoom
  const sx=sy*ratio
  const dx=width/(2*sx),dy=height/(2*sy)
  const cx=clamp(lon,g.west+dx,g.east-dx),cy=clamp(lat,g.south+dy,g.north-dy)
  return {cx,cy,sx,sy,width,height,west:cx-dx,north:cy+dy,
    x:l=>width/2+(l-cx)*sx,y:p=>height/2+(cy-p)*sy,
    lon:x=>cx+(x-width/2)/sx,lat:y=>cy-(y-height/2)/sy}
}

// A pinned site may leave the view while panning. Do not draw it on the
// viewport boundary or cover the ring around a nearby cursor.
export function anchorMarker(cam,anchor,cursor){
  if(!cam||!anchor)return {status:'absent'}
  // A true edge may project to e.g. 485.00000000000006 on a 485px
  // surface. Normalize roundoff only, never clamp an offscreen location.
  const edge=(v,n)=>{
    const eps=16*Number.EPSILON*Math.max(1,n)
    return Math.abs(v)<=eps?0:Math.abs(v-n)<=eps?n:v
  }
  const x=edge(cam.x(anchor.lon),cam.width),y=edge(cam.y(anchor.lat),cam.height)
  if(!(x>=0&&x<=cam.width&&y>=0&&y<=cam.height))return {status:'outside'}
  if(Math.hypot(x-cam.x(cursor.lon),y-cam.y(cursor.lat))<25)return {status:'near'}
  return {status:'shown',x,y}
}

export function canvasSize(w,h,dpr,budget) {
  const scale=Math.min(dpr,2,Math.sqrt(budget/(w*h)),4096/w,4096/h)
  return [Math.max(1,Math.floor(w*scale)),Math.max(1,Math.floor(h*scale))]
}

export function overlaps(box,others) {
  return others.some(b=>box[0]<b[2]&&box[2]>b[0]&&box[1]<b[3]&&box[3]>b[1])
}

// Marching squares for an isobar. Ignore incomplete cells. Resolve saddles via the
// bilinear asymptotic decider. Only segments shorter than a single cell diagonal.
export function isoline(g,field,level,emit) {
  const dx=(g.east-g.west)/(g.nx-1),dy=(g.north-g.south)/(g.ny-1)
  for(let j=0;j<g.ny-1;j++) for(let i=0;i<g.nx-1;i++) {
    const k=j*g.nx+i
    const a=field[k]-level,b=field[k+1]-level,c=field[k+1+g.nx]-level,d=field[k+g.nx]-level
    if(!Number.isFinite(a+b+c+d)||Math.max(a,b,c,d)<0||Math.min(a,b,c,d)>=0) continue
    const x=g.west+i*dx,y=g.north-j*dy
    const intersections=[]
    if((a<0)!==(b<0)) intersections.push([x+dx*a/(a-b),y])
    if((b<0)!==(c<0)) intersections.push([x+dx,y-dy*b/(b-c)])
    if((c<0)!==(d<0)) intersections.push([x+dx*d/(d-c),y-dy])
    if((d<0)!==(a<0)) intersections.push([x,y-dy*a/(a-d)])
    if(intersections.length===4&&a*c<b*d) intersections.push(intersections.shift())
    for(let n=0;n<intersections.length;n+=2) emit(...intersections[n],...intersections[n+1])
  }
}
