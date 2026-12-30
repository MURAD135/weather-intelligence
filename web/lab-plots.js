import {element as el, svg, axis, printed} from './charts.js'
import {levels,windRose} from './models.js'
import {speed} from './domain.js'

export const palette=['var(--lab-blue)','var(--lab-orange)','var(--lab-teal)','var(--lab-purple)']
const finite=Number.isFinite
const line=(host,x1,y1,x2,y2,stroke='var(--line)',other={})=>svg(host,'line',{x1,y1,x2,y2,stroke,...other})
const label=(host,x,y,text,anchor='middle')=>svg(host,'text',{x,y,'text-anchor':anchor,fill:'var(--sub)'},text)
const box=(host,x,y,width,height,fill,extra={})=>svg(host,'rect',{x,y,width,height,fill,...extra})
export function table(host,headers,rows,cls='') {
  const scroll=el(host,'div','lab-scroll')
  const tab=el(scroll,'table',cls)
  const top=el(el(tab,'thead'),'tr')
  for(const h of headers) el(top,'th','',h).scope='col'
  const body=el(tab,'tbody')
  for (const cells of rows) {
    const tr=el(body,'tr')
    cells.forEach((text,i)=>{
      const cell=el(tr,i?'td':'th','',text)
      if(i)cell.dir='ltr'
      else cell.scope='row'
    })
  }
  return body
}

// Uniform UTC hours only. Redraw at container width with a single shared cursor.
export function plot(host,cls,ctx,title,height,margin=54){
  const {times,clock,choose,ar}=ctx
  const w=Math.max(234,Math.floor(host.clientWidth)), n=times.length
  const left=ar?22:margin, right=w-(ar?margin:22)
  const spacing=(right-left)/n, x=i=>ar?right-(i+.5)*spacing:left+(i+.5)*spacing
  const root=svg(host,'svg',{class:cls,viewBox:'0 0 '+w+' '+height,role:'img','aria-label':title,direction:'ltr'})
  const labels=Math.max(2,Math.min(9,Math.floor((right-left)/56)))
  for(let j=0;j<labels;j++){
    const i=Math.round(j*(n-1)/(labels-1))
    line(root,x(i),9,x(i),height-26)
    label(root,x(i),height-6,clock(times[i]))
  }
  const point=e=>{
    const frame=root.getBoundingClientRect()
    const pos=(e.clientX-frame.left)*w/frame.width
    choose(Math.max(0,Math.min(n-1,Math.floor((ar?right-pos:pos-left)/spacing))))
  }
  root.onclick=point
  root.onpointermove=e=>{if(e.pointerType==='mouse')point(e)}
  function cursor() {
    const pointer=svg(root,'g',{'pointer-events':'none'})
    line(pointer,0,4,0,height-25,'var(--ink)',{'stroke-width':1.3,'stroke-dasharray':'3 3'})
    svg(pointer,'circle',{cy:5,r:3.5,fill:'var(--ink)'})
    return i=>pointer.setAttribute('transform','translate('+x(i)+' 0)')
  }
  return {root,x,left,right,spacing,cursor,annotate:(y,text)=>label(root,ar?right+6:left-6,y,text,ar?'start':'end')}
}

export function chart(host,ctx,lanes,compare=false) {
  const {times,t}=ctx
  const step=compare?210:78
  const p=plot(host,compare?'lab-comparison':'lab-meteogram',ctx,
    compare?t('نماذج التنبؤ','Model comparison'):t('مخطط الطقس','Meteogram'),step*lanes.length+32,61)
  const {root,x,spacing}=p
  lanes.forEach(({key,lines,unit},k)=>{
    const bottom=(k+1)*step,top=bottom-step+16,values=lines.flatMap(l=>l.values).filter(finite)
    if(!values.length) {p.annotate(top+24,'—');return}
    const ticks=axis(key,values), min=ticks[0],max=ticks.at(-1)
    const y=v=>bottom-(bottom-top)*(v-min)/(max-min)
    for(const v of compare?ticks:[min,max]){
      line(root,p.left,y(v),p.right,y(v))
      p.annotate(y(v)+4,String(v))
    }
    if(!compare)p.annotate((top+bottom)/2+4,unit)
    if(key==='c' && min<(unit==='°C'?0:32) && max>(unit==='°C'?0:32)){
      const h=y(unit==='°C'?0:32)
      line(root,p.left,h,p.right,h,'var(--sub)',{'stroke-dasharray':'2 4'})
    }
    if(compare && key!=='precip' && key!=='wave'){
      // Show the range of reporting products at each sample. No probability envelope.
      for(const i of times.keys()) {
        const v=lines.map(l=>l.values[i]).filter(finite)
        if(v.length>=2)line(root,x(i),y(Math.min(...v)),x(i),y(Math.max(...v)),
          'var(--lab-blue)',{'stroke-width':Math.min(spacing*.75,22),opacity:.11})
      }
    }
    lines.forEach(({values,color,dash},j)=>{
      const bars=key==='precip'||key==='cloud'
      const width=spacing*.82/lines.length
      let path=''
      values.forEach((v,i)=>{
        if(!finite(v))return
        if(bars) {
          const left=x(i)-spacing*.41+j*width
          if(v===0)line(root,left,bottom,left+width,bottom,color,{'stroke-width':2})
          else box(root,left,y(v),width,bottom-y(v),color,{rx:Math.min(2,width/4),opacity:.86})
        }else{
          path+=(finite(values[i-1])?'L':'M')+x(i)+' '+y(v)
          if(spacing>=10||(!finite(values[i-1])&&!finite(values[i+1])))
            svg(root,'circle',{cx:x(i),cy:y(v),r:1.9,fill:color})
        }
      })
      if(path)svg(root,'path',{d:path,stroke:color,fill:'none','stroke-width':2.4,'stroke-dasharray':dash||'none','stroke-linejoin':'round'})
    })
  })
  return p.cursor()
}

