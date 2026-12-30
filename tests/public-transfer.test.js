import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {dataset} from '../docs/data/archive.js'
import {decodeAtlas} from '../docs/atlas.js'
import {createTransfer} from '../docs/transfer.js'
import {createPreview} from '../tools/serve.mjs'

const raw=new Uint8Array(await readFile(new URL('../docs/data/archive.bin',import.meta.url)))
const sum=b=>createHash('sha256').update(b).digest('hex')
const edge=n=>dataset.frames.slice(0,n).reduce((s,f)=>s+f.length,0)
const headers={'content-type':'application/octet-stream'}
const response=(b=raw,more={},status=200)=>new Response(b,{status,headers:{...headers,...more}})
const part=(n,more={},data=raw.subarray(n))=>response(data,{
  'content-range':'bytes '+n+'-'+(raw.length-1)+'/'+raw.length,
  'content-length':String(raw.length-n),...more
},206)
function fake(next){
  const requests=[]
  const instance=createTransfer(dataset,async(url,options)=>{
    const range=options.headers?new Headers(options.headers).get('range'):null
    requests.push({url:url.href,options,range})
    return next(requests.length,range)
  })
  return {instance,requests}
}
function empty(instance){
  assert.equal(instance.frames,0)
  assert.equal(instance.verified,0)
  assert.equal(instance.busy,false)
}
function interrupted(n,error){
  let sent=false
  return new Response(new ReadableStream({
    pull(c){
      if(sent){c.error(error);return}
      c.enqueue(raw.subarray(0,n));sent=true
    }
  }),{headers})
}
test('A single compressed download retains the exact 143 planes and has no visitor parameters',async()=>{
  const {instance,requests}=fake(()=>response(raw,{'content-length':'2103958','content-encoding':'gzip'}))
  const updates=[]
  const grid=await instance.read(false,state=>updates.push(state))
  empty(instance)
  assert.equal(requests.length,1)
  const [{url,range,options}]=requests
  assert.equal(url,new URL('../docs/data/archive.bin',import.meta.url).href)
  assert.equal(range,null)
  assert.equal(options.credentials,'omit')
  assert.equal(options.redirect,'error')
  assert.equal(options.referrerPolicy,'no-referrer')
  assert.equal(options.mode,'same-origin')
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(updates.length,13)
  for(const [i,s] of updates.entries()){
    assert.equal(s.frames,i+1)
    assert.equal(s.verified,edge(i+1))
    assert.equal(s.total,13)
  }
  const baseline=await decodeAtlas(dataset,raw)
  assert.deepEqual(grid.times,baseline.times)
  assert.equal(Object.keys(grid.fields).length,11)
  for(const [key,frames] of Object.entries(grid.fields)){
    assert.equal(frames.length,13)
    for(const [j,plane] of frames.entries())assert.equal(sum(plane),sum(baseline.fields[key][j]))
  }
})

test('A timeout saves only entire verified frames and resumes on explicit request only',async()=>{
  const end=edge(8)
  const {instance,requests}=fake(id=>id===1?interrupted(end+12059,new DOMException('Timed out','TimeoutError')):part(end))
  await assert.rejects(instance.read())
  assert.equal(requests.length,1)
  assert.equal(instance.verified,end)
  assert.equal(instance.frames,8)
  assert.equal(instance.busy,false)
  const updates=[]
  const recovered=await instance.read(true,s=>updates.push(s.frames))
  assert.equal(requests.length,2)
  assert.equal(requests[1].range,'bytes='+end+'-')
  assert.notEqual(requests[0].options.signal,requests[1].options.signal)
  assert.equal(requests[1].options.cache,'no-store')
  assert.deepEqual(updates,[9,10,11,12,13])
  assert.equal(recovered.times.length,13)
  empty(instance)
})

