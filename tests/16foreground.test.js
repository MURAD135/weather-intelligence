import test from 'node:test'
import assert from 'node:assert/strict'
import {atlas} from '../web/atlas.js'

const hour=3600000, base=Date.UTC(2026,11,29)
function lab(t,options={}){
  const workers=[],intervals=new Set(),doc=new EventTarget(),win=new EventTarget()
  doc.hidden=!!options.hidden
  doc.createElement=tag=>({
    tag,children:[],classList:{toggle(){}},setAttribute(){},
    append(...items){this.children.push(...items)},
    replaceChildren(...items){this.children=items},
    descendants(){return [this,...this.children.flatMap(n=>n.descendants())]}
  })
  const mount=doc.createElement('main')
  const last=name=>mount.descendants().filter(el=>el.className===name).at(-1)
  const global=(k,v)=>{
    const before=Object.getOwnPropertyDescriptor(globalThis,k)
    Object.defineProperty(globalThis,k,{value:v,configurable:true})
    t.after(()=>before?Object.defineProperty(globalThis,k,before):delete globalThis[k])
  }
  let time=base+10*hour
  t.mock.method(Date,'now',()=>time)
  global('document',doc);global('window',win)
  global('Worker',class {
    constructor(){workers.push(this);this.dead=false}
    postMessage(info){assert(!this.dead);this.msg=info}
    terminate(){assert(!this.dead);this.dead=true}
  })
  global('setInterval',fn=>{intervals.add(fn);return fn})
  global('clearInterval',fn=>intervals.delete(fn))
  const opts={ar:!!options.ar,initialProfile:'R',get readOnly(){return !!options.readOnly},imperial:false}
  let close=atlas(mount,opts)
  t.after(()=>close())
  return {
    workers,intervals,last,
    move(dt){time+=dt},
    fire(hidden){doc.hidden=hidden;doc.dispatchEvent(new Event('visibilitychange'))},
    show(){win.dispatchEvent(new Event('pageshow'))},
    timer(){for(const fn of intervals)fn()},
    get check(){return last('atlas-check')},
    get status(){return last('atlas-status').textContent},
    get age(){return last('atlas-notice').children.map(n=>n.textContent).join('')},
    transfer(settings=opts,after=()=>{}){
      const earlier=close,hold=close.take()
      earlier()
      assert.equal(intervals.size,0)
      after()
      close=atlas(mount,{...opts,...settings},hold)
    },
    stop(){close();close=()=>{}},
    grid(){
      // A data-free placeholder is sufficient for the age badge only.
      workers.at(-1).onmessage({data:{grid:{fields:{},times:[base+6*hour,base+18*hour],run:base,
        source:'Test',firstFetch:base+2*hour,retrieved:base+3*hour,profile:'R'}}})
    }
  }
}

test('A8 a hidden atlas with an unfinished live batch stops dispatching and retains the previous run',t=>{
  const a=lab(t)
  a.grid()
  const w=a.workers[0],late=w.onmessage
  assert.match(a.age,/10h 0m/)
  a.fire(true)
  assert(w.dead)
  const cancelled=a.status
  assert.match(cancelled,/interrupted|paused/i)
  late({data:{done:true}})
  assert.equal(a.status,cancelled)
  a.move(2*hour)
  a.timer()
  a.check.onclick()
  assert.equal(a.workers.length,1)
  a.fire(false)
  assert.match(a.age,/12h 0m/)
  assert.match(a.age,/Stale/)
  assert.equal(a.workers.length,1)
  a.check.onclick()
  assert.equal(a.workers.length,2)
  assert.deepEqual(a.workers[1].msg,{profile:'R',mode:'check',readOnly:false,previous:base})
  a.stop()
  assert(a.workers[1].dead)
})

test('A8 first open while hidden and return before the first response use local recovery without a new transfer',t=>{
  const a=lab(t,{hidden:true})
  assert.equal(a.workers.length,1)
  assert.equal(a.workers[0].msg.readOnly,true)
  a.fire(false)
  a.workers[0].onmessage({data:{done:true}})
  assert.equal(a.workers.length,1)
  a.check.onclick()
  const live=a.workers[1]
  assert.equal(live.msg.readOnly,false)
  a.fire(true)
  assert(live.dead)
  a.fire(false)
  assert.deepEqual(a.workers[2].msg,{profile:'R',mode:'open',readOnly:true,previous:0})
  a.workers[2].onmessage({data:{done:true}})
  assert.match(a.status,/interrupted|paused/i)
  assert.equal(a.check.disabled,false)
  a.fire(true);a.fire(false);a.show();a.timer()
  assert.equal(a.workers.length,3)
})

