import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {dataset} from '../docs/data/archive.js'
import {decodeAtlas,field,legend,lookup,pointAt} from '../docs/atlas.js'
import {viewport} from '../docs/flow.js'
import {renderPixels,zoomCamera,nudge,seriesScale} from '../docs/map.js'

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
