import test from 'node:test'
import assert from 'node:assert/strict'
import {renderTrip} from '../web/trip.js'

const hour=3600000,minute=60000,base=Date.UTC(2026,11,31,23),midnight=base+hour
const iso=ms=>new Date(ms).toISOString().slice(0,16)
const quality=node=>(node.attrs['data-quality']||'').split(' ')
const past=node=>quality(node).includes('Historical')
const cell=(table,row,col)=>table.children[1].rows[row].cells[col]

// Minimal DOM stand-in. The product builds the cards and tables. Keep the
// simulated document, focus and timers scoped to this test, with no network.
function harness(t,{ar=false,imperial=false,received=base+4*minute,departure=base+10*minute,slots=6}={}){
  const doc=new EventTarget(),win=new EventTarget()
  class Part {
    attrs={}
    className=''
    children=[]
    parts=[]
    constructor(tag){this.tag=tag}
    setAttribute(k,v){this.attrs[k]=String(v)}
    append(...items){
      for(const item of items){
        this.parts.push(item)
        if(item instanceof Part){this.children.push(item);item.parent=this}
      }
    }
    replaceChildren(...items){this.children=[];this.parts=[];this.append(...items)}
    set textContent(s){this.replaceChildren(String(s))}
    get textContent(){return this.parts.map(x=>x instanceof Part?x.textContent:x).join('')}
    get valueAsNumber(){return Number(this.value)}
    set rows(n){this.rowCount=n}
    get rows(){return this.rowCount??this.children}
    get cells(){return this.children}
    get tHead(){return this.children[0]}
    closest(tag){return this.tag===tag?this:this.parent?.closest(tag)}
    all(key){
      const match=this.tag===key||this.className.split(' ').includes(key)
      return [...(match?[this]:[]),...this.children.flatMap(n=>n.all(key))]
    }
    find(key){return this.all(key)[0]}
    focus(){doc.activeElement=this}
  }
  doc.createElement=tag=>new Part(tag)
  const root=new Part('main')
  for(const [key,value] of [['document',doc],['window',win]]){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  let now=received,id=0,count=0
  const timers=new Map()
  t.mock.method(Date,'now',()=>now)
  t.mock.method(globalThis,'setTimeout',(fn,delay)=>{
    assert.ok(Number.isFinite(delay)&&delay>0&&delay<=30*minute)
    timers.set(++id,{at:now+delay,fn})
    return id
  })
  t.mock.method(globalThis,'clearTimeout',key=>timers.delete(key))
  function move(at,event){
    now=at
    if(event){(event==='pageshow'?win:doc).dispatchEvent(new Event(event));return}
    for(const [key,timer] of [...timers])if(timer.at<=now&&timers.delete(key))timer.fn()
  }
  const make=f=>Array.from({length:slots},(_,j)=>f(j))
  const raw=[33.32,33.47].map((latitude,i)=>({
    latitude,longitude:44.37,location_id:i,timezone:'GMT',timezone_abbreviation:'GMT',utc_offset_seconds:0,
    hourly_units:{time:'unixtime',temperature_2m:'°C',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',precipitation:'mm'},
    hourly:{time:make(j=>base/1000+j*3600),temperature_2m:make(j=>j===2&&i?null:10+j),
      wind_speed_10m:make(()=>8),wind_gusts_10m:make(()=>12),precipitation:make(j=>j===0&&i?-1:0)}
  }))
  let waiting
  function defer(){
    let release
    waiting=new Promise(done=>{release=done})
    return release
  }
  const cancel=renderTrip(root,{ar,imperial,get:async()=>{
    count++
    const pending=waiting
    waiting=null
    if(pending)await pending
    return raw
  }})
  const route=root.find('textarea'),speed=root.find('trip-speed').children[0]
  route.value='33.32,44.37\n33.47,44.37'
  const start=root.find('trip-departure').children[0]
  start.value=iso(departure)
  const submit=async()=>{
    await root.find('trip-submit').onclick()
    assert.equal(root.all('trip-card').length,2)
  }
  const open=()=>{
    const area=root.find('trip-comparison')
    area.open=true;area.ontoggle()
    return area
  }
  const status=root.find('trip-planner').children.find(p=>p.attrs.role==='status')
  return {root,doc,route,speed,start,cancel,submit,open,move,status,timers,defer,requests:()=>count}
}

test('Trip clock labels a past sample on first display without advancing departure or changing raw values',async t=>{
  const h=harness(t)
  await h.submit()
  const first=h.root.find('trip-card'),table=h.root.find('table')
  assert.ok(past(first.find('trip-sample')),'23:04 read with a next departure and a previous sample')
  assert.ok(!past(first.find('trip-arrival')))
  assert.ok(past(first.find('trip-value')))
  assert.ok(quality(first.find('trip-sample')).includes('Derived'))
  assert.ok(quality(first.find('trip-arrival')).includes('Estimated'))
  assert.ok(past(cell(table,0,1))&&quality(cell(table,0,1)).includes('Derived'))
  for(const n of [2,3,4,5]){
    const q=quality(cell(table,0,n))
    assert.ok(q.includes('Forecast')&&q.includes('Historical')&&q.includes('Experimental'))
    assert.ok(!q.includes('Observed'))
  }
  assert.match(first.find('trip-clock').textContent,/sample/i)
  assert.doesNotMatch(first.find('trip-clock').textContent,/departure/i)
  assert.equal(cell(table,0,1).textContent,'2026-12-31 23:00')
  // The original table puts precipitation before gusts, the pairs after.
  assert.match(table.tHead.rows[0].cells[4].textContent,/Precipitation/)
  assert.equal(cell(table,0,4).textContent,'0')
  assert.equal(cell(table,1,4).textContent,'—')
  for(const k of ['Historical','Invalid','Unavailable'])assert.ok(quality(cell(table,1,4)).includes(k))
  const notice=h.root.find('trip-results').children.find(n=>n.className==='trip-clock')
  assert.ok(notice.attrs.role==='status'&&notice.attrs['aria-atomic']==='true')
  assert.match(notice.textContent,/sample/i)
  assert.equal(h.requests(),1)
})

test('Trip clock crosses midnight strictly after the millisecond boundary and keeps the active comparison',async t=>{
  const h=harness(t,{received:midnight-10*minute,departure:midnight})
  await h.submit()
  const first=h.root.find('trip-card'),second=h.root.all('trip-card')[1],area=h.open()
  const button=area.find('trip-delays').children[1]
  button.focus();button.onclick()
  const pair=area.find('table'),header=h.status.textContent,value=cell(pair,2,1).textContent
  const eta=first.find('trip-arrival'),time=first.find('trip-sample')
  for(const at of [midnight-1,midnight,midnight+1]){
    h.move(at)
    for(const node of [eta,time,cell(pair,0,1),cell(pair,1,1),cell(pair,2,1)]){
      assert.equal(past(node),at>midnight)
      assert.equal(node.attrs['aria-description'].includes('Historical'),at>midnight)
    }
    assert.ok(!past(cell(pair,1,2)))
    assert.equal(value,cell(pair,2,1).textContent)
    assert.ok(h.doc.activeElement===button&&area.find('table')===pair)
  }
  assert.match(first.find('trip-clock').textContent,/departure/i)
  assert.match(area.find('trip-clock').textContent,/original/i)
  assert.ok(!past(second.find('trip-arrival'))&&past(second.find('trip-sample')))
  // 0.15° latitude at 80 km/h along a meridian. The displayed minute
  // truncates seconds. The event must use the original millisecond ETA.
  const arrival=midnight+Math.round(6371*Math.PI/1200*hour/80)
  for(const at of [arrival-1,arrival,arrival+1]){
    h.move(at)
    assert.equal(past(second.find('trip-arrival')),at>arrival)
    assert.equal(past(cell(area.all('table')[1],0,1)),at>arrival)
  }
  assert.match(second.find('trip-clock').textContent,/arrival/i)
  assert.equal(button.attrs['aria-pressed'],'true')
  assert.equal(h.status.textContent,header)
  assert.equal(h.requests(),1)
})

test('Trip clock isolates the ETA from the sample on return, reselection, gaps and reversed time',async t=>{
  const h=harness(t,{ar:true,imperial:true,slots:3})
  await h.submit()
  const area=h.open(),first=h.root.find('trip-card'),header=h.status.textContent
  h.move(base+17*minute,'visibilitychange')
  assert.match(first.find('trip-clock').textContent,/الانطلاق/)
  assert.match(first.find('trip-arrival').attrs['aria-description'],/تاريخي/)
  const buttons=area.find('trip-delays').children
  for(const [i,button] of buttons.entries()){
    button.focus();button.onclick()
    const pair=area.all('table')[1]
    assert.ok(past(cell(pair,1,1))&&!past(cell(pair,1,2)))
    assert.match(cell(pair,1,1).title,/تاريخي/)
    assert.ok(quality(cell(pair,5,1)).includes('Invalid'))
    assert.equal(quality(cell(pair,1,2)).includes('Unavailable'),i===2)
    assert.equal(quality(cell(pair,2,2)).includes('Unavailable'),i>=1)
    assert.equal(button.attrs['aria-pressed'],'true')
  }
  area.open=false;area.ontoggle()
  assert.equal(area.all('table').length,0)
  h.move(base+8*minute,'pageshow')
  assert.ok(!past(first.find('trip-arrival'))&&past(first.find('trip-sample')))
  assert.doesNotMatch(first.find('trip-clock').textContent,/الانطلاق/)
  h.open()
  assert.ok(!past(cell(area.find('table'),0,1)))
  assert.equal(buttons[2].attrs['aria-pressed'],'true')
  assert.equal(h.status.textContent,header)
  assert.equal(h.requests(),1)
})

test('Trip clock recheck and alternative selection never renew a receipt or leave callbacks after expiry',async t=>{
  const received=base+4*minute,h=harness(t,{received})
  assert.equal(h.cancel.recheck(),false)
  await h.submit()
  const header=h.status.textContent
  h.move(received+30*minute-1,'pageshow')
  const area=h.open()
  area.find('trip-delays').children[2].onclick()
  assert.equal(h.cancel.recheck(),true)
  assert.equal(h.status.textContent,header)
  h.move(received+30*minute)
  assert.equal(h.root.all('table').length,0)
  assert.equal(h.cancel.recheck(),false)
  assert.match(h.status.textContent,/expired/i)
  assert.equal(h.timers.size,0)
  h.move(received+1,'pageshow')
  assert.equal(h.root.all('trip-card').length,0)
  assert.equal(h.requests(),1)
})

test('Trip clock rejects a pre-receipt return and ignores cancelled timers, edits and replaced sessions',async t=>{
  const h=harness(t)
  await h.submit()
  const old=[...h.timers.values()][0].fn
  h.move(base+minute,'visibilitychange')
  assert.equal(h.root.all('trip-card').length,0)
  assert.equal(h.timers.size,0)
  h.move(base+4*minute)
  await h.submit()
  h.speed.oninput()
  assert.equal(h.cancel.recheck(),false)
  assert.equal(h.timers.size,0)
  await h.submit()
  h.move(base+8*minute)
  old()
  assert.equal(h.root.all('trip-card').length,2)
  assert.equal(h.timers.size,1)
  h.cancel()
  h.move(base+hour,'pageshow')
  h.move(base+hour,'visibilitychange')
  assert.equal(h.cancel.recheck(),false)
  assert.equal(h.status.textContent,'')
  assert.equal(h.root.all('trip-card').length,0)
  assert.equal(h.timers.size,0)
  assert.equal(h.requests(),3)
})

test('Trip clock handles suspended timers and a passed departure with a still-future sample',async t=>{
  const received=base+37*minute,h=harness(t,{received,departure:base+40*minute})
  await h.submit()
  const area=h.open(),first=h.root.find('trip-card'),pair=area.find('table')
  const button=area.find('trip-delays').children[0]
  button.focus()
  h.doc.hidden=true
  h.move(received+1,'visibilitychange')
  assert.equal(h.timers.size,1)
  assert.equal([...h.timers.values()][0].at,received+30*minute)
  h.doc.hidden=false
  h.move(base+41*minute,'visibilitychange')
  assert.ok(past(first.find('trip-arrival'))&&!past(first.find('trip-sample')))
  assert.ok(past(cell(pair,0,1))&&!past(cell(pair,1,1))&&!past(cell(pair,2,1)))
  assert.match(first.find('trip-clock').textContent,/departure/i)
  assert.doesNotMatch(first.find('trip-clock').textContent,/sample/i)
  assert.ok(h.doc.activeElement===button&&area.find('table')===pair)
  h.doc.hidden=true
  h.move(base+42*minute,'visibilitychange')
  h.doc.hidden=false
  h.move(received+30*minute,'pageshow')
  assert.equal(h.root.all('table').length,0)
  assert.match(h.status.textContent,/expired/i)
  assert.equal(h.timers.size,0)
  assert.equal(h.requests(),1)
})

test('Trip clock cannot accept a late response after replacement or closure',async t=>{
  const h=harness(t)
  const unlock=h.defer()
  const late=h.root.find('trip-submit').onclick()
  assert.equal(h.cancel.recheck(),false)
  h.route.oninput()
  h.start.value=iso(midnight)
  await h.submit()
  const fresh=h.root.find('trip-card')
  const header=h.status.textContent
  unlock()
  await late
  assert.ok(fresh===h.root.find('trip-card'))
  assert.equal(h.status.textContent,header)
  assert.equal(h.timers.size,1)
  const resume=h.defer(),leaving=h.root.find('trip-submit').onclick()
  h.cancel()
  resume()
  await leaving
  assert.equal(h.root.all('trip-card').length,0)
  assert.equal(h.cancel.recheck(),false)
  assert.equal(h.status.textContent,'')
  assert.equal(h.timers.size,0)
  assert.equal(h.requests(),3)
})

test('Trip clock does not enable a delay outside the horizon or infer a sample for a future gap',async t=>{
  const h=harness(t,{received:base+minute,departure:base+47*hour,slots:2})
  await h.submit()
  const area=h.open(),first=h.root.find('trip-card'),table=h.root.find('table')
  assert.ok(area.find('trip-delays').children.every(b=>b.disabled))
  assert.equal(area.all('table').length,0)
  assert.match(area.find('trip-next').textContent,/No later trip/)
  for(const item of [first.find('trip-sample'),first.find('trip-value'),cell(table,0,1),cell(table,0,2)]){
    assert.ok(quality(item).includes('Unavailable')&&!past(item))
  }
  assert.ok(first.find('trip-clock').hidden)
  assert.equal(cell(table,0,2).textContent,'—')
  assert.equal(h.cancel.recheck(),true)
  assert.equal(h.requests(),1)
})

for(const ar of [true,false])for(const imperial of [false,true]){
  test('Narrow route controls retain all data and original timing without a new request '+[ar,imperial].join('-'),async t=>{
    const h=harness(t,{ar,imperial,departure:base+25*minute})
    await h.submit()
    const picker=h.root.find('trip-metric')
    assert.ok(picker)
    assert.equal(picker.tag,'select')
    assert.equal(picker.children.length,7)
    const tab=h.root.find('table')
    const columns=tab.tHead.rows[0].cells
    assert.equal(picker.attrs['aria-controls'],tab.id)
    assert.equal(tab.attrs['data-column'],'2')
    const number=cell(tab,0,3),unit=imperial?'mph':'km/h'
    assert.equal(number.attrs['data-unit'],unit)
    assert.ok(columns[3].textContent.includes(unit))
    const original=number.textContent
    picker.focus()
    for(const k of [3,4,5,6,7,8,2]){
      picker.value=String(k)
      picker.onchange()
      assert.equal(tab.attrs['data-column'],String(k))
      assert.equal(h.doc.activeElement,picker)
      assert.equal(number.textContent,original)
      assert.equal(h.requests(),1)
    }
    for(const k of ['0','9','1.5','2x','-1']){
      picker.value=k
      picker.onchange()
      assert.equal(tab.attrs['data-column'],'2')
    }
    const note=h.root.find('trip-results').children.find(n=>n.className==='trip-clock')
    assert.match(note.textContent,ar?/للنقطة 1\./:/at stop 1 has passed\./)
    assert.doesNotMatch(note.textContent,ar?/للنقاط/:/at stops/)
    assert.equal(h.requests(),1)
  })
}
