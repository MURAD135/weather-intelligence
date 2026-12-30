import {decodeRegional,decodeChem} from './grib.js'
import {inside,sample,betweenNodes} from './flow.js'
// NOAA GFS NOMADS, strictly the requested profiles. GRIB2 templates 3.0/4.0/5.0.
export const levels=['1000','925','850','700','500','300','250','200']
export const leads=[6,9,12,15,18], hour=3600000
export const stamp=run=>new Date(run).toISOString().replace(/[-T:]/g,'').slice(0,10)
function check(flag){if(!flag) throw Error('Invalid GFS cycle')}
const signed=n=>n&32768?-(n&32767):n
export const geo=profile=>profile==='R'||profile==='A'?{nx:129,ny:97,west:30,east:62,north:44,south:20}:
  {nx:361,ny:181,west:-180,east:180,north:90,south:-90}

export function decode(bytes,profile,run,lead){
  const upper=levels.includes(profile),local=profile==='R'
  check((local||upper||profile==='A'||profile==='W')&&Number.isSafeInteger(run)&&run%(6*hour)===0&&leads.includes(lead))
  check(bytes instanceof Uint8Array&&bytes.length<=1048576&&bytes.length>=179)
  if(profile==='A')return decodeChem(bytes,run,lead)
  if(local)return decodeRegional(bytes,run,lead)
  const {nx,ny}=geo(profile),cols=local?nx:360,n=cols*ny,step=local?250000:1000000
  const tags=new Map([['3/0/1/0',['pressure',.01,0,200,1150]],['0/0/1/0',['skin',1,-273.15,-125,110]]])
  const surface=upper?'100/'+(+profile*100):'103/2',wind=upper?surface:'103/10'
  tags.set('0/0/'+surface,['c',1,-273.15,-125,80])
  tags.set('1/1/'+surface,['humidity',1,0,0,upper?160:101])
  tags.set('2/2/'+wind,['u',1,0,-200,200])
  tags.set('2/3/'+wind,['v',1,0,-200,200])
  if(upper){tags.set('3/5/'+surface,['height',1,0,-1000,20000]);tags.set('3/5/1/0',['ground',1,0,-1000,10000])}
  const b=bytes,v=new DataView(b.buffer,b.byteOffset,b.length),u=i=>v.getUint32(i),s=i=>v.getUint16(i)
  const out={}
  let i=0
  while(i<b.length){
    check(i+179<=b.length&&u(i)===0x47524942&&u(i+4)===2&&u(i+8)===0)
    const end=i+u(i+12),r=i+16,g=i+37,f=i+109,p=i+143
    check(end<=b.length&&end>=i+179&&u(end-4)===0x37373737)
    for(const [q,id,len] of [[r,1,21],[g,3,72],[f,4,34],[p,5,21],[p+21,6,6],[p+27,7,end-p-31]])
      check(b[q+4]===id&&u(q)===len)
    const d=new Date(run)
    check(s(r+5)===7&&s(r+7)===0&&s(r+9)===513&&b[r+11]===1&&s(r+12)===d.getUTCFullYear()&&
      b[r+14]===d.getUTCMonth()+1&&b[r+15]===d.getUTCDate()&&b[r+16]===d.getUTCHours()&&s(r+17)===0&&s(r+19)===1)
    check(!b[g+5]&&u(g+6)===n&&u(g+10)===0&&b[g+14]===6&&u(g+30)===cols&&u(g+34)===ny&&
      u(g+38)===0&&u(g+42)===0xffffffff&&u(g+46)===(local?20000000:0x80000000+90000000)&&
      u(g+50)===(local?30000000:0)&&b[g+54]===48&&u(g+55)===(local?44000000:90000000)&&
      u(g+59)===(local?62000000:359000000)&&u(g+63)===step&&u(g+67)===step&&b[g+71]===64)
    const key=[b[f+9],b[f+10],b[f+22],u(f+24)].join('/')
    check(tags.has(key)&&u(f+5)===0&&b[f+11]===2&&b[f+13]===96&&b[f+17]===1&&u(f+18)===lead&&b[f+23]===0&&b[f+28]===255)
    const [k,mul,add,min,max]=tags.get(key)
    tags.delete(key)
    const e=signed(s(p+15)),dec=signed(s(p+17)),bits=b[p+19],base=v.getFloat32(p+11)
    check(u(p+5)===n&&s(p+9)===0&&!b[p+20]&&b[p+26]===255&&Math.abs(e)<=40&&Math.abs(dec)<=12&&
      Number.isFinite(base)&&bits<=24&&p+32+Math.ceil(bits*n/8)===end-4)
    const a=out[k]=new Float32Array(nx*ny),exp=2**e,div=10**dec
    let at=p+32,buffer=0,left=0
    for(let j=0;j<n;j++){
      while(left<bits){buffer=buffer*256+b[at++];left+=8}
      left-=bits
      const raw=buffer>>>left
      buffer&=(1<<left)-1
      const value=(base+raw*exp)/div*mul+add
      check(Number.isFinite(value)&&value>=min&&value<=max)
      const x=local?j%cols:(j+180)%360,row=(ny-1-Math.floor(j/cols))*nx
      a[row+x]=value
      if(!local&&x===0)a[row+360]=value
    }
    i=end
  }
  check(!tags.size)
  if(upper){
    for(let j=0;j<nx*ny;j++)if(out.pressure[j]<=+profile||out.height[j]<=out.ground[j])
      for(const key of ['height','c','humidity','u','v'])out[key][j]=NaN
    delete out.ground
    delete out.pressure
    delete out.skin
  }
  return out
}
export async function digest(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
}
export async function validate(record,profile,run,lead){
  check(record?.run===run&&record.profile===profile&&record.lead===lead&&record.bytes instanceof Uint8Array&&
    record.bytes.length<=1048576&&Number.isSafeInteger(record.at)&&record.at>=run&&record.at<=Date.now()+60000)
  check(await digest(record.bytes)===record.hash)
  return decode(record.bytes,profile,run,lead)
}
export async function assemble(records,profile){
  check(Array.isArray(records)&&records.length===leads.length)
  const run=records[0]?.run,fields={},upper=levels.includes(profile)
  for(let i=0;i<records.length;i++){
    const f=await validate(records[i],profile,run,leads[i])
    for(const [k,a] of Object.entries(f))(fields[k]??=[]).push(a)
  }
  const geoInfo=geo(profile)
  return {...geoInfo,run,profile,upper,fields,times:leads.map(h=>run+h*hour),
    retrieved:Math.max(...records.map(r=>r.at)),firstFetch:Math.min(...records.map(r=>r.at)),
    source:profile==='A'?'NOAA · GEFS-Chem 0.25°':'NOAA · GFS '+(profile==='R'?'0.25°':'1°')+(upper?' · '+profile+' hPa':'')}
}

