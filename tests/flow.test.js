import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkGrid,frameAt,sample,advance,advect,valueAt,bearing,viewport,canvasSize,overlaps,isoline} from '../web/flow.js'
import {layers,displayMetric,palette,colorIndex,windEngine} from '../web/flowDraw.js'
import {metric} from '../web/charts.js'
const row=(...vals)=>Float32Array.from(vals)
const constant=n=>row(n,n,n,n)
const grid={west:40,east:44,north:34,south:30,nx:2,ny:2,run:0,times:[0,10800000],
  fields:{u:[constant(4),constant(-4)],v:[constant(0),constant(0)],c:[row(0,4,8,12),constant(12)]}}
const close=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' ≠ '+b)

test('reject malformed extent, allocation, epoch order and field shapes',()=>{
  assert.ok(checkGrid(grid))
  for(const patch of [{nx:1},{ny:1e5},{north:91},{times:[1,1]},{run:1},{fields:{...grid.fields,c:[constant(2)]}}])
    assert.equal(checkGrid({...grid,...patch}),false)
})
test('cardinals distinguish direction from and motion to, including screen Y',()=>{
  const cam=viewport(grid,600,600,1,32,42)
  for(const [u,v,from] of [[1,0,270],[-1,0,90],[0,1,180],[0,-1,0]]) {
    assert.equal(bearing(u,v),from)
    const [lat,lon]=advect(grid,{u:constant(u),v:constant(v)},32,42,100)
    close(Math.sign(cam.x(lon)-cam.x(42)),u)
    close(Math.sign(cam.y(lat)-cam.y(32)),-v)
  }
  assert.ok(Number.isNaN(bearing(0,0)))
  assert.equal(advect(grid,{u:constant(NaN),v:constant(1)},32,42,20),null)
})
test('bilinear cells include endpoints and exclude missing weighted neighbours',()=>{
  const f=grid.fields.c[0]
  assert.equal(sample(grid,f,33,41),3)
  assert.equal(sample(grid,f,30,44),12)
  assert.equal(sample(grid,row(0,NaN,NaN,NaN),34,40),0)
  assert.ok(Number.isNaN(sample(grid,row(0,NaN,1,2),32,42)))
  assert.ok(Number.isNaN(sample(grid,f,34.01,42)))
})
test('temporal interpolation acts on vectors first and respects forecast coverage',()=>{
  const f=frameAt(grid,5400000)
  assert.equal(f.exact,false)
  assert.equal(valueAt(grid,f,'wind',32,42),0)
  assert.equal(valueAt(grid,f,'c',32,42),9)
  for(const [time,u,c] of [[2700000,2,7.5],[8100000,-2,10.5]]){
    const part=frameAt(grid,time)
    close(sample(grid,part.u,32,42),u)
    close(valueAt(grid,part,'c',32,42),c)
    assert.equal(bearing(u,0),u>0?270:90)
  }
  assert.equal(frameAt(grid,0).u,grid.fields.u[0])
  assert.equal(frameAt(grid,10800001),null)
  assert.equal(frameAt(grid,-1),null)
  assert.equal(frameAt({...grid,times:[0,21600000]},5400000),null)
})
test('longitude scales with latitude, wraps at dateline and terminates near poles',()=>{
  close(advance(60,0,1,0,60)[1],2*advance(0,0,1,0,60)[1])
  assert.ok(advance(0,179.99,20,0,100)[1]<-179.9)
  assert.ok(advance(0,-179.99,-20,0,100)[1]>179.9)
  assert.equal(advance(90,10,0,1,10),null)
  assert.equal(advance(-89.9,0,0,-30,600),null)
  assert.equal(advect({...grid,west:-180,east:180},frameAt(grid,0),32,179.999,200),null)
})
test('projection round trips and raster bounds across zoom and DPI',()=>{
  for(let i=1;i<=240;i++){
    const w=240+i*12,h=230+i*4
    const cam=viewport(grid,w,h,1+i%8,28+i/23,39+i/41)
    close(cam.lon(cam.x(41)),41)
    close(cam.lat(cam.y(32)),32)
    assert.ok(cam.lon(w)<=44+1e-8 && cam.lat(0)<=34+1e-8 && cam.lon(0)>=40-1e-8 && cam.lat(h)>=30-1e-8)
    const [x,y]=canvasSize(w,h,3,1400000)
    assert.ok(x*y<=1400000)
  }
  assert.ok(overlaps([0,0,30,20],[[27,15,50,20]]))
  assert.equal(overlaps([0,0,30,20],[[30,15,50,20]]),false)
})
test('isobars locate crossing edges and omit missing pressure cells',()=>{
  const segments=[]
  for(const plane of [row(1000,1008,1000,1008),row(1000,1008,NaN,1008)])
    isoline(grid,plane,1004,(...p)=>segments.push(p))
  assert.deepEqual(segments,[[42,34,42,30]])
})

test('legend knots match each texture, including saturation and missing data',()=>{
  for(const key of Object.keys(layers)){
    const [,,,ticks,colors]=layers[key],lut=palette(key)
    assert.equal(colorIndex(key,NaN),-1)
    assert.equal(colorIndex(key,-1e6),0)
    assert.equal(colorIndex(key,1e6),255)
    for(const [i,x] of ticks.entries()){
      const actual=colorIndex(key,x)
      assert.equal(actual,i*51)
      assert.deepEqual(Array.from(lut.slice(3*actual,3*actual+3)),colors[i].slice(1).match(/../g).map(v=>parseInt(v,16)))
      if(i>0) assert.ok(colorIndex(key,(x+ticks[i-1])/2)>51*(i-1))
    }
  }
})

test('imperial and metric legends align with chart units and readings',()=>{
  for(const key of ['c','dew','visibility','wind','gust','msl','humidity','cloud','dust','pm25','pm10']){
    for(const imperial of [false,true]){
      const [u,convert]=displayMetric(key,imperial),chart=metric(key,false,imperial)
      const value=key==='wind'||key==='gust'?3.6*10:10
      assert.equal(u,chart.unit)
      close(convert(10),chart.value(value),0.001)
    }
  }
})

test('real drawing kernel integrates due-east, northward, calm and masked fields at bounded density',()=>{
  const engine=windEngine(grid),cam=viewport(grid,640,480,1,32,42)
  const segments=[]
  let x,y
  const ctx={clearRect(){},fillRect(){},beginPath(){},stroke(){},moveTo(a,b){x=a;y=b},lineTo(a,b){segments.push([a-x,b-y])}}
  for(const [u,v] of [[10,0],[0,10],[0,0],[NaN,2]]) {
    engine.reset(ctx,cam,3)
    segments.length=0
    engine.tick(ctx,cam,{u:constant(u),v:constant(v)},.05,2)
    if(!Number.isFinite(u)||(!u&&!v)) assert.equal(segments.length,0)
    else {
      assert.ok(segments.length>100&&segments.length<=2400)
      for(const [dx,dy] of segments){
        if(u){close(dy,0);close(dx,1.4,.04)}
        else {close(dx,0);close(dy,-1.4,.001)}
      }
    }
  }
})
