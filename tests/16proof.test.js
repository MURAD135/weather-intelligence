import test from 'node:test'
import assert from 'node:assert/strict'
import {evidenceGaps,revision} from '../tools/evidence.js'
const now=1000000000,tools='a'.repeat(64),scope={sha256:'b'.repeat(64),version:'fixture'}
const known={version:scope.version,revision,scope:scope.sha256,inputs:tools,format:7,collected:now}
const gaps=(patch={},clock=now)=>evidenceGaps({...known,...patch},scope,tools,clock)
test('R11 old evidence explains every incompatible header without rebinding a prior science collection',()=>{
  assert.deepEqual(gaps(),[])
  assert.deepEqual(gaps({collected:now-86400000}),[])
  assert.deepEqual(gaps({scope:'x',version:'other',inputs:'stale',collected:now-86400001}),
    ['DIFFERENT_SCOPE','DIFFERENT_VERSION','DIFFERENT_REVIEW_TOOLS','EXPIRED_COLLECTION'])
  assert.deepEqual(gaps({revision:'future'}),['DIFFERENT_REVIEW_REVISION'])
  assert.deepEqual(gaps({format:8}),['DIFFERENT_PROOF_FORMAT'])
})
test('R11 evidence clock diagnostics reject invalid, missing, future and negative timestamps',()=>{
  for(const collected of [null,-1,undefined,1.5,NaN,Infinity,'123']){
    assert.deepEqual(gaps({collected}),['INVALID_COLLECTION_TIME'])
  }
  assert.deepEqual(gaps({collected:now+1}),['FUTURE_COLLECTION'])
  assert.deepEqual(gaps({},NaN),['INVALID_REVIEW_TIME'])
})
