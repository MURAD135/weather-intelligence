import {dataset} from './data/archive.js'
import {createTransfer} from './transfer.js'
import {age,pointAt,legend,search,unit,format,deltaUnit,comparePoints,degree} from './atlas.js'
import {createMap,nudge,drawLegend,drawChart} from './map.js'
import {places} from './places.js'
import {words} from './words.js'
import {icon,symbol} from './icons.js'

const $=id=>document.getElementById(id),all=selector=>document.querySelectorAll(selector)
const root=document.documentElement,modal=$('modal'),content=$('content')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const site='https://github.com/MURAD135/weather-intelligence'
const make=(tag,text,cls)=>{
  const n=document.createElement(tag)
  if(text!==undefined)n.textContent=text
  if(cls)n.className=cls
  return n
}
const bidi=s=>{const n=make('bdi',s);n.dir='ltr';return n}
const text=(id,value)=>{$(id).textContent=value}
const button=(id,title)=>{
  const n=typeof id==='string'?$(id):id
  n.title=title
  n.setAttribute('aria-label',title)
}
let grid,map,current,reference,playing=0,redraw=0,failed=false,loadId=0,shown='',observer
const transfer=createTransfer(dataset)
let parts=0,continuing=false
const keys=Object.keys(legend)
const state={lang:2,k:'c',i:0,point:places[0],other:null,zoom:1,flow:false,us:false}
const ar=()=>state.lang===2
const t=key=>words[key][state.lang-2]
const name=p=>p[state.lang]||t('selected')
const coords=([lat,lon])=>lat.toFixed(2)+'° N  ·  '+lon.toFixed(2)+'° E'
const iso=time=>new Date(time).toISOString()
const hour=time=>iso(time).slice(11,16)
function date(time,year=true){
  const d=new Date(time)
  const month=new Intl.DateTimeFormat(ar()?'ar':'en',{month:'short',timeZone:'UTC'}).format(time)
  return d.getUTCDate()+' '+month+(year?' '+d.getUTCFullYear():'')
}
const stamp=(time,year=true)=>ar()
  ?'\u2067'+date(time,year)+'\u2069 · \u2066'+hour(time)+' UTC\u2069'
  :date(time,year)+' · '+hour(time)+' UTC'
