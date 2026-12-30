import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import * as audit from '../tools/desktop16/return-proof.mjs'

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8').replaceAll('\r','')

test('A8 return probe has no network mode or ordinary startup path',()=>{
  const host=read('windows/Host.cs')
  const commands=host.slice(host.indexOf('static void Main('))
  assert.equal(commands.split('"--resume"').length,2)
  assert(commands.indexOf('if(replay&&')<commands.indexOf('"--resume"'))
  assert(commands.indexOf('"--resume"')<commands.indexOf('else if(args.Length==1'))
  const program=read('windows/ResumeChecks.cs')
  assert(program.includes('args.Length!=3||args[1]!="--resume"||args[2]!="--offline-corpus"'))
  assert(program.includes('EMPTY STORAGE')&&program.includes('MATCH '))
  assert(program.includes('e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2'))
  assert(!program.includes('HttpClient')&&!program.includes('WebClient')&&!program.includes('SendKeys'))
  assert(read('windows/Probes.cs').includes('if(mode=="--resume")await ResumeChecks(window,dpi)'))
  assert(read('windows/build.ps1').includes('ResumeChecks.cs'))
})

test('A8 static fixture dispatcher permits only the three existing public archived operations and rejects point requests locally',async()=>{
  const host=read('windows/ResumeChecks.cs')
  const script=host.match(/const string ResumeProbe=@"([\s\S]+?)";\n/)
  assert(script)
  const calls=[]
  const clock={now:()=>1797384080256}
  const scope={URL,Date:clock,fetch:async url=>{calls.push(String(url));return 'fixture'}}
  scope.window=scope
  runInNewContext(script[1],scope,{timeout:1000})
  scope.start8('ar-metric')
  const base='https://api.open-meteo.com/v1/forecast?'
  for(const url of [base+'hourly=temperature_2m&latitude=33.34058',base+'models=gfs_global&latitude=1,2&hourly=a',
    'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=33.34058'])assert.equal(await scope.fetch(url),'fixture')
  await assert.rejects(scope.fetch(base+'latitude=33.5906&longitude=44.4009&timezone=auto'),/point refused/)
  for(const url of ['https://invalid.example/',base,base+'latitude=1,2&hourly=a','https://api.open-meteo.com/x?hourly=a'])await assert.rejects(scope.fetch(url),/unexpected request/)
  assert.equal(calls.length,3)
  assert.equal(scope.history8.calls.filter(x=>x==='point').length,1)
  assert.equal(scope.history8.calls.filter(x=>x==='unexpected').length,4)
})

test('A8 header and public packet sequence proof rejects a repeat, a missing member or a live row',()=>{
  const lines=['OFFLINE R10a1 CAPTURES / synthetic switch cases and coordinate aliases / no live evidence',
    'UTC start 2026-12-29T05:55:00.0000000Z','Document clock 1797384080256',
    'SHA256 e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2']
  const air='capture 634839c5ae5c1e1195692e2dcbd85c5e83552bd1dfbf506b1060f256ebed47f5'
  const city='capture 702974dd284a222781e03ff33be1df8cabb5ab4f4a10eb54feb5decbce02f343'
  const route='capture bc646c460fc1ee6247007fad5af5f3aa06dc519c1d31901acce4f00372430697'
  lines.push(city,air)
  for(let i=0;i<4;i++)lines.push(city,air,route,air,city,air)
  const verify=v=>audit.requireReturnTransport(v.join('\n')+'\n')
  assert.equal(verify(lines).route,4)
  for(const bad of [lines.slice(1),lines.slice(0,-1),[...lines,route],[...lines,'unmatched '+route],
    lines.with(2,'Document clock 0'),lines.with(1,'UTC start 1970-13-31T12:00:00.0000000Z'),
    lines.with(6,air),lines.with(8,city),lines.with(10,route),lines.with(21,'alias '+city),lines.with(28,route)])assert.throws(()=>verify(bad))
})

test('A8 session proof requires distinct elapsed times, grounded receipt, active focus and no second route request',()=>{
  const present={valid:true,same:true,focused:true,elapsed:true,sample:true,late:false}
  const r={id:'ar-metric',lang:'ar',rtl:true,theme:'dark',imperial:false,view:[390,844,1.5],fit:true,
    device:false,approval:false,calls:['city','air','point','route','city','air','city-failed','air'],
    point:[33.3406,44.6509],outgoing:'Open-Meteo · 33.3406°, 44.6509°',local:true,
    centre:[null,null,null,null],popup:[true,true,true,true,true],position:['33.341°, 44.651°','33.591°, 44.651°'],
    sampleUTC:'2026-12-16 01:00 UTC',departureUTC:'2026-12-16 01:24 UTC',first:[false,true,true,false],equality:false,
    after:true,steps:[899999,900000,960000,1799999].map(offset=>({...present,offset})),hiddenPolls:0,
    expired:true,expiry:1800000,expiryNotice:true,released:true,stored:false,
    cityReceipt:1797384080256,lateControls:2,source:'public archived test',historyQuality:'Forecast Experimental Historical'}
  const check=x=>audit.requireReturn(x,'ar-metric',1.5)
  check(r)
  const mutations=[{approval:true},{device:true},{theme:'light'},{lang:'en'},{view:[390,840,1.5]},{fit:false},
    {rtl:false},{id:'en-metric'},{imperial:true},{calls:[...r.calls,'route']},{calls:r.calls.with(6,'city')},
    {point:[33.341,44.651]},{outgoing:'Open-Meteo · 33.341°, 44.651°'},{local:false},{position:r.position.toReversed()},
    {first:[true,true,true,false]},{equality:true},{after:false},{sampleUTC:r.departureUTC},{departureUTC:r.sampleUTC},
    {expiry:1800001},{expired:false},{expiryNotice:false},{released:false},{stored:true},{hiddenPolls:1},
    {lateControls:1},{source:'live'},{historyQuality:'Observed'},{steps:r.steps.slice(1)},{cityReceipt:1797384080255}]
  for(const k of ['centre','popup'])r[k].forEach((v,i)=>mutations.push({[k]:r[k].with(i,k==='centre'?[33.34058,44.65088]:false)}))
  for(const [i,step] of r.steps.entries())for(const key of Object.keys(step))
    mutations.push({steps:r.steps.with(i,{...step,[key]:key==='offset'?step.offset-1:!step[key]})})
  for(const bad of mutations)assert.throws(()=>check({...r,...bad}))
})

test('A8 the clock proof requires all four stops in three frames and both columns under the correct original and later timestamps',()=>{
  const verify=audit.requireClockFrames
  assert.equal(typeof verify,'function')
  const probe=read('windows/ResumeChecks.cs')
  for(const anchor of ['clock-','snapshot8()','1797247827276','1797247827275','Clock','pageshow'])assert(probe.includes(anchor))
  const at=1797384080256
  const stub=when=>({at:when,cards:[],original:[],pairs:[]})
  for(const broken of [null,[],[stub(at),stub(at+960000),stub(at+960000)],
    [stub(at),stub(1797384240001),stub(at+960000)]]){
    assert.throws(()=>verify(broken,'en-metric'))
  }
})
