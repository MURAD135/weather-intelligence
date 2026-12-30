import test from 'node:test'
import assert from 'node:assert/strict'
import * as weatherLab from '../web/lab.js'

test('Sub-cent pressure differences preserve direction and cannot display a signed inequality as zero',()=>{
  const label=weatherLab.signedOffset
  assert.equal(label?.(0.3/33.86389,'inHg'),'0 < Δ < 0.01 inHg')
  assert.equal(label(-0.3/33.86389,'inHg'),'−0.01 < Δ < 0 inHg')
  assert.equal(label(.01,'inHg'),'+0.01 inHg')
  assert.equal(label(-.01,'inHg'),'-0.01 inHg')
  assert.equal(label(-0,'inHg'),'0.00 inHg')
})
test('Numeric model differences keep missing reference, whole percentage point and wind units distinct',()=>{
  const label=weatherLab.signedOffset
  assert.equal(label?.(null,'mph'),'—')
  assert.equal(label(NaN,'mm'),'—')
  assert.equal(label(3,'pp'),'+3 pp')
  assert.equal(label(-2,'pp'),'-2 pp')
  assert.equal(label(2.5,'mph'),'+2.5 mph')
  assert.equal(label(.001,'in'),'0 < Δ < 0.01 in')
})

test('Model subtraction and earlier retrieval share the signed interval without adding a plus to ordinary results',()=>{
  assert.equal(weatherLab.signedOffset(-0.3/33.86389,'inHg',false),'−0.01 < Δ < 0 inHg')
  assert.equal(weatherLab.signedOffset(0.3/33.86389,'inHg',false),'0 < Δ < 0.01 inHg')
  assert.equal(weatherLab.signedOffset(1.25,'inHg',false),'1.25 inHg')
  assert.equal(weatherLab.signedOffset(-1.25,'inHg',false),'-1.25 inHg')
  assert.equal(weatherLab.signedOffset(null,'inHg',false),'—')
})