const val=(k,p)=>format(k,p[k],state.us)+' '+unit(k,state.us)
const swatch=(n,k)=>{n.replaceChildren(icon(k))}
function translate(){
  root.lang=ar()?'ar':'en';root.dir=ar()?'rtl':'ltr'
  document.title=t('title')+' · Weather Intelligence'
  document.querySelector('#language span:last-child').textContent=ar()?'English':'العربية'
  all('[data-i]').forEach(n=>{n.textContent=t(n.dataset.i)})
  for(const [id,key] of Object.entries({'zoom-in':'zoomIn','zoom-out':'zoomOut','home-view':'reset','wind-flow':'flow',
    prev:'prev',next:'next',close:'close',hour:'valid','close-comparison':'remove',layers:'map'}))button(id,t(key))
  text('model-run',t('issued')+' '+stamp(dataset.run))
  $('privacy').href='./privacy.html'+(ar()?'':'#english')
  if(!grid)downloadStatus()
  theme()
}
function theme(){
  const dark=root.dataset.theme==='dark'
  button('theme',t(dark?'light':'dark'))
  swatch($('theme'),dark?'sun':'moon')
  if(grid)render()
}
function toggleUnits(){
  state.us=!state.us
  render()
}
function place(p,second=false){
  if(second)state.other=p
  else state.point=p
  render()
}
function toggleFlow(on){
  state.flow=on
  $('wind-flow').setAttribute('aria-pressed',String(on))
  draw()
}
function play(on){
  clearInterval(playing)
  playing=0
  if(on&&grid&&!document.hidden&&!modal.open){
    playing=setInterval(()=>{
      if(!grid||document.hidden||modal.open){play(false);return}
      state.i=(state.i+1)%grid.times.length
      render()
    },1800)
  }
  swatch($('play'),playing?'pause':'play')
  button('play',t(playing?'pause':'play'))
}
function selectTime(i){
  play(false)
  if(grid&&Number.isInteger(i)&&i>=0&&i<grid.times.length){
    state.i=i
    render()
  }
}
function draw(){
  if(!grid||!current||document.hidden||modal.open)return
  if(age(dataset,state.i)==='invalid'){unavailable();return}
  const status=map.draw({...state,pointName:t('selected')})
  const explain=['near','outside','same'].includes(status)
  $('pin-status').hidden=!explain
  text('pin-status',explain?t(status):'')
  drawChart($('series'),state.k,state.i,current,reference,state.us)
}
function queue(){
  cancelAnimationFrame(redraw)
  redraw=requestAnimationFrame(draw)
}
function printReading(k,reading){
  const wrapper=make('div'),title=make('dt'),detail=make('dd')
  title.append(icon(k),t(k))
  title.title=t(k+'Label')
  detail.append(bidi(val(k,reading)))
  if(k==='wind')detail.append(direction(reading))
  wrapper.append(title,detail)
  return wrapper
}
function direction(p){
  const dir=make('small')
  if(!Number.isFinite(p.from))dir.textContent=t('calm')
  else dir.append(t('from')+' ',bidi(degree(p.u,p.v)))
  return dir
}
function render(){
  if(!grid)return
  const {i,k,point,other,us}=state
  const status=age(dataset,i)
  if(status==='invalid'){unavailable();return}
  const series=p=>grid.times.map((_,j)=>pointAt(grid,j,p[0],p[1]))
  current=series(point)
  reference=other?series(other):null
  const reading=current[i],time=reading.time,units=unit(k,us)
  const mapValue=val(k,reading)
  const dir=k==='wind'?direction(reading):null
  const label=name(point)+' · '+coords(point)+' · '+t(k+'Label')+' · '+mapValue+(dir?' · '+dir.textContent:'')+' · '+stamp(time)+' · '+t(status)
  all('.current-name').forEach(n=>{n.textContent=name(point)})
  button(document.querySelector('.phone-place .choose'),t('search')+' · '+name(point))
  all('.scale-control').forEach(n=>{
    n.replaceChildren(make(us?'span':'strong','°C'),' / ',make(us?'strong':'span','°F'))
    button(n,t(us?'metric':'us'))
  })
  all('[data-layer]').forEach(n=>{
    const key=n.dataset.layer
    n.lastChild.textContent=t(key)
    if(key==='c')n.querySelector('.abbr').textContent=ar()?t('c'):'Temp.'
    n.setAttribute('aria-label',t(key))
    n.setAttribute('aria-pressed',String(key===k))
    n.title=t(key+'Label')
  })
  button('weather-map',label)
  text('map-value',mapValue)
  text('map-time',stamp(time,false))
  text('time',stamp(time))
  text('time-flag',t(status))
  text('coordinates',coords(point))
  text('value',format(k,reading[k],us))
  text('unit',units)
  const hero=$('value').parentNode
  hero.classList.toggle('interval',$('value').textContent.includes(' x '))
  $('map-value').classList.toggle('interval',$('value').textContent.includes(' x '))
  hero.classList.toggle('compact',$('value').textContent.length>5||units.length>3)
  $('reading-label').replaceChildren(t(k+'Label'))
  if(dir)$('reading-label').append(' · ',dir)
  $('weather-art').replaceChildren(symbol(k))
  text('method-label',t(reading.spatial?'spatial':'native'))
  text('resolution',t('grid')+' 0.25°')
  text('compare-label',t(other?'change':'compare'))
  $('comparison').hidden=!other
  if(other){
    const second=reference[i]
    text('other-name',name(other))
    text('other-value',val(k,second))
    $('other-value').dir='ltr'
    text('diff-label',t('vs')+' '+name(other))
    const sign=format(k,comparePoints(k,reading,second,us),us,true)
    const label=deltaUnit(k,us,state.lang)
    $('difference').replaceChildren(bidi(sign),' ',make('bdi',label))
  }
  $('readings').replaceChildren(...keys.filter(key=>key!==k).map(key=>printReading(key,reading)))
  $('curve-title').replaceChildren(t(k)+' · ',bidi(units+' / UTC'))
  $('legend-title').dir=root.dir
  $('legend-title').replaceChildren(t(k)+' · ',bidi(units))
  drawLegend($('ramp'),k)
  $('stops').classList.toggle('long-scale',k==='msl')
  $('stops').replaceChildren(...legend[k].stops.map(n=>make('span',format(k,n,us))))
  $('hour').value=String(i)
  $('hour').setAttribute('aria-valuetext',stamp(time))
  $('ticks').replaceChildren(...grid.times.map((ms,j)=>{
    const el=make('span',iso(ms).slice(11,13),j===i?'chosen':'')
    if(j===i)el.setAttribute('aria-current','true')
    return el
  }))
  $('prev').disabled=i===0
  $('next').disabled=i===grid.times.length-1
  $('zoom-out').disabled=state.zoom<=1
  $('zoom-in').disabled=state.zoom>=4
  button('play',t(playing?'pause':'play'))
  draw()
  if(!playing)text('live',label+(other?' · '+name(other)+' '+$('other-value').textContent+
    ' · '+$('diff-label').textContent+' '+$('difference').textContent+' '+$('pin-status').textContent:''))
}
function link(title,href){
  const p=make('p'),a=make('a',title)
  a.href=href
  a.target='_blank'
  a.rel='noopener noreferrer'
  a.referrerPolicy='no-referrer'
  p.append(a)
  content.append(p)
}
const para=(key,cls)=>content.append(make('p',t(key),cls))
const heading=key=>content.append(make('h3',t(key)))
function showMethod(){
  const {i}=state,f=dataset.frames[i]
  const list=make('dl',undefined,'properties')
  const add=(key,value,ltr=false)=>{
    const pair=make('div'),description=make('dd')
    description.append(ltr?bidi(value):value)
    pair.append(make('dt',t(key)),description)
    list.append(pair)
  }
  add('source','NOAA NCEP · GFS',true)
  add('classification',grid?t(age(dataset,i)):t(failed?'invalid':'unknown'))
  add('run',stamp(dataset.run))
  add('publish',t('unknown'))
  add('retrieve',f.retrieved?stamp(f.retrieved):t('unknown'))
  if(grid){
    add('valid',stamp(grid.times[i]))
    add('hour','+'+f.lead+' h',true)
  }
  add('resolution','0.25°  ·  3 h  ·  129 × 97',true)
  add('coverage','20–44° N  ·  30–62° E',true)
  content.append(list)
  heading('calculation');para('method');para('windNote');para('colors')
  heading('limits');para('limitsBody')
  link('NOAA NOMADS · GFS',dataset.source)
  link(t('credits'),site+'/blob/main/THIRD_PARTY_NOTICES.md')
}
function showAbout(){
  content.append(make('h3','Weather Intelligence · 0.4.0-alpha.1'))
  para('info')
  para('author','byline')
  content.append(make('p',t('role')+' · Mesopotamia Systems'))
  link('GitHub · MURAD135','https://github.com/MURAD135')
  link(t('project'),site)
  heading('rights')
  content.append(bidi('© 2026 Murad Adnan Khayoon'))
  para('original');para('data')
  link(t('credits'),site+'/blob/main/THIRD_PARTY_NOTICES.md')
  link(t('privacy'),$('privacy').href)
}
function choosePoint(second){
  const wrap=make('div',undefined,'find'),input=make('input'),results=make('div')
  results.id='results'
  input.type='search'
  input.id='query'
  input.maxLength=100
  input.autocomplete='off'
  input.spellcheck=false
  input.setAttribute('autocapitalize','off')
  input.setAttribute('autocorrect','off')
  input.setAttribute('dir','auto')
  input.placeholder=t('find')
  input.setAttribute('aria-label',t('find'))
  wrap.append(input)
  content.append(wrap)
  para('local','caption')
  content.append(results)
  function show(){
    const list=search(input.value)
    results.replaceChildren(...list.map(p=>{
      const el=make('button'),where=make('small')
      el.type='button'
      el.setAttribute('aria-current',String(p===(second?state.other:state.point)))
      where.append(bidi(coords(p)))
      el.append(icon('pin'),name(p),where)
      el.addEventListener('click',()=>{
        modal.close()
        place(p,second)
        if(second&&matchMedia('(max-width: 855px)').matches)$('comparison').scrollIntoView({block:'nearest'})
      })
      return el
    }))
    if(!list.length)results.append(make('p',t('none')))
    content.scrollTop=0
  }
  input.addEventListener('input',show)
  input.addEventListener('keydown',event=>{
    if(event.isComposing)return
    if(event.key==='Enter')results.firstElementChild?.click()
    if(event.key==='ArrowDown'){event.preventDefault();results.querySelector('button')?.focus()}
  })
  show()
}
function showTable(){
  const {k,i,point,other,us}=state
  const table=make('table'),head=make('thead'),titles=make('tr'),body=make('tbody')
  content.append(make('p',t('row')+' '+unit(k,us),'caption'))
  titles.append(make('th','UTC'),make('th',name(point)))
  if(other)titles.append(make('th',name(other)))
  head.append(titles);table.append(head,body)
  for(const [j,row] of current.entries()){
    const tr=make('tr',undefined,j===i?'selected':'')
    const cell=make('td'),button=make('button')
    button.type='button'
    button.append(date(row.time,false)+' ',bidi(hour(row.time)))
    if(j===i)button.setAttribute('aria-current','time')
    button.addEventListener('click',()=>{modal.close();selectTime(j)})
    cell.append(button)
    tr.append(cell)
    for(const series of reference?[current,reference]:[current]){
      const td=make('td')
      td.append(bidi(format(k,series[j][k],us)))
      tr.append(td)
    }
    body.append(tr)
  }
  content.append(table)
}
function openPanel(key){
  if(grid&&age(dataset,state.i)==='invalid')unavailable()
  if(modal.open||(!grid&&!['method','about'].includes(key)))return
  play(false)
  map?.stop()
  shown=key
  content.replaceChildren()
  text('dialog-title',key==='table'?t('table')+' · '+t(state.k):t(({method:'quality',current:'search'})[key]||key))
  if(key==='method')showMethod()
  if(key==='table')showTable()
  if(key==='about')showAbout()
  if(key==='current'||key==='other')choosePoint(key==='other')
  modal.showModal()
  content.scrollTop=0
  const focusTarget=$('query')||$('close')
  focusTarget.focus({preventScroll:true})
}
function downloadStatus(){
  const partial=failed&&parts>0
  const total=dataset.frames.length
  const meter=$('transfer-meter')
  const status=failed?(partial?'interrupted':'failed'):(continuing?'resuming':'loading')
  if($('progress').textContent!==t(status))text('progress',t(status))
  $('transfer').hidden=failed&&!partial
  $('resume').hidden=!partial
  $('retry').hidden=!failed
  text('retry',t(partial?'restart':'retry'))
  if(meter.max!==total)meter.max=total
  meter.value=parts
  meter.setAttribute('aria-valuetext',parts+' '+t('outOf')+' '+total)
  text('checked-count',parts+' / '+total)
}
function unavailable(){
  observer?.disconnect()
  map?.stop()
  map=null;grid=null;current=null;reference=null
  play(false)
  if(modal.open&&shown!=='about')modal.close()
  failed=true
  for(const el of [$('weather-map'),$('series'),$('particles')])el.getContext('2d').clearRect(0,0,el.width,el.height)
  $('workspace').hidden=true
  $('loading').hidden=false
  parts=transfer.frames
  document.querySelector('.spinner').hidden=true
  downloadStatus()
  if(document.activeElement===$('progress')&&!modal.open)$(parts?'resume':'retry').focus({preventScroll:true})
  text('live','')
}
async function start(resume=false){
  if(transfer.busy||grid||(resume&&!transfer.verified))return
  const manual=failed&&[$('retry'),$('resume')].includes(document.activeElement)
  failed=false
  continuing=resume
  parts=resume?transfer.frames:0
  const id=++loadId
  if(manual)$('progress').focus({preventScroll:true})
  downloadStatus()
  document.querySelector('.spinner').hidden=false
  try{
    const g=await transfer.read(resume,state=>{
      if(id!==loadId)return
      if(state.restarted)continuing=false
      parts=state.frames
      downloadStatus()
    })
    if(id!==loadId)return
    const follow=document.activeElement===$('progress')
    grid=g
    map=createMap($('weather-map'),$('particles'),grid)
    $('workspace').hidden=false
    $('loading').hidden=true
    render()
    if(!grid)return
    observer=new ResizeObserver(queue)
    observer.observe($('map-view'))
    observer.observe($('series'))
    document.fonts.ready.then(queue)
    if(modal.open&&shown==='method'){content.replaceChildren();showMethod()}
    if(follow&&!modal.open)$('weather-map').focus({preventScroll:true})
  }catch{if(id===loadId)unavailable()}
}
function setup(){
  if(window.top!==window.self){
    const a=make('a',t('frame'))
    a.href='./'
    a.target='_blank';a.rel='noopener noreferrer'
    document.body.replaceChildren(a)
    return
  }
  all('[data-ico]').forEach(n=>swatch(n,n.dataset.ico))
  for(const key of keys){
    const el=make('button')
    el.type='button'
    el.append(icon(key))
    if(key==='c')el.append(make('span',t(key),'abbr'))
    el.append(make('span',t(key)))
    el.dataset.layer=key
    el.addEventListener('click',()=>{state.k=key;render()})
    $('layers').append(el)
  }
  all('[data-open]').forEach(n=>n.addEventListener('click',()=>openPanel(n.dataset.open)))
  all('[data-locate]').forEach(n=>n.addEventListener('click',()=>openPanel(n.dataset.locate)))
  all('.scale-control').forEach(n=>n.addEventListener('click',toggleUnits))
  const click=(id,fn)=>$(id).addEventListener('click',fn)
  click('resume',()=>start(true))
  click('retry',()=>start(false))
  click('close',()=>modal.close())
  modal.addEventListener('close',()=>{if(!modal.open){shown='';content.replaceChildren();draw()}})
  click('language',()=>{state.lang=ar()?3:2;translate()})
  click('theme',()=>{root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';theme()})
  click('close-comparison',()=>{state.other=null;render();document.querySelector('[data-locate=other]').focus()})
  click('play',()=>play(!playing))
  click('prev',()=>selectTime(state.i-1))
  click('next',()=>selectTime(state.i+1))
  $('hour').addEventListener('input',event=>selectTime(event.target.valueAsNumber))
  click('zoom-in',()=>{state.zoom=Math.min(4,state.zoom+.5);render()})
  click('zoom-out',()=>{state.zoom=Math.max(1,state.zoom-.5);render()})
  click('home-view',()=>{state.zoom=1;render()})
  click('wind-flow',()=>toggleFlow(!state.flow))
  reduced.addEventListener('change',()=>{if(reduced.matches){toggleFlow(false);play(false)}})
  click('weather-map',event=>{
    if(!event.detail)return
    const p=map?.pick(event.clientX,event.clientY)
    if(p)place(p)
  })
  $('weather-map').addEventListener('keydown',event=>{
    if(!grid||event.altKey||event.ctrlKey||event.metaKey)return
    const p=nudge(grid,state.point,event.key)
    if(p){event.preventDefault();place(p)}
    if(event.key==='Enter'){event.preventDefault();openPanel('current')}
  })
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){map?.stop();play(false)}
    else render()
  })
  window.addEventListener('pagehide',()=>{map?.stop();play(false)})
  window.addEventListener('pageshow',()=>{if(grid)render()})
  setInterval(()=>{
    if(!grid||document.hidden)return
    const status=age(dataset,state.i)
    if(status==='invalid'||$('time-flag').textContent!==t(status)){
      render()
      if(grid&&shown==='method'){content.replaceChildren();showMethod()}
    }
  },30000)
  if(matchMedia('(prefers-color-scheme: dark)').matches)root.dataset.theme='dark'
  translate()
  start()
}
setup()
