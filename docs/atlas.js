import {decodeFrame,geometry,joinFrames} from './grib.js'
import {sample,bearing,betweenNodes,checkGrid} from './flow.js'
import {places} from './places.js'

const H=3600000,finite=Number.isFinite,whole=Number.isSafeInteger
const need=value=>{if(!value)throw new Error('Invalid regional sample')}
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const digest=async data=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))
const code=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)
const archive='73f13099d666a64991cbe0a978a688ab903cc647a1cc4c723140975d7e5379e8'
const channel={bundled:['archive.bin',Date.UTC(2026,11,14),archive]}
const max=13*524288

export function validate(d,now=Date.now()){
  need(whole(now)&&d?.version===1&&d.model==='NOAA GFS'&&d.profile==='GFS 0.25°')
  need(d.publication===null&&d.source==='https://nomads.ncep.noaa.gov/gribfilter.php?ds=gfs_0p25')
  need(Object.hasOwn(channel,d.sourceKind))
  const [asset,run,pinned]=channel[d.sourceKind]
  need(d.run===run&&d.run<=now&&d.asset===asset&&d.sha256===pinned)
  need(whole(d.length)&&d.length>0&&d.length<=max&&Array.isArray(d.frames)&&d.frames.length===13)
  let size=0,prev=d.run
  for(const [i,f] of d.frames.entries()){
    need(f&&Object.keys(f).sort().join('/')==='lead/length/retrieved/sha256')
    need(f.lead===9+3*i&&whole(f.length)&&f.length>=179&&f.length<=524288&&code(f.sha256))
    if(d.sourceKind==='bundled')need(f.retrieved===null)
    else{
      need(whole(f.retrieved)&&f.retrieved>=prev&&f.retrieved<=now)
      prev=f.retrieved
    }
    size+=f.length
  }
  need(d.length===size)
  return d
}
export function validTime(d,i){
  need(whole(i)&&i>=0&&i<13&&d.frames[i].lead===9+3*i)
  return d.run+d.frames[i].lead*H
}
export function age(d,i,now=Date.now()){
  try{
    validate(d,now)
    if(now>validTime(d,i))return 'historical'
    return now-d.run>=12*H?'stale':'model'
  }catch{return 'invalid'}
}

export async function decodeAtlas(d,bytes,now=Date.now()){
  validate(d,now)
  need(bytes instanceof Uint8Array&&bytes.length===d.length)
  need(await digest(bytes)===d.sha256)
  let at=0
  const blocks=[]
  for(const f of d.frames){
    const b=bytes.subarray(at,at+f.length)
    need(await digest(b)===f.sha256)
    const frame=decodeFrame(b,d.run,f.lead)
    need(Object.keys(frame).length===11&&Object.values(frame).every(v=>v.every(finite)))
    blocks.push(frame)
    at+=f.length
  }
  const grid=joinFrames(d.run,d.frames.map(f=>f.lead),blocks)
  need(checkGrid(grid)&&grid.times.every((t,i)=>t===validTime(d,i)))
  return grid
}
export async function loadGrid(d,request=fetch){
  validate(d)
  const url=new URL('./data/'+d.asset,import.meta.url)
  const res=await request(url,{mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(35000)})
  need(res.ok&&res.body&&Number(res.headers.get('content-length'))<=max)
  const reader=res.body.getReader(),bytes=new Uint8Array(d.length)
  let at=0
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      need(value?.length&&at+value.length<=bytes.length)
      bytes.set(value,at)
      at+=value.length
    }
  }finally{await reader.cancel()}
  need(at===bytes.length)
  return decodeAtlas(d,bytes)
}

