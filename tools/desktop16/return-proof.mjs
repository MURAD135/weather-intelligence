// Independent receipt checks. Never import the client or recreate an observed time.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const modes={
  'ar-metric':['ar','dark',false,390,844],
  'en-metric':['en','light',false,1280,950],
  'en-imperial':['en','dark',true,320,700],
  'ar-imperial':['ar','light',true,1024,850]
}
const stamp=1797384080256
const sha=b=>createHash('sha256').update(b).digest('hex')
const trip='capture bc646c460fc1ee6247007fad5af5f3aa06dc519c1d31901acce4f00372430697'
const air='capture 634839c5ae5c1e1195692e2dcbd85c5e83552bd1dfbf506b1060f256ebed47f5'
const weather='capture 702974dd284a222781e03ff33be1df8cabb5ab4f4a10eb54feb5decbce02f343'
const corpus='e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2'

export function requireReturnTransport(trace){
  assert.equal(typeof trace,'string')
  const lines=trace.replaceAll('\r\n','\n').split('\n')
  assert.equal(lines.length,31)
  assert.equal(lines.pop(),'')
  assert.equal(lines[0],'OFFLINE R10a1 CAPTURES / synthetic switch cases and coordinate aliases / no live evidence')
  assert.match(lines[1],/^UTC start \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7}Z$/)
  assert.equal(new Date(lines[1].slice(10)).toISOString(),lines[1].slice(10,33)+'Z')
  assert.equal(lines[2],'Document clock '+stamp)
  assert.equal(lines[3],'SHA256 '+corpus)
  const pair=i=>assert.deepEqual(lines.slice(i,i+2).sort(),[air,weather].sort())
  pair(4)
  for(let i=6;i<lines.length;i+=6){
    pair(i)
    assert.equal(lines[i+2],trip)
    pair(i+3)
    assert.equal(lines[i+5],air)
  }
  return {delivered:lines.length-4,route:4,refusedPointInPage:4,failedCityInPage:4}
}

export function requireReturn(r,id,dpi){
  assert(Object.hasOwn(modes,id))
  const [lang,theme,imperial,w,h]=modes[id]
  assert.equal(dpi,1.5)
  assert.deepEqual([r.id,r.lang,r.rtl,r.theme,r.imperial,r.view,r.fit],[id,lang,lang==='ar',theme,imperial,[w,h,dpi],true])
  assert.deepEqual([r.device,r.approval,r.source,r.cityReceipt],[false,false,'public archived test',stamp])
  assert.deepEqual(r.calls,['city','air','point','route','city','air','city-failed','air'])
  assert.deepEqual(r.centre,[null,null,null,null])
  assert.deepEqual(r.popup,[true,true,true,true,true])
  assert.deepEqual([r.local,r.hiddenPolls,r.lateControls],[true,0,2])
  // One eastward 0.25 degree step and one northward step at x8.
  assert.deepEqual(r.position,['33.341°, 44.651°','33.591°, 44.651°'])
  assert.deepEqual(r.point,[33.3406,44.6509])
  assert.equal(r.outgoing,'Open-Meteo · 33.3406°, 44.6509°')
  assert.deepEqual([r.sampleUTC,r.departureUTC],['2026-12-16 01:00 UTC','2026-12-16 01:24 UTC'])
  assert.deepEqual(r.first,[false,true,true,false])
  assert.deepEqual([r.equality,r.after,r.historyQuality],[false,true,'Forecast Experimental Historical'])
  assert.deepEqual(r.steps.map(a=>a.offset),[899999,900000,960000,1799999])
  for(const a of r.steps)
    assert.deepEqual([a.valid,a.same,a.focused,a.elapsed,a.sample,a.late],[true,true,true,true,true,false])
  assert.deepEqual([r.expiry,r.expired,r.expiryNotice,r.released,r.stored],[1800000,true,true,true,false])
}

