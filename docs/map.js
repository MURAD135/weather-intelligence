// Regional sample, projected onto a plate carrée centred on the model domain.
// Only labels and boundaries are drawn as vectors. The field is sampled in degrees.
import {sample,viewport,clamp,advect,anchorMarker} from './flow.js'
import {legend,pointAt,format} from './atlas.js'
import {region} from './region.js'
import {places} from './places.js'

const finite=Number.isFinite
export const zoomCamera=(g,w,h,zoom,p)=>viewport(g,w,h,zoom,p[0],p[1])
export function nudge(g,[lat,lon],key){
  const offsets={ArrowUp:[.25,0],ArrowDown:[-.25,0],ArrowLeft:[0,-.25],ArrowRight:[0,.25]}
  if(!Object.hasOwn(offsets,key))return null
  const [dy,dx]=offsets[key]
  const fix=n=>Math.round(n*1e6)/1e6
  return [fix(clamp(lat+dy,g.south,g.north)),fix(clamp(lon+dx,g.west,g.east))]
}

export function renderPixels(g,cam,k,index,w,h,data){
  const {stops,colors}=legend[k]
  const first=g.fields[k==='wind'?'u':k][index],second=k==='wind'?g.fields.v[index]:null
  const xs=Float64Array.from({length:w},(_,x)=>cam.lon((x+.5)*cam.width/w))
  let p=0
  for(let y=0;y<h;y++){
    const lat=cam.lat((y+.5)*cam.height/h)
    for(const lon of xs){
      const a=sample(g,first,lat,lon)
      const n=second?Math.hypot(a,sample(g,second,lat,lon)):a
      if(!finite(n)){
        data[p++]=0;data[p++]=0;data[p++]=0;data[p++]=0
        continue
      }
      let s=1
      while(s<stops.length-1&&n>stops[s])s++
      const lo=colors[s-1],hi=colors[s],f=clamp((n-stops[s-1])/(stops[s]-stops[s-1]),0,1)
      for(let j=0;j<3;j++)data[p++]=Math.round(lo[j]+(hi[j]-lo[j])*f)
      data[p++]=255
    }
  }
}
function size(canvas,w,h){
  const ratio=Math.min(2,window.devicePixelRatio||1)
  const width=Math.round(ratio*w),height=Math.round(ratio*h)
  if(canvas.width!==width)canvas.width=width
  if(canvas.height!==height)canvas.height=height
  const ctx=canvas.getContext('2d')
  ctx.setTransform(width/w,0,0,height/h,0,0)
  return ctx
}

function drawLand(ctx,cam,paths,zoom){
  ctx.save()
  ctx.translate(cam.x(30),cam.y(44))
  ctx.scale(cam.sx/1000,cam.sy/1000)
  ctx.lineCap='round'
  ctx.lineJoin='round'
  function stroke(key,color,width){
    ctx.strokeStyle=color
    ctx.lineWidth=width*1000/cam.sx
    ctx.stroke(paths[key])
  }
  // Transparent linework leaves the colour scale unmodified away from a boundary.
  stroke('provinces','#0c2c454b',.8)
  stroke('rivers','#effcff85',zoom>1.5?1.2:.7)
  stroke('lakes','#ebfbffa6',1.1)
  for(const key of ['shore','countries']){
    stroke(key,'#073243a6',2)
    stroke(key,'#f3ffffad',.8)
  }
  ctx.restore()
}

