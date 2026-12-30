import {test} from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {renderer,palette,colorIndex,androidFieldMatches} from '../web/flowDraw.js'
import {viewport} from '../web/flow.js'

const grid={nx:2,ny:2,west:30,east:62,north:44,south:20}
const frame={time:123,c:Float32Array.of(8,10,12,14),u:new Float32Array(4).fill(4),v:new Float32Array(4).fill(3)}
const pin={lat:33.3,lon:44.4}
function context(canvas){
  const borders=[],images=[]
  return {canvas,borders,images,matrix:{a:2,b:0,c:0,d:2,e:0,f:0},
    createImageData(w,h){return {data:new Uint8ClampedArray(4*w*h)}},
    putImageData(im){this.bytes=im.data.slice()},
    drawImage(t){images.push(t)},stroke(path){if(path)borders.push(path)},
    measureText(){return {width:30}},getTransform(){return this.matrix},
    arc(){},beginPath(){},moveTo(){},lineTo(){},strokeText(){},fillText(){},fillRect(){},
    setLineDash(){},fill(){},translate(){},scale(){},save(){},restore(){},setTransform(){},resetTransform(){}}
}
function fixture(t,gl=null){
  const created=[]
  function global(name,value){
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name]})
  }
  global('Path2D',class Path2D{})
  global('navigator',{userAgent:'Android'})
  global('document',{createElement(type){
    assert.equal(type,'canvas')
    const canvas=new EventTarget()
    canvas.ctx=context(canvas)
    canvas.getContext=type=>type==='webgl2'?gl:canvas.ctx
    created.push(canvas)
    return canvas
  }})
  const ctx=context({width:720,height:760})
  let calls=0
  const ui=renderer(grid,true,{redraw:()=>calls++})
  t.after(()=>ui.dispose())
  function draw(layer='wind',zoom=1,lon=46){
    ui.draw(ctx,viewport(grid,360,380,zoom,32,lon),frame,{layer,zoom,opacity:84},pin,false)
  }
  return {ui,ctx,created,draw,calls:()=>calls}
}
test('Android default regional zoom reuses edges only, with fresh physical colours for both layers',t=>{
  const {ui,ctx,created,draw}=fixture(t)
  draw()
  assert.equal(created.length,2)
  const [texture,edges]=created
  assert.equal(edges.ctx.borders.length,5)
  assert.equal(ctx.borders.length,0)
  const first=texture.ctx.bytes
  function verify(layer,value){
    const offset=colorIndex(layer,value,102)*3
    assert.deepEqual([...texture.ctx.bytes.slice(0,4)],[...palette(layer,102).slice(offset,offset+3),255])
  }
  verify('wind',5)
  for(let i=0;i<10;i++){
    draw('c'); verify('c',8)
    draw()
    // Preserve byte and type equality without constructing a large assertion diff.
    assert.ok(isDeepStrictEqual(texture.ctx.bytes,first),'wind texture changed on switch '+i)
  }
  assert.equal(created.length,2)
  assert.equal(edges.ctx.borders.length,5)
  assert.equal(ui.status().rasters,21)
  assert.equal(ctx.images.at(-1),edges)
})
test('Android pan, zoom, transform, loss and reset cannot reuse a stale plane',t=>{
  const {ui,ctx,created,draw,calls}=fixture(t)
  draw()
  const latest=()=>created.at(-1)
  const first=latest()
  draw('wind',3,46)
  assert.equal(first.width,0)
  assert.equal(latest().ctx.borders.length,10)
  const zoomed=latest()
  draw('wind',3,47)
  assert.equal(zoomed.width,0)
  const panned=latest()
  ctx.matrix.e=1
  draw('wind',3,47)
  assert.equal(panned.width,0)
  const newest=latest()
  panned.dispatchEvent(new Event('contextlost'))
  assert.equal(calls(),0)
  newest.dispatchEvent(new Event('contextlost'))
  assert.equal(newest.width,0)
  assert.equal(calls(),1)
  draw()
  assert.equal(ctx.borders.length,5)
  ui.reset();draw()
  const restored=latest()
  assert.equal(restored.width,720)
  ui.dispose();ui.dispose()
  for(const canvas of created)assert.equal(canvas.width*canvas.height,0)
  restored.dispatchEvent(new Event('contextlost'))
  assert.equal(calls(),1)
})
test('Desktop and oversized surfaces take the direct path and release cached edges',t=>{
  const {created,ctx,draw}=fixture(t)
  draw()
  const plane=created.at(-1)
  ctx.canvas.height=2400
  draw()
  assert.equal(plane.width,0)
  assert.equal(ctx.borders.length,5)
  ctx.canvas.height=760
  navigator.userAgent='Windows'
  const desktop=renderer(grid,true)
  desktop.draw(ctx,viewport(grid,360,380,1,32,46),frame,{layer:'wind',zoom:1,opacity:84},pin,false)
  desktop.dispose()
  assert.equal(ctx.borders.length,10)
  assert.equal(created.length,3)
  assert.equal(created[2].ctx.borders.length,0)
})
test('Android guard enforces benchmark alpha, visible area, channel and changed-pixel limits',()=>{
  const empty=new Uint8Array(2000*4)
  assert.equal(androidFieldMatches(empty,empty),false)
  const a=empty.slice();a[3]=255
  const b=a.slice()
  assert.equal(androidFieldMatches(a,b),true)
  b[0]=2
  assert.equal(androidFieldMatches(a,b),true)
  b[0]=3
  assert.equal(androidFieldMatches(a,b),false)
  b[0]=1;b[4]=1
  assert.equal(androidFieldMatches(a,b),false)
  b[4]=0;b[3]=0
  assert.equal(androidFieldMatches(a,b),false)
  assert.equal(androidFieldMatches(a,b.slice(4)),false)
})
test('Android GL readback failure releases GPU and renders the same requested field with Canvas',t=>{
  const gl=new Proxy({NO_ERROR:0,getError:()=>0,isContextLost:()=>false,
    getExtension:()=>null,getProgramParameter:()=>true},{get:(o,k)=>o[k]??(()=>({}))})
  const {ui,created,draw}=fixture(t,gl)
  ui.setBackend('webgl2')
  assert.equal(ui.status().active,'webgl2')
  draw()
  assert.equal(ui.status().requested,'webgl2')
  assert.equal(ui.status().active,'canvas')
  assert.equal(ui.status().reason,'field-mismatch')
  assert.equal(ui.status().textures,0)
  assert.equal(ui.status().stagingBytes,0)
  assert.equal(ui.contextCanvas(),null)
  assert.equal(created[0].width,0)
  const i=colorIndex('wind',5,102)*3
  assert.deepEqual([...ui.fieldCanvas().ctx.bytes.slice(0,4)],[...palette('wind',102).slice(i,i+3),255])
})
