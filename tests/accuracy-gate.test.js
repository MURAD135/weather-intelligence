import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mapLayers} from '../web/flowDraw.js'
import {checks,legends,decision} from '../tools/accuracy-gate.js'

test('weather data gate rejects missing proof even if decoder and science status succeed',async()=>{
  const scope=await checks()
  assert.equal(scope.snapshot.length,17)
  assert.equal(scope.levels.length,8)
  assert.equal(decision({...scope,approved:true,openCritical:0}).status,'BLOCKED')
  assert.equal(decision({...scope,version:'1.0.0'}).status,'BLOCKED')
  const release=spawnSync(process.execPath,['tools/accuracy-gate.js','--release'],{encoding:'utf8'})
  assert.equal(release.status,2)
  assert.equal(JSON.parse(release.stdout).gate,'DATA_ACCURACY_GATE')
})
test('reject wrong units, colour loss, reversed scales and missing labels for all active fields',async()=>{
  const {snapshot}=await checks()
  for(const k of [...snapshot,'pressure','height'])for(const mutate of [
    e=>e[2]='unknown', e=>e[4].pop(), e=>e[3].reverse(), e=>e[0]='', e=>e[1]=''
  ]){
    const entry=structuredClone(mapLayers[k])
    mutate(entry)
    assert.throws(()=>legends({...mapLayers,[k]:entry}))
  }
})
