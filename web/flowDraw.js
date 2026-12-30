import {region} from './region.js'
import {land,borders} from './geo.js'
import {fieldGPU} from './gpu.js'
import {advect,canvasSize,clamp,isoline,overlaps,valueAt} from './flow.js'

// Units in the source grid. Six equally spaced legend labels, piecewise linear values.
const sea=['#232d69','#215b94','#158f9f','#4cbd9e','#badb83','#fff3aa']
const thermal=['#38468d','#427abf','#50b9cc','#ede5a3','#ec915e','#bd3b59']
const neutral=['#17213f','#29456c','#477497','#71a8c0','#a9d5db','#fcfae6']
const wind=['#1c3062','#16618b','#048da0','#3fbea1','#e8dc78','#ff9c56']
export const layers={
  wind:['رياح ١٠ م','Wind · 10 m','m/s',[0,3,6,10,16,25],wind],
  rate:['معدل الهطول اللحظي','Instant precipitation rate','mm/h',[0,.25,1,3,8,20],['#253648','#3562a4','#139da1','#60c49f','#efd664','#eb745d']],
  total:['تراكم الهطول منذ الإصدار','Precipitation since run','mm',[0,1,5,15,35,80],['#233449','#295786','#167f98','#36b298','#aed972','#ffc674']],
  swe:['المكافئ المائي للثلج','Snow water equivalent','mm',[0,1,10,30,60,120],neutral],
  cin:['طاقة تثبيط الحمل','Convective inhibition','J/kg',[-300,-150,-75,-40,-15,0],['#402466','#6c4790','#945e95','#b68794','#dec2a8','#fcf1de']],
  c:['حرارة ٢ م','Temperature · 2 m','°C',[-15,0,10,20,30,45],thermal],
  skin:['حرارة السطح','Surface temperature','°C',[-15,0,10,20,30,45],thermal],
  gust:['هبّات الرياح','Wind gusts','m/s',[0,5,10,15,25,40],wind],
  msl:['ضغط سطح البحر','Sea-level pressure','hPa',[980,995,1005,1015,1025,1040],['#463b78','#506cad','#61aec5','#f2ebbd','#e4aa60','#bf6241']],
  humidity:['الرطوبة النسبية','Relative humidity','%',[0,20,40,60,80,100],sea],
  cloud:['الغطاء السحابي','Cloud cover','%',[0,20,40,60,80,100],neutral],
  dew:['نقطة الندى','Dew point','°C',[-20,-10,0,10,20,30],thermal],
  visibility:['الرؤية الأفقية','Visibility','m',[0,1000,5000,10000,20000,40000],neutral],
  cape:['طاقة الحمل المتاحة','CAPE','J/kg',[0,250,500,1000,2000,4000],sea],
  dust:['غبار جاف دون 10 ميكرومتر','Dry dust <10 µm','µg/m³',[0,10,25,50,100,250],['#172d51','#475c79','#917b6a','#bf8f55','#efbe70','#ffeda7']],
  pm25:['إجمالي الهباء دون 2.5 ميكرومتر','Total aerosol <2.5 µm','µg/m³',[0,5,15,30,60,120],sea],
  pm10:['إجمالي الهباء دون 10 ميكرومتر','Total aerosol <10 µm','µg/m³',[0,10,25,50,100,250],sea]
}
// The original snapshot has a fixed 17-layer contract. Optional products are
// selectable only when a corresponding, validated field actually exists.
export const mapLayers={
  ...layers,
  height:['الارتفاع الجهدي','Geopotential height','gpm',[0,500,1500,3000,5600,12000],neutral],
  pressure:['الضغط السطحي','Surface pressure','hPa',[600,750,850,950,1000,1050],sea],
  low:['السحب المنخفضة','Low clouds','%',[0,20,40,60,80,100],neutral],
  mid:['السحب المتوسطة','Middle clouds','%',[0,20,40,60,80,100],neutral],
  high:['السحب العالية','High clouds','%',[0,20,40,60,80,100],neutral],
  freezing:['ارتفاع مستوى التجمّد','Freezing level','gpm',[0,500,1000,2000,3500,5500],thermal],
  apparent:['الحرارة المحسوسة','Apparent temperature','°C',[-15,0,10,20,30,45],thermal]
}
export function displayMetric(key,imperial) {
  const unit=mapLayers[key][2]
  if(unit==='m/s') return imperial?['mph',v=>v*3600/1609.344]:['km/h',v=>v*3.6]
  if(unit==='m') return imperial?['mi',v=>v/1609.344]:['km',v=>v/1000]
  if(unit==='hPa'&&imperial) return ['inHg',v=>v/33.86389]
  if((unit==='mm'||unit==='mm/h')&&imperial) return [unit.replace('mm','in'),v=>v/25.4]
  if(unit==='°C'&&imperial) return ['°F',v=>32+1.8*v]
  return [unit,v=>v]
}
// Convert a difference of two unrounded *source* values. The Fahrenheit
// intercept only applies to absolute temperatures, including the skin layer.
export function scaleDelta(key,value,imperial){
  if(!Number.isFinite(value))return null
  if(imperial&&mapLayers[key][2]==='°C')return value*1.8
  return displayMetric(key,imperial)[1](value)
}