const rgb=hex=>[1,3,5].map(k=>parseInt(hex.slice(k,k+2),16))
const colors=(stops,list)=>({stops,colors:list.map(rgb)})
// Exactly the same knots are used for the painted surface and the scale.
export const legend={
  c:colors([-10,0,8,16,24,32,42],['#50458f','#546ac4','#2681bd','#0a999d','#64b875','#e5ad48','#cc5261']),
  wind:colors([0,2,4,6,9,14,22],['#253870','#325d9b','#207aa6','#0a95a4','#38b9a0','#ddb650','#dd6b4e']),
  humidity:colors([0,20,40,60,80,90,100],['#9c644a','#bc9060','#93ad7d','#399c98','#287bb4','#4361a7','#524384']),
  msl:colors([980,995,1005,1015,1025,1035,1050],['#4b448a','#4263a5','#238bb3','#129398','#6caf90','#d4af65','#a55157']),
  cloud:colors([0,10,25,50,75,90,100],['#163662','#265384','#3376ab','#4f93b3','#7caebe','#98bac9','#cad7dd'])
}
export function lookup(k,value){
  const {stops,colors}=legend[k]
  if(!finite(value))return null
  if(value<=stops[0])return colors[0]
  for(let i=1;i<stops.length;i++){
    if(value>stops[i])continue
    const t=(value-stops[i-1])/(stops[i]-stops[i-1])
    return colors[i-1].map((x,j)=>Math.round(x+(colors[i][j]-x)*t))
  }
  return colors.at(-1)
}
export function field(grid,i,k,lat,lon){
  need(whole(i)&&i>=0&&i<grid.times.length&&betweenNodes(grid,lat,lon)!==null)
  const get=key=>sample(grid,grid.fields[key][i],lat,lon)
  if(k==='wind')return Math.hypot(get('u'),get('v'))
  need(Object.hasOwn(legend,k))
  return get(k)
}
export function pointAt(grid,i,lat,lon){
  const spatial=betweenNodes(grid,lat,lon)
  need(spatial!==null&&whole(i)&&i>=0&&i<grid.times.length)
  const get=key=>sample(grid,grid.fields[key][i],lat,lon)
  const u=get('u'),v=get('v')
  return {time:grid.times[i],run:grid.run,lat,lon,spatial,u,v,c:get('c'),msl:get('msl'),humidity:get('humidity'),
    wind:Math.hypot(u,v),from:bearing(u,v),cloud:get('cloud')}
}
export function degree(u,v){
  const n=bearing(u,v)
  return finite(n)?Math.round(n)%360+'°':'—'
}
export function scale(k,n,us=false){
  need(Object.hasOwn(legend,k))
  if(!finite(n))return null
  if(k==='c')return us?n*1.8+32:n
  if(k==='wind')return us?n*3600/1609.344:n*3.6
  if(k==='msl'&&us)return n/33.86389
  return n
}
export const unit=(k,us=false)=>({c:us?'°F':'°C',wind:us?'mph':'km/h',humidity:'%',msl:us?'inHg':'hPa',cloud:'%'})[k]
export function deltaUnit(k,us,lang){
  return k==='humidity'||k==='cloud'?(lang===2?'نقطة مئوية':'pp'):unit(k,us)
}
export function comparePoints(k,current,reference,us=false){
  need(whole(current.run)&&current.run===reference.run&&whole(current.time)&&current.time===reference.time)
  if(!finite(current[k])||!finite(reference[k]))return null
  const n=current[k]-reference[k]
  return k==='c'&&us?n*1.8:scale(k,n,us)
}
// Differences are already converted so the Fahrenheit offset never changes a delta.
export function format(k,value,us=false,difference=false){
  if(!finite(value))return '—'
  const n=difference?value:scale(k,value,us)
  if(n===0)return '0'
  const precision=k==='msl'&&us?2:1
  const edge=precision===2?0.01:0.1
  if(Math.abs(n)<edge){
    if(difference)return n<0?'−'+edge+' < Δ < 0':'0 < Δ < '+edge
    return n<0?'−'+edge+' < x < 0':'<'+edge
  }
  return (n<0?'−':difference?'+':'')+String(Number(Math.abs(n).toFixed(precision)))
}
const normalize=q=>q.trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670]/g,'').replace(/[أإآٱ]/g,'ا').replace(/\s+/g,' ')
const terms=places.map(p=>p.slice(2).map(normalize))
export function search(text){
  const q=normalize(text.slice(0,100))
  return places.filter((_,i)=>terms[i].some(v=>v.includes(q)))
}