// Check the public route at initial selection, one millisecond after
// departure and after the city refresh. The independent reader rebuilds
// all values and actual arrival times from the original hourly packet.
export function requireClockFrames(frames,id){
  assert(Array.isArray(frames)&&frames.length===3)
  assert(Object.hasOwn(modes,id))
  const ar=modes[id][0]==='ar'
  const dictionary={Estimated:'تقدير',Derived:'مشتق',Forecast:'توقع',Experimental:'تجريبي',
    Historical:'تاريخي',Invalid:'غير صالح',Unavailable:'غير متاح'}
  const offsets=[stamp,1797384240001,stamp+960000]
  const signatures=[]
  let seen=0
  for(const [j,{at,cards,original,pairs}] of frames.entries()){
    assert.equal(at,offsets[j])
    assert.deepEqual([cards.length,original.length,pairs.length],[4,4,4])
    const signature=[]
    function read(cell,kind,prior){
      assert(typeof cell.text==='string'&&cell.text.trim().length>0&&cell.text.length<110)
      assert(Array.isArray(cell.bdi))
      const flags=cell.flags.split(' ')
      assert.equal(flags[0],kind)
      assert.equal(flags[1],'Experimental')
      assert.deepEqual(flags,[kind,'Experimental',...['Invalid','Unavailable'].filter(k=>flags.includes(k)),...(prior?['Historical']:[])])
      assert.equal(cell.description,flags.map(k=>ar?dictionary[k]:k).join(' · '))
      signature.push([cell.text,cell.bdi,flags.filter(k=>k!=='Historical')])
      seen++
    }
    for(let i=0;i<4;i++){
      const card=cards[i],row=original[i],pair=pairs[i]
      assert.deepEqual([card.length,row.length,pair.length],[3,5,6])
      const [eta,forecast,value]=card
      const lateEta=!i&&j>0,lateSample=!i
      read(eta,'Estimated',lateEta);read(forecast,'Derived',lateSample)
      read(value,'Forecast',lateSample)
      for(const [n,cell] of row.entries())read(cell,n?'Forecast':'Derived',lateSample)
      const utc=s=>{assert.match(s,/^2026-12-16 \d\d:\d\d UTC$/);return Date.parse(s.slice(0,16).replace(' ','T')+'Z')}
      for(let n=0;n<pair.length;n++){
        assert.equal(pair[n].length,2)
        const [a,b]=pair[n]
        const kind=n<2?['Estimated','Derived'][n]:'Forecast'
        read(a,kind,n?lateSample:lateEta);read(b,kind,false)
        if(n<2){
          assert.equal(card[n].bdi.length,1)
          assert.equal(a.bdi.length,2);assert.equal(b.bdi.length,2)
          assert.equal(a.bdi.join(' '),card[n].bdi[0])
          const t=utc(a.bdi.join(' '))
          assert.equal(at>t,n?lateSample:lateEta)
          assert.equal(utc(b.bdi.join(' ')),t+7200000)
          if(n)assert.equal(row[0].text+' UTC',card[1].bdi[0])
        }else{
          const main=row[[1,2,4,3][n-2]]
          assert.equal(a.text,main.text)
          assert.equal(a.flags,main.flags)
          if(n===2)assert.equal(value.text,a.text+' '+(modes[id][2]?'°F':'°C'))
        }
      }
    }
    signatures.push(sha(JSON.stringify(signature)))
  }
  assert.equal(new Set(signatures).size,1)
  assert.equal(seen,240)
  return seen
}

