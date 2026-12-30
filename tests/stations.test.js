import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {sampleStations,stationTime,stationRun,stationPair,stationStats,gridDistance,stationSource} from '../web/stations.js'
import {decodeFrame,geometry} from '../web/grib.js'
import {snapshot} from '../web/snapshot.js'
import {sample} from '../web/flow.js'

const close=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)

test('Iraq METAR retains delayed and missing sites without unmatched error pairs',()=>{
  assert.equal(stationTime,1797238800000)
  const pairs=sampleStations.map(row=>stationPair(row))
  assert.deepEqual(sampleStations.filter((_,i)=>pairs[i]).map(s=>s.id),['ORBI','ORER','ORMM'])
  assert.equal(sampleStations.find(s=>s.id==='ORNI').time,stationTime-3600000)
  assert.equal(sampleStations.find(s=>s.id==='ORSU').time,null)
  assert.equal(stationPair({...sampleStations[0],time:stationTime-1}),null)
  assert.equal(stationPair({...sampleStations[0],c:null}),null)
  assert.deepEqual(stationStats([null],'temp'),{count:0})
  const stats=stationStats(pairs,'temp')
  assert.equal(stats.count,3)
  close(stats.mae,1.71768224);close(stats.bias,.91223284)
  close(stationStats(pairs,'speed').mae,1.370352264*3.6)
  close(stationStats(pairs,'direction').mae,80.483147)
})

test('temperature differences avoid Fahrenheit offset and angular differences wrap through north',()=>{
  const row=sampleStations[0],pair=stationPair(row),imperial=stationPair(row,true)
  close(pair.temp[2]*1.8,imperial.temp[2])
  close(pair.speed[0],5.556)
  close(pair.speed[2]/1.609344,imperial.speed[2])
  close(pair.direction[2],-45.36045)
  assert.equal(stationPair({...row,kt:0}).direction[2],null)
  close(gridDistance(row.lat,row.lon),2.0087106)
  assert.equal(gridDistance(33.25,44.25),0)
})

test('historical sample agrees with model frame identified by source hash',{skip:snapshot.run!==stationRun&&'Archived cycle separate from current model'},()=>{
  const file=readFileSync(new URL('../web/f009.bin',import.meta.url))
  assert.equal(createHash('sha256').update(file).digest('hex'),stationSource)
  const fields=decodeFrame(file.subarray(0,snapshot.frames[0].raw),stationRun,9)
  for(const row of sampleStations.filter(s=>s.model)){
    for(const [i,key] of ['c','u','v'].entries())
      close(sample(geometry,fields[key],row.lat,row.lon),row.model[i],1e-10)
  }
})
