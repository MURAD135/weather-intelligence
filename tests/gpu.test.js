import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fieldGPU,packField} from '../web/gpu.js'
import {comparePixels,seededRandom} from '../web/gpuBench.js'
import {displayMetric,mapLayers,layers,palette,colorIndex} from '../web/flowDraw.js'

const plane=(...values)=>Float32Array.from(values)
const frame={u:plane(2,3,0,1),v:plane(1,NaN,0,4),c:plane(25,12,20,9)}

test('upload validity survives zero, signed velocity and sentinels without NaN texture semantics',()=>{
  const out=new Float32Array(16)
  packField(out,frame,'wind')
  assert.deepEqual([...out],[2,1,1,1,0,0,0,1,0,0,1,1,1,4,1,1])
  packField(out,{c:plane(-23.5,NaN,Infinity,0)},'c')
  assert.deepEqual([...out],[-23.5,0,1,1,0,0,0,1,0,0,0,1,0,0,1,1])
  assert.throws(()=>packField(out,{...frame,v:plane(0)},'wind'))
  assert.throws(()=>packField(out,{c:[]},'c'))
  assert.throws(()=>packField(new Float32Array(2),frame,'c'))
  assert.throws(()=>packField(out,frame,'unknown'))
})

test('supplementary catalog retains every archived layer with monotonically ordered display units',()=>{
  assert.deepEqual(Object.keys(mapLayers).filter(k=>!(k in layers)).sort(),
    ['apparent','freezing','height','high','low','mid','pressure'])
  for(const [k,meta] of Object.entries(mapLayers)){
    if(k in layers)assert.equal(meta,layers[k])
    const [ar,en,,ticks]=meta
    assert.ok(ar.length&&en.length&&ticks.length===6)
    assert.equal(palette(k).length,3*256)
    const colours=palette(k,102)
    for(let i=3;i<colours.length;i++)assert.ok(Math.abs(colours[i]-colours[i-3])<=2)
    for(const imperial of [true,false]){
      const [unit,convert]=displayMetric(k,imperial)
      assert.ok(unit)
      ticks.forEach((x,i)=>{
        assert.equal(colorIndex(k,x),i*51)
        if(i)assert.ok(convert(x)>convert(ticks[i-1]))
      })
    }
  }
  assert.equal(displayMetric('apparent',true)[1](0),32)
  assert.equal(displayMetric('height',true)[0],'gpm')
  assert.equal(displayMetric('pressure',true)[1](33.86389),1)
})

// Pure lifecycle double. It cannot qualify real shader output or GPU memory.
function device({link=true}={}){
  const canvas=new EventTarget()
  const state={textures:0,programs:0,shaders:0,uploads:0,draws:0,
    calls:0,last:null,lost:false,link,failDraw:false,explicitLosses:0}
  const gl={
    TEXTURE0:0,TEXTURE1:1,NO_ERROR:0,RGBA:100,RGB:101,
    createShader(){state.shaders++;return {}},deleteShader(){state.shaders--},
    createProgram(){state.programs++;return {}},deleteProgram(){state.programs--},
    createTexture(){state.textures++;return {}},deleteTexture(){state.textures--},
    shaderSource(){},compileShader(){},attachShader(){},detachShader(){},linkProgram(){},
    getProgramParameter(){return state.link},getUniformLocation(){return {}},
    uniform1i(){},uniform1fv(){},uniform2i(){},useProgram(){},activeTexture(){},bindTexture(){},pixelStorei(){},
    texParameteri(){},texStorage2D(){},disable(){},viewport(){},
    texSubImage2D(...args){
      if(args[6]===gl.RGBA){state.uploads++;state.last=args.at(-1).slice()}
    },
    drawArrays(){state.draws++;if(state.failDraw)throw Error('driver')},
    getError(){return 0},isContextLost(){return state.lost},
    getExtension(){return {loseContext(){state.explicitLosses++}}}
  }
  canvas.getContext=()=>{state.calls++;return gl}
  return {canvas,state,lose(){
    state.lost=true;state.textures=state.shaders=state.programs=0
    const event=new Event('webglcontextlost',{cancelable:true})
    canvas.dispatchEvent(event)
    return event.defaultPrevented
  },restore(){
    state.lost=false;canvas.dispatchEvent(new Event('webglcontextrestored'))
  }}
}
const draw=(gpu,key='wind')=>gpu.paint(frame,key,mapLayers[key][3],palette(key,102))