export function inspectReturn(meta,read,digest,exe,tree){
  assert.equal(meta.exe,exe)
  assert.equal(meta.label,'resume')
  assert.equal(meta.packageSHA256,tree)
  assert.deepEqual(meta.execution.arguments,['--resume','--offline-corpus'])
  assert.equal(meta.execution.packageBefore,tree)
  assert.equal(meta.execution.packageAfter,tree)
  assert.deepEqual([meta.execution.exe.toLowerCase(),meta.execution.exit],[exe,0])
  assert.match(meta.run,/^[0-9a-f]{32}$/)
  const a=Date.parse(meta.execution.start),b=Date.parse(meta.execution.end)
  assert(a<b&&b<=Date.parse(meta.sealedUTC))
  const packet=requireReturnTransport(read('replay.txt').toString('utf8'))
  assert.equal(read('binding.txt').toString().replaceAll('\r','').trimEnd(),'MATCH '+meta.run+' --resume\nEMPTY STORAGE')
  const log=read('checks.txt').toString().trimEnd().split(/\r?\n/)
  const passes=log.filter(s=>s.startsWith('PASS '))
  assert.equal(log[0],'--resume 159.0.4402.78')
  assert.equal(log.at(-1),'COMPLETE')
  assert(!log.some(s=>/^(FAIL|SKIP|ERROR)/.test(s)))
  const ids=Object.keys(modes)
  let points=0,rejected=0
  for(const id of ids){
    const v=JSON.parse(read('resume-'+id+'.json'))
    requireReturn(v,id,1.5)
    assert.deepEqual([v.cursor,v.focus,v.nextClose,v.recovered],[v.position[0],true,true,true])
    const phases=['positions','popup','storage','initial','expiry']
    const states=phases.map(tag=>{
      const prefix=tag+' '+id+' '
      const hits=log.filter(line=>line.startsWith(prefix))
      assert.equal(hits.length,1)
      return JSON.parse(hits[0].slice(prefix.length))
    })
    const first=states[0],last=states[4]
    assert(first.calls.length===2&&last.calls.length===8)
    assert.equal(last.centre.length,4)
    for(const field of ['id','centre','point','fit','calls','first','popup','expiry','expired','steps'])
      assert.equal(JSON.stringify(last[field]),JSON.stringify(v[field]))
    assert.equal(states[1].popup.length,5)
    assert.equal(states[2].point[0],v.point[0])
    assert.equal(states[3].first[0],false)
    for(const key of ['local','past','kept','expired']){
      const image=read(key+'-'+id+'.png')
      assert(image.length>2000&&image.subarray(0,8).toString('hex')==='89504e470d0a1a0a')
      assert.equal(image.readUInt32BE(16),v.view[0]*1.5)
      assert.equal(image.readUInt32BE(20),v.view[1]*1.5)
      points++
    }
    const reject=f=>{
      const copy=structuredClone(v)
      f(copy)
      assert.throws(()=>requireReturn(copy,id,1.5),{name:'AssertionError'})
      rejected++
    }
    for(let j=0;j<v.centre.length;j++)reject(x=>x.centre[j]=[33.34058,44.65088])
    for(let j=0;j<v.popup.length;j++)reject(x=>x.popup[j]=false)
    for(let j=0;j<v.steps.length;j++)for(const k of Object.keys(v.steps[j]))
      reject(x=>{x.steps[j][k]=k==='offset'?x.steps[j][k]+1:!x.steps[j][k]})
    for(const k of ['fit','device','approval','local','equality','after','expired','expiryNotice','released','stored'])
      reject(x=>x[k]=!x[k])
    for(const k of ['expiry','cityReceipt','hiddenPolls','lateControls'])reject(x=>x[k]++)
    reject(x=>x.calls.push('route'))
    reject(x=>x.point[1]=44.651)
    reject(x=>x.historyQuality='Observed')
  }
  assert.equal(points,16)
  assert.equal(rejected,216)
  let annotated=0
  for(const id of ids){
    const data=JSON.parse(read('clock-'+id+'.json'))
    annotated+=requireClockFrames(data,id)
    for(let i=0;i<3;i++)for(let k=0;k<4;k++){
      const copy=structuredClone(data)
      copy[i].pairs[k][1][0].flags='Observed'
      assert.throws(()=>requireClockFrames(copy,id),{name:'AssertionError'})
      rejected++
    }
  }
  assert.equal(annotated,960)
  for(const bad of [false,true]){
    const prefix=bad?'world-conflict ':'world-equality '
    const rows=log.filter(s=>s.startsWith(prefix))
    assert.equal(rows.length,1)
    const [at,label,count,paused,calls]=JSON.parse(rows[0].slice(prefix.length))
    assert.deepEqual([at,count,paused,calls],[bad?1797247827275:1797247827276,bad?0:6,true,8])
    assert.match(label,bad?/حُجب الحقل/:/5h 30m/)
    const pic=read(bad?'receipt-withheld.png':'receipt-equality.png')
    assert.equal(pic.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
    assert.deepEqual([pic.readUInt32BE(16),pic.readUInt32BE(20)],[1536,1275])
    points++
  }
  assert.equal(passes.length,75)
  assert.equal(rejected,264)
  return {scope:'Private WebView replay using archived city and route, simulated events and clock. No provider or physical input.',
    exe,tree,receipt:digest,run:meta.run,views:ids,packet,passes:passes.length,images:points,annotated,mutations:rejected,
    clock:'synthetic',liveObservation:false,skill:false,accuracyGate:'BLOCKED',publicationAuthorized:false}
}
