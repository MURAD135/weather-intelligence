import {verification,strictSample} from '../web/verified-sample.js'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const root=new URL('../',import.meta.url)
export const hash=b=>createHash('sha256').update(b).digest('hex')
export const read=p=>readFileSync(new URL(p,root))
export function inputHash(){
  const entries=[]
  for(const dir of ['tests/','tools/']){
    for(const item of readdirSync(new URL(dir,root),{recursive:true,withFileTypes:true})){
      if(!item.isFile()||item.name.endsWith('.pyc'))continue
      const path=relative(fileURLToPath(root),item.parentPath+'/'+item.name).replaceAll('\\','/')
      entries.push(path+'\0'+hash(read(path)))
    }
  }
  entries.push('r2:'+hash(read('docs/r2-cases.json')))
  for(const f of ['r3b-cases','point-contract','r4-cases','r4-rows','r3b-rows','r5b-rows','r5b-cases','r5b-lock','r6d-rows','r6d-cases','r6d-lock'])entries.push(f+':'+hash(read('docs/'+f+'.json')))
  return hash(entries.sort().join('\n'))
}
export function caseIds(buf,suite){
  const native=suite==='windows'
  const lines=buf.toString().trimEnd().split(/\r?\n/)
  const ids=lines.filter(x=>x.startsWith(native?'PASS ':'✔ ')).map(x=>native?x.slice(5):x.slice(2).replace(/ \([0-9.]+ms\)$/,''))
  assert(ids.length>0&&ids.every(Boolean)&&ids.length===new Set(ids).size)
  assert(!lines.some(x=>/^(?:✖|FAIL|SKIP|﹣|not ok)/.test(x)))
  if(native)assert(lines.at(-1)==='COMPLETE'&&lines.filter(x=>x==='COMPLETE').length===1)
  else for(const k of ['tests','pass','fail','cancelled','skipped','todo']){
    assert.deepEqual(lines.filter(x=>x.startsWith('ℹ '+k+' ')),['ℹ '+k+' '+(['tests','pass'].includes(k)?ids.length:0)])
  }
  return ids.sort()
}
export function requireCases(buf,suite,baseline){
  const ids=caseIds(buf,suite)
  for(const id of baseline)assert(ids.includes(id),'Missing '+id)
  return ids
}
// A signed review is still independently required. These hashes detect drift, not authorship.
export function verifyBundle(lock,scope,tools,files,now){
  assert.equal(lock.scope,scope.sha256)
  assert.equal(lock.version,scope.version)
  assert.equal(lock.inputs,tools)
  assert(Number.isSafeInteger(lock.collected)&&now>=lock.collected&&now-lock.collected<=86400000,'Evidence outside 24h review window')
  const known=JSON.parse(read('docs/r2-cases.json'))
  const counts={}
  for(const [suite,min] of Object.entries({node:159,live:17,windows:67})){
    assert.equal(known[suite].length,min)
    const path='evidence-05/tests/'+suite+'.txt'
    const ids=requireCases(files(path),suite,known[suite])
    assert.equal(hash(ids.join('\n')),lock.cases[suite])
    assert(lock.files[path])
    counts[suite]=ids.length
  }
  const base='evidence-05/desktop/oracleb/'
  const captures=JSON.parse(files(base+'index.json'))
  assert.equal(captures.length,2)
  const sources=new Set(['api.open-meteo.com/v1/forecast','air-quality-api.open-meteo.com/v1/air-quality'])
  const audit=JSON.parse(files('evidence-05/independent/results-b.json'))
  assert.equal(audit.status,'PASS')
  for(const lang of ['ar','en'])for(const units of ['metric','imperial']){
    const id=lang+'-'+units
    assert.equal(audit.modes[id].charts,16)
    assert.equal(audit.sha256[id+'.json'],hash(files(base+id+'.json')))
  }
  const required=['evidence-05/independent/results-b.json',base+'index.json','evidence-05/science/summary.json','evidence-05/matrix.json',
    'WeatherIntelligence-0.4.0-alpha.1-r3b-qa.apk','WeatherIntelligence-0.4.0-alpha.1-r3b-win-x64.zip']
  for(const {url,at,status,file} of captures){
    const u=new URL(url)
    assert(u.protocol==='https:'&&!u.username&&!u.password&&sources.delete(u.host+u.pathname))
    assert.equal(status,200)
    assert(Number.isSafeInteger(at)&&at<=lock.collected&&lock.collected-at<=86400000)
    assert(/^raw-[12]\.json$/.test(file))
    const raw=JSON.parse(files(base+file))
    const [varName,unit]=u.host==='api.open-meteo.com'?['temperature_2m','°C']:['pm2_5','μg/m³']
    for(const g of ['current_units','hourly_units'])assert.equal(raw[g][varName],unit)
    required.push(base+file)
  }
  for(const lang of ['ar','en'])for(const units of ['metric','imperial'])required.push(base+lang+'-'+units+'.json')
  for(const path of required)assert(lock.files[path],'Missing evidence '+path)
  for(const [path,digest] of Object.entries(lock.files)){
    assert(/^[a-zA-Z0-9_./-]+$/.test(path)&&!path.startsWith('/')&&!path.includes('..'))
    assert.equal(hash(files(path)),digest,path)
  }
  return counts
}