test('Restart, an ignored range and repeated interruptions never concatenate a full response',async()=>{
  for(const restart of [true,false]){
    const {instance,requests}=fake(id=>id===1?response(raw.subarray(0,edge(2))):response())
    await assert.rejects(instance.read())
    assert.equal(instance.verified,edge(2))
    const states=[]
    const grid=await instance.read(!restart,s=>states.push(s.frames))
    assert.equal(requests[1].range,restart?null:'bytes='+edge(2)+'-')
    assert.equal(requests[1].options.cache,'no-store')
    assert.equal(states[0],restart?1:0)
    assert.equal(states.length,restart?13:14)
    assert.equal(grid.times.length,13)
    empty(instance)
  }
  const {instance,requests}=fake(id=>id===1?response(raw.subarray(0,edge(3)+72)):
    id===2?part(edge(3),{},raw.subarray(edge(3),edge(9)+100)):part(edge(9)))
  await assert.rejects(instance.read())
  await assert.rejects(instance.read(true))
  assert.equal(instance.verified,edge(9))
  await instance.read(true)
  assert.deepEqual(requests.map(r=>r.range),[null,'bytes='+edge(3)+'-','bytes='+edge(9)+'-'])
  empty(instance)
})

test('Invalid transport, provenance or incomplete final framing never exposes a prefix as a grid',async()=>{
  const changed=raw.slice(0,edge(3))
  changed[edge(2)+234]^=1
  const tooLong=new Uint8Array(raw.length+1);tooLong.set(raw)
  for(const next of [
    ()=>response(changed),()=>response(tooLong),()=>response(raw,{'content-type':'text/html'}),
    ()=>response(raw,{'content-length':String(raw.length+1)}),()=>response(raw,{'content-length':'four'}),
    ()=>response(raw,{'content-encoding':'unknown'}),()=>part(0),
    ()=>response(raw,{'content-range':'bytes 0-10/11'}),()=>response(raw,{},403),
    ()=>interrupted(raw.length,Error('no trailer')),()=>response(raw.subarray(0,edge(1)-1))
  ]){
    const {instance,requests}=fake(next)
    await assert.rejects(instance.read())
    empty(instance)
    await assert.rejects(instance.read(true))
    assert.equal(requests.length,1)
  }
  let calls=0
  for(const invalid of [{asset:'changed.bin'},{run:dataset.run+3600000},{sha256:'b'.repeat(64)},{publication:0}]){
    await assert.rejects(async()=>createTransfer({...dataset,...invalid},()=>{calls++}).read())
  }
  assert.equal(calls,0)
})

test('Range requests refuse wrong offsets, encodings, errors and modified suffixes',async()=>{
  const n=edge(4),total=raw.length
  const bad=raw.slice(n);bad[bad.length-1]^=4
  for(const next of [
    ()=>part(n,{'content-range':'bytes '+(n+1)+'-'+(total-1)+'/'+total}),
    ()=>part(n,{'content-range':'bytes '+n+'-'+total+'/'+total}),
    ()=>part(n,{'content-range':'bytes '+n+'-'+(total-1)+'/*'}),
    ()=>part(n,{'content-encoding':'gzip'}),()=>part(n,{'content-length':String(total)}),
    ()=>response(raw.subarray(n),{},206),()=>part(n,{},bad),()=>response(raw,{},416),()=>response(raw,{},503)
  ]){
    const {instance,requests}=fake(id=>id===1?response(raw.subarray(0,n)):next())
    await assert.rejects(instance.read())
    assert.equal(instance.verified,n)
    await assert.rejects(instance.read(true))
    empty(instance)
    assert.equal(requests.length,2)
  }
})

test('A second click cannot open a concurrent archive transfer or consume progress',async()=>{
  let release
  const {instance,requests}=fake(()=>new Promise(resolve=>{release=resolve}))
  const first=instance.read()
  assert.ok(instance.busy)
  await assert.rejects(instance.read())
  await assert.rejects(instance.read(true))
  assert.ok(instance.busy)
  release(response())
  await first
  assert.equal(requests.length,1)
  empty(instance)
})

