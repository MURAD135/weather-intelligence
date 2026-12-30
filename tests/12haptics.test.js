import test from 'node:test'
import assert from 'node:assert/strict'
import {installWeatherTicks} from '../web/view.js'
import {preferences} from '../web/workspace.js'
import {readFileSync} from 'node:fs'

function mock(cls='wx-step'){
  const events={},messages=[]
  let enabled=true,time=0
  const doc={hidden:false,addEventListener(name,listener,flags){
    if(['input','pointerdown'].includes(name))assert.deepEqual(flags,{capture:true,passive:true})
    events[name]=listener
  }}
  doc.defaultView=doc
  const channel={postMessage:value=>messages.push([time,value])}
  assert.ok(installWeatherTicks(doc,channel,()=>enabled,()=>time))
  const target={isConnected:true,type:'range',min:'0',max:'240',valueAsNumber:0,
    matches:rules=>rules.split(',').includes('.'+cls)}
  const send=(key,props)=>events[key]({isTrusted:true,target,isPrimary:true,pointerId:9,pointerType:'touch',...props})
  return {send,messages,doc,target,channel,off:()=>{enabled=false},
    drag(v,t,props){target.valueAsNumber=v;time=t;send('input',props)}}
}

test('Six touch sliders send only time or wind and never personal data',()=>{
  for(const cls of ['wx-step','wx-map-time','lab-time','ex-time','ex-density','ex-trail']){
    const m=mock(cls)
    m.send('pointerdown')
    m.drag(1,100);m.drag(1,200);m.drag(2,230)
    const action=['ex-density','ex-trail'].includes(cls)?'wind':'time'
    assert.deepEqual(m.messages,[[100,action],[230,action]])
  }
})
test('Rapid changes are coalesced without timers or delayed ticks',()=>{
  const m=mock()
  m.send('pointerdown',{pointerType:'pen'})
  m.drag(0,0);m.drag(1,1);m.drag(2,80);m.drag(2,81);m.drag(3,82)
  assert.deepEqual(m.messages,[[1,'time'],[82,'time']])
  for(let i=83;i<5000;i++)m.drag(i%121,i)
  for(let i=1;i<m.messages.length;i++)assert.ok(m.messages[i][0]-m.messages[i-1][0]>=80)
})
test('Pointer cancellation, blur, focus loss and release stop ticks',()=>{
  for(const end of ['pointercancel','lostpointercapture','pointerup','visibilitychange','blur']){
    const m=mock()
    m.send('pointerdown');m.send(end);m.drag(4,100)
    assert.deepEqual(m.messages,[])
  }
})
test('Disabled, hidden, unrelated, synthetic, mouse and automatic changes are silent',()=>{
  for(const cls of ['wx-step','ex-opacity','wx-opacity','city']){
    for(const props of [{pointerType:'mouse'},{isTrusted:false},{isPrimary:false}]){
      const m=mock(cls)
      m.drag(1,40);m.send('pointerdown',props);m.drag(2,100)
      assert.deepEqual(m.messages,[])
    }
    const m=mock(cls)
    m.send('pointerdown');m.drag(3,200,{isTrusted:false});m.drag(9,280,{target:{}})
    if(cls==='wx-step')m.off()
    m.drag(4,400);assert.deepEqual(m.messages,[])
  }
  for(const stop of [m=>{m.doc.hidden=true},m=>{m.target.disabled=true},m=>{m.target.isConnected=false}]){
    const m=mock()
    m.send('pointerdown');stop(m);m.drag(1,100)
    assert.deepEqual(m.messages,[])
  }
})
test('Invalid slider data, absent native support and a closed bridge do not break control use',()=>{
  assert.equal(installWeatherTicks({},undefined,()=>true),false)
  const m=mock()
  m.send('pointerdown')
  for(const v of [-1,241,NaN,1.2,Infinity])m.drag(v,100)
  assert.deepEqual(m.messages,[])
  m.channel.postMessage=()=>{throw Error('detached')}
  assert.doesNotThrow(()=>m.drag(1,200))
  assert.equal(m.target.valueAsNumber,1)
  assert.equal(preferences({}).haptics,true)
  assert.equal(preferences(JSON.parse(JSON.stringify(preferences({haptics:false})))).haptics,false)
})
test('Android limits haptics to the local main frame, foreground, clock and two signals',()=>{
  const code=readFileSync(new URL('../android/app/src/main/java/local/weather/intelligence/MainActivity.java',import.meta.url),'utf8')
  for(const token of ['Collections.singleton(origin)','!mainFrame','!foreground','sender != browser','!sender.hasWindowFocus()','!sender.isShown()','!HOME.equals(sender.getUrl())','!ASSET_HOST.equals(source.getHost())','WebMessageCompat.TYPE_STRING','now - lastTick < 80','"time".equals(kind)','"wind".equals(kind)','SEGMENT_FREQUENT_TICK','SEGMENT_TICK','performHapticFeedback(effect)'])assert.ok(code.includes(token),token)
  assert.doesNotMatch(code,/FLAG_IGNORE|addJavascriptInterface|\.vibrate\(/)
})