export function pointContract(row,raw,expected){
  assert.equal(row.url,expected.url,'origin, coordinates, fields, model or request units')
  assert.equal(row.status,200)
  assert.equal(row.at,expected.at)
  for(const [k,v] of Object.entries(expected.units))assert.deepEqual(raw[k],v,k)
  for(const k of ['latitude','longitude','timezone'])assert.equal(raw[k],expected[k])
  assert.equal(raw.utc_offset_seconds,expected.offset)
  assert.equal(raw.current.time,expected.current)
  assert.deepEqual(raw.hourly.time,expected.hourly)
  assert.deepEqual(raw.daily?.time,expected.daily)
}
// Preserve the original pass-only parser and baseline. An intact record can
// document a failure. The release decision must then fail independently.
export function liveResult(buf,baseline){
  const lines=buf.toString().trimEnd().split(/\r?\n/)
  if(!lines.some(l=>l.startsWith('✖')))return {ids:requireCases(buf,'live',baseline),failed:[]}
  const end=lines.indexOf('✖ failing tests:')
  assert(end>0)
  const cases=lines.slice(0,end).filter(l=>/^[✔✖] /.test(l))
  const ids=cases.map(l=>l.slice(2).replace(/ \([0-9.]+ms\)$/,'')).sort()
  assert.deepEqual(ids,baseline)
  const failed=cases.filter(l=>l.startsWith('✖')).map(l=>l.slice(2).replace(/ \([0-9.]+ms\)$/,''))
  assert.deepEqual(failed,['Baghdad four global models agree on the valid timestamps'])
  assert(!lines.some(l=>/^(?:FAIL|SKIP|﹣|not ok)/.test(l)))
  assert.deepEqual(lines.filter(l=>l.startsWith('✖')), [cases.find(l=>l.startsWith('✖')),'✖ failing tests:',cases.find(l=>l.startsWith('✖'))])
  assert(lines.some(l=>l.trim()==='AssertionError [ERR_ASSERTION]: ecmwf_ifs025 precip'))
  for(const [k,n] of Object.entries({tests:17,pass:16,fail:1,cancelled:0,skipped:0,todo:0})){
    assert.deepEqual(lines.filter(x=>x.startsWith('ℹ '+k+' ')),['ℹ '+k+' '+n])
  }
  return {ids,failed}
}
export const revision='0.4.0-alpha.1-r7b'
export function verifyCurrent(lock,scope,tools,files,now){
  assert.equal(lock.format,7)
  assert.equal(lock.revision,revision)
  assert.equal(lock.scope,scope.sha256)
  assert.equal(lock.version,scope.version)
  assert.equal(lock.inputs,tools)
  assert(Number.isSafeInteger(lock.collected)&&now>=lock.collected&&now-lock.collected<=86400000)
  const known=JSON.parse(read('docs/r6d-cases.json')),counts={}
  for(const [name,sha] of Object.entries(lock.files)){
    assert(/^[a-zA-Z0-9_./-]+$/.test(name)&&!name.startsWith('/')&&!name.includes('..'))
    assert.equal(hash(files(name)),sha,name)
  }
  function required(path){
    const name='evidence-09/'+path
    assert(Object.hasOwn(lock.files,name),'Missing '+path)
    return files(name)
  }
  const json=p=>JSON.parse(required(p))
  for(const [suite,min] of Object.entries({node:249,live:17,windows:67})){
    assert.equal(known[suite].length,min)
    const file=required('tests/'+suite+'.txt')
    const run=suite==='live'?liveResult(file,known.live):{ids:requireCases(file,suite,known[suite]),failed:[]}
    const {ids}=run
    if(suite==='live'){
      assert.deepEqual(lock.failed,run.failed)
      counts.liveFailed=run.failed.length
    }
    assert.equal(hash(ids.join('\n')),lock.cases[suite])
    counts[suite]=ids.length-run.failed.length
  }
  assert.equal(hash(required('desktop/verify09b/check.txt')),hash(required('tests/windows.txt')))
  const bundles=json('tests/packages.json')
  assert.deepEqual(bundles.map(b=>b.archive),['2-win-x64.zip','-qa.apk'].map(s=>'WeatherIntelligence-'+revision+s))
  for(const b of bundles){
    assert.equal(b.web,68)
    assert.equal(b.sha256,lock.files[b.archive])
    assert.equal(hash(files(b.archive)),b.sha256)
  }
  const exe=bundles[0].members['win-x64/weatherintelligence.exe']
  const expected=JSON.parse(read('docs/point-contract.json'))
  const rows=json('desktop/oracle09b/index.json')
  assert.equal(rows.length,2)
  assert.equal(new Set(rows.map(r=>r.file)).size,2)
  for(const [i,row] of rows.entries()){
    assert(/^raw-[12]\.json$/.test(row.file))
    assert(row.at<=lock.collected&&lock.collected-row.at<=86400000)
    pointContract(row,json('desktop/oracle09b/'+row.file),expected[i])
  }
  const ids=new Set()
  for(const name of ['survey','verify','oracle','identity','pairs','polar','ux']){
    const dir='desktop/'+name+'09b/',meta=json(dir+'capture.json')
    assert.equal(meta.exe,exe)
    assert(/^[a-f0-9]{32}$/.test(meta.run)&&!ids.has(meta.run))
    ids.add(meta.run)
    assert(required(dir+'binding.txt').toString().startsWith('MATCH '+meta.run+' --'+name))
    for(const [file,h] of Object.entries(meta.hashes))assert.equal(hash(required(dir+file)),h)
  }
  const audit=json('independent/oracle09b-oracle-retry.json')
  assert.equal(audit.status,'PASS')
  for(const [name,sha] of Object.entries(audit.sha256))assert.equal(hash(required('desktop/oracle09b/'+name)),sha)
  for(const [name,n] of [['oracle09b',58],['oracle08fixture',62]]){
    const negative=name==='oracle09b'?json('independent/'+name+'-negative-retry.json'):JSON.parse(files('evidence-08/independent/oracle08fixture-negative.json'))
    assert(negative.status==='PASS'&&negative.tested>=n)
  }
  const survey=json('independent/survey.json'),sky=json('sky/result.json'),pole=json('sky/polar-b.json')
  assert(sky.status==='PASS'&&sky.exe===exe&&sky.covered===33&&pole.exe===exe)
  assert.equal(survey.run,json('desktop/survey09b/capture.json').run)
  for(const lang of ['ar','en'])for(const unit of ['metric','imperial']){
    const id=lang+'-'+unit
    assert.equal(audit.modes[id]['chart cells'],1119)
    assert.equal(audit.modes[id]['chart paint checks'],48)
    assert.equal(sky.modes[id].refused,16)
    for(const k of [id,'summer-'+id])assert.deepEqual(pole.modes[k],{verified:true,rejected:4})
    assert(pole.maxAltitude< -2&&pole.minAltitude>2)
    assert.equal(Object.keys(survey.modes[id]).length,12)
    assert(Object.values(survey.modes[id]).every(x=>x==='PASS'))
  }
  const matrix=json('matrix.json').rows
  assert.equal(hash(required('matrix.json')),'cf9fbb81fbc41b139cc5a11fc95c20bc731a4951feaa0625ecc60c88beee5473')
  assert.deepEqual(matrix.slice(0,317).map(r=>[r.screen,r.model,r.field,r.unit]),JSON.parse(read('docs/r6d-rows.json')))
  assert(matrix.length===327&&matrix.every(r=>r.covered&&r.decision==='BLOCKED'&&required(r.independent)))
  const folder='cart/candidate/',cart=json(folder+'result.json')
  assert.equal(cart.identity.exe,exe)
  assert(cart.total===576&&!cart.failed.length&&cart.passed.length===576&&cart.mutationsRejected.length>=25)
  assert.equal(Object.keys(cart.observations).length,62)
  for(const [name,digest] of Object.entries(cart.observations))assert.equal(hash(required(folder+'observed/'+name)),digest)
  const pairs=json('pairs/summary.json')
  assert(pairs.passed===25&&pairs.rejected.length>=20&&Object.keys(pairs.sha256).length===10&&pairs.sha256['capture.json'])
  assert.equal(pairs.exe,exe)
  assert.deepEqual([pairs.cards,pairs.negativeAmountsMasked,pairs.exclusionNoteCaptured,pairs.missingDifferences],[2304,24,true,144])
  assert.equal(pairs.rejected.length,62)
  assert.equal(pairs.positivePrecipitationBars,12)
  assert.equal(pairs.precipitationZeroMarks,348)
  for(const [name,digest] of Object.entries(pairs.sha256))assert.equal(hash(required('desktop/pairs09b/'+name)),digest)
  const primary=json('science/summary.json'),strict=json('science/strict.json')
  assert.deepEqual(primary,verification)
  for(const [k,v] of Object.entries(strictSample))assert.equal(strict[k],v)
  for(const sample of [primary,strict]){
    assert.equal(sample.planned,408)
    assert.equal(sample.matured+sample.pending,408)
    assert.equal(sample.matched+sample.missing+sample.ambiguous,sample.matured)
  }
  assert.deepEqual([primary.matched,primary.distinctMatched,strict.matched,strict.distinctMatched],[164,46,113,32])
  assert.equal(primary.asOf,strict.asOf)
  assert(required('desktop/ux09b/checks.txt').toString().trim().endsWith('COMPLETE'))
  // Retain the complete previous sealed corpus, including independent city,
  // synthetic, forecast and chemistry evidence. No earlier cases count as R7 display proof.
  const previous=read('docs/r6d-lock.json')
  assert.equal(hash(previous),'e4c4c4ca325a534b1116a62d39052d0317cc00afab42c6848ba6055103b42049')
  for(const [path,sha] of Object.entries(JSON.parse(previous).files))assert.equal(lock.files[path],sha)
  for(const lead of [6,9,12,15,18])
    assert.equal(hash(read('tests/fixtures/gefs/'+lead+'.bin')),lock.files['evidence-07/chem/chem12'+String(lead).padStart(3,'0')+'.bin'])
  assert.equal(hash(JSON.stringify(Object.entries(lock.files).sort())),'1172d1d3c08e02805b01a93d8b3073d58c88e13d285bc13f27efa11c311e92c2')
  return counts
}
// Header diagnostics are explanatory only. A matching header has no power
// to grant clearance or replace verification of the signed-off evidence.
export function evidenceGaps(lock,scope,tools,now){
  const issues=[]
  if(lock?.format!==7)issues.push('DIFFERENT_PROOF_FORMAT')
  if(lock?.revision!==revision)issues.push('DIFFERENT_REVIEW_REVISION')
  if(lock?.scope!==scope.sha256)issues.push('DIFFERENT_SCOPE')
  if(lock?.version!==scope.version)issues.push('DIFFERENT_VERSION')
  if(lock?.inputs!==tools)issues.push('DIFFERENT_REVIEW_TOOLS')
  if(!Number.isSafeInteger(now)||now<0)issues.push('INVALID_REVIEW_TIME')
  else if(!Number.isSafeInteger(lock?.collected)||lock.collected<0)issues.push('INVALID_COLLECTION_TIME')
  else if(now<lock.collected)issues.push('FUTURE_COLLECTION')
  else if(now-lock.collected>86400000)issues.push('EXPIRED_COLLECTION')
  return issues
}
export function evidence(scope){
  try{
    const raw=read('docs/evidence-lock.json')
    const seal=read('docs/evidence-lock.sha256').toString().trim()
    assert.equal(hash(raw),seal)
    const lock=JSON.parse(raw),tools=inputHash(),now=Date.now()
    const issues=evidenceGaps(lock,scope,tools,now)
    if(issues.length)return {intact:false,reason:'EVIDENCE_HEADER_NOT_CURRENT',issues}
    const counts=verifyCurrent(lock,scope,tools,path=>read('../'+path),now)
    return {intact:true,counts,seal}
  }catch(e){
    return {intact:false,reason:e.code||'invalid evidence'}
  }
}
