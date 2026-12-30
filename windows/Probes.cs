using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using System.Drawing;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;

static partial class Probes {
    static WebView2 v;static string log,folder;
    static Task<string> Js(string code){return v.ExecuteScriptAsync(code);}
    static async Task Check(string name,string expression,int attempts=55){
        for(int n=0;n<attempts;n++){
            if(await Js("Boolean("+expression+")")=="true"){
                File.AppendAllText(log,"PASS "+name+"\n");return;
            }
            await Task.Delay(200);
        }
        if(name.StartsWith("resume ",StringComparison.Ordinal))await Read("resume failure predicates",
            "({focus:document.hasFocus(),visible:document.visibilityState,clock:Date.now()===1797384080256,planner:!!document.querySelector('.trip-planner'),released:window.history8?.released})");
        File.AppendAllText(log,"FAIL "+name+" "+await Js("[document.documentElement.lang,document.visibilityState,innerWidth,innerHeight,document.querySelector('.atlas-status')?.textContent,document.querySelector('.ex-value')?.textContent,document.querySelector('#status')?.textContent]")+"\n");
        await Capture("failure");throw new InvalidDataException();
    }
    static async Task Capture(string name){
        await Task.Delay(500);
        using(var stream=File.Create(Path.Combine(folder,name+".png")))
            await v.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,stream);
    }
    static async Task Visit(string id){
        await Js("document.querySelector('[data-page="+id+"]').click()");
    }
    static async Task Set(string cls,string value){
        await Js("(()=>{let e=document.querySelector('."+cls+"');e.value='"+value+"';e.dispatchEvent(new Event('change'))})()");
    }
    static async Task Read(string name,string expression){
        File.AppendAllText(log,name+" "+await Js(expression)+"\n");
    }

    static string Quote(string s){
        return "\""+s.Replace("\\","\\\\").Replace("\"","\\\"").Replace("\r","\\r").Replace("\n","\\n")+"\"";
    }
    public static void Observe(CoreWebView2 web,string destination,bool pairs){
        // Opt-in diagnostics only, before the first request in a clean public Baghdad fixture.
        var rows=new System.Collections.Generic.List<string>();
        int index=0;
        web.WebResourceResponseReceived+=async(sender,e)=>{
            try{
                Uri u=new Uri(e.Request.Uri);
                if(u.Scheme!="https" || !u.IsDefaultPort || u.UserInfo!="" ||
                   !(u.Host=="api.open-meteo.com" && u.AbsolutePath=="/v1/forecast" ||
                     u.Host=="air-quality-api.open-meteo.com" && u.AbsolutePath=="/v1/air-quality"))return;
                if(rows.Count>=(pairs?4:2) || e.Response.StatusCode!=200 || (pairs ? u.AbsoluteUri!="https://api.open-meteo.com/v1/forecast?latitude=33.34058&longitude=44.40088&timezone=GMT&timeformat=unixtime&forecast_hours=49&temperature_unit=celsius&wind_speed_unit=kmh&precipitation_unit=mm&models=gfs_global%2Cicon_global%2Cecmwf_ifs025%2Cecmwf_aifs025_single&hourly=temperature_2m%2Cwind_speed_10m%2Cprecipitation%2Cprecipitation_probability%2Crelative_humidity_2m%2Cpressure_msl" : u.AbsoluteUri!="https://air-quality-api.open-meteo.com/v1/air-quality?latitude=33.34058&longitude=44.40088&domains=cams_global&timezone=GMT&timeformat=unixtime&current=us_aqi%2Cpm2_5%2Cpm10%2Cdust%2Cozone%2Ccarbon_monoxide%2Cnitrogen_dioxide%2Csulphur_dioxide&hourly=us_aqi%2Cpm2_5%2Cpm10%2Cdust%2Cozone%2Ccarbon_monoxide%2Cnitrogen_dioxide%2Csulphur_dioxide&forecast_hours=73" &&
                    u.AbsoluteUri!="https://api.open-meteo.com/v1/forecast?latitude=33.34058&longitude=44.40088&timeformat=unixtime&temperature_unit=celsius&wind_speed_unit=kmh&precipitation_unit=mm&timezone=Asia%2FBaghdad&forecast_days=14&current=temperature_2m%2Capparent_temperature%2Crelative_humidity_2m%2Cwind_speed_10m%2Cwind_direction_10m%2Cweather_code%2Cis_day%2Cwind_gusts_10m%2Csurface_pressure%2Cpressure_msl%2Cdew_point_2m%2Cvisibility%2Ccloud_cover%2Cprecipitation%2Crain%2Csnowfall%2Cuv_index&daily=temperature_2m_max%2Ctemperature_2m_min%2Cweather_code%2Csunrise%2Csunset%2Cdaylight_duration%2Csunshine_duration%2Crain_sum%2Cprecipitation_sum%2Csnowfall_sum%2Cprecipitation_probability_max%2Cuv_index_max%2Cwind_gusts_10m_max&forecast_hours=73&hourly=temperature_2m%2Capparent_temperature%2Crelative_humidity_2m%2Cwind_speed_10m%2Cwind_direction_10m%2Cweather_code%2Cis_day%2Cwind_gusts_10m%2Csurface_pressure%2Cpressure_msl%2Cdew_point_2m%2Cvisibility%2Ccloud_cover%2Cprecipitation%2Crain%2Csnowfall%2Cuv_index%2Cprecipitation_probability"))return;
                var at=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                var status=e.Response.StatusCode;
                using(var stream=await e.Response.GetContentAsync()){
                    if(stream==null)return;
                    var bytes=new byte[524289];int n=0,k;var chunk=new byte[65536];
                    while(n<bytes.Length && (k=stream.Read(chunk,0,Math.Min(chunk.Length,bytes.Length-n)))>0){Buffer.BlockCopy(chunk,0,bytes,n,k);n+=k;}
                    if(n==bytes.Length||n<2||bytes[0]!='{')return;
                    var file="raw-"+(++index)+".json";
                    using(var f=File.Create(Path.Combine(destination,file)))f.Write(bytes,0,n);
                    rows.Add("{\"url\":"+Quote(u.AbsoluteUri)+",\"at\":"+at+",\"status\":"+status+",\"file\":"+Quote(file)+"}");
                    File.WriteAllText(Path.Combine(destination,"index.json"),"["+String.Join(",",rows)+"]");
                }
            }catch(Exception err){File.AppendAllText(Path.Combine(destination,"observer-error.txt"),err.GetType().Name+"\n");}
        };
    }
    static async Task Pairs(){
        foreach(var id in new[]{"ar-metric","en-metric","en-imperial","ar-imperial"}){
            if(id=="en-imperial")await Js("document.querySelector('#units').click()");
            else if(id!="ar-metric")await Js("document.querySelector('#lang').click()");
            await Visit("lab");
            await Check("open "+id,"document.querySelector('.lab-load')&&document.documentElement.lang==='"+id.Substring(0,2)+"'");
            await Js("document.querySelector('.lab-load').click()");
            await Check("models "+id,"document.querySelectorAll('.lab-model').length===4",125);
            await Js(@"(async()=>{
              const $=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s))
              const wait=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
              const visible=n=>{const b=n.getBoundingClientRect();return n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&b.width>0&&b.height>0&&b.top>=0&&b.left>=0&&b.right<=innerWidth&&b.bottom<=innerHeight&&document.visibilityState==='visible'}
              const select=(s,k)=>{const n=$(s);n.value=k;n.dispatchEvent(new Event('change',{bubbles:true}))}
              const out={lang:document.documentElement.lang,dir:document.dir,at:Date.now(),fields:{},exclusions:null}
              const note=$('.lab-exclusions')
              if(note){
                note.open=true;await wait()
                note.scrollIntoView({block:'center',behavior:'instant'});await wait()
                out.exclusions={text:note.innerText,visible:visible(note)}
                note.open=false;await wait()
              }
              for(const k of ['c','wind','precip','pop','msl']){
                select('.lab-field',k);await wait()
                const rows=[]
                for(const r of ['GFS','ICON','IFS','AIFS']){
                  select('.lab-reference',r);await wait()
                  $('.lab-products').scrollIntoView({block:'center'});await wait()
                  const points=[]
                  for(const i of (k==='precip'?Array.from({length:24},(_,i)=>i):[0,6,23])){
                    const slider=$('.lab-time')
                    slider.value=i;slider.dispatchEvent(new Event('input'));await wait()
                    points.push({i,time:$('.lab-valid').innerText,label:$('.lab-field').selectedOptions[0].textContent,
                       range:$('.lab-range').innerText,ref:$('.lab-reference').value,
                       cards:all('.lab-model').map(n=>[n.querySelector('bdi').innerText,n.querySelector('strong').innerText,n.querySelector('.lab-offset').innerText,
                         getComputedStyle(n.querySelector('bdi')).color]),
                       visible:all('.lab-model strong,.lab-model .lab-offset,.lab-model bdi,.lab-range,.lab-reference,.lab-valid,.lab-field').every(visible)})
                  }
                  rows.push(points)
                }
                const g=$('.lab-comparison');g.scrollIntoView({block:'center'});await wait()
                const plot={html:g.outerHTML,visible:visible(g),colors:all('.lab-comparison path,.lab-comparison rect,.lab-comparison line[stroke-width=\'2\']').map(n=>getComputedStyle(n)[n.tagName==='rect'?'fill':'stroke'])}
                const panel=g.closest('section')
                for(const d of panel.querySelectorAll('details'))d.open=true
                const meta=panel.querySelector('.lab-provenance')
                meta.scrollIntoView({block:'center'});await wait()
                const provenance={text:meta.innerText,visible:visible(meta)}
                const table=Array.from(panel.querySelectorAll('table')).find(t=>t.tBodies[0].rows.length===24)
                const cells=[]
                for(const tr of table.rows){
                  tr.scrollIntoView({block:'center'});await wait()
                  cells.push([Array.from(tr.cells,c=>c.innerText),visible(tr)])
                }
                out.fields[k]={rows,plot,provenance,cells}
              }
              $('.lab-products').scrollIntoView({block:'center'});window.paired=out
            })().catch(e=>window.pairError=String(e).slice(0,150))");
            await Check("pair samples "+id,"window.paired||window.pairError",200);
            var body=await Js("window.paired||{error:window.pairError}");
            File.WriteAllText(Path.Combine(folder,id+".json"),body);
            await Check("success "+id,"window.paired?.fields?.msl");
            await Capture(id);
            await Js("delete window.paired");
            await Visit("home");
        }
    }
    static async Task Oracle(){
        foreach(string id in new[]{"ar-metric","en-metric","en-imperial","ar-imperial"}){
            if(id=="en-imperial")await Js("document.querySelector('#units').click()");
            else if(id!="ar-metric")await Js("document.querySelector('#lang').click()");
            await Js(@"(()=>{
             const $=s=>document.querySelector(s)
             if(document.querySelectorAll('#conditions .metrics > *').length<10)$('#conditions button.soft')?.click()
             for(const d of document.querySelectorAll('#brief details.more,#graph details.wx-table'))d.open=true
             if($('#days .day')?.getAttribute('aria-expanded')!=='true')$('#days .day')?.click()
            })()");
            await Task.Delay(350);
            await Check(id,"document.documentElement.lang==='"+id.Substring(0,2)+"'&&document.querySelector('#units').innerText.includes('"+(id.EndsWith("metric")?"C":"F")+"')&&document.querySelectorAll('.cell').length===24&&document.visibilityState==='visible'");
            await Js("window.collectText=[]");
            foreach(var section in new[]{"hero","brief","graph","hours","conditions","sun","days","airPeek"}){
                await Js("document.getElementById('"+section+"').scrollIntoView({block:'center'})");
                await Task.Delay(170);
                await Js("window.collectText.push(document.getElementById('"+section+"').innerText)");
            }
            await Js("window.scrollTo(0,0)");
            var result=await Js(@"(()=>{
              const cfg=JSON.parse(localStorage.getItem('wi:2:settings'))
              if(document.querySelector('#query').value||cfg.favorites.length||cfg.recent.length||cfg.city.lat!==33.34058||cfg.city.lon!==44.40088)return null
              const out={lang:document.documentElement.lang,dir:document.dir,at:Date.now(),units:document.querySelector('#units').innerText,href:location.href,visible:document.visibilityState,home:document.body.outerHTML,text:[document.body.innerText,...window.collectText].join('\n'),sections:window.collectText,stored:Object.fromEntries(Object.keys(localStorage).filter(k=>['wi:2:settings','wi:2:cams-global-v1:33.34058/44.40088/Asia/Baghdad','wi:2:open-meteo-v2:33.34058/44.40088/Asia/Baghdad'].includes(k)).map(k=>[k,localStorage.getItem(k)])),charts:{}}
              const get=()=>document.querySelector('#graph .wx-field'),old=get().value
              for(const k of [...get().options].map(o=>o.value)){
                get().value=k;get().dispatchEvent(new Event('change'))
                const table=document.querySelector('#graph details.wx-table');if(table)table.open=true
                out.charts[k]=document.querySelector('#graph').outerHTML
              }
              get().value=old;get().dispatchEvent(new Event('change'))
              return out
            })()");
            if(result=="null")throw new InvalidDataException();
            await Capture(id);
            await Js(@"(async()=>{
              const $=s=>document.querySelector(s), all=(node,s)=>Array.from(node.querySelectorAll(s))
              const wait=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
              const sky=$('#sky svg')
              const extra={proof:{},pages:{},sky:sky&&{visible:sky.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&sky.getBoundingClientRect().bottom>0&&sky.getBoundingClientRect().top<innerHeight,rect:[sky.clientWidth,sky.clientHeight],html:sky.outerHTML}}
              const inView=node=>{
                const b=node.getBoundingClientRect()
                return document.visibilityState==='visible'&&node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&b.bottom>0&&b.top<innerHeight&&b.width>0&&b.height>0
              }
              async function chart(name,root){
                const field=root.querySelector('.wx-field')
                const old=field.value
                extra[name]={}
                extra.pages[name]=$('[data-page][aria-current=page]')?.dataset.page
                for(const {value:k} of Array.from(field.options)){
                  field.value=k;field.dispatchEvent(new Event('change'))
                  root.querySelector('details.wx-table').open=true
                  const svg=root.querySelector('.wx-plot')
                  svg.scrollIntoView({block:'center'})
                  await wait()
                  extra[name][k]=root.outerHTML
                  const colors=nodes=>nodes.map(g=>getComputedStyle(g).color)
                  const record=extra.proof[name+':'+k]={text:root.innerText,rect:[svg.clientWidth,svg.clientHeight],visible:inView(svg),
                    colors:colors(all(svg,'g[class^=wx-s]')),legend:colors(all(root,'.wx-legend'))}
                  const rows=all(root,'tbody tr')
                  for(const [part,node] of [['first',rows[0]],['last',rows.at(-1)]]){
                    node.scrollIntoView({block:'center',inline:'nearest'})
                    await wait()
                    record[part]=[inView(node),node.innerText]
                  }
                }
                field.value=old;field.dispatchEvent(new Event('change'))
              }
              await chart('home',$('#graph'))
              $('[data-page=air]').click()
              await wait()
              const a=$('#extra .airNumber')
              a.scrollIntoView({block:'center'});await wait()
              extra.airPage=$('#extra').outerHTML;extra.airText=$('#extra').innerText
              extra.airColor=getComputedStyle(a).color;extra.airBackground=getComputedStyle(a).backgroundColor
              extra.airVisible=inView(a)
              extra.pollutants=[]
              for(const e of all($('#extra'),'.figure')){
                 e.scrollIntoView({block:'center'});await wait()
                 extra.pollutants.push([inView(e),e.innerText])
              }
              await chart('air',$('#extra .plot-holder'))
              $('[data-page=charts]').click()
              for(const [kind,name] of [['weather','hour'],['daily','daily']]){
                  $('#extra .choice [data-value='+kind+']').click();await wait()
                  await chart(name,$('#extra .plot-holder'))
              }
              $('[data-page=home]').click()
              await wait()
              window.finishedCharts=extra
            })().catch(e=>window.finishedCharts={failure:e.name+' '+e.message.slice(0,120)})");
            await Check("rendered "+id,"window.finishedCharts",180);
            var extra=await Js("window.finishedCharts");
            if(extra=="null"||extra.Length>4500000||extra.Contains(Quote("failure"))){
               File.WriteAllText(Path.Combine(folder,"reason.txt"),extra.Substring(0,Math.Min(170,extra.Length)));
               throw new InvalidDataException();
            }
            await Js("delete window.finishedCharts");
            File.WriteAllText(Path.Combine(folder,id+".json"),result.Substring(0,result.Length-1)+",\"extras\":"+extra+"}");
        }
        if(!File.Exists(Path.Combine(folder,"index.json")))throw new InvalidDataException();
    }
    static async Task ControlsR9(Form window,double dpi){
        foreach(string lang in new[]{"ar","en"}){
            if(await Js("document.documentElement.lang")!=Quote(lang))await Js("document.querySelector('#lang').click()");
            foreach(string theme in new[]{"dark","light"}){
                await Js("(()=>{let t=document.querySelector('#theme');t.value='"+theme+"';t.dispatchEvent(new Event('change'))})()");
                foreach(int width in new[]{390,800,1280}){
                    string id=lang+"-"+theme+"-"+width;
                    window.ClientSize=new Size((int)(width*dpi),(int)((width<500?844:950)*dpi));
                    await Visit("home");
                    await Js("for(let i=0;i<4;i++)document.querySelector('#units').click()");
                    await Check("single source "+id,"['timeline','week'].every(k=>document.getElementById(k).querySelectorAll(':scope > .wi-origin').length===1)&&document.querySelectorAll('#hour-panel .wi-origin').length===1");
                    await Check("fit "+id,"Math.abs(innerWidth-"+width+")<=1&&document.body.scrollWidth<=innerWidth+1");
                    await Js("document.querySelectorAll('.cell')[3].click();document.querySelector('#hour-panel').scrollIntoView({block:'center'})");
                    await Check("details "+id,"!document.querySelector('#hour-panel').hidden&&document.querySelector('.hour-slider').value==='3'&&document.querySelectorAll('.hour-value[data-quality*=Forecast]').length===9&&document.querySelectorAll('.cell[aria-expanded=true]').length===1");
                    await Js("(()=>{const s=document.querySelector('.hour-slider');s.value='7';s.dispatchEvent(new Event('input',{bubbles:true}))})()");
                    await Check("slide "+id,"document.querySelectorAll('.cell')[7].getAttribute('aria-expanded')==='true'&&document.querySelector('.hour-slider').getAttribute('aria-valuetext')===document.querySelector('.hour-selected').textContent && document.body.scrollWidth<=innerWidth+1");
                    await Read("hour-"+id,"[Date.now(),document.querySelector('.hour-selected').innerText,Object.fromEntries(Array.from(document.querySelectorAll('.hour-value'),x=>[x.dataset.key,x.innerText])),document.querySelectorAll('.cell')[7].innerText]");
                    if(width!=800)await Capture("hour-"+id);
                    await Js("document.querySelector('#hour-panel .square').click()");
                    await Check("close "+id,"document.querySelector('#hour-panel').hidden&&document.activeElement===document.querySelectorAll('.cell')[7]");
                    await Visit("air");
                    await Check("air "+id,"document.querySelectorAll('.peak-list .figure').length===3&&!document.querySelector('.hour-slider')");
                    foreach(int period in new[]{6,12,24}){
                        await Js("document.querySelector('.air-outlook [data-value=\\\""+period+"\\\"]').click();document.querySelector('.air-outlook').scrollIntoView({block:'center'})");
                        await Check("peaks "+id+" "+period,"Number(document.querySelector('.air-outlook [aria-pressed=true]').dataset.value)==="+period+"&&document.querySelectorAll('.peak-list [data-quality*=Derived]').length===3&&document.body.scrollWidth<=innerWidth+1");
                        await Read("peak-"+id+"-"+period,"[Date.now(),Array.from(document.querySelectorAll('.peak-list>div'),x=>[x.dataset.key,x.querySelector('bdi').textContent,x.querySelector('small').textContent])]");
                    }
                    if(width!=1280)await Capture("peaks-"+id);
                }
            }
        }
        await Visit("map");
        await Check("map mounted","document.querySelector('.ex-map')?.width>0&&document.querySelector('.ex-value')");
        foreach(var name in new[]{"wind","c","rate","dust"}){
            await Js("document.querySelectorAll('.ex-pick')["+Array.IndexOf(new[]{"wind","c","rate","dust"},name)+"].click()");
            await Check("quick layer "+name,"document.querySelector('.ex-layer').value==='"+name+"'&&document.querySelectorAll('.ex-pick[aria-pressed=true]').length===1&&document.body.scrollWidth<=innerWidth+1");
        }
        await Js("document.querySelector('.ex-previous').click()");
        await Check("previous sync","document.querySelector('.ex-layer').value==='rate'&&document.querySelectorAll('.ex-pick')[2].getAttribute('aria-pressed')==='true'");
        window.WindowState=FormWindowState.Minimized;
        await Check("sleep releases map","document.hidden&&document.querySelector('.ex-map').width===0");
        window.WindowState=FormWindowState.Normal;
        await Check("resume map","!document.hidden&&document.querySelector('.ex-map').width>0&&document.querySelector('.ex-value').innerText.length>0");
        await Capture("resume");
        await Visit("home");
        await Check("return home","!document.querySelector('canvas')&&document.querySelectorAll('.cell').length===24");
    }
    public static async Task Run(Form window,WebView2 view,string output,string mode,Stopwatch watch){
        v=view;folder=output;log=Path.Combine(folder,"checks.txt");
        File.WriteAllText(log,mode+" "+v.CoreWebView2.Environment.BrowserVersionString+"\n");
        if(mode=="--choice")await Check("fresh offline choice","document.querySelector('#welcome .connection-online')&&document.querySelector('#refresh').disabled");
        else if(mode=="--runs"||mode=="--selection"||mode=="--locations"||mode=="--contrast")await Check("local recovery without point calls","document.querySelector('#refresh')?.disabled&&document.querySelector('#welcome .offline-map')&&!document.querySelector('#welcome .public-map')&&document.querySelector('#report').hidden");
        else if(mode=="--regional")await Check("no point provider","document.querySelector('#welcome .public-map')&&document.querySelector('#report').hidden&&document.querySelector('#welcome .offline-map')");
        else await Check("Baghdad city","document.querySelectorAll('.cell').length===24 && document.querySelector('#city').innerText.includes('بغداد') && document.querySelector('#airPeek .airNumber')",130);
        File.AppendAllText(log,"ready_ms "+watch.ElapsedMilliseconds+"\n");
        double dpi=Double.Parse(await Js("devicePixelRatio"),System.Globalization.CultureInfo.InvariantCulture);
        window.ClientSize=new Size((int)(1280*dpi),(int)(950*dpi));
        await Check("Arabic visible 1280","document.documentElement.lang==='ar' && document.dir==='rtl' && document.visibilityState==='visible' && innerWidth===1280&&innerHeight===950");
        await Read("identity","[location.href,innerWidth,innerHeight,devicePixelRatio,document.dir,document.documentElement.lang,document.visibilityState]");
        if(mode=="--choice")await ConnectionAudit(window,dpi);
        else if(mode=="--resume")await ResumeChecks(window,dpi);
        else if(mode=="--displays")await DisplayChecks(window,dpi);
        else if(mode=="--settings")await SettingsAudit(window,dpi);
        else if(mode=="--amounts")await AmountChecks(window,dpi);
        else if(mode=="--selection")await SelectionChecks(window,dpi);
        else if(mode=="--locations")await LocationChecks(window,dpi);
        else if(mode=="--contrast")await ContrastChecks();
        else if(mode=="--rollover")await RolloverChecks(window,dpi);
        else if(mode=="--itinerary")await ItineraryChecks(window,dpi);
        else if(mode=="--cursor")await CursorChecks(window,dpi);
        else if(mode=="--runs")await RunComparison(window,dpi);
        else if(mode=="--privacy")await ConcurrentViews(window,dpi);
        else if(mode=="--personal")await LocalPreferences(window,dpi);
        else if(mode=="--regional")await PublicGrid(window,dpi);
        else if(mode=="--features")await Features(window,dpi);
        else if(mode=="--controls")await ControlsR9(window,dpi);
        else if(mode=="--identity"){await About(window,dpi);await AcceptanceR8(window,dpi);}
        else if(mode=="--ux")await Experience(window,dpi);
        else if(mode=="--polar")await Polar();
        else if(mode=="--survey")await Survey();
        else if(mode=="--cart"){
            if(File.Exists(Path.Combine(output,"replay.txt")))await OfflineCart(view,output);
            else await Cart.Run(view,output);
        }
        else if(mode=="--pairs")await Pairs();
        else if(mode=="--oracle")await Oracle();
        else if(mode=="--bench"){
            await Js(@"(async()=>{
             const {benchmarkMap}=await import('./gpuBench.js'),{loadGrid}=await import('./grid-data.js');
             const grid=await loadGrid(new AbortController().signal);
             const holder=document.createElement('div');document.body.prepend(holder);
             holder.style.cssText='position:fixed;inset:0;z-index:200;width:960px;height:480px';
             const results=[];
             for(const backend of ['canvas','webgl2','webgl2','canvas'])results.push(await benchmarkMap(grid,{root:holder,ar:true,dark:true,width:960,height:480,frames:48,warmup:8,seed:4370,backend,allLayers:true}));
             holder.remove();window.bench=results
            })().catch(e=>window.bench={error:String(e).slice(0,130)})");
            await Check("bench ended","window.bench",500);
            await Read("bench","bench");
            await Check("map pairs","Array.isArray(bench)&&bench.length===4&&bench.every(r=>r.ok&&r.readMs.length===48&&r.flow.alphaHash===bench[0].flow.alphaHash&&r.flow.lit===bench[0].flow.lit)",1);
         }else if(mode=="--science"){
            await Visit("lab");
            await Check("lab is ready","document.querySelector('.lab-load') && document.querySelector('.lab-tools')");
            await Js("document.querySelector('.lab-load').click()");
            await Check("models ready","document.querySelector('.lab-spread')&&!document.querySelector('.lab-load').disabled",100);
            await Js("document.querySelector('.lab-spread').click();document.querySelector('.lab-spread-value')?.scrollIntoView({block:'center'})");
            await Check("max minus min","document.querySelector('.lab-spread-value')?.textContent.includes('max') && /[0-9]/.test(document.querySelector('.lab-spread-value').textContent)");
            await Read("spread","document.querySelector('.lab-spread-value').textContent");
            await Capture("spread");
            await Js("document.querySelector('.lab-tools').open=true;document.querySelector('.lab-ensemble').click()");
            await Check("plumes","document.querySelectorAll('.lab-plume path').length>=31",100);
            await Js("document.querySelector('.lab-plume').scrollIntoView({block:'center'})");
            await Capture("ensemble");
            await Js("document.querySelector('.lab-marine').click()");
            await Check("Marine Gulf","[...document.querySelectorAll('.lab-readings')].some(e=>e.children.length===7&&e.innerText.includes('ارتفاع الموج')&&/\\d/.test(e.innerText)) && !!document.querySelector('.lab-plume')",100);
            await Js("[...document.querySelectorAll('.lab-readings')].find(e=>e.innerText.includes('ارتفاع الموج')).scrollIntoView({block:'center'})");
            await Capture("sea");
            await Js("document.querySelector('.lab-trip').click();document.querySelector('.trip-submit').click()");
            await Check("four waypoints","document.querySelectorAll('.trip-card .trip-sample').length===4",100);
            await Js("document.querySelector('.trip-submit').scrollIntoView({block:'start'})");
            await Capture("trip");
        }else{
            await Visit("settings");
            await Js("document.querySelector('.quality-center').open=true");
            await Check("science limitations","document.querySelector('.quality-center')?.innerText.includes('80.48') && document.querySelector('.quality-center').innerText.includes('DATA_ACCURACY_GATE')");
            await Capture("quality");
            await Visit("map");
            await Check("original layers","document.querySelectorAll('.ex-layer option').length===17&&document.querySelector('.ex-map').width>0");
            await Js("document.querySelector('.atlas-mode').click()");
            await Check("global first run","document.querySelector('.atlas-view .ex-map')?.width>0 && document.querySelectorAll('.ex-layer option').length===5 && document.querySelector('.atlas-notice').innerText.includes('UTC')");
            await Read("world","[document.querySelector('.ex-value').innerText,document.querySelector('.ex-valid').innerText,document.querySelector('.ex-coords').innerText,document.querySelector('.ex-meta bdi').innerText]");
            await Set("ex-layer","c");
            await Js("document.querySelector('.atlas-head').scrollIntoView({block:'start'})");
            await Capture("world");
            const string fits="document.documentElement.scrollWidth<=document.documentElement.clientWidth+1";
            await Check("world size",fits);
            if(mode=="--chem"){
                await Set("atlas-region","A");
                await Check("independent aerosol renewal","document.querySelector('.ex-map')?.width>0 && document.querySelectorAll('.ex-layer option').length===3 && document.querySelector('.ex-source').innerText.includes('GEFS-Chem') && !document.querySelector('.ex-particles') && !document.querySelector('.ex-direction').textContent",840);
                await Js("document.querySelector('.ex-map').scrollIntoView({block:'center'})");
                foreach(string name in new[]{"dust","pm25","pm10"}){
                    await Set("ex-layer",name);
                    await Task.Delay(220);
                    await Check("aerosol "+name,"document.querySelector('.ex-value').innerText.includes('g/m³') && document.querySelector('.ex-meta bdi').innerText.includes('UTC') && document.querySelector('.ex-layer').value==='"+name+"'");
                    await Read(name,"[document.querySelector('.ex-coords').innerText,document.querySelector('.ex-valid').innerText,document.querySelector('.ex-meta bdi').innerText,document.querySelector('.ex-value').innerText,document.querySelector('.ex-source').innerText,document.querySelector('.ex-value').dataset.quality]");
                    await Capture(name);
                }
                await Visit("home");
                await Check("chemistry release","!document.querySelector('.ex-map')");
            }else if(mode=="--atlas"){
                await Set("atlas-region","R");
                await Task.Delay(5000);
                await Read("update","[document.querySelector('.atlas-status').textContent,document.querySelector('.atlas-level').disabled]");
                await Check("regional renewal","document.querySelector('.atlas-view .ex-map')?.width>0 && document.querySelector('.atlas-stats')?.textContent.includes('0.25°') && document.querySelectorAll('.atlas-stats bdi').length===6 && document.querySelector('.ex-value').innerText.endsWith('km/h')",800);
                await Read("region","[document.querySelector('.atlas-stats').textContent,document.querySelector('.ex-value').textContent,document.querySelector('.ex-valid').innerText,document.querySelector('.ex-coords').innerText,document.querySelector('.ex-meta bdi').innerText]");
                await Check("complete regional suite","document.querySelectorAll('.ex-layer option').length===15");
                var points=await Js(@"(()=>{
                  const select=document.querySelector('.ex-layer'),q=s=>document.querySelector(s)
                  return [...select.options].map(o=>{
                    select.value=o.value;select.dispatchEvent(new Event('change'))
                    return [o.value,o.textContent,q('.ex-value').innerText,q('.ex-value').dataset.quality,q('.ex-valid').innerText,q('.ex-coords').innerText,q('.ex-meta bdi').innerText]
                  })
                })()");
                File.WriteAllText(Path.Combine(folder,"regional-values.json"),points);
                await Set("ex-layer","pressure");
                await Capture("regional");
                await Set("atlas-region","W");
                await Set("atlas-level","850");
                await Check("upper air","document.querySelector('.atlas-view .ex-map')?.width>0 && document.querySelector('.ex-layer').textContent.includes('850 hPa') && document.querySelectorAll('.ex-layer option').length===4 && document.querySelector('.ex-value').innerText.endsWith('km/h')",850);
                await Read("upper","[document.querySelector('.atlas-stats').textContent,document.querySelector('.ex-value').textContent,document.querySelector('.ex-valid').innerText,document.querySelector('.ex-coords').innerText,document.querySelector('.ex-meta bdi').innerText]");
                await Capture("pressure850");
                await Visit("settings");
                await Js("document.querySelector('#extra .remove').click();document.querySelector('#accept').click()");
                await Task.Delay(800);
                await Js("(()=>{const r=indexedDB.open('weather-public-grids-v4');r.onsuccess=()=>{const h=r.result;const q=h.transaction('cache').objectStore('cache').count();q.onsuccess=()=>{window.recordsLeft=q.result;h.close()}}})()");
                await Check("erase public cycles","window.recordsLeft===0&&!Object.keys(localStorage).some(k=>k.startsWith('wi:2:'))");
            }else{
                await Js("document.querySelector('#lang').click()");
                window.ClientSize=new Size((int)(360*dpi),(int)(820*dpi));
                await Check("English world mobile",fits+" && document.dir==='ltr'&&innerWidth===360&&document.querySelector('.atlas-view .ex-map')?.width>0&&document.querySelector('.atlas-region')?.innerText.includes('World')");
                await Js("document.querySelector('.atlas-head').scrollIntoView({block:'start'})");
                await Capture("mobile-world");
                await Visit("home");
                await Check("release","!document.querySelector('canvas') && !document.querySelector('.atlas-view')");
            }
        }
        File.AppendAllText(log,"COMPLETE\n");
    }
}
