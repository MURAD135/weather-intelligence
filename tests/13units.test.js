import {test} from 'node:test'
import assert from 'node:assert/strict'
import {windReading} from '../web/domain.js'
import {chartSeries,metric} from '../web/charts.js'
import {format} from '../web/view.js'
import {preferences} from '../web/workspace.js'
import {insights} from '../web/insights.js'
import {readFileSync} from 'node:fs'
test('City units use one physical conversion across card, hourly graph, point legend and summary',()=>{
  const now=Date.UTC(2026,11,15),location={zone:'Asia/Baghdad'}
  for(const [unit,divisor] of [['m/s',3.6],['kt',1.852],['km/h',1],['mph',1.609344]]){
    for(const imperial of [true,false]){
      const cityWind=preferences({cityWind:unit}).cityWind
      const {value}=format({ar:false,imperial,cityWind})
      const spec=metric('wind',false,imperial,cityWind)
      for(let i=0;i<=600;i++){
        assert.equal(spec.unit,unit)
        assert.equal(spec.value(i),i/divisor)
        assert.equal(value('wind',{wind:i}),(i/divisor).toFixed(1)+' '+unit)
        assert.equal(windReading(null,imperial,unit).value,null)
      }
      const hours=Array.from({length:12},(_,i)=>({time:now+(i+1)*3600000,wind:36,gust:54}))
      const data={current:{time:now},retrieved:now,location,hours,days:[]}
      const row=chartSeries({now,data,windUnit:unit,imperial},'wind')
      assert.equal(row.lines[1].values[0],54/divisor)
      assert.equal(row.lines[1].unit,unit)
      assert.ok(insights(data,null,now,false,imperial,cityWind)[0].text.includes((54/divisor).toFixed(1)+' '+unit))
    }
  }
})
test('Tablet AQI must keep digits on a single line and allow adjacent explanatory text to wrap',()=>{
  const css=readFileSync(new URL('../web/style.css',import.meta.url),'utf8')
  assert.match(css,/\.airline\{[^}]*flex-wrap:wrap/)
  assert.match(css,/\.airline \.airNumber\{[^}]*white-space:nowrap;overflow-wrap:normal;flex:none/)
})