// The renderer uses 102 increments per segment so neighbouring colours differ
// by at most two channel values, even on steep pressure ramps. The original
// 256-entry lookup remains available for archived probes.
const rasterSteps=102
export function palette(key,steps=51) {
  const [,,,,colors]=mapLayers[key]
  const out=new Uint8ClampedArray(3*(5*steps+1))
  for(let i=0;i<5*steps;i++){
    const k=Math.floor(i/steps),frac=i/steps-k
    for(let c=0;c<3;c++){
      const channel=j=>parseInt(colors[j].slice(1+c*2,3+c*2),16)
      out[i*3+c]=channel(k)*(1-frac)+channel(k+1)*frac
    }
  }
  out.set(colors[5].slice(1).match(/../g).map(a=>parseInt(a,16)),15*steps)
  return out
}
export function colorIndex(key,v,steps=51) {
  if(!Number.isFinite(v)) return -1
  const limits=mapLayers[key][3]
  if(v<=limits[0]) return 0
  for(let i=1;i<limits.length;i++)
    // Assign near-ties within 0.0001 of one palette step to the upper swatch on
    // both rendering paths. Scientific values and legend bounds are unchanged.
    if(v<=limits[i]) return Math.floor((i-1+(v-limits[i-1])/(limits[i]-limits[i-1]))*steps+(steps===51?.5:.5001))
  return 5*steps
}

