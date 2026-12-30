import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import * as watch from '../web/guide.js'
import {preferences,identity} from '../web/workspace.js'
import {format} from '../web/view.js'
import {HOUR} from '../web/domain.js'
import {insights} from '../web/insights.js'
import {metric,chartSeries,axis,printed} from '../web/charts.js'
import {icon} from '../web/art.js'
import * as points from '../web/map.js'
import {transport} from '../web/network.js'
const base=Date.UTC(2026,11,28,1),now=base+17*60000
const loc={name:'Baghdad',lat:33.34,lon:44.4,zone:'Asia/Baghdad'}
const loc2={...loc,lat:36.2,lon:43.9}
const site=identity(loc)
const make=(location=loc,air=false)=>({provider:'Open-Meteo',model:air?'CAMS Global':'best_match',location,
  grid:[location.lat,location.lon],elevation:23,standard:air?'US AQI':null,current:{time:base},retrieved:now,days:[],
  hours:Array.from({length:25},(_,i)=>({time:base+i*HOUR,c:14,precip:i>1?.2:0,gust:.1,visibility:40,pm25:i+5,dust:i*10,aqi:30+i}))})
const rule=(field,limit,location=loc)=>({site:identity(location),field,period:6,limit})
const ui=readFileSync(new URL('../web/ui.js',import.meta.url),'utf8')
const render=(s,data,air)=>runInNewContext(ui.slice(ui.indexOf('function instant('),ui.indexOf('function watchSettings('))+
  ';watchLine(data,air,now)',{s,data,air,now,identity,...watch,...format(s)})

test('R11 every hourly history row has a real bilingual label, including temperature',()=>{
  const match=watch.hourlyRevision({...make(),retrieved:now-60000},make(),now,base+HOUR)
  for(const ar of [false,true]){
    const {word}=format({ar,city:loc})
    for(const key of match.keys)assert.notEqual(word(key),word('invalid'),key)
    assert.equal(word('c'),ar?'الحرارة':'Temperature')
  }
})
test('R11 small nonzero speeds and visibility survive conversion in readings, summaries and tables',()=>{
  for(const ar of [true,false])for(const imperial of [true,false]){
    for(const cityWind of ['auto','km/h','mph','kt','m/s']){
      const {value}=format({ar,imperial,cityWind,city:loc})
      for(const key of ['wind','gust','visibility']){
        const m=metric(key,ar,imperial,cityWind)
        for(const n of [.001,.01,.03,.05,.1,.4,.5,1,3,8,40,180]){
          const text=value(key,{[key]:n}).split(' ')[0]
          const chart=printed(m.value(n),m.unit)
          assert.equal(String(+text||text),String(+chart||chart),[key,n,ar,imperial,cityWind,text,chart].join('/'))
        }
        assert.equal(value(key,{[key]:null}),'—')
        assert.equal(+value(key,{[key]:0}).split(' ')[0],0)
      }
      const text=insights(make(),null,now,ar,imperial,cityWind).find(r=>/Gust|gust|هبّة/.test(r.title)).text
      assert.ok(text.includes(value('gust',{gust:.1})),text)
    }
  }
})
test('R11 narrow ranges use the actual, distinct axis ticks in lab plots',()=>{
  for(const values of [[20,20.1],[20.111,20.113],[-41.12,-41.1],[0,.001]]){
    const ticks=axis('c',values)
    assert.equal(new Set(ticks.map(String)).size,5)
    assert.ok(ticks[0]<=Math.min(...values)&&ticks[4]>=Math.max(...values))
  }
  const lab=readFileSync(new URL('../web/lab-plots.js',import.meta.url),'utf8')
  assert.doesNotMatch(lab,/annotate\(y\(v\)\+4,printed\(v,unit\)\)/)
})
test('R11 independent watches coexist, replace just one, reject overflow and preserve the saved order',()=>{
  const a=rule('precip',.1),b=rule('dust',15),c=rule('dust',90,loc2),next=rule('dust',31)
  const initial=Object.freeze([a,c])
  const put=(items,r)=>watch.updateRules(items,r.site,r.field,r)
  const three=put(initial,b)
  assert.deepEqual(three,[b,a,c])
  assert.deepEqual(put(three,next),[next,a,c])
  assert.deepEqual(watch.updateRules(three,site,'precip',null),[b,c])
  assert.deepEqual(preferences({rules:[...three,b,next]}).rules,three)
  assert.deepEqual(preferences({rules:[a]}).rules,[a])
  const all=Array.from({length:24},(_,i)=>rule('c',15,{...loc,lat:i}))
  assert.equal(put(all,a),null)
  assert.equal(put(all,{...all[7],limit:12}).length,24)
  assert.equal(put(three,{...next,limit:-1}),null)
  assert.equal(watch.updateRules(three,site,'c',b),null)
  assert.equal(watch.updateRules(three,identity(loc2),'dust',next),null)
})
test('R11 watch summary includes simultaneous and independent matches and unknowns for this place only',()=>{
  for(const ar of [true,false]){
    const s={city:loc,ar,rules:[rule('precip',.1),rule('dust',15),rule('visibility',5),rule('gust',91,loc2)]}
    const data=make(),air=make(loc,true)
    data.hours[1].visibility=null
    const text=render(s,data,air)
    for(const match of ['mm','CAMS','µg/m³',ar?'غير كافية':'Not enough data'])assert.ok(text.includes(match),text)
    assert.ok(!text.includes('91'))
    for(const wrong of [null,make(),make(loc2,true),{...air,model:'other'},{...air,standard:null},{...air,retrieved:now-31*60000}]){
      const label=render({...s,rules:[rule('dust',15)]},data,wrong)
      assert.ok(label.includes(ar?'غير كافية':'Not enough data'),label)
    }
  }
})
test('R11 compare air uses only matching CAMS reports, same UTC instants and distinct city labels',()=>{
  const data=make(),air=make(loc,true),other={...make(loc2),air:make(loc2,true)}
  other.air.hours[2].dust=null
  other.air.hours.splice(3,1)
  other.air.retrieved-=31*60000
  const plot=(a=air,b=other.air)=>chartSeries({now,data,air:a,mode:'airCompare',period:4,comparison:[{...other,air:b}]},'dust')
  let result=plot()
  assert.equal(result.zone,loc.zone)
  assert.deepEqual(result.instants,[1,2,3,4].map(i=>base+i*HOUR))
  assert.deepEqual(result.lines.map(l=>l.values),[[10,20,30,40],[10,null,null,40]])
  assert.deepEqual(result.lines.map(l=>l.stale),[false,true])
  assert.notEqual(result.lines[0].name,result.lines[1].name)
  for(const bad of [null,other,air,{...other.air,standard:'Other'},{...other.air,model:'Other'},
    {...other.air,provider:'Mirror'},{...other.air,retrieved:now-24*HOUR},{...other.air,location:{...loc2,zone:'UTC'}},
    {...other.air,hours:other.air.hours.concat(other.air.hours[4])}]){
    assert.equal(plot(air,bad).lines.length,1)
  }
  assert.equal(plot(other.air).lines.length,0)
  assert.equal(plot(null).lines.length,0)
})
test('R11 personal hour choice is restricted to documented variables and survives reload',()=>{
  for(const val of ['c','feels','gust','precip','visibility','uv',null,'dust','__proto__',{},['uv']]){
    const pref=preferences({hourField:val})
    assert.equal(pref.hourField,typeof val==='string'&&!['dust','__proto__'].includes(val)?val:'c')
    assert.equal(preferences(JSON.parse(JSON.stringify(pref))).hourField,pref.hourField)
  }
})
test('R11 a late shorter 429 cannot reopen an origin under longer Retry-After',async()=>{
  let clock=now,hits=0
  const hanging={}
  const get=transport(url=>{hits++;return new Promise(done=>hanging[url.at(-1)]=sec=>done(new Response(null,{status:429,headers:{'Retry-After':String(sec)}})))},()=>clock)
  const denied=k=>assert.rejects(get('https://data.invalid/'+k),/limited/)
  const a=denied('a'),b=denied('b')
  hanging.a(600);await a
  clock+=1000;hanging.b(10);await b
  clock+=90000
  const c=denied('c')
  if(hanging.c)hanging.c(10)
  await c
  assert.equal(hits,2)
  const d=assert.rejects(get('https://other.invalid/d'),/limited/);hanging.d(10);await d
  clock=now+600000
  const e=denied('e');hanging.e(10);await e
  assert.equal(hits,4)
})