const intersects=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3]
function labels(ctx,cam,g,state,occupied){
  const {point,other,k,i,us,lang,pointName}=state
  const w=cam.width,h=cam.height,hits=[]
  ctx.save()
  ctx.lineJoin='round'
  ctx.textBaseline='middle'
  ctx.textAlign='center'
  const mark=(x,y,r,color,stroke,width)=>{
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2)
    ctx.fillStyle=color;ctx.fill()
    if(width){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}
  }
  const draw=(place,kind)=>{
    const [lat,lon]=place,x=cam.x(lon),y=cam.y(lat)
    if(x<-.00001||y<-.00001||x>w+.00001||y>h+.00001)return
    const name=place[lang]?place[lang]:pointName
    const value=format(k,pointAt(g,i,lat,lon)[k],us)
    const pin=kind!==0
    const font=(pin?790:670)+' '+(pin?15:w<500?12:13)+'px Vazirmatn, "Segoe UI", sans-serif'
    ctx.font=font
    const a=ctx.measureText(name).width,b=ctx.measureText(value).width
    const width=Math.max(a,b)+(pin?24:9),height=pin?53:37
    const options=pin?[[x,y-16-height/2],[x,y+16+height/2],[x+16+width/2,y],[x-16-width/2,y]]:
      [[x,y-22],[x,y+22]]
    const pos=options.find(([xx,yy])=>{
      const test=[xx-width/2-3,yy-height/2-3,xx+width/2+3,yy+height/2+3]
      if(test[0]<2||test[2]>w-2||test[1]<2||test[3]>h-2||occupied.some(o=>intersects(o,test)))return false
      if(!pin&&occupied.some(o=>intersects(o,[x-6,y-6,x+6,y+6])))return false
      occupied.push(test)
      hits.push({box:test,place})
      return true
    })
    if(!pos&&!pin)return
    occupied.push([x-10,y-10,x+10,y+10])
    if(pin){
      mark(x,y,10,kind===2?'#f7974a':'#155cc8','#fff',3)
      mark(x,y,3,'#fff')
    }else mark(x,y,2.5,'#fff','#183852',1.3)
    if(!pos)return
    const [xx,yy]=pos
    if(pin){
      ctx.save()
      ctx.fillStyle=kind===2?'#793012':'#0c2443'
      ctx.shadowColor='#05193245';ctx.shadowBlur=8;ctx.shadowOffsetY=3
      ctx.beginPath()
      ctx.roundRect(xx-width/2,yy-height/2,width,height,12)
      ctx.fill()
      ctx.restore()
    }
    function write(text,dy,dir){
      ctx.direction=dir
      if(!pin){
        ctx.lineWidth=3.5;ctx.strokeStyle='#0d324ca8';ctx.strokeText(text,xx,yy+dy)
      }
      ctx.fillStyle='#fff';ctx.fillText(text,xx,yy+dy)
    }
    write(name,pin?-9:-7,lang===2?'rtl':'ltr')
    ctx.font=(pin?'800 16':'730 13')+'px Vazirmatn, "Segoe UI", sans-serif'
    write(value,pin?11:9,'ltr')
  }
  const same=(a,b)=>a&&b&&a[0]===b[0]&&a[1]===b[1]
  const pin=markerState(cam,point,other)
  if(pin.status==='shown')occupied.push([pin.x-12,pin.y-12,pin.x+12,pin.y+12])
  draw(point,1)
  if(pin.status==='shown')draw(other,2)
  for(const p of places)if(!same(p,point)&&!same(p,other))draw(p,0)
  ctx.restore()
  return {hits,status:pin.status}
}

export function markerState(cam,point,other){
  if(other&&other[0]===point[0]&&other[1]===point[1])return {status:'same'}
  const convert=p=>p&&({lat:p[0],lon:p[1]})
  return anchorMarker(cam,convert(other),convert(point))
}

function arrows(ctx,g,cam,f){
  ctx.strokeStyle='rgba(255,255,255,.78)'
  ctx.lineWidth=1.4
  ctx.lineJoin='round'
  ctx.lineCap='round'
  for(let y=18;y<cam.height;y+=38)for(let x=18;x<cam.width;x+=38){
    const lat=cam.lat(y),lon=cam.lon(x)
    const u=sample(g,f.u,lat,lon),v=sample(g,f.v,lat,lon)
    const speed=Math.hypot(u,v)
    if(!finite(speed)||!speed)continue
    const angle=Math.atan2(-v*cam.sy,u*cam.sx/Math.cos(lat*Math.PI/180))
    const len=Math.min(12,4+.75*speed)
    ctx.save()
    ctx.translate(x,y);ctx.rotate(angle)
    ctx.beginPath();ctx.moveTo(-len,0);ctx.lineTo(len,0)
    ctx.moveTo(len-4,-3);ctx.lineTo(len,0);ctx.lineTo(len-4,3);ctx.stroke()
    ctx.restore()
  }
}