// Approximate urban centres for orientation, never used as a weather data source.
export const cities=[
 [33.32,44.37,'بغداد','Baghdad'],[36.34,43.13,'الموصل','Mosul'],[30.51,47.8,'البصرة','Basra'],
 [35.69,51.39,'طهران','Tehran'],[33.51,36.29,'دمشق','Damascus'],[24.71,46.68,'الرياض','Riyadh'],
 [39.93,32.86,'أنقرة','Ankara'],[25.2,55.27,'دبي','Dubai'],[36.19,44.01,'أربيل','Erbil'],
 [29.38,47.98,'الكويت','Kuwait'],[32,44.33,'النجف','Najaf'],[36.2,37.16,'حلب','Aleppo'],
 [31.95,35.93,'عمّان','Amman'],[32.65,51.67,'أصفهان','Isfahan'],[38.08,46.29,'تبريز','Tabriz'],
 [35.47,44.39,'كركوك','Kirkuk'],[35.56,45.43,'السليمانية','Sulaymaniyah'],[25.29,51.53,'الدوحة','Doha'],
 [29.59,52.58,'شيراز','Shiraz'],[31.32,48.67,'الأهواز','Ahvaz'],[26.42,50.09,'الدمام','Dammam'],
 [37.06,37.38,'غازي عنتاب','Gaziantep'],[34.45,40.93,'البوكمال','Al Bukamal'],[27.52,41.69,'حائل','Hail'],
 [36.85,42.99,'دهوك','Duhok'],[34.61,43.68,'تكريت','Tikrit'],[33.42,43.3,'الرمادي','Ramadi'],
 [32.62,44.02,'كربلاء','Karbala'],[31.06,46.26,'الناصرية','Nasiriyah'],[31.84,47.15,'العمارة','Amarah'],
 [33.75,44.64,'بعقوبة','Baqubah'],[32.51,45.82,'الكوت','Kut'],[31.32,45.29,'السماوة','Samawah'],
 [31.99,44.93,'الديوانية','Diwaniyah'],[32.48,44.43,'الحلة','Hillah'],[33.04,40.28,'الرطبة','Rutba'],
 [36.35,41.88,'سنجار','Sinjar'],[21.54,39.17,'جدة','Jeddah'],[27.18,56.27,'بندر عباس','Bandar Abbas'],
 [40.41,49.87,'باكو','Baku'],[36.3,59.61,'مشهد','Mashhad'],[41.72,44.83,'تبليسي','Tbilisi'],
 [51.51,-.13,'لندن','London'],[48.86,2.35,'باريس','Paris'],[52.52,13.41,'برلين','Berlin'],
 [35.68,139.69,'طوكيو','Tokyo'],[39.9,116.4,'بكين','Beijing'],[28.61,77.21,'نيودلهي','New Delhi'],
 [40.71,-74.01,'نيويورك','New York'],[34.05,-118.24,'لوس أنجلوس','Los Angeles'],[19.43,-99.13,'مكسيكو','Mexico City'],
 [-23.55,-46.63,'ساو باولو','São Paulo'],[-34.6,-58.38,'بوينس آيرس','Buenos Aires'],[-12.05,-77.04,'ليما','Lima'],
 [-33.87,151.21,'سيدني','Sydney'],[-36.85,174.76,'أوكلاند','Auckland'],
 [30.04,31.24,'القاهرة','Cairo'],[-1.29,36.82,'نيروبي','Nairobi'],[6.52,3.38,'لاغوس','Lagos'],
 [-33.92,18.42,'كيب تاون','Cape Town'],[55.75,37.62,'موسكو','Moscow'],[1.29,103.85,'سنغافورة','Singapore'],
 [41.01,28.98,'إسطنبول','Istanbul'],[33.57,-7.59,'الدار البيضاء','Casablanca'],[36.75,3.06,'الجزائر','Algiers'],
 [36.81,10.18,'تونس','Tunis'],[15.5,32.56,'الخرطوم','Khartoum'],[9.03,38.74,'أديس أبابا','Addis Ababa'],
 [34.35,43.8,'سامراء','Samarra'],[33.35,43.78,'الفلوجة','Fallujah'],[33.75,42.63,'هيت','Hit'],
 [36.97,42.68,'زاخو','Zakho'],[35.93,39.01,'الرقة','Raqqa'],[24.45,54.38,'أبو ظبي','Abu Dhabi'],
 [23.59,58.41,'مسقط','Muscat'],[24.86,67.01,'كراتشي','Karachi'],
 [34.53,69.17,'كابول','Kabul'],[18.94,72.84,'مومباي','Mumbai'],[23.81,90.41,'دكا','Dhaka'],
 [13.76,100.5,'بانكوك','Bangkok'],[-6.21,106.85,'جاكرتا','Jakarta'],[14.6,120.98,'مانيلا','Manila'],
 [31.23,121.47,'شنغهاي','Shanghai'],[37.57,126.98,'سول','Seoul'],[22.32,114.17,'هونغ كونغ','Hong Kong'],
 [47.92,106.92,'أولان باتور','Ulaanbaatar'],[55.03,82.92,'نوفوسيبيرسك','Novosibirsk'],[62.03,129.73,'ياكوتسك','Yakutsk'],
 [64.15,-21.94,'ريكيافيك','Reykjavík'],[59.33,18.07,'ستوكهولم','Stockholm'],[41.9,12.5,'روما','Rome'],
 [40.42,-3.7,'مدريد','Madrid'],[50.45,30.52,'كييف','Kyiv'],[52.23,21.01,'وارسو','Warsaw'],
 [37.98,23.73,'أثينا','Athens'],[38.72,-9.14,'لشبونة','Lisbon'],[46.2,6.14,'جنيف','Geneva'],
 [43.65,-79.38,'تورونتو','Toronto'],[49.28,-123.12,'فانكوفر','Vancouver'],[61.22,-149.9,'أنكوراج','Anchorage'],
 [21.31,-157.86,'هونولولو','Honolulu'],[41.88,-87.63,'شيكاغو','Chicago'],[29.76,-95.37,'هيوستن','Houston'],
 [25.76,-80.19,'ميامي','Miami'],[39.74,-104.99,'دنفر','Denver'],[4.71,-74.07,'بوغوتا','Bogotá'],
 [-33.45,-70.67,'سانتياغو','Santiago'],[-3.12,-60.02,'ماناوس','Manaus'],[-15.79,-47.88,'برازيليا','Brasília'],
 [14.72,-17.47,'داكار','Dakar'],[-4.32,15.31,'كينشاسا','Kinshasa'],[-18.88,47.51,'أنتاناناريفو','Antananarivo'],
 [-31.95,115.86,'بيرث','Perth'],[-37.81,144.96,'ملبورن','Melbourne'],[-12.46,130.84,'داروين','Darwin'],
 [-13.83,-171.75,'آبيا','Apia'],[-18.14,178.44,'سوفا','Suva'],[-17.54,-149.57,'بابيتي','Papeete']
]

