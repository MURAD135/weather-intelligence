import test from 'node:test'
import assert from 'node:assert/strict'
import {astronomy} from '../web/astronomy.js'

const baghdad={lat:33.34058,lon:44.40088,zone:'Asia/Baghdad'}
const ny={lat:40.7128,lon:-74.006,zone:'America/New_York'}
const sydney={lat:-33.8688,lon:151.2093,zone:'Australia/Sydney'}
const dec14='2026-12-14'

function near(value,expected,tolerance) {
  assert.ok(Number.isFinite(value) && Math.abs(value-expected)<=tolerance,
    'Expected '+value+' within '+tolerance+' of '+expected)
}
function events(data,date,offset,times) {
  for (const [key,stamp] of Object.entries(times)) {
    const tolerance=key.startsWith('moon') ? 5 : 2
    near(data[key],Date.parse(date+'T'+stamp+':00'+offset),tolerance*60000)
  }
}

// Reference tables viewed 2026-12-14; times in the target city's civil day.
// https://www.timeanddate.com/sun/iraq/baghdad?month=12&year=2026
// https://www.timeanddate.com/moon/iraq/baghdad?month=12&year=2026
test('Baghdad solar transit, limb crossings, six twilight times and Moon',()=>{
  const result=astronomy(baghdad,dec14)
  events(result,dec14,'+03:00',{
    sunrise:'06:57',sunset:'16:55',solarNoon:'11:56',
    civilDawn:'06:30',civilDusk:'17:23',nauticalDawn:'05:59',nauticalDusk:'17:54',
    astronomicalDawn:'05:29',astronomicalDusk:'18:24',moonrise:'10:40',moonset:'21:42'
  })
  assert.equal(result.polar,null)
  assert.equal(result.blueMorning[0],result.civilDawn)
  assert.equal(result.blueEvening[1],result.civilDusk)
  assert.equal(result.blueMorning[1],result.goldenMorning[0])
  assert.equal(result.goldenEvening[1],result.blueEvening[0])
  for(const [pair,event] of [['goldenMorning','sunrise'],['goldenEvening','sunset']]) {
    assert.ok(result[pair][0]<result[event] && result[event]<result[pair][1])
  }
})

// https://www.timeanddate.com/astronomy/australia/sydney?obj=moon (14 December 2026)
test('Southern Hemisphere summer, Sydney civil day begins on previous UTC date',()=>{
  const a=astronomy(sydney,dec14)
  events(a,dec14,'+11:00',{solarNoon:'12:49',sunrise:'05:38',sunset:'20:01',
    moonrise:'09:49',moonset:'23:38'})
  assert.equal(new Date(a.sunrise).getUTCDate(),13)
})

// https://www.timeanddate.com/moon/usa/new-york?month=11&year=2026
test('Moon can set before rising on a 25-hour day, or have no event',()=>{
  const d='2026-11-01', a=astronomy(ny,d)
  events(a,d,'-05:00',{moonset:'13:07',moonrise:'23:14'})
  assert.ok(a.moonset<a.moonrise)
  assert.equal(astronomy(ny,'2026-11-02').moonrise,null)
  assert.equal(astronomy(baghdad,'2026-12-17').moonset,null)
})

// Hourly geocentric illumination from NASA SVS 5587, sampled at local noon.
// https://svs.gsfc.nasa.gov/vis/a000000/a005500/a005587/mooninfo_2026.json
test('Moon phases and percentage at city noon, not at lunar transit',()=>{
  for(const [place,date,index,expected] of [
    [baghdad,'2026-12-09',0,0.26],[baghdad,dec14,1,23.47],[sydney,dec14,1,20.84],
    [baghdad,'2026-12-17',2,51.53],[baghdad,'2026-12-24',4,99.75],[ny,'2026-11-01',6,51.76]
  ]) {
    const result=astronomy(place,date)
    assert.equal(result.moonPhase,index)
    near(result.illumination,expected,0.25)
  }
})

test('USNO major phases label only the local civil day containing each crossing',()=>{
  for(const [day,phase] of [[8,7],[9,0],[10,1],[15,1],[16,1],[17,2],[18,3],[23,3],[24,4],[25,5],[29,5],[30,6],[31,7]]){
    const a=astronomy(baghdad,'2026-12-'+String(day).padStart(2,'0'))
    assert.equal(a.moonPhase,phase,String(day))
    if(day===15)near(a.illumination,32.06,.25)
  }
  for(const [day,phase] of [[8,0],[9,1],[16,2],[17,3]]){
    assert.equal(astronomy({lat:34,lon:-118,zone:'America/Los_Angeles'},'2026-12-'+String(day).padStart(2,'0')).moonPhase,phase)
  }
})

test('A polar day and a polar night never invent horizon crossings',()=>{
  for(const [lat,season] of [[69.65,'day'],[90,'day'],[-90,'night']]) {
    const a=astronomy({lat,lon:18.96,zone:'Europe/Oslo'},'2026-06-21')
    assert.equal(a.polar,season)
    for(const field of ['sunrise','sunset','goldenMorning','goldenEvening']) assert.equal(a[field],null)
  }
  const winter=astronomy({lat:69.65,lon:18.96,zone:'Europe/Oslo'},'2026-12-21')
  assert.equal(winter.polar,'night')
  assert.equal(winter.sunrise,null)
  assert.ok(winter.civilDawn>0 && winter.civilDawn<winter.civilDusk)
})

test('Every timestamp lies on the requested local date, including fractional offsets and DST',()=>{
  for(const [lat,lon,zone,date] of [
    [27.7172,85.324,'Asia/Kathmandu','2024-02-29'],[28.61,77.21,'Asia/Kolkata',dec14],
    [1.87,-157.43,'Pacific/Kiritimati','2026-01-01'],[-14.28,-170.7,'Pacific/Pago_Pago',dec14],
    [40.71,-74,'America/New_York','2026-03-08'],[40.71,-74,'America/New_York','2026-11-01']
  ]) {
    const local=new Intl.DateTimeFormat('sv-SE',{timeZone:zone})
    const {polar,illumination,moonPhase,...events}=astronomy({lat,lon,zone},date)
    assert.ok(events.sunrise>0 && events.sunset>events.sunrise)
    for(const ms of Object.values(events).flat()) if(ms!==null) assert.equal(local.format(ms),date)
  }
})
test('Reject invalid coordinates, zones, unsupported dates and skipped civil days',()=>{
  for(const field of [{zone:'Mars/Foo'},{zone:null},{lat:91},{lon:181},{lon:'44'},{lat:NaN}])
    assert.throws(()=>astronomy({...baghdad,...field},dec14),RangeError)
  for(const date of ['2026-02-29','2101-01-01','bad','2026-12-14Z'])
    assert.throws(()=>astronomy(baghdad,date),RangeError)
  assert.throws(()=>astronomy({lat:-13.83,lon:-171.75,zone:'Pacific/Apia'},'2011-12-30'),RangeError)
})