export function createMap(canvas,particles,g){
  const paths=Object.fromEntries(['countries','provinces','shore','lakes','rivers'].map(k=>[k,new Path2D(region[k])]))
  const surface=document.createElement('canvas')
  const paint=surface.getContext('2d')
  let frameKey='',cam=null,hits=[],anim=0
  const stop=()=>{
    cancelAnimationFrame(anim)
    anim=0
    particles.getContext('2d').clearRect(0,0,particles.width,particles.height)
  }
  function flow(f,occupied){
    const {width:w,height:h}=cam
    const ctx=size(particles,w,h)
    const seed=dot=>{
      dot.x=Math.random()*w;dot.y=Math.random()*h;dot.life=30+Math.random()*60
    }
    let prev=0
    const dots=Array.from({length:Math.min(1100,Math.round(w*h/490))},()=>{const dot={};seed(dot);return dot})
    const next=[]
    function step(now){
      if(document.hidden){stop();return}
      anim=requestAnimationFrame(step)
      if(now-prev<33)return
      const seconds=Math.min(80,now-prev)*22
      prev=now
      ctx.globalCompositeOperation='destination-out'
      ctx.fillStyle='rgba(0,0,0,.105)'
      ctx.fillRect(0,0,w,h)
      ctx.globalCompositeOperation='source-over'
      ctx.strokeStyle='rgba(255,255,255,.8)'
      ctx.lineWidth=1.25;ctx.lineCap='round';ctx.beginPath()
      for(const dot of dots){
        const {x,y}=dot
        if(--dot.life<=0||x<0||y<0||x>w||y>h||!advect(g,f,cam.lat(y),cam.lon(x),seconds,next)){
          seed(dot);continue
        }
        ctx.moveTo(x,y)
        ctx.lineTo(dot.x=cam.x(next[1]),dot.y=cam.y(next[0]))
      }
      ctx.stroke()
      for(const [x,y,x2,y2] of occupied)ctx.clearRect(x,y,x2-x,y2-y)
    }
    anim=requestAnimationFrame(step)
  }
  function draw(state){
    stop()
    const rect=canvas.getBoundingClientRect()
    const w=rect.width,h=rect.height
    if(w<5||h<5)return
    const {k,i,zoom,point}=state
    const ctx=size(canvas,w,h)
    cam=zoomCamera(g,w,h,zoom,point)
    const key=[cam.cx,cam.cy,w,h,zoom,k,i].join('/')
    if(frameKey!==key){
      // Raster is bounded at 800k samples. Zoom never adds new source cells.
      const res=Math.min(1,Math.sqrt(800000/(w*h)))
      const nx=Math.ceil(w*res),ny=Math.ceil(h*res)
      surface.width=nx;surface.height=ny
      const image=paint.createImageData(nx,ny)
      renderPixels(g,cam,k,i,nx,ny,image.data)
      paint.putImageData(image,0,0)
      frameKey=key
    }
    ctx.clearRect(0,0,w,h)
    ctx.drawImage(surface,0,0,w,h)
    drawLand(ctx,cam,paths,zoom)
    const frame={u:g.fields.u[i],v:g.fields.v[i]}
    if(k==='wind')arrows(ctx,g,cam,frame)
    const occupied=[]
    for(const node of canvas.parentNode.querySelectorAll('.map-stamp,.map-actions,.legend-box,.map-credit')){
      const r=node.getBoundingClientRect()
      occupied.push([r.left-rect.left-3,r.top-rect.top-3,r.right-rect.left+3,r.bottom-rect.top+3])
    }
    const rendered=labels(ctx,cam,g,state,occupied)
    hits=rendered.hits
    if(state.flow&&!document.hidden)flow(frame,occupied)
    return rendered.status
  }
  function pick(clientX,clientY){
    if(!cam)return null
    const rect=canvas.getBoundingClientRect()
    const x=clientX-rect.left,y=clientY-rect.top
    if(x<0||y<0||x>rect.width||y>rect.height)return null
    const mark=hits.find(({box:[x0,y0,x1,y1]})=>x>=x0&&x<=x1&&y>=y0&&y<=y1)
    if(mark)return mark.place
    return [clamp(+cam.lat(y).toFixed(2),g.south,g.north),clamp(+cam.lon(x).toFixed(2),g.west,g.east)]
  }
  return {draw,stop,pick}
}