export function resizeCanvas(canvas,w,h,budget,dpr=window.devicePixelRatio||1) {
  const [x,y]=canvasSize(w,h,dpr,budget)
  if(canvas.width!==x||canvas.height!==y){canvas.width=x;canvas.height=y}
  const ctx=canvas.getContext('2d')
  ctx.setTransform(x/w,0,0,y/h,0,0)
  return ctx
}

// Same raw-field limits as the standalone benchmark. Check alpha separately;
// a missing observation may never be painted as a valid value.
export function androidFieldMatches(reference,actual){
  const n=reference.length/4
  if(!Number.isInteger(n)||!n||n>512*384||reference.length!==actual.length)return false
  let changed=0,visible=false
  for(let i=0;i<reference.length;i+=4){
    if(reference[i+3]!==actual[i+3])return false
    if(reference[i+3])visible=true
    const delta=Math.max(Math.abs(reference[i]-actual[i]),Math.abs(reference[i+1]-actual[i+1]),
      Math.abs(reference[i+2]-actual[i+2]))
    if(delta>2||delta>0&&++changed>n*.0005)return false
  }
  return visible
}

// Choose text placement only. Never move a city dot to get around an
// obstruction. Omit a label if its extent or the dot would be obscured.
export function cityLabel(x,y,half,width,height,reserved){
  for(const sign of [-1,1]){
    const box=[x-half,y-(sign===-1?30:7),x+half,y+(sign===-1?7:30)]
    if(box[0]<0||box[2]>width||box[1]<0||box[3]>height||overlaps(box,reserved))continue
    return {box,y:y+sign*17}
  }
  return null
}