test('The preview serves only a single bounded archive suffix and rejects malformed ranges',async()=>{
  const server=createPreview()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const root='http://127.0.0.1:'+server.address().port+'/'
  const ask=(range,name='data/archive.bin')=>fetch(root+name,{headers:{Range:range}})
  try{
    const end=edge(12),r=await ask('bytes='+end+'-')
    assert.equal(r.status,206)
    assert.equal(r.headers.get('content-range'),'bytes '+end+'-'+(raw.length-1)+'/'+raw.length)
    assert.equal(r.headers.get('content-type'),headers['content-type'])
    assert.equal(sum(new Uint8Array(await r.arrayBuffer())),dataset.frames[12].sha256)
    for(const range of ['bytes=-20','bytes=0-4,10-','bytes=0-','bytes='+raw.length+'-','bytes=1-33','bytes=999999999999999-']){
      const res=await ask(range)
      assert.equal(res.status,416)
      assert.equal(res.headers.get('content-range'),'bytes */'+raw.length)
      assert.equal((await res.arrayBuffer()).byteLength,0)
    }
    const other=await ask('bytes=42-','site.js')
    assert.equal(other.status,200)
    assert.equal(other.headers.get('content-range'),null)
    await other.body.cancel()
  }finally{
    server.close()
    server.closeAllConnections()
    await once(server,'close')
  }
})

test('A complete last chunk alone cannot announce completion or enable resume',async()=>{
  for(const next of [
    ()=>interrupted(raw.length,new DOMException('No end of response','TimeoutError')),
    ()=>interrupted(raw.length,Error('Broken stream')),
    ()=>response(new ReadableStream({start(c){c.enqueue(raw);c.enqueue(Uint8Array.of(0));c.close()}}))
  ]){
    const progress=[]
    const {instance}=fake(next)
    await assert.rejects(instance.read(false,s=>progress.push(s.frames)))
    assert.deepEqual(progress,Array.from({length:12},(_,i)=>i+1))
    empty(instance)
  }
})

test('An interruption between requests keeps the previous verified prefix without advancing it',async()=>{
  const n=edge(6)
  const {instance,requests}=fake(id=>{
    if(id===1)return response(raw.subarray(0,n+103))
    if(id===2)throw TypeError('Network unavailable')
    return part(n)
  })
  await assert.rejects(instance.read())
  const updates=[]
  await assert.rejects(instance.read(true,s=>updates.push(s.frames)))
  assert.equal(updates.length,0)
  assert.equal(instance.verified,n)
  assert.equal(instance.frames,6)
  await instance.read(true)
  assert.deepEqual(requests.map(r=>r.range),[null,'bytes='+n+'-','bytes='+n+'-'])
  empty(instance)
})

test('Recovery and progress have bilingual labels and a distinct quiet meter',async()=>{
  const html=await readFile(new URL('../docs/index.html',import.meta.url),'utf8')
  const privacy=await readFile(new URL('../docs/privacy.html',import.meta.url),'utf8')
  const {words}=await import('../docs/words.js')
  for(const [id,key] of [['resume','resume'],['retry','retry']]){
    assert.match(html,new RegExp('<button id="'+id+'" type="button" hidden'))
    for(const value of words[key])assert.ok(value.length>0)
  }
  assert.match(html,/<label for="transfer-meter" data-i="checked">/)
  assert.match(html,/<progress id="transfer-meter" max="13" value="0">/)
  assert.match(html,/<div id="progress" role="status" aria-atomic="true" tabindex="-1">[^<]+<\/div>/)
  for(const key of ['loading','resuming','interrupted','resume','restart','checked','outOf']){
    assert.equal(words[key].length,2)
    assert.match(words[key][0],/[\u0600-\u06ff]/)
    assert.match(words[key][1],/[a-z]/i)
  }
  for(const label of words.resume)assert.ok(privacy.includes(label))
})
