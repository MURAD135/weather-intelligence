import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {dataset} from '../docs/data/archive.js'
import {decodeAtlas,field,legend,lookup,pointAt,unit,deltaUnit,format} from '../docs/atlas.js'
import {viewport} from '../docs/flow.js'
import {renderPixels,zoomCamera,nudge,seriesScale,chartDomain,markerState} from '../docs/map.js'

const g=await decodeAtlas(dataset,await readFile(new URL('../docs/data/archive.bin',import.meta.url)),dataset.run+72*3600000)
test('Raster pixel centres match the model sample at the inverse-projected coordinate for every layer',()=>{
  for(const [w,h,zoom] of [[137,79,1],[119,191,2.3]]){
    const cam=viewport(g,w,h,zoom,33.32,44.37)
    for(const k of Object.keys(legend))for(const i of [0,6,12]){
      const data=new Uint8ClampedArray(w*h*4)
      renderPixels(g,cam,k,i,w,h,data)
      for(let y=0;y<h;y+=9)for(let x=0;x<w;x+=11){
        const value=field(g,i,k,cam.lat(y+.5),cam.lon(x+.5))
        const j=(y*w+x)*4
        assert.equal(data[j+3],255)
        const expected=lookup(k,value)
        for(let c=0;c<3;c++)assert.equal(data[j+c],expected[c])
      }
    }
  }
})
test('Unsupported samples stay transparent, point motion has a geographic limit and a selected camera',()=>{
  const cam=viewport(g,360,400,1,33.32,44.37)
  const grid={...g,fields:{...g.fields,v:[new Float32Array(g.nx*g.ny).fill(NaN)]}}
  const data=new Uint8ClampedArray(16).fill(255)
  renderPixels(grid,cam,'wind',0,2,2,data)
  assert.equal(data.every(v=>v===0),true)
  const start=[33.32,44.37]
  assert.deepEqual(nudge(g,start,'ArrowRight'),[33.32,44.62])
  assert.deepEqual(nudge(g,[44,62],'ArrowUp'),[44,62])
  assert.deepEqual(nudge(g,[20,30],'ArrowLeft'),[20,30])
  assert.equal(nudge(g,start,'Enter'),null)
  for(const p of [[44,62],[20,30],start]){
    const view=zoomCamera(g,411,330,2,p)
    assert.ok(view.x(p[1])>=-1e-10&&view.x(p[1])<=411.00001)
    assert.ok(view.y(p[0])>=-1e-10&&view.y(p[0])<=330.00001)
  }
})
test('Graph includes both curves, non-zero padding for a flat series, and every native UTC step',()=>{
  const all=g.times.map((_,i)=>pointAt(g,i,33.32,44.37))
  assert.equal(all.length,13)
  for(const k of Object.keys(legend)){
    const {lo,hi}=seriesScale([all.map(p=>p[k]),[-2,50,1234]])
    assert.ok(lo<=-2&&hi>=1234&&lo<hi)
  }
  const {lo,hi}=seriesScale([[0,0,0]])
  assert.ok(lo<0&&hi>0)
  assert.throws(()=>seriesScale([[undefined,NaN,null]]))
})

test('Chart bounds preserve small signs from the source without converting twice',()=>{
  const at=(lat,lon)=>g.times.map((_,i)=>pointAt(g,i,lat,lon))
  const cases=[
    [35.47,44.14,5,'cloud','<0.1'],[37.83,46.29,9,'c','<0.1'],
    [27.43,56.27,6,'wind','<0.1'],[33.40,51.67,12,'c','−0.1 < x < 0']
  ]
  for(const [lat,lon,i,k,reading] of cases){
    const series=at(lat,lon)
    const {labels}=chartDomain(k,[series],false)
    assert.equal(format(k,series[i][k],false),reading)
    assert.ok(labels.includes(reading),k+' minimum')
    const imperial=chartDomain(k,[series],true)
    assert.deepEqual(imperial.labels,[Math.min(...series.map(p=>p[k])),Math.max(...series.map(p=>p[k]))].map(n=>format(k,n,true)))
  }
  assert.throws(()=>chartDomain('c',[[{c:null},{c:0}]],false))
})
test('Percentage points express absolute differences while values retain percent',()=>{
  for(const k of ['humidity','cloud']){
    assert.equal(unit(k,true),'%')
    assert.equal(deltaUnit(k,false,2),'نقطة مئوية')
    assert.equal(deltaUnit(k,true,3),'pp')
  }
  for(const k of ['msl','c','wind'])for(const us of [false,true]){
    assert.equal(deltaUnit(k,us,2),unit(k,us))
  }
})
test('A second map marker is accounted for when too close or outside, without shifting its coordinates',()=>{
  const p=[33.32,44.37],near=[33.75,44.64],far=[24.7,46.7]
  const view=zoomCamera(g,364,384,1,p)
  assert.equal(markerState(view,p,null).status,'absent')
  assert.equal(markerState(view,p,p).status,'same')
  assert.equal(markerState(view,p,near).status,'near')
  assert.equal(markerState(zoomCamera(g,364,384,4,p),p,far).status,'outside')
  const shown=markerState(view,p,[30.51,47.78])
  assert.equal(shown.status,'shown')
  assert.equal(shown.x,view.x(47.78))
  assert.equal(shown.y,view.y(30.51))
})