test('R11 distinct condition symbols never guess rain or daylight from absent classification',()=>{
  for(const phase of [0,1,null,undefined]){
    assert.equal(new Set(['drizzle','rain','snow','ice','storm','unknown'].map(k=>icon(k,phase))).size,6)
    assert.equal(icon('wrong',phase),icon('unknown',phase))
    assert.equal(icon('constructor',phase),icon('unknown',phase))
  }
  for(const kind of ['clear','fair','partly']){
    assert.notEqual(icon(kind,null),icon(kind,1))
    assert.notEqual(icon(kind,null),icon(kind,0))
    assert.equal(icon(kind,undefined),icon(kind,null))
  }
})
test('R11 hour to map opens exactly that forecast without time substitution or day confusion',()=>{
  const data=make()
  data.hours=Array.from({length:73},(_,i)=>({time:base+i*HOUR,c:i}))
  for(let i=1;i<=72;i++){
    const {timeline,index}=points.pointAxis(data,now,base+i*HOUR)
    assert.equal(index,i-1)
    assert.equal(timeline[index],base+i*HOUR)
    assert.equal(points.mapValue(data,'c',timeline[index],now),i)
  }
  assert.equal(points.pointAxis(data,now,null).index,0)
  for(const t of [now,base+HOUR-1,base,base-2*HOUR,base+73*HOUR])
    assert.equal(points.pointAxis(data,now,t).index,-1)
  data.hours.splice(5,1)
  assert.equal(points.pointAxis(data,now,base+5*HOUR).index,-1)
  const fold=Date.UTC(2026,10,1,4,10)
  const dst=[5,6].map(hr=>({time:Date.UTC(2026,10,1,hr)}))
  assert.equal(points.pointAxis({hours:dst},fold,dst[1].time).index,1)
})
test('R11 converted tiny pressure change retains sign and GEFS axes keep separate labels',()=>{
  assert.equal(printed(.1/33.86389,'inHg'),'<0.01')
  assert.equal(printed(-.1/33.86389,'inHg'),'>−0.01')
  assert.equal(printed(29.5,'inHg'),'29.50')
  const ensemble=readFileSync(new URL('../web/lab-extra.js',import.meta.url),'utf8')
  assert.doesNotMatch(ensemble,/annotate\(y\(v\)\+4,printed/)
})
