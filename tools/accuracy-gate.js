import {evidence} from './evidence.js'
// DATA_ACCURACY_GATE. No network, credentials, synthesized observations or self-approval.
import {readFileSync as read,readdirSync as list} from 'node:fs'
import {createHash} from 'node:crypto'
import {relative as rel} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {assemble,levels} from '../web/cycles.js'
import {seed} from '../web/seed.js'
import {snapshot} from '../web/snapshot.js'
import {decodeSupplement,decodeFile} from '../web/grid-data.js'
import {layers,mapLayers,displayMetric} from '../web/flowDraw.js'
import {checkGrid,frameAt,valueAt} from '../web/flow.js'

const root=new URL('../',import.meta.url)
const file=p=>read(new URL(p,root))
const pkg=JSON.parse(file('package.json'))
const legacy='wind rate total swe cin c skin gust msl humidity cloud dew visibility cape dust pm25 pm10'.split(' ')
const units='m/s mm/h mm mm J/kg °C °C m/s hPa % % °C m J/kg µg/m³ µg/m³ µg/m³ gpm hPa'.split(' ')
const surface=['wind','c','skin','pressure','humidity']
const upper=['wind','c','humidity','height']
const keys=[...legacy,'height','pressure']
export function legends(table){
  for(const [i,k] of keys.entries()){
    const [ar,en,unit,breaks,colors]=table[k]
    assert.equal(unit,units[i],k)
    assert.ok(/[ء-ي]/.test(ar)&&/[A-Za-z]/.test(en))
    assert.equal(breaks.length,6)
    assert.equal(colors.length,6)
    assert.ok(breaks.every((v,j)=>Number.isFinite(v)&&(!j||v>breaks[j-1])))
    assert.ok(colors.every(v=>/^#[a-f0-9]{6}$/i.test(v)))
  }
}
export async function checks(){
  assert.deepEqual(Object.keys(layers),legacy)
  assert.deepEqual(levels,['1000','925','850','700','500','300','250','200'])
  legends(mapLayers)
  const extra=await decodeSupplement(file('web/hydro.bin'))
  assert.equal(snapshot.frames.length,13)
  for(const [i,row] of snapshot.frames.entries()){
    assert.equal(row.lead,9+i*3)
    const frame={...await decodeFile(file('web/f'+String(row.lead).padStart(3,'0')+'.bin'),row),...extra[i]}
    for(const k of [...legacy.slice(1),'u','v'])assert.ok(frame[k]?.some(Number.isFinite),k)
  }
  const grid=await assemble(seed.map(r=>({...r,bytes:file('web/world'+r.lead+'.bin')})),'W')
  assert.ok(checkGrid(grid))
  assert.equal(grid.run,Date.UTC(2026,11,14,6))
  const speed=[12.839672254,15.128076930,13.970239907,14.886868605,15.399732637]
  const c=[17.229988271,14.860701299,13.303962332,12.182369916,11.375684682]
  for(const [i,time] of grid.times.entries()){
    const frame=frameAt(grid,time)
    for(const k of surface){
      const v=valueAt(grid,frame,k,33.341,44.401)
      assert.ok(Number.isFinite(v))
      if(k==='wind'||k==='c')assert.ok(Math.abs(displayMetric(k,false)[1](v)-(k==='wind'?speed:c)[i])<1e-6)
    }
  }
  const fingerprint=createHash('sha256')
  for(const dir of ['web/','science/','windows/','android/app/src/main/']){
    for(const p of list(new URL(dir,root),{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
      .map(e=>e.parentPath+'/'+e.name).sort()){
      const relative=rel(fileURLToPath(root),p).replaceAll('\\','/')
      fingerprint.update(relative+'\0'+createHash('sha256').update(read(p)).digest('hex')+'\n')
    }
  }
  return {version:pkg.version,sha256:fingerprint.digest('hex'),snapshot:legacy,surface,upper,levels}
}
// Each release must add an independently reviewed, immutable evidence record.
// The open alpha has no grant. A passing diagnostic never creates one.
const approvals=new Map()
const unresolved=[
 'No full end-to-end independent field review for every platform, time, layer and locale',
 'Model run and native resolution unknown for some city, air, marine, route and ensemble data',
 'No complete prospective station comparison, calibrated precipitation sample or external sign-off',
 'Remaining levels, projections, palettes, derived values and summaries need independent evidence'
]
export function decision(scope){
  const approved=approvals.get(scope.version)
  const blocked=[...unresolved]
  const proof=evidence(scope)
  if(!proof.intact||approved&&approved.seal!==proof.seal)blocked.push('Evidence manifest missing, altered or expired')
  if(proof.intact&&proof.counts.liveFailed)blocked.push('Required live suite failed: incomplete multi-model precipitation coverage')
  if(!approved||approved.sha256!==scope.sha256)blocked.push('No independent approval for this build')
  if(!approved||approved.openCritical!==0)blocked.push('Critical issue clearance not established')
  return {gate:'DATA_ACCURACY_GATE',status:blocked.length?'BLOCKED':'PASS',scope,blocked,proof}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const args=process.argv.slice(2)
  assert.ok(!args.length||args.length===1&&['--diagnostic','--release'].includes(args[0]))
  let report
  try{report=decision(await checks())}
  catch(e){report={gate:'DATA_ACCURACY_GATE',status:'BLOCKED',blocked:['Invalid scope, source, units or field contract'],reason:e.code||'invalid'}}
  console.log(JSON.stringify(report,null,2))
  if(report.status!=='PASS'&&args[0]!=='--diagnostic')process.exitCode=2
}
