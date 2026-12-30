import test from 'node:test'
import assert from 'node:assert/strict'
import {transport} from '../web/network.js'
import {weather,baghdad} from '../web/application.js'

const endpoint='https://example.invalid/v1/forecast'
const json=(body='{"air":2}',more={},status=200)=>new Response(body,{status,
  headers:{'content-type':'application/json',...more}})
const get=response=>transport(async()=>response)(endpoint)
const invalid=async response=>assert.rejects(get(response),{message:'invalid'})

for(const status of [201,202,203,204,205,206,226,299])test('Native weather requires a complete HTTP 200 response · '+status,async()=>{
  await invalid(json([204,205].includes(status)?null:'{"air":2}',{},status))
})
test('A partial result must never reach a decoder, the cache or a new reading',async()=>{
  for(const source of [()=>json('{"ok":true}',{},206),()=>json('{"ok":true}',{'content-range':'bytes 0-10/72'})]){
    let decoded=0,writes=0
    const load=transport(async()=>source()),seen=[]
    const provider={id:'local-only',forecast:(_,signal)=>load(endpoint,signal),decode:()=>{decoded++;return {c:17}}}
    const activate=weather(provider,{read:()=>null,write:()=>{writes++;return true}},v=>seen.push(v))
    await activate(baghdad)
    assert.equal(decoded,0)
    assert.equal(writes,0)
    assert.equal(seen.at(-1).error,'invalid')
    assert.equal(seen.at(-1).data,null)
  }
})
test('JSON response MIME and character set must be exact and unambiguous',async()=>{
  for(const mime of ['application/jsonp','application/json+zip','text/plain; label=application/json',
    'application/json; charset=latin1','application/json; charset=utf-8; charset=utf-8',
    'application/json, text/plain','x-application/json','application/json; charset=utf-8/no']){
    await invalid(json('{}',{'content-type':mime}))
  }
  for(const mime of ['Application/JSON','application/json; charset=UTF-8','application/json;charset="utf-8"']){
    assert.equal((await get(json(undefined,{'content-type':mime}))).air,2)
  }
})
test('Corrupted UTF-8 stays invalid even in the middle of a stream. Split characters decode once.',async()=>{
  const text='{"place":"البصرة","c":0}'
  const encoded=new TextEncoder().encode(text)
  for(let i=1;i<encoded.length;i++){
    const body=new ReadableStream({start(c){c.enqueue(encoded.slice(0,i));c.enqueue(encoded.slice(i));c.close()}})
    const q=await get(json(body))
    assert.equal(q.place,'البصرة')
    assert.equal(q.c,0)
  }
  await invalid(json(new Uint8Array([123,34,97,34,58,34,255,34,125])))
  await invalid(json(new Uint8Array([123,34,0xd1])))
})
test('A rejected stream releases the reader and malformed cleanup does not disguise the reason',async()=>{
  let cancel=0
  const cut=new ReadableStream({start(c){c.enqueue(new Uint8Array([0xff]))},cancel(){cancel++;throw Error('ignored marker')}})
  await invalid(json(cut))
  assert.equal(cancel,1)
  assert.equal(cut.locked,false)
  const oversized=new ReadableStream({start(c){c.enqueue(new Uint8Array(524289))},cancel(){throw Error('discard')}})
  await invalid(json(oversized))
  assert.equal(oversized.locked,false)
})
test('A complete response may use encoded transfer size. The decoded size has its own hard limit.',async()=>{
  const payload='"'+'A'.repeat(524286)+'"'
  assert.equal((await get(json(payload,{'content-encoding':'gzip','content-length':'600'}))).length,524286)
  await invalid(json(payload+' ',{'content-encoding':'gzip','content-length':'600'}))
  for(const n of ['524289','1.1','-2','2, 2','0']){
    await invalid(json('{}',{'content-length':n}))
  }
})
test('Rejection does not poison the following successful request or expose input text',async()=>{
  let i=0
  const fake=transport(async(url,o)=>{
    i++
    assert.equal(o.referrerPolicy,'no-referrer')
    assert.equal(o.credentials,'omit')
    assert.equal(o.redirect,'error')
    if(i===1)return json('{"note":"local marker"}',{},206)
    if(i===2)throw null
    return json()
  })
  await assert.rejects(fake(endpoint),{message:'invalid'})
  await assert.rejects(fake(endpoint),{message:'network'})
  assert.equal((await fake(endpoint)).air,2)
})
