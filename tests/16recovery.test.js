import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../web/ui.js',import.meta.url),'utf8')
function part(from,to){
  const start=source.indexOf(from),end=source.indexOf(to,start)
  assert(start>=0&&end>start)
  return source.slice(start,end)
}
const text=part('function update(force','function choose(loc)')+part("window.addEventListener('online'","document.addEventListener('keydown',event=>")
function setup(){
  const events={},requests=[]
  const env={current:{error:'network'},pollution:{error:'timeout'},
    window:{navigator:{onLine:true},addEventListener:(n,fn)=>events[n]=fn},
    s:{city:{name:'A'}},cache:{reader:false},locked:false,clearing:false,popup:'',attempted:0,document:{hidden:false},
    loadWeather:(city,force)=>requests.push(['weather',city.name,force]),
    loadAir:(city,force)=>requests.push(['air',city.name,force])}
  runInNewContext(text,env)
  return {env,events,requests}
}
test('R11 reconnect waits for both channels and retries only the failed one once',()=>{
  const {events,env,requests}=setup()
  env.current={busy:true}
  env.pollution={busy:true}
  events.online()
  assert.deepEqual(requests,[])
  env.current={error:'network',local:true}
  env.retryPending()
  assert.deepEqual(requests,[])
  env.pollution={data:{}}
  env.retryPending()
  events.online();events.online()
  assert.deepEqual(requests,[['weather','A',true]])
  events.offline();events.online()
  assert.equal(requests.length,2)
})
test('R11 hidden reconnect defers until visible and checks city ownership',()=>{
  for(const switchCity of [true,false]){
    const {events,env,requests}=setup()
    env.document.hidden=true
    events.online()
    assert.equal(requests.length,0)
    if(switchCity)env.s.city={name:'B'}
    env.document.hidden=false
    env.retryPending()
    assert.equal(requests.length,switchCity?0:2)
  }
})
test('R11 no automatic reconnect for invalid, rate-limited, service or read-only states',()=>{
  for(const code of ['invalid','limited','service',undefined]){
    const {env,events,requests}=setup()
    env.current={error:code}
    events.online()
    assert.deepEqual(requests,[['air','A',true]])
  }
  for(const key of ['clearing','locked']){
    const {env,events,requests}=setup()
    env[key]=true
    events.online()
    env[key]=false
    env.retryPending()
    assert.deepEqual(requests,[])
  }
})
test('R11 explicit load and offline signal invalidate queued reconnects',()=>{
  for(const action of ['offline','manual','erase']){
    const {env,events,requests}=setup()
    env.current={busy:true}
    events.online()
    if(action==='offline')events.offline()
    if(action==='manual')env.update(true)
    if(action==='erase')env.resetRecovery()
    env.current={error:'network'}
    env.retryPending()
    assert.equal(requests.length,action==='manual'?2:0)
  }
})
