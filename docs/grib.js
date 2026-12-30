// Strict regional NOAA NOMADS GFS reader. GRIB2 templates 3.0, 4.0 and 5.0.
// Limits are checked before allocation. Only explicitly identified fields can reach the renderer.
export const geometry={nx:129,ny:97,west:30,east:62,south:20,north:44}
const {nx,ny}=geometry,N=nx*ny, HOUR=3600000
const schema={
  '3/1/101/0':['msl',.01,0,700,1200],
  '19/0/1/0':['visibility',1,0,0,1000000],
  '2/22/1/0':['gust',1,0,0,180],
  '0/0/1/0':['skin',1,-273.15,-120,110],
  '0/0/103/2':['c',1,-273.15,-120,80],
  '0/6/103/2':['dew',1,-273.15,-160,75],
  '1/1/103/2':['humidity',1,0,0,100],
  '2/2/103/10':['u',1,0,-180,180],
  '2/3/103/10':['v',1,0,-180,180],
  '7/6/1/0':['cape',1,0,0,30000],
  '6/1/10/0':['cloud',1,0,0,100]
}
function requireField(ok){if(!ok)throw Error('Invalid regional GRIB2')}
const signed=n=>(n&32768)?-(n&32767):n
export function unpack(payload,count,bits,base,e,d) {
  requireField(payload instanceof Uint8Array && Number.isInteger(bits)&&bits>=0&&bits<=24&&Number.isInteger(count)&&count>=1&&count<=N)
  requireField(Number.isInteger(e)&&Number.isInteger(d))
  requireField(Number.isFinite(base)&&Math.abs(e)<=40&&Math.abs(d)<=12&&payload.length===Math.ceil(count*bits/8))
  let at=0,buffer=0,left=0
  const factor=2**e, scale=10**(-d), values=new Float32Array(count)
  for(let i=0;i<count;i++){
    while(left<bits){buffer=(buffer<<8)|payload[at++];left+=8}
    left-=bits
    const raw=buffer>>>left
    buffer&=(1<<left)-1
    values[i]=(base+raw*factor)*scale
    requireField(Number.isFinite(values[i]))
  }
  return values
}
const hydrology={
  '1/13/1/0':['swe',1,0,0,20000],
  '1/7/1/0':['rate',3600,0,0,4000],
  '1/8/1/0':['total',1,0,0,20000],
  '7/7/1/0':['cin',1,0,-10000,0.5]
}
// NOMADS GEFS-Chem. Local table 1, PDT 4.48, PMTC / PMTF in µg/m³.
// The filter also returns fine mineral dust and another aerosol; never sum these into totals.
const chemistry={'62001/192':'dust','62000/193':'pm25','62000/192':'pm10','62001/193':'dustFine','62008/193':'extraFine'}
export function decodeChem(bytes,run,lead){
  const {dust,pm25,pm10}=read(bytes,run,lead,chemistry)
  return {dust,pm25,pm10}
}
const expanded={...schema,...hydrology,'3/0/1/0':['pressure',.01,0,200,1150]}
export const decodeRegional=(bytes,run,lead)=>read(bytes,run,lead,expanded)
export const decodeFrame=(bytes,run,lead)=>read(bytes,run,lead,schema)
export const decodeHydro=(bytes,run,lead)=>read(bytes,run,lead,hydrology)
function read(bytes,expectedRun,lead,contract) {
  requireField(bytes instanceof Uint8Array && bytes.length<=524288 && bytes.length>=179)
  requireField(Number.isSafeInteger(expectedRun)&&expectedRun%(6*HOUR)===0&&
    Number.isInteger(lead)&&lead>=0&&lead<=120)
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const u16=i=>view.getUint16(i),u32=i=>view.getUint32(i)
  const fields={}
  const chemical=contract===chemistry
  let firstTotal=null, repeated=false
  let offset=0,messages=0,hasMean=false
  function atTime(start,ms) {
    const date=new Date(ms)
    return u16(start)===date.getUTCFullYear() && bytes[start+2]===date.getUTCMonth()+1 &&
      bytes[start+3]===date.getUTCDate() && bytes[start+4]===date.getUTCHours() && u16(start+5)===0
  }
  while(offset<bytes.length){
    requireField(++messages<=(contract===expanded?20:16) && bytes.length-offset>=179 && u32(offset)===0x47524942 &&
      bytes[offset+7]===2 && bytes[offset+6]===0 && u32(offset+8)===0)
    const begin=offset
    const end=offset+u32(offset+12)
    requireField(end>=offset+179 && end<=bytes.length && u32(end-4)===0x37373737)
    let p=offset+16
    function part(id,length) {
      requireField(p+5<=end-4)
      const q=p,len=u32(p)
      requireField(bytes[p+4]===id&&len>=5&&(!length||length===len)&&p+len<=end-4)
      p+=len
      return q
    }
    const r=part(1,21)
    requireField(u16(r+5)===7 && bytes[r+11]===1 && atTime(r+12,expectedRun) && u16(r+19)===1)
    if(contract===expanded||chemical)requireField(u16(r+7)===0 && u16(r+9)===513)
    const g=part(3,72)
    requireField(bytes[g+5]===0 && u32(g+6)===N && u16(g+10)===0 && u16(g+12)===0 &&
      bytes[g+14]===6 && u32(g+42)===0xffffffff && u32(g+30)===nx && u32(g+34)===ny &&
      u32(g+38)===0 && u32(g+46)===20000000 && u32(g+50)===30000000 && bytes[g+54]===48 &&
      u32(g+55)===44000000 && u32(g+59)===62000000 && u32(g+63)===250000 && u32(g+67)===250000 && bytes[g+71]===64)
    const f=part(4)
    requireField(u32(f)>=9 && u16(f+5)===0)
    const template=u16(f+7)
    if(chemical){
      requireField(template===48&&u32(f)===58&&bytes[f+9]===13&&bytes[f+13]===0&&
        bytes[f+35]===2&&bytes[f+37]===96&&bytes[f+41]===1&&u32(f+42)===lead&&
        bytes[f+46]===1&&bytes[f+47]===0&&u32(f+48)===0&&bytes[f+52]===255)
      // Fixed aerosol size definition only. No alternative wavelength, surface or process.
      requireField(bytes[f+24]===255&&bytes[f+36]===0&&bytes.subarray(f+38,f+41).every(v=>v===0)&&
        bytes.subarray(f+19,f+35).every((v,i)=>v===(i===5?255:0))&&bytes.subarray(f+53,f+58).every(v=>v===0))
      const fine=bytes[f+10]===193,key=chemistry[u16(f+11)+'/'+bytes[f+10]]
      requireField(key&&!fields[key]&&bytes[f+14]===(fine?7:6)&&u32(f+15)===(fine?25:10))
      const pack=part(5,21),mask=part(6,6),payload=part(7)
      requireField(p===end-4&&bytes[mask+5]===255&&u16(pack+9)===0&&u32(pack+5)===N&&bytes[pack+20]===0)
      const raw=unpack(bytes.subarray(payload+5,p),N,bytes[pack+19],view.getFloat32(pack+11),signed(u16(pack+15)),signed(u16(pack+17)))
      const out=fields[key]=new Float32Array(N)
      for(let i=0;i<N;i++){
        requireField(raw[i]>=0&&raw[i]<=100000)
        out[(ny-1-Math.floor(i/nx))*nx+i%nx]=raw[i]
      }
      offset=end
      continue
    }
    requireField((template===0&&u32(f)===34)||(template===8&&u32(f)===58))
    const tag=[bytes[f+9],bytes[f+10],bytes[f+22],u32(f+24)].join('/')
    requireField(bytes[f+11]===2 && bytes[f+13]===96 && bytes[f+23]===0 && bytes[f+28]===255 && bytes[f+17]===1)
    const snow=contract!==schema && tag==='1/13/1/0'
    const pack=part(5,21), bitmap=part(6,snow?6+Math.ceil(N/8):6), payload=part(7)
    const length=u32(pack+5)
    requireField(p===end-4 && bytes[bitmap+5]===(snow?0:255) && u16(pack+9)===0 &&
      (snow?length>0&&length<=N:length===N) && bytes[pack+20]===0)
    offset=end
    // A separate interval-mean cloud product may coexist with instantaneous cloud cover.
    const raw=unpack(bytes.subarray(payload+5,p),length,bytes[pack+19],view.getFloat32(pack+11),signed(u16(pack+15)),signed(u16(pack+17)))
    if(template===8 && (contract===hydrology || (contract===expanded && tag!=='6/1/10/0'))){
      const start=u32(f+18),duration=u32(f+49)
      requireField(atTime(f+34,expectedRun+lead*HOUR) && bytes[f+41]===1 && u32(f+42)===0 &&
        bytes[f+47]===2 && bytes[f+48]===1 && duration>0 && start+duration===lead)
      if(tag==='1/7/1/0' && bytes[f+46]===0)continue // mean rate is not instantaneous
      requireField(tag==='1/8/1/0' && bytes[f+46]===1)
      // f006 can contain both the 6 h and since-run product for the same interval.
      // Accept one exact byte-for-byte repeat only. Any difference blocks the cycle.
      if(contract===expanded && lead===6 && start===0){
        const msg=bytes.subarray(begin,end)
        if(firstTotal){
          requireField(!repeated && firstTotal.length===msg.length && firstTotal.every((v,i)=>v===msg[i]))
          repeated=true
          continue
        }
        firstTotal=msg
      }
      if(start!==0)continue // never aggregate overlapping interval accumulations
    }else if(template===8){
      requireField(!hasMean && tag==='6/1/10/0' && atTime(f+34,expectedRun+lead*HOUR) &&
        bytes[f+41]===1 && bytes[f+46]===0 && bytes[f+48]===1 &&
        u32(f+49)>0 && u32(f+18)+u32(f+49)===lead)
      hasMean=true
      continue
    }else requireField(u32(f+18)===lead && tag!=='1/8/1/0')
    requireField(Object.hasOwn(contract,tag))
    const [key,mul,add,min,max]=contract[tag]
    requireField(!fields[key])
    const values=fields[key]=new Float32Array(N)
    let used=0
    for(let i=0;i<N;i++){
      const destination=(ny-1-Math.floor(i/nx))*nx+i%nx
      if(snow && !(bytes[bitmap+6+(i>>>3)] & (128>>>(i&7)))){
        values[destination]=NaN
        continue
      }
      const x=raw[used++]*mul+add
      requireField(x>=min-0.001&&x<=max+0.001)
      values[destination]=Math.min(max,Math.max(min,x))
    }
    requireField(used===length)
  }
  requireField(Object.keys(fields).length===Object.keys(contract).length)
  return fields
}
export function joinFrames(run,leads,frames){
  requireField(Number.isSafeInteger(run)&&run%(6*HOUR)===0&&Math.abs(run)+120*HOUR<=8640000000000000&&
    Array.isArray(leads)&&Array.isArray(frames)&&leads.length>=2&&leads.length<=13&&leads.length===frames.length)
  requireField(leads.every((v,i)=>Number.isInteger(v)&&v>=0&&v<=120&&(!i||v===leads[i-1]+3)))
  const fields={}
  for(const [key] of Object.values(schema)){
    fields[key]=frames.map(frame=>frame[key])
    requireField(fields[key].every(a=>a instanceof Float32Array&&a.length===N))
  }
  const chemistryKeys=['dust','pm25','pm10']
  const extras=Object.values(hydrology).map(([key])=>key)
  if(frames.some(f=>extras.some(key=>Object.hasOwn(f,key))))for(const k of extras){
    fields[k]=frames.map(frame=>frame[k])
    requireField(fields[k].every(a=>a instanceof Float32Array&&a.length===N))
  }
  if(frames.some(f=>chemistryKeys.some(k=>Object.hasOwn(f,k))))for(const k of chemistryKeys){
    fields[k]=frames.map(f=>f[k])
    requireField(fields[k].every(a=>a instanceof Float32Array&&a.length===N))
  }
  return {...geometry,fields,run,source:'NOAA · GFS 0.25°',times:leads.map(v=>run+v*HOUR)}
}