test('A8 no background request at 15 minutes and one scheduled check after a visible interval',t=>{
  const a=lab(t)
  a.workers[0].onmessage({data:{done:true}})
  a.move(899999);a.timer()
  assert.equal(a.workers.length,1)
  a.fire(true);a.move(1)
  for(let i=0;i<5;i++)a.timer()
  assert.equal(a.workers.length,1)
  a.fire(false);a.show()
  assert.equal(a.workers.length,1)
  a.timer();a.timer()
  assert.equal(a.workers.length,2)
  assert.equal(a.workers[1].msg.mode,'check')
  a.transfer({ar:true})
  assert(!a.workers[1].dead)
  a.fire(true)
  assert(a.workers[1].dead)
  a.stop()
  assert.equal(a.intervals.size,0)
  a.fire(false);a.show();a.timer()
  assert.equal(a.workers.length,2)
})

test('A8 local-only atlas never changes into a live job, including a language handover',t=>{
  const a=lab(t,{readOnly:true})
  a.transfer({ar:true})
  a.fire(true);a.fire(false)
  assert(!a.workers[0].dead)
  a.workers[0].onmessage({data:{done:true}})
  a.check.onclick()
  a.move(25*hour);a.timer()
  assert(a.check.disabled)
  assert.equal(a.workers.length,1)
  assert(a.workers.every(w=>w.msg.readOnly))
})

test('A8 display handoff during a cancellation preserves the local-only decision across layouts',t=>{
  const a=lab(t)
  a.fire(true);a.fire(false)
  const read=a.workers.at(-1)
  assert(read.msg.readOnly)
  a.transfer({imperial:true})
  a.fire(true)
  assert(!read.dead)
  a.fire(false)
  read.onmessage({data:{done:true}})
  assert.equal(a.workers.length,2)
  a.transfer({imperial:false})
  assert.match(a.status,/interrupted|paused/i)
  assert.equal(a.check.disabled,false)
  a.check.onclick()
  assert.equal(a.workers.length,3)
  assert(!a.workers.at(-1).msg.readOnly)
})

test('A8 elapsed run age updates on pageshow without a network check or a wait for a periodic tick',t=>{
  const a=lab(t,{ar:true})
  a.grid()
  a.workers[0].onmessage({data:{done:true}})
  a.move(8*hour)
  a.show()
  assert.match(a.age,/18h 0m/)
  assert.match(a.age,/متقادمة/)
  a.move(1)
  a.show()
  assert.match(a.age,/تاريخية/)
  assert.equal(a.workers.length,1)
})

test('A8 an atlas receipt is valid at equality and withheld one millisecond before its clock',t=>{
  const a=lab(t)
  a.grid()
  a.move(-7*hour)
  a.show()
  assert.match(a.age,/3h 0m/)
  const active=a.workers[0],late=active.onmessage
  a.move(-1)
  a.fire(false)
  assert.match(a.status,/clock/i)
  assert.doesNotMatch(a.age,/Forecast|Stale|Historical|h .*m/)
  assert.equal(a.last('atlas-stats').children.length,0)
  assert(active.dead)
  late({data:{done:true}})
  assert.match(a.status,/clock/i)
  a.move(hour*8);a.show();a.timer()
  assert.equal(a.workers.length,1)
  a.transfer({ar:true})
  assert.match(a.status,/الساعة|ساعة/)
  assert(!a.check.disabled)
  a.check.onclick()
  assert.equal(a.workers.length,2)
  assert.deepEqual(a.workers[1].msg,{profile:'R',mode:'check',readOnly:false,previous:0})
})

test('A8 the atlas refuses clock conflicts before rendering even for a local or late response',t=>{
  const a=lab(t,{readOnly:true,ar:true})
  a.move(-10*hour-1)
  a.grid()
  assert.match(a.status,/الساعة|ساعة/)
  assert(a.workers[0].dead)
  assert.equal(a.last('regional atlas-view').children.length,0)
  assert.doesNotMatch(a.age,/h |−|-[0-9]/)
  assert(a.check.disabled)
  a.fire(true);a.fire(false);a.show();a.timer();a.check.onclick()
  assert.equal(a.workers.length,1)
})

test('An open atlas rechecks lost storage permission before timer, manual and region requests',t=>{
  const state={readOnly:false}
  const a=lab(t,state)
  assert.equal(a.workers[0].msg.readOnly,false)
  a.workers[0].onmessage({data:{done:true}})
  state.readOnly=true
  a.move(hour)
  a.timer()
  a.check.onclick()
  assert.equal(a.workers.length,1)
  a.last('atlas-region').onchange()
  assert.equal(a.workers.length,2)
  assert.equal(a.workers[1].msg.readOnly,true)
})
