import test from 'node:test'
import assert from 'node:assert/strict'
import {HOUR} from '../web/domain.js'
import {axis,segments,chartSeries,metric,printed,cityList} from '../web/charts.js'
import {project,unproject,mapValue,mapColor} from '../web/map.js'
import {land,borders} from '../web/geo.js'
import {format} from '../web/view.js'

test('pressure in cards, chart and table uses the same units and precision',()=>{
  for(const key of ['surface','msl']) {
    const spec=metric(key,false,true)
    const display=format({ar:false,imperial:true}).value(key,{[key]:1013.25})
    assert.equal(spec.unit,'inHg')
    assert.equal(display,'29.92 inHg')
    assert.equal(printed(spec.value(1013.25),spec.unit)+' '+spec.unit,display)
    assert.equal(metric(key,false,false).value(1013.25),1013.25)
  }
})

const now=Date.UTC(2026,10,1,4,30)
const stamp=Date.UTC(2026,10,1,5)
const data={
  location:{name:'New York',lat:40.7,lon:-74,zone:'America/New_York'},retrieved:now,
  current:{time:now},hours:Array.from({length:72},(_,i)=>({time:stamp+i*HOUR,c:i,feels:i-1,wind:i,gust:i+1,precip:0})),
  days:[{time:stamp-HOUR,date:'2026-11-01',high:17,low:8},{time:stamp+24*HOUR,date:'2026-11-02',high:16,low:9}]
}
const other={location:{name:'Baghdad',lat:33.3,lon:44.4,zone:'Asia/Baghdad'},
  hours:[{time:stamp-HOUR,c:10},{time:stamp+30*60000,c:20},{time:stamp+HOUR,c:30}]}

test('exact Unix joins retain separate repeated local hours and reject off-grid substitutions',()=>{
  const c=chartSeries({now,data,mode:'compare',comparison:[data,other],period:48},'c')
  assert.equal(c.lines.length,2)
  assert.equal(c.rows.length,48)
  assert.deepEqual(c.instants.slice(0,2),[stamp,stamp+HOUR])
  const f=new Intl.DateTimeFormat('en-GB',{timeZone:data.location.zone,hour:'numeric',minute:'numeric'})
  assert.equal(f.format(stamp),f.format(stamp+HOUR))
  assert.deepEqual(c.lines[0].values.slice(0,3),[0,1,2])
  assert.deepEqual(c.lines[1].values.slice(0,3),[null,30,null])
  assert.deepEqual(cityList(data,[other,other,data]),[data,other])
})

test('two-series temperature and wind, air gaps and daily civil date alignment',()=>{
  const c=chartSeries({now,data,imperial:true},'c')
  assert.equal(c.rows.length,24)
  assert.deepEqual(c.lines.map(s=>s.values[0]),[32,30.2])
  assert.deepEqual(chartSeries({now,data},'wind').lines.map(s=>s.values[3]),[3,4])
  assert.deepEqual(chartSeries({now,data,mode:'daily'},'high').lines.map(s=>s.values),[[17,16],[8,9]])
  assert.deepEqual(chartSeries({now:data.days[1].time,data,mode:'daily'},'high').lines.map(s=>s.values),[[16],[9]])
  assert.deepEqual(chartSeries({now,data,mode:'air'},'dust').lines,[])
  const air={...data,hours:[{time:stamp,dust:null},{time:stamp+HOUR,dust:0}]}
  assert.deepEqual(chartSeries({now,data,mode:'air',air},'dust').lines[0].values,[null,0])
})

test('a missing value or timestamp breaks the polyline',()=>{
  assert.deepEqual(segments([0,1,2,3,4,6,7],[0,4,null,3,5,7,9],1),[[0,1],[3,4],[5,6]])
  assert.deepEqual(segments([0,1,2],[null,0,null],1),[[1]])
})
test('scientific units and no false zeroes',()=>{
  assert.equal(printed(null),'—')
  assert.equal(printed(0),'0')
  assert.equal(printed(.002),'<0.01')
  for(const [key,input,expected] of [['wind',1.609344,1],['precip',25.4,1],['snow',2.54,1],['visibility',1609.344,1],['c',-40,-40]]) {
    assert.equal(metric(key,true,true).value(input),expected)
    assert.equal(metric(key,false,true).value(null),null)
  }
  assert.equal(metric('msl',true,false).unit,'hPa')
  assert.equal(metric('aqi',false,true).unit,'US AQI')
  assert.equal(metric('pm25',true,false).unit,'µg/m³')
})
test('reference axes retain observations and give totals a zero baseline',()=>{
  assert.deepEqual(axis('pop',[30]),[0,25,50,75,100])
  assert.deepEqual(axis('bearing',[270]),[0,90,180,270,360])
  for(const [key,values] of [['c',[-62,-42,55]],['c',[7.8,7.8]],['feels',[-.01,0]],['surface',[1000.21,1000.25]],['precip',[.001,.03]],['rain',[4,4]],['snow',[0]]]) {
    const ticks=axis(key,values)
    assert.ok(ticks.every((x,i)=>Number.isFinite(x)&&(!i||x>ticks[i-1])))
    assert.ok(ticks[0]<=Math.min(...values) && ticks.at(-1)>=Math.max(...values))
    if(['rain','snow','precip'].includes(key))assert.equal(ticks[0],0)
  }
})

test('map geometry is numeric and geographic transforms survive poles and longitude wrapping',()=>{
  for(const shape of [land,borders]) {
    assert.match(shape,/^[MZ\d., ]+$/)
    assert.ok(shape.length>25000)
  }
  for(const [lat,lon] of [[90,-180],[-90,0],[33.341,44.4],[0,179.999]]) {
    const [x,y]=project(lat,lon)
    assert.deepEqual(unproject(x,y),[lat,lon])
    assert.deepEqual(unproject(x+3600,y),[lat,lon])
  }
  assert.throws(()=>project(91,0))
  assert.equal(unproject(0,1820),null)
  assert.equal(unproject(NaN,0),null)
})
test('map refuses absent, expired or non-coincident data and distinguishes zero from missing',()=>{
  assert.equal(mapValue(data,'precip',stamp,now),0)
  assert.equal(mapValue(data,'c',stamp+HOUR,now),1)
  assert.equal(mapValue(data,'c',stamp+12000,now),null)
  assert.equal(mapValue(data,'c',stamp,now+24*HOUR),null)
  assert.equal(mapValue(null,'dust',stamp,now),null)
  assert.notEqual(mapColor('precip',0),mapColor('precip',null))
  assert.notEqual(mapColor('aqi',50),mapColor('aqi',51))
})