// A forecast change compares two model initializations, not two downloads.
// Only the surface R product has this contract. Do not compare accumulations.
function regionalIdentity(grid,now){
  if(!grid||grid.profile!=='R'||grid.source!=='NOAA · GFS 0.25°'||grid.upper!==false||
    ![now,grid.run,grid.firstFetch,grid.retrieved].every(Number.isSafeInteger)||!grid.fields||
    grid.run<0||grid.run%(6*hour)!==0||grid.firstFetch<grid.run||grid.retrieved<grid.firstFetch||
    grid.retrieved>now||grid.run+18*hour>8640000000000000||
    !Array.isArray(grid.times)||grid.times.length!==leads.length||
    !leads.every((h,i)=>grid.times[i]===grid.run+h*hour))return false
  const geometry=geo('R')
  if(!Object.entries(geometry).every(([k,v])=>grid[k]===v))return false
  return ['c','u','v'].every(field=>{
    const series=grid.fields[field]
    return Array.isArray(series)&&series.length===leads.length&&leads.every((_,i)=>
      series[i] instanceof Float32Array&&series[i].length===geometry.nx*geometry.ny)
  })
}
// Inputs are fully validated by assemble(). Check the pair again after worker transfer.
export function regionalChanges(older,newer,key,lat,lon,now=Date.now()){
  if(!['c','wind'].includes(key)||![lat,lon].every(Number.isFinite)||
    !regionalIdentity(older,now)||!regionalIdentity(newer,now)||!inside(newer,lat,lon)||
    ![6*hour,12*hour].includes(newer.run-older.run)||older.retrieved>newer.retrieved)return []
  const spatial=betweenNodes(newer,lat,lon)
  function reading(grid,i){
    const value=k=>sample(grid,grid.fields[k][i],lat,lon)
    if(key==='c'){
      const v=value('c')
      return Number.isFinite(v)&&v>=-120&&v<=80?v:null
    }
    const u=value('u'),v=value('v')
    return Math.abs(u)<=180&&Math.abs(v)<=180?Math.hypot(u,v):null
  }
  const result=[]
  for(const [j,time] of newer.times.entries()){
    const i=older.times.indexOf(time)
    if(i===-1)continue
    const prior=reading(older,i),latest=reading(newer,j)
    const delta=Number.isFinite(latest)&&Number.isFinite(prior)?latest-prior:null
    result.push({time,prior,latest,delta,spatial})
  }
  return result
}
