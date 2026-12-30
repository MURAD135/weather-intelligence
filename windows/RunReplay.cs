using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;

// --runs --offline-corpus only. This fixture contains no executable text.
// Pin all 10 message bodies together with their NOAA receipts and metadata.
// Transfer base64 only. Never interpret data from an external source as script.
static partial class Probes {
    const string RunsSeal="999738d55ae21fc44a7d5204e5c7eb56cf03122304e7cebe2aa60a57ab15258e";
    const int RunsLength=4461299;
    static byte[] ReadRunPair(){
        var args=Environment.GetCommandLineArgs();
        var cwd=Directory.GetCurrentDirectory();
        var file=Path.Combine(cwd,"runs.pack");
        Guid id;
        if(args.Length!=3||(args[1]!="--runs"&&args[1]!="--selection")||args[2]!="--offline-corpus"||
            !Guid.TryParseExact(Path.GetFileName(folder),"N",out id)||
            Path.GetFullPath(folder)!=Path.GetFullPath(Path.Combine(cwd,"verification",id.ToString("N")))||
            !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("MATCH "+id.ToString("N")+" "+args[1]+"\nEMPTY STORAGE"))
            throw new InvalidDataException();
        foreach(var item in new[]{cwd,file,Path.Combine(cwd,"verification"),folder})
            if((File.GetAttributes(item)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
        using(var source=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read)){
            if(source.Length!=RunsLength)throw new InvalidDataException();
            byte[] data=new BinaryReader(source).ReadBytes(RunsLength);
            using(var sha=SHA256.Create()){
                string hash=BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").ToLowerInvariant();
                if(hash!=RunsSeal)throw new InvalidDataException();
            }
            return data;
        }
    }
    static async Task PutRuns(){
        var encoded=Convert.ToBase64String(ReadRunPair());
        await Js("window.runBytes16=''");
        for(int j=0;j<encoded.Length;j+=131072){
            if(v.CoreWebView2.Source!="https://weather.example/index.html")throw new InvalidDataException();
            await Js("void(window.runBytes16+='"+encoded.Substring(j,Math.Min(131072,encoded.Length-j))+"')");
        }
        await Js(@"(()=>{
          const pack=JSON.parse(atob(runBytes16))
          delete window.runBytes16
          if(pack.length!==2||pack.some(x=>x.length!==5))throw Error()
          window.installRuns16=async state=>{
            window.runReady16=null
            try{
              const [old,latest]=pack.map(group=>group.map(({data,...meta})=>({...meta,bytes:Uint8Array.fromBase64(data)})))
              if(state==='damaged')old[4].bytes[120]^=1
              await new Promise((resolve,reject)=>{
                const open=indexedDB.open('weather-public-grids-v4',1)
                open.onupgradeneeded=()=>open.result.createObjectStore('cache')
                open.onblocked=open.onerror=()=>reject(Error())
                open.onsuccess=()=>{
                  const db=open.result,t=db.transaction('cache','readwrite'),cache=t.objectStore('cache')
                  cache.put(latest,'active:R')
                  if(state==='missing')cache.delete('previous:R')
                  else cache.put(old,'previous:R')
                  t.oncomplete=()=>{db.close();resolve()}
                  t.onabort=()=>{db.close();reject(Error())}
                }
              })
              window.runReady16=state
            }catch{window.runReady16='failed'}
          }
          const text=(node,selector)=>node.querySelector(selector)?.textContent
          const shown=e=>{
            if(!e||document.visibilityState!=='visible'||!e.checkVisibility({checkVisibilityCSS:true}))return false
            const b=e.getBoundingClientRect()
            if(b.width<=0||b.height<=0||b.left<-.5||b.right>innerWidth+.5||b.top<-.5||b.bottom>innerHeight+.5)return false
            const top=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)
            return top===e||e.contains(top)
          }
          window.row16=k=>all11('.run-table tbody tr')[k]
          window.inView16=shown
          window.readChange16=(station,key,i)=>{
            const row=row16(i),go=row.querySelector('button')
            const parts=['prior','latest','delta'].map(k=>row.querySelector('.run-'+k))
            const data={station,requested:key,field:q11('.run-field').value,lang:document.documentElement.lang,
              dir:document.dir,theme:document.documentElement.dataset.theme,view:[innerWidth,innerHeight,devicePixelRatio],
              imperial:pref11().imperial,location:q11('.run-position').textContent,caption:text(document,'.run-table caption'),
              summary:q11('.run-result').textContent,source:q11('.atlas-stats bdi').textContent,
              help:q11('.run-help').textContent,heads:all11('.run-table thead th').map(e=>e.textContent),
              unitDir:q11('.run-table caption bdi')?.dir??'',unitText:q11('.run-table caption bdi')?.textContent??'',
              coverage:all11('.atlas-stats bdi')[1].textContent,historical:text(row,'th small')??'',
              labelTitle:go.title,descriptions:parts.map(e=>e.getAttribute('aria-description')),
              buttons:all11('#menu .nav-item').map(e=>[e.offsetWidth,e.offsetHeight]),
              pointControl:Boolean(q11('.ex-query')),
              runs:all11('.run-period').map(n=>({times:Array.from(n.querySelectorAll('bdi'),e=>e.textContent),
                name:text(n,'strong'),quality:n.dataset.quality})),
              utc:Number(row.dataset.utc),label:go.textContent,accessible:go.getAttribute('aria-label'),
              prior:parts[0].textContent,latest:parts[1].textContent,delta:parts[2].textContent,direction:parts[2].dataset.direction,
              at:new Date().toISOString(),classification:parts.map(e=>e.dataset.quality),
              visible:[go,...parts].every(shown),target:[go.getBoundingClientRect().width,go.getBoundingClientRect().height],
              overflow:[row,...parts,go,q11('.run-table')].some(e=>e.scrollWidth>e.clientWidth+1),
              paused:pref11().networkPaused&&q11('#refresh').disabled&&q11('.atlas-check').disabled}
            go.focus({preventScroll:true})
            data.focusable=document.activeElement===go
            go.click()
            data.sliderVisible=shown(q11('.ex-time'))
            data.markerAtClick=shown(q11('.ex-value'))
            data.mapInView=q11('.ex-map').getBoundingClientRect().bottom>0
            data.noticeLtr=all11('.atlas-notice bdi').map(e=>e.dir)
            window.currentRead16=data
          }
          // Independent screen probe at zoom 1. Use the known regional bounds
          // and the saved point, not a coordinate computed by the renderer.
          window.ring16=station=>{
            const map=q11('.ex-map'),box=map.getBoundingClientRect()
            const w=map.clientWidth,h=map.clientHeight
            const {lat,lon}=pref11().favorites.find(p=>p.name===station)
            const ratio=Math.cos(32*Math.PI/180)
            const sx=Math.max(w/32,h*ratio/24),sy=sx/ratio
            const px=Math.max(w-(62-lon)*sx,Math.min(w/2,(lon-30)*sx))
            const py=Math.max(h-(lat-20)*sy,Math.min(h/2,(44-lat)*sy))
            const x=box.left+px,y=box.top+py
            const [a,b]=[Math.floor(px*map.width/w),Math.floor(py*map.height/h)]
            const rgba=Array.from(map.getContext('2d').getImageData(a,b,1,1).data)
            const unobscured=[[x,y],[x-12,y],[x+12,y],[x,y-12],[x,y+12]]
              .every(([left,top])=>document.elementFromPoint(left,top)===map)
            return {x,y,lat,lon,local:[px,py],origin:[box.left,box.top],size:[w,h],backing:[map.width,map.height],
              pixel:[a,b],unobscured,rgba,seen:unobscured&&rgba.every((n,i)=>Math.abs(n-[255,188,80,255][i])<=2)}
          }
          window.marker16=()=>{
            const r=window.currentRead16,slider=q11('.ex-time'),e=q11('.ex-value')
            r.probe=ring16(r.station)
            r.map={field:q11('.ex-layer').value,valid:q11('.ex-valid').textContent,run:q11('.ex-meta bdi').textContent,
               spoken:slider.getAttribute('aria-valuetext'),focused:document.activeElement===slider,
               step:slider.valueAsNumber,source:q11('.ex-source bdi').textContent,coords:q11('.ex-coords').textContent,
               value:e.textContent,quality:e.dataset.quality,visible:shown(e),at:new Date().toISOString(),
               selected:all11('.run-choose[aria-current=time]').map(b=>Number(b.closest('tr').dataset.utc))}
            return r
          }
          installRuns16('verified')
        })()");
        await Check("first two runs in disposable IndexedDB","window.runReady16==='verified'&&pref11().networkPaused");
    }
    static async Task OpenRunAtlas(){
        await Js("q11('#welcome .offline-map').click()");
        await Check("local saved profile only","q11('.atlas-mode')&&q11('#refresh').disabled");
        await Js("q11('.atlas-mode').click()");
        await Check("ordinary world selector has no regional history","q11('.atlas-region')?.value==='W'&&q11('.ex-value')&&q11('.atlas-check').disabled&&!q11('.run-history')");
        await Set("atlas-region","R");
        await Check("regional comparison closed initially","q11('.atlas-region').value==='R'&&q11('.run-history')&&!q11('.run-history').open&&!q11('.run-choose')&&q11('.ex-value')&&q11('.ex-time').max==='12'&&q11('.atlas-check').disabled");
    }
    static async Task ShowRuns(){
        await Js("q11('.run-history summary').click()");
        await Check("exact three common hours","q11('.run-history').open&&all11('.run-choose').length===3&&all11('.run-period').length===2");
    }
    static async Task RunComparison(Form window,double dpi){
        var trace=Path.Combine(folder,"replay.txt");
        if(File.ReadAllLines(trace).Length!=2||!File.ReadAllText(trace).StartsWith("ARCHIVED NOAA REGIONAL / no transport / no clock override\n"))
            throw new InvalidDataException();
        await ToolsR11();
        await PutRuns();
        File.AppendAllText(trace,"SHA256 "+RunsSeal+"\n");
        string original=File.ReadAllText(trace);
        var names=new[]{"ORBI","ORER","ORMM","OMDB","OJAI"};
        var output=Path.Combine(folder,"run-display.jsonl");
        int count=0;
        for(int mode=0;mode<4;mode++){
            int width=new[]{1280,360,800,320}[mode],height=new[]{950,840,1000,810}[mode];
            string lang=(mode==0||mode==3)?"ar":"en",units=mode<2?"metric":"imperial",theme=(mode==0||mode==1)?"dark":"light";
            string suffix=lang+"-"+units+"-"+theme;
            window.ClientSize=new Size((int)(width*dpi),(int)(height*dpi));
            if(mode==1||mode==3)await Js("q11('#lang').click()");
            if(mode==2)await Js("q11('#units').click()");
            await Js("set11('#theme','"+theme+"')");
            await Check("mode "+suffix,"innerWidth==="+width+"&&document.documentElement.lang==='"+lang+"'&&document.documentElement.dataset.theme==='"+theme+"'&&pref11().networkPaused&&Boolean(pref11().imperial)==="+(mode<2?"false":"true"));
            await OpenRunAtlas();
            await ShowRuns();
            for(int j=0;j<names.Length;j++){
                string station=names[j];
                await Check("station "+station,"q11('.ex-jump').options["+(j+1)+"].text==='"+station+"'");
                await Set("ex-jump",j.ToString());
                foreach(var key in new[]{"c","wind"}){
                    await Set("run-field",key);
                    await Check("aligned map and comparison "+station+" "+key,
                      "q11('.run-field')?.value==='"+key+"'&&all11('.run-choose').length===3&&q11('.ex-coords').textContent===q11('.run-position').textContent");
                    if(j==0){
                        await Js("q11('.run-history').scrollIntoView({block:'center',behavior:'instant'})");
                        await Read("fit "+suffix+" "+key,"[fit11(),innerWidth,document.documentElement.scrollWidth,all11('.run-choose').map(x=>[x.clientWidth,x.scrollWidth]),q11('.run-history').offsetHeight]");
                        await Check("fits "+suffix+" "+key,"fit11()&&q11('.run-history').scrollWidth<=q11('.run-history').clientWidth+1&&all11('.run-choose').every(b=>b.offsetHeight>=48&&b.offsetWidth>=48)");
                        await Capture("changes-"+suffix+"-"+key);
                    }
                    for(int k=0;k<3;k++){
                        await Js("row16("+k+").scrollIntoView({block:'center',behavior:'instant'})");
                        await Task.Delay(45);
                        await Js("readChange16('"+station+"','"+key+"',"+k+")");
                        await Task.Delay(80);
                        // Observe the product's scroll and focus. Do not center the control for it.
                        await Task.Delay(45);
                        var row=await Js("marker16()");
                        if(row==null||!row.StartsWith("{")||!row.EndsWith("}"))throw new InvalidDataException();
                        File.AppendAllText(output,row+"\n");count++;
                        await Check("linked "+suffix+" "+station+" "+key+" "+k,
                          @"(()=>{const r=currentRead16,m=r.map;
                             return r.visible&&r.paused&&r.focusable&&!r.overflow&&r.field===r.requested&&m.field===r.requested&&
                                    r.probe.seen&&!r.pointControl&&r.sliderVisible&&r.markerAtClick&&r.mapInView&&r.noticeLtr.join()==='ltr,ltr'&&
                                    r.buttons.length===8&&r.buttons.every(([w,h])=>w>=48&&h>=48)&&
                                    r.unitDir==='ltr'&&r.unitText&&m.value.endsWith(' '+r.unitText)&&r.labelTitle===m.valid&&
                                    m.visible&&m.focused&&m.value.startsWith(r.latest+' ')&&r.latest!=='—'&&
                                    m.coords===r.location&&m.spoken.startsWith(m.valid)&&m.selected.length===1&&m.selected[0]===r.utc&&
                                    new Date(r.utc).toISOString().slice(0,16).replace('T',' ')+' UTC'===m.valid})()",1);
                        if(j==0&&k==0&&key=="c"){
                            await Check("focus unobscured "+suffix,"inView16(q11('.ex-time'))&&inView16(q11('.ex-value'))",1);
                            await Capture("selected-"+suffix);
                        }
                    }
                }
            }
            await Js("q11('.run-history summary').click()");
            await Check("dismiss releases prior values","!q11('.run-history').open&&!q11('.run-table')&&!q11('.run-result').hasAttribute('data-quality')");
            if(mode==0){
                foreach(var state in new[]{"missing","damaged","verified"}){
                    await Js("installRuns16('"+state+"')");
                    await Check("profile state "+state,"runReady16==='"+state+"'");
                    if(state=="verified"){await ShowRuns();break;}
                    await Js("q11('.run-history summary').click()");
                    await Check(state=="missing"?"no history on first download":"no history after damage",
                        "q11('.run-history').open&&q11('.run-result').dataset.quality==='Unavailable'&&!q11('.run-table')&&q11('.run-result').textContent.includes('"+
                        (state=="missing"?"تظهر الفروق":"تعذّر التحقق")+"')&&q11('.ex-value').textContent!=='—'");
                    await Js("q11('.run-history').scrollIntoView({block:'center'})");
                    await Capture("history-"+state);
                    await Js("q11('.run-history summary').click()");
                    await Check("empty explanation released","!q11('.run-history').open&&q11('.run-result').textContent===''");
                }
            }
            await Visit("home");
            await Check("dispose comparison "+suffix,"!q11('.run-history')&&!q11('canvas')&&q11('#welcome .offline-map')&&pref11().networkPaused");
        }
        await Task.Delay(400);
        if(count!=120||original!=File.ReadAllText(trace))throw new InvalidDataException();
        File.AppendAllText(log,"PASS 120 linked forecast-change samples with zero attempted provider calls\n");
    }
}
