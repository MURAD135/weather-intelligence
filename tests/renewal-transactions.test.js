// Deliberately synthetic cycles only. Never write test data to the app profile or archives.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {clearCycles,recover,refresh} from '../web/updates.js'
import {hour,digest} from '../web/cycles.js'
import {seed} from '../web/seed.js'
const run=seed[0].run
function body(lead,hh=6){
  const b=fs.readFileSync(new URL('../web/world'+lead+'.bin',import.meta.url))
  for(let at=0;at<b.length;at+=b.readUInt32BE(at+12))b[at+32]=hh
  return new Uint8Array(b)
}
// Commit on completion only, model abort after the last put as a quota failure.
function sandbox(t){
  const state={stored:new Map(),now:run+hour,requests:[],failing:0,quota:false}
  function transaction(){
    const draft=new Map(state.stored)
    const tx={aborted:false,abort(){tx.aborted=true},objectStore:()=>({
      get(key){
        const q={}
        queueMicrotask(()=>{q.result=structuredClone(draft.get(key));q.onsuccess?.();finish()})
        return q
      },
      put(value,key){draft.set(key,structuredClone(value));if(key.startsWith('active:')&&state.quota)tx.abort()},
      delete(key){draft.delete(key)},clear(){draft.clear();queueMicrotask(finish)}
    })}
    const finish=()=>{if(tx.aborted)tx.onabort();else{state.stored=draft;tx.oncomplete()}}
    return tx
  }
  for(const [k,v] of Object.entries({
    indexedDB:{open(){
      const r={result:{transaction,close(){}}}
      queueMicrotask(()=>r.onsuccess())
      return r
    }},
    location:{origin:'https://weather.example'},
    navigator:{locks:{request:(name,options,f)=>f(!state.busy)}},
    fetch:async(url,opts)=>{
      assert.equal(url.origin,'https://forecast.invalid')
      assert.equal(opts.credentials,'omit')
      assert.equal(opts.redirect,'error')
      const lead=Number(url.pathname.split('/').at(-1))
      state.requests.push({lead,at:state.now})
      if(lead===state.failing)return new Response('busy',{status:503})
      return new Response(body(lead))
    },
    setTimeout:(cb,ms)=>{state.now+=ms;queueMicrotask(cb)}
  })){
    const before=Object.getOwnPropertyDescriptor(globalThis,k)
    Object.defineProperty(globalThis,k,{value:v,configurable:true})
    t.after(()=>{if(before)Object.defineProperty(globalThis,k,before);else delete globalThis[k]})
  }
  t.mock.method(Date,'now',()=>state.now)
  return state
}
async function generation(hh){
  return Promise.all(seed.map(async r=>{
    const bytes=body(r.lead,hh)
    return {...r,run:run+(hh-6)*hour,at:run+(hh-6)*hour+1,bytes,hash:await digest(bytes)}
  }))
}
test('resume at validated frame boundaries after HTTP 503 with no partial display and spaced transfers',async t=>{
  const s=sandbox(t)
  s.failing=9
  await assert.rejects(refresh('W',run-6*hour,()=>{}))
  assert.equal(s.stored.has('active:W'),false)
  assert.deepEqual(s.stored.get('partial').map(x=>x.lead),[18,6])
  s.failing=0
  const g=await refresh('W',run-6*hour,()=>{})
  assert.equal(g.run,run)
  assert.deepEqual(s.requests.map(x=>x.lead),[18,6,9,9,12,15])
  assert(s.requests.every((x,i)=>i===0||x.at-s.requests[i-1].at>=11000))
  assert.equal(s.stored.has('partial'),false)
  await clearCycles()
  assert.equal(s.stored.size,0)
})
test('failed commit keeps the old generation, successful retry backs it up, damaged active data falls back',async t=>{
  const s=sandbox(t)
  const prior=await generation(6)
  s.stored.set('active:W',prior)
  s.now=run+7*hour
  s.stored.set('partial',await generation(12))
  s.quota=true
  await assert.rejects(refresh('W',run,()=>{}))
  assert.equal((await recover('W')).run,run)
  assert(!s.stored.has('previous:W'))
  s.quota=false
  assert.equal((await refresh('W',run,()=>{})).run,run+6*hour)
  assert.equal(s.requests.length,0)
  assert.equal((await recover('W')).run,run+6*hour)
  s.stored.get('active:W')[1].bytes[190]^=8
  assert.equal((await recover('W')).run,run)
})
test('no second concurrent download, bad partial digest is re-fetched and newer active cannot be rolled back',async t=>{
  const s=sandbox(t)
  s.busy=true
  await assert.rejects(refresh('W',run-6*hour,()=>{}),/busy/)
  assert.equal(s.requests.length,0)
  s.busy=false
  const partial=await generation(6)
  partial[1].bytes[180]^=2
  s.stored.set('partial',partial)
  s.stored.set('active:W',await generation(12))
  await assert.rejects(refresh('W',run-6*hour,()=>{}))
  assert.deepEqual(s.requests.map(x=>x.lead),[9])
  assert.equal(s.stored.get('active:W')[0].run,run+6*hour)
})