export function renderer(grid,ar,{backend='canvas',redraw,onStatus}={}) {
  const android=/Android/i.test(navigator.userAgent)
  let rejected=false
  const regional=grid.west>=30&&grid.east<=62&&grid.south>=20&&grid.north<=44
  const shapes=Object.fromEntries(Object.entries(regional?region:{land,borders}).map(([key,d])=>[key,new Path2D(d)]))
  const tw=Math.min(512,(grid.nx-1)*3+1),th=Math.min(384,(grid.ny-1)*3+1)
  const dx=(grid.east-grid.west)/(tw-1),dy=(grid.north-grid.south)/(th-1)
  let active,activeFrame,texture,surface,pixels,bitmap,draws=0,rasters=0,disposed=false,initialized=false
  // The Android software renderer also stalls on the default shoreline and
  // country paths. Reuse one transparent edge plane across layer changes.
  // Keep land, weather, graticule, contours, labels and probes out of it.
  let overlay=null,viewKey='',edgeLost=false
  function loseEdges(event){
    if(disposed||event.target!==overlay)return
    edgeLost=true
    releaseOverlay()
    redraw?.()
  }
  function releaseOverlay(){
    if(overlay){
      overlay.removeEventListener('contextlost',loseEdges)
      overlay.width=overlay.height=0
    }
    overlay=null;viewKey=''
  }
  function dropCanvas(){
    if(texture)texture.width=texture.height=0
    texture=null;surface=null;pixels=null
  }
  function changed(){
    active=null;activeFrame=null;bitmap=null
    if(gpu.surface())dropCanvas()
    if(!initialized)return
    onStatus?.(status())
    redraw?.()
  }
  const gpu=fieldGPU(grid.nx,grid.ny,tw,th,changed)
  const status=()=>({...gpu.status(),...(rejected?{requested:'webgl2',reason:'field-mismatch'}:{}),
    draws,rasters,textureWidth:tw,textureHeight:th})
  // Initial creation is synchronous, before the owner can safely request a redraw.
  gpu.select(backend)
  initialized=true
  function raster(frame,key) {
    const colors=palette(key,rasterSteps)
    rasters++
    bitmap=gpu.paint(frame,key,mapLayers[key][3],colors)
    if(!bitmap||android){
      if(!texture){
        texture=document.createElement('canvas')
        texture.width=tw;texture.height=th
        surface=texture.getContext('2d')
        pixels=surface.createImageData(tw,th)
      }
      canvasRaster(frame,key,colors)
      if(bitmap){
        // Android drawImage(WebGL) can alter alpha at missing-data boundaries.
        // Read the unfiltered framebuffer, reverse its row order, then verify
        // the exact 2D copy before exposing it to the visible canvas.
        let valid=false
        try{
          const gl=bitmap.getContext('webgl2')
          const raw=new Uint8Array(4*tw*th),image=surface.createImageData(tw,th)
          gl.readPixels(0,0,tw,th,gl.RGBA,gl.UNSIGNED_BYTE,raw)
          if(!gl.isContextLost()&&gl.getError()===gl.NO_ERROR){
            const stride=tw*4
            for(let y=0;y<th;y++)
              image.data.set(raw.subarray(y*stride,(y+1)*stride),(th-y-1)*stride)
            if(androidFieldMatches(pixels.data,image.data)){
              surface.putImageData(image,0,0)
              valid=androidFieldMatches(pixels.data,surface.getImageData(0,0,tw,th).data)
            }
          }
        }catch{/* A failed readback cannot certify this field. */}
        if(!valid){
          rejected=true
          gpu.select('canvas')
          surface.putImageData(pixels,0,0)
        }
      }else surface.putImageData(pixels,0,0)
      bitmap=texture
    }
    active=key+'-'+frame.time
    activeFrame=frame
  }
  function canvasRaster(frame,key,colors) {
    const rgba=pixels.data
    for(let y=0;y<th;y++) for(let x=0;x<tw;x++) {
      const v=valueAt(grid,frame,key,y===th-1?grid.south:grid.north-y*dy,x===tw-1?grid.east:grid.west+x*dx)
      const i=4*(y*tw+x),k=colorIndex(key,v,rasterSteps)*3
      rgba[i]=colors[k];rgba[i+1]=colors[k+1];rgba[i+2]=colors[k+2];rgba[i+3]=k<0?0:255
    }
  }
  function draw(ctx,cam,frame,prefs,pin,dark,marker=null,obstacles=null) {
    if(disposed)return
    draws++
    const {width:w,height:h,x,y,sx,sy}=cam
    // Different model runs and levels can share both valid time and layer.
    if(activeFrame!==frame||active!==prefs.layer+'-'+frame.time||bitmap!==texture&&!gpu.surface()) raster(frame,prefs.layer)
    // Border joins must not depend on a previous label pass or context loss.
    ctx.lineJoin='round'
    ctx.fillStyle=dark?'#102c48':'#719fb9'
    ctx.fillRect(0,0,w,h)
    function geography(edges,ctx) {
      if(!regional){
        // Draw a second copy across the antimeridian for a continuous longitude domain.
        const first=Math.floor((grid.west+180)/360),last=Math.floor((grid.east+180)/360)
        for(let copy=first;copy<=last;copy++){
          ctx.save()
          ctx.translate(x(-180+360*copy),y(90));ctx.scale(sx/10,sy/10)
          if(edges){
            for(const path of [shapes.land,shapes.borders]){
              ctx.strokeStyle='#05173499';ctx.lineWidth=18/sx;ctx.stroke(path)
              ctx.strokeStyle='#ffffffbd';ctx.lineWidth=8/sx;ctx.stroke(path)
            }
          }else{
            ctx.fillStyle=dark?'#293e56':'#d7e9e6';ctx.fill(shapes.land,'evenodd')
          }
          ctx.restore()
        }
        return
      }
      ctx.save()
      ctx.translate(x(30),y(44))
      ctx.scale(sx/1000,sy/1000)
      const stroke=(name,color,width)=>{
        ctx.strokeStyle=color;ctx.lineWidth=1000*width/sx;ctx.stroke(shapes[name])
      }
      if(edges){
        if(prefs.zoom>=1.35){
          ctx.setLineDash([4500/sx,3000/sx])
          stroke('provinces','#f0f6ff92',.85)
          ctx.setLineDash([])
          if(prefs.zoom>=2.15){
            stroke('roads','#392b3566',2.3);stroke('roads','#ffe2a6ba',1.1)
            stroke('rivers','#0f426d88',2.7);stroke('rivers','#86ddfe',1.4)
          }
        }
        for(const name of ['shore','countries']){
          stroke(name,'#05173499',1.8);stroke(name,'#ffffffbd',.8)
        }
        stroke('lakes','#aae8ffbd',.8)
      } else {
        ctx.fillStyle=dark?'#293e56':'#d7e9e6';ctx.fill(shapes.land,'evenodd')
        ctx.fillStyle=dark?'#102c48':'#719fb9';ctx.fill(shapes.lakes,'evenodd')
      }
      ctx.restore()
    }
    geography(false,ctx)
    ctx.globalAlpha=prefs.opacity/100
    ctx.drawImage(bitmap,x(grid.west-dx/2),y(grid.north+dy/2),sx*dx*tw,sy*dy*th)
    ctx.globalAlpha=1
    ctx.strokeStyle='rgba(234,249,255,.12)';ctx.lineWidth=1;ctx.beginPath()
    const step=sx>80?1:sx>36?2:sx>9?5:sx>4?15:30
    for(let i=Math.ceil(grid.west/step)*step;i<=grid.east;i+=step) {
      ctx.moveTo(x(i),0);ctx.lineTo(x(i),h)
    }
    for(let i=Math.ceil(grid.south/step)*step;i<=grid.north;i+=step){
      ctx.moveTo(0,y(i));ctx.lineTo(w,y(i))
    }
    ctx.stroke()
    if(regional&&!edgeLost&&android&&ctx.canvas.width*ctx.canvas.height<=1600000){
      const transform=ctx.getTransform()
      const {a,b,c,d,e,f}=transform
      const key=[ctx.canvas.width,ctx.canvas.height,a,b,c,d,e,f,x(30),y(44),sx,sy,prefs.zoom].join('/')
      if(viewKey!==key){
        releaseOverlay()
        overlay=document.createElement('canvas')
        overlay.width=ctx.canvas.width;overlay.height=ctx.canvas.height
        const edge=overlay.getContext('2d')
        if(edge&&!edge.isContextLost?.()){
          overlay.addEventListener('contextlost',loseEdges)
          edge.lineJoin='round';edge.setTransform(transform)
          geography(true,edge)
          viewKey=key
        }else {edgeLost=true;releaseOverlay()}
      }
      if(overlay){
        ctx.save();ctx.resetTransform();ctx.drawImage(overlay,0,0);ctx.restore()
      }else geography(true,ctx)
    }else{
      releaseOverlay()
      geography(true,ctx)
    }
    if(prefs.layer==='msl') {
      ctx.strokeStyle='rgba(18,27,49,.75)';ctx.lineWidth=1.15;ctx.beginPath()
      for(let z=940;z<=1080;z+=4)
        isoline(grid,frame.msl,z,(a,b,c,d)=>{ctx.moveTo(x(a),y(b));ctx.lineTo(x(c),y(d))})
      ctx.stroke()
    }
    const px=x(pin.lon),py=y(pin.lat)
    const boxes=[[px-14,py-14,px+14,py+14],...(obstacles||[[w-64,0,w,166]])]
    if(marker?.status==='shown')boxes.push([marker.x-12,marker.y-12,marker.x+12,marker.y+12])
    ctx.lineJoin='round';ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.strokeStyle='#0e243fc7';ctx.fillStyle='#fff';ctx.direction=ar?'rtl':'ltr'
    for(const [i,city] of cities.entries()){
      const a=x(city[1]+360*Math.round((cam.cx-city[1])/360)),b=y(city[0]),label=city[ar?2:3]
      if(a<0||b<0||a>w||b>h)continue
      ctx.font=(i===0?'800 17px':i<9?'700 14px':'600 12px')+' Vazirmatn, Segoe UI, sans-serif'
      const half=ctx.measureText(label).width/2+6
      const selected=Math.hypot(px-a,py-b)<9
      const spot=cityLabel(a,b,half,w,h,selected?boxes.slice(1):boxes)
      if(!spot)continue
      boxes.push(spot.box)
      ctx.lineWidth=3.25
      ctx.strokeText(label,a,spot.y);ctx.fillText(label,a,spot.y)
      if(!selected){
        ctx.beginPath();ctx.arc(a,b,2.6,0,Math.PI*2);ctx.stroke();ctx.fill()
      }
    }
    ctx.beginPath();ctx.arc(px,py,8,0,Math.PI*2)
    ctx.lineWidth=6;ctx.strokeStyle='#142842ac';ctx.stroke()
    ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.stroke()
    ctx.beginPath();ctx.arc(px,py,3,0,Math.PI*2);ctx.fillStyle='#ffbc50';ctx.fill()
  }
  return {draw,status,setBackend(next){rejected=false;gpu.select(next)},contextCanvas:gpu.contextCanvas,fieldCanvas:()=>bitmap,
    reset(){active=null;activeFrame=null;edgeLost=false;releaseOverlay()},dispose(){
    if(disposed)return
    disposed=true;activeFrame=null;bitmap=null
    releaseOverlay();gpu.dispose();dropCanvas()
    for(const k of Object.keys(shapes))delete shapes[k]
  }}
}

