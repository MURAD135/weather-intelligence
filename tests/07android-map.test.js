import {test} from 'node:test'
import assert from 'node:assert/strict'
import {renderer,mapLayers,windEngine} from '../web/flowDraw.js'
import {viewport} from '../web/flow.js'

function sandbox(t){
  for(const [name,value] of Object.entries({
    navigator:{userAgent:'Android',hardwareConcurrency:4,deviceMemory:4},
    Path2D:class{},
    document:{createElement:canvas}
  })){
    const prior=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{if(prior)Object.defineProperty(globalThis,name,prior);else delete globalThis[name]})
  }
}
function canvas(){
  const surface=new EventTarget()
  surface.width=180;surface.height=200
  const skip=()=>{}
  const ctx={canvas:surface,createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData(img){this.bytes=img.data.slice()},drawImage:skip,stroke:skip,measureText:()=>({width:30}),
    getTransform:()=>({a:1,b:0,c:0,d:1,e:0,f:0}),arc:skip,beginPath:skip,moveTo:skip,lineTo:skip,
    strokeText:skip,fillText:skip,fillRect:skip,setLineDash:skip,fill:skip,translate:skip,scale:skip,
    save:skip,restore:skip,setTransform:skip,resetTransform:skip}
  surface.getContext=()=>ctx
  return surface
}
const grid={nx:2,ny:2,west:30,east:62,north:44,south:20}
const cam=viewport(grid,180,200,1,32,46)
const pin={lat:33.3,lon:44.4}
function continuous(cuts,colours,v) {
  if(!Number.isFinite(v))return [0,0,0,0]
  const stops=colours.map(hex=>hex.slice(1).match(/../g).map(c=>parseInt(c,16)))
  let n=0
  while(n<4&&v>cuts[n+1])n++
  const f=Math.min(1,Math.max(0,(v-cuts[n])/(cuts[n+1]-cuts[n])))
  return [...stops[n].map((a,k)=>Math.round(a+(stops[n+1][k]-a)*f)),255]
}
test('same time and key across different frames use the new field, at all legend boundaries',t=>{
  sandbox(t)
  const ui=renderer(grid,true),ctx=canvas().getContext('2d')
  t.after(()=>ui.dispose())
  assert.ok(Object.keys(mapLayers).length>=24)
  for(const [layer,[,,,cuts,colours]] of Object.entries(mapLayers)){
    const probes=cuts.flatMap(v=>[v-.00001,v,v+.00001])
    for(let k=1;k<cuts.length;k++)probes.push((cuts[k]+cuts[k-1])/2)
    for(const n of [...probes,NaN]){
      const plane=new Float32Array(4).fill(n)
      const frame={time:123,u:plane,v:new Float32Array(4),[layer]:plane}
      ui.draw(ctx,cam,frame,{layer,zoom:1,opacity:84},pin,false)
      const actual=ui.fieldCanvas().getContext('2d').bytes
      const expected=continuous(cuts,colours,layer==='wind'?Math.abs(plane[0]):plane[0])
      for(let i=0;i<actual.length;i++)assert.ok(Math.abs(actual[i]-expected[i%4])<=(i%4===3?0:2),layer+' '+n)
    }
  }
})
test('known sparse masks stay transparent and zero-weight missing neighbours stay excluded',t=>{
  sandbox(t)
  const ui=renderer(grid,true),ctx=canvas().getContext('2d')
  t.after(()=>ui.dispose())
  const frame={time:123,c:Float32Array.of(20,NaN,20,20)}
  ui.draw(ctx,cam,frame,{layer:'c',zoom:1,opacity:84},pin,false)
  const actual=ui.fieldCanvas().getContext('2d').bytes
  for(let y=0;y<4;y++)for(let x=0;x<4;x++)
    assert.equal(actual[4*(4*y+x)+3],x>0&&y<3?0:255)
})
test('only low-power Android trails use CSS resolution, without a cadence or density change',t=>{
  sandbox(t)
  const ctx={clearRect(){}}
  const android=windEngine(grid)
  assert.equal(android.dpr,1)
  navigator.userAgent='Windows'
  const desktop=windEngine(grid)
  assert.equal(desktop.dpr,undefined)
  assert.equal(android.fps,desktop.fps)
  for(const density of [1,2,3]){
    desktop.reset(ctx,cam,density);android.reset(ctx,cam,density)
    assert.equal(android.count(),desktop.count())
  }
  navigator.userAgent='Android';navigator.hardwareConcurrency=8;navigator.deviceMemory=8
  assert.equal(windEngine(grid).dpr,undefined)
})