test('lazy activation, explicit texture cleanup and no unbounded allocation over 120 switches',()=>{
  const d=device()
  const gpu=fieldGPU(2,2,4,4,()=>{},()=>d.canvas)
  gpu.select('canvas')
  assert.equal(d.state.calls,0)
  gpu.select('webgl2')
  assert.equal(d.state.shaders,0)
  for(let i=0;i<120;i++){
    assert.equal(draw(gpu,i%2?'c':'wind'),d.canvas)
    assert.equal(d.state.textures,2)
    assert.equal(d.state.programs,1)
    assert.equal(gpu.status().stagingBytes,64)
  }
  assert.equal(d.state.draws,120)
  gpu.select('canvas')
  assert.equal(d.state.explicitLosses,1)
  gpu.dispose();gpu.dispose()
  assert.equal(d.state.textures+d.state.shaders+d.state.programs,0)
  assert.equal(gpu.status().stagingBytes,0)
  gpu.select('webgl2')
  assert.equal(gpu.contextCanvas(),null)
  assert.equal(d.state.calls,1)
})

test('MapLibre incident scenarios adapted to the isolated renderer: restore the latest layer only',()=>{
  const d=device()
  let requests=0
  const gpu=fieldGPU(2,2,4,4,()=>requests++,()=>d.canvas)
  gpu.select('webgl2')
  draw(gpu)
  assert.ok(d.lose())
  assert.equal(gpu.status().active,'canvas')
  assert.equal(draw(gpu,'c'),null)
  assert.equal(d.state.uploads,1)
  d.restore()
  assert.equal(gpu.status().restores,1)
  assert.equal(d.state.uploads,1)
  assert.equal(draw(gpu,'c'),d.canvas)
  assert.equal(d.state.last[0],25)
  assert.equal(d.state.last[1],0)
  assert.equal(requests,3)
  assert.ok(d.lose())
  assert.equal(gpu.status().reason,'unstable')
  d.restore()
  assert.equal(gpu.status().active,'canvas')
  assert.equal(d.state.programs,0)
  gpu.dispose()
})

test('late recovery cannot resurrect resources or request a redraw after navigation',()=>{
  for(const stop of ['dispose','switch']){
    const d=device()
    let calls=0
    const gpu=fieldGPU(2,2,4,4,()=>calls++,()=>d.canvas)
    gpu.select('webgl2');d.lose()
    if(stop==='dispose')gpu.dispose()
    else gpu.select('canvas')
    const before=calls
    d.restore()
    assert.equal(calls,before)
    assert.equal(d.state.programs,0)
    assert.equal(gpu.contextCanvas(),null)
  }
})

test('unavailable context, link failure, draw error and lost driver degrade without stale resources',()=>{
  for(const kind of ['unsupported','init-failed','draw-failed','restore-failed']){
    const d=device({link:kind!=='init-failed'})
    if(kind==='unsupported')d.canvas.getContext=()=>null
    const gpu=fieldGPU(2,2,4,4,()=>{},()=>d.canvas)
    gpu.select('webgl2')
    if(kind==='draw-failed')d.state.failDraw=true
    if(kind==='restore-failed'){d.lose();d.state.link=false;d.restore()}
    assert.equal(draw(gpu),null)
    assert.equal(gpu.status().reason,kind)
    assert.equal(gpu.status().active,'canvas')
    assert.equal(d.state.programs+d.state.shaders+d.state.textures,0)
    gpu.dispose()
  }
})

test('invalid extents and upload budgets are rejected before context allocation',()=>{
  for(const dims of [[0,2,4,4],[1025,1024,32,32],[400,300,513,384],[2,3,3,NaN]]){
    let allocations=0
    const gpu=fieldGPU(...dims,()=>{},()=>{allocations++})
    gpu.select('webgl2')
    assert.equal(gpu.status().reason,'budget')
    assert.equal(allocations,0)
  }
})

test('comparison harness rejects changed masks, wrong surfaces, blank composites and unequal geometry',()=>{
  const a=Uint8Array.from([140,133,130,255,10,20,30,255])
  assert.ok(comparePixels(a,a).pass)
  for(const index of [0,2,3,7]){
    const b=a.slice();b[index]^=32
    assert.equal(comparePixels(a,b,true).pass,false)
    assert.equal(comparePixels(a,b).pass,false)
  }
  assert.equal(comparePixels(a.fill(0),a).pass,false)
  assert.equal(comparePixels(a,a,true).pass,false)
  assert.throws(()=>comparePixels(a,a.subarray(1)))
  const one=seededRandom(4370),two=seededRandom(4370)
  for(let i=0;i<500;i++)assert.equal(one(),two())
})