// Keep the animation phase across late display callbacks. Never run a burst
// of catch-up frames. Use actual elapsed time, not the requested interval,
// for vector integration. No movement debt survives a pause or a resume.
export function windClock(fps) {
  const period=1000/fps
  let previous=null,due
  function advance(ms){
    if(previous===null||ms<previous){
      previous=ms;due=ms+period
      return 0
    }
    const elapsed=ms-previous
    if(ms<due-.5||elapsed<period*.6)return 0
    previous=ms
    due+=period
    if(due<=ms)due=ms+period
    return Math.min(elapsed,70)/1000
  }
  return {advance,reset(){previous=null}}
}

export function windEngine(grid,{random=Math.random}={}) {
  const lowPower=(navigator.hardwareConcurrency||8)<=4||(navigator.deviceMemory||8)<=4
  const target=new Float64Array(2)
  let points=new Float32Array(0)
  function reset(ctx,cam,density) {
    const area=cam.width*cam.height
    const n=clamp(Math.floor(area*density/700),120,lowPower?750:2400)
    if(points.length!==3*n) points=new Float32Array(3*n)
    else points.fill(0)
    ctx.clearRect(0,0,cam.width,cam.height)
  }
  function tick(ctx,cam,frame,dt,trail) {
    const {width:w,height:h}=cam
    ctx.globalCompositeOperation='destination-out'
    ctx.fillStyle='#000';ctx.globalAlpha=1-Math.exp(-dt/(0.13*trail))
    ctx.fillRect(0,0,w,h)
    ctx.globalCompositeOperation='source-over';ctx.globalAlpha=.85
    ctx.strokeStyle='#f5ffff';ctx.lineWidth=1.35;ctx.lineCap='round';ctx.beginPath()
    // At the standard parallel, 10 m/s displays as 28 CSS px/s at every zoom.
    const seconds=dt*2.8*111195/cam.sy
    for(let i=0;i<points.length;i+=3) {
      // Random locations and lifetimes only. Displacement is entirely from the vector field.
      if(points[i+2]<=0) {
        points[i]=cam.lat(random()*h);points[i+1]=cam.lon(random()*w)
        points[i+2]=1+random()*3
      }
      const lat=points[i],lon=points[i+1]
      const next=advect(grid,frame,lat,lon,seconds,target)
      if(!next){points[i+2]=0;continue}
      const x=cam.x(next[1]),y=cam.y(next[0])
      if(x<0||y<0||x>w||y>h){points[i+2]=0;continue}
      if(lat!==next[0]||lon!==next[1]){ctx.moveTo(cam.x(lon),cam.y(lat));ctx.lineTo(x,y)}
      points[i]=next[0];points[i+1]=next[1];points[i+2]-=dt
    }
    ctx.stroke();ctx.globalAlpha=1
  }
  // Only trails are translucent and rewritten on every tick. Budget their
  // backing pixels independently of the physical field, labels and hit tests.
  // Particle locations, advection, opacity and trail decay remain in CSS units.
  const dpr=lowPower&&/Android/i.test(navigator.userAgent)?1:undefined
  return {reset,tick,count:()=>points.length/3,fps:lowPower?20:30,dpr}
}

// Only the translucent moving trails may be scaled. Never resize the weather field.
export function trailPlan(quality,engine,area){
  const auto=quality===0
  const economy=quality===1||(auto&&engine.fps<=20)
  const bounded=auto&&area>=320000
  return {
    fps:quality===3?30:quality===1?16:quality===2||bounded?20:engine.fps,
    dpr:economy||bounded?1:engine.dpr,
    pixels:economy?320000:bounded?480000:900000,
    density:quality===1 ? .5 : economy ? .75 : 1
  }
}