export function rose(host,rows,{t,imperial}){
  const {bins,calm,missing,valid}=windRose(rows)
  const dirs=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW']
  const total=b=>b.reduce((n,v)=>n+v,0)
  const peak=Math.max(1,...bins.map(total))
  const layout=el(host,'div','lab-rose-layout')
  const plot=svg(layout,'svg',{class:'lab-rose',viewBox:'-144 -136 288 272',direction:'ltr',role:'img','aria-label':t('ساعات حسب اتجاه منشأ الرياح','Hours by wind origin')})
  for(const r of [35,70,105])svg(plot,'circle',{r,fill:'none',stroke:'var(--line)','stroke-dasharray':'3 3'})
  const point=(r,angle)=>[r*Math.sin(angle),-r*Math.cos(angle)]
  for(const [i,bin] of bins.entries()){
    const a=i*Math.PI/8
    line(plot,0,0,...point(105,a))
    if(i%2===0)label(plot,...point(123,a).map((v,j)=>v+4*j),dirs[i])
    let radius=0
    for(const [j,count] of bin.entries()){
      if(!count)continue
      const next=radius+105*count/peak
      const corners=[point(radius,a-.15),point(next,a-.15),point(next,a+.15),point(radius,a+.15)]
      const bar=svg(plot,'polygon',{points:corners.join(' '),fill:palette[j]})
      svg(bar,'title',{},dirs[i]+' · '+count+' h')
      radius=next
    }
  }
  const list=el(layout,'div','lab-bins')
  const thresholds=[10,20,40].map(n=>+speed(n,imperial).toFixed(2))
  const [a,b,c]=thresholds, unit=imperial?'mph':'km/h'
  const labels=['< '+a,a+'–<'+b,b+'–<'+c,'≥ '+c]
  for(const [j,txt] of labels.entries()) {
    const item=el(list,'div','lab-bin lab-s'+j)
    el(item,'bdi','',txt+' '+unit).dir='ltr'
    el(item,'bdi','',bins.reduce((sum,v)=>sum+v[j],0)+' h')
  }
  el(list,'small','',t('الحلقة الخارجية','Outer ring')+' · '+peak+' h')
  el(list,'small','',t('صالح / ساكن / مفقود','Valid / calm / missing')+' · ⁦'+[valid,calm,missing].join(' / ')+'⁩')
  const detail=el(host,'details')
  el(detail,'summary','',t('الساعات حسب الاتجاه والسرعة','Hours by direction and speed')+' · '+unit)
  table(detail,[t('من','From'),...labels],bins.map((bin,i)=>[dirs[i],...bin]))
}

export function airgram(host,ctx,rows,key) {
  const {t}=ctx
  const p=plot(host,'lab-airgram',ctx,t('مستويات الضغط والرّياح','Pressure levels & wind'),levels.length*38+36,47)
  for(const [j,level] of levels.entries()) {
    const y=8+j*38
    p.annotate(y+23,level)
    rows.forEach((row,i)=>{
      const r=row.layers?.[j]
      if(!finite(r?.[key]))return
      const fraction=key==='humidity'?r.humidity/100:Math.max(0,Math.min(1,(r.c+65)/105))
      const hue=key==='humidity'?205:242-232*fraction
      const fill='hsl('+hue+' 65% '+(key==='humidity'?90-48*fraction:67)+'%)'
      box(p.root,p.x(i)-p.spacing/2,y,p.spacing,37,fill)
      if(finite(r.bearing)&&r.wind>0 && i%Math.ceil(18/p.spacing)===0) {
        // Arrowhead points downwind. Wind bearing reports the opposite direction.
        svg(p.root,'path',{d:'M0 7V-7M-4 -2L0 -7L4 -2',stroke:'#101e33',fill:'none','stroke-width':1.6,
          transform:'translate('+p.x(i)+' '+(y+18)+') rotate('+(r.bearing+180)+')'})
      }
    })
  }
  return p.cursor()
}