export function drawLegend(canvas,k){
  const ctx=canvas.getContext('2d')
  const colors=legend[k].colors
  const grad=ctx.createLinearGradient(0,0,canvas.width,0)
  colors.forEach((rgb,i)=>grad.addColorStop(i/(colors.length-1),'rgb('+rgb.join(',')+')'))
  ctx.fillStyle=grad
  ctx.fillRect(0,0,canvas.width,canvas.height)
}

export function seriesScale(series){
  const values=series.flat().filter(finite)
  if(!values.length)throw Error('Missing graph')
  const min=Math.min(...values),max=Math.max(...values)
  const pad=min===max?1:(max-min)*.12
  return {lo:min-pad,hi:max+pad}
}
// All display units used here are increasing affine transforms. Plot in native
// units and format both limits exactly as the point and table are formatted.
export function chartDomain(k,records,us){
  const lists=records.map(list=>list.map(p=>p[k]))
  if(!lists.every(list=>list.every(finite)))throw Error('Incomplete graph')
  const {lo,hi}=seriesScale(lists)
  const min=Math.min(...lists.flat()),max=Math.max(...lists.flat())
  return {lists,lo,hi,min,max,labels:[format(k,min,us),format(k,max,us)]}
}
export function drawChart(canvas,k,i,records,other,us){
  const {width:w,height:h}=canvas.getBoundingClientRect()
  if(w<10||h<10)return
  const palette=getComputedStyle(canvas),color=v=>palette.getPropertyValue('--'+v).trim()
  const ctx=size(canvas,w,h)
  ctx.clearRect(0,0,w,h)
  const {lists,lo,hi,min:plotMin,max:plotMax,labels}=chartDomain(k,[records,other].filter(Boolean),us)
  const tick=n=>n===plotMin?labels[0]:labels[1]
  ctx.font='570 11px Vazirmatn,"Segoe UI",sans-serif'
  ctx.direction='ltr';ctx.textAlign='right';ctx.textBaseline='middle'
  const gutter=Math.ceil(Math.max(ctx.measureText(tick(plotMin)).width,ctx.measureText(tick(plotMax)).width))+9
  const x=j=>gutter+(w-gutter-10)*j/(records.length-1),y=n=>6+(hi-n)/(hi-lo)*(h-32)
  for(const n of new Set(labels[0]===labels[1]?[plotMin]:[plotMin,plotMax])){
    ctx.strokeStyle=color('line');ctx.lineWidth=1
    ctx.beginPath();ctx.moveTo(x(0),y(n));ctx.lineTo(w,y(n));ctx.stroke()
    ctx.fillStyle=color('sub');ctx.fillText(tick(n),gutter-7,y(n))
  }
  ctx.strokeStyle=color('muted');ctx.setLineDash([3,4])
  ctx.beginPath();ctx.moveTo(x(i),4);ctx.lineTo(x(i),h-22);ctx.stroke()
  ctx.fillStyle=color('sub');ctx.textAlign='center'
  for(let j=0;j<records.length;j+=3){
    const hour=String(new Date(records[j].time).getUTCHours()).padStart(2,'0')
    ctx.fillText(hour,x(j),h-8)
  }
  for(let l=lists.length-1;l>=0;l--){
    const series=lists[l]
    const ink=color(l?'other':'chart')
    ctx.setLineDash(l?[5,4]:[])
    ctx.lineJoin='round';ctx.lineWidth=2.5;ctx.strokeStyle=ink
    ctx.beginPath()
    series.forEach((v,j)=>ctx[j?'lineTo':'moveTo'](x(j),y(v)))
    ctx.stroke()
    if(!l){
      const fill=ctx.createLinearGradient(0,0,0,h-21)
      fill.addColorStop(0,ink+'32');fill.addColorStop(1,ink+'00')
      ctx.lineTo(x(series.length-1),h-21);ctx.lineTo(x(0),h-21);ctx.closePath()
      ctx.fillStyle=fill;ctx.fill()
    }
    ctx.setLineDash([])
    series.forEach((v,j)=>{
      ctx.beginPath();ctx.arc(x(j),y(v),j===i?4.8:1.95,0,2*Math.PI)
      ctx.fillStyle=ink;ctx.fill()
      if(j===i){ctx.strokeStyle=color('card');ctx.lineWidth=1.8;ctx.stroke()}
    })
  }
}
