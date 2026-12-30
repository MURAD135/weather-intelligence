using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// Only the complete, canonical URI of a reviewed public QA request can be retained.
// The regression suite regenerates these pins from the production request builders.
// Unrecognized inputs and exhausted reservations never reach the response stream.
internal sealed class DiagnosticCapture {
    const string Baghdad="702974dd284a222781e03ff33be1df8cabb5ab4f4a10eb54feb5decbce02f343";
    const string BaghdadAir="634839c5ae5c1e1195692e2dcbd85c5e83552bd1dfbf506b1060f256ebed47f5";
    const string London="6c355318f1ec49991fe4c14e49c7c71c8ca724ff59986a5f1d4dbe5da03d0833";
    const string LondonAir="21086d9111b11688d77cccf7ef41492a6c504dc6e13e6cd98855910a926c8b97";
    const string North="27fc94de476d5a94537e123a3b02d4aa916aed00621e6ad6646eff1a3522063b";
    const string NorthAir="8b22bc174bf4183ac118a9946c4a6e72fbf7c916817704af3d26d22e8b725eab";
    const string South="94b604dc3b1abf27202d52864ecdd2d46899ac67d45fa661934908a5dc2762c7";
    const string SouthAir="a3cd25df7fd41e4ad0a6c146854668768e2f07988e0f5761b7e58000fa497477";
    const string Vertical="b62ce9df7a3abbbc3f3365277caca9c2caf2b429370df5b5354caf2ba979f6af";
    const string Ensemble="a81f0cebf44a207a0203c02dc5293b6a0c5f9b13433fcf1e455e13c4f48b61a2";
    const string Marine="32c54634be6628062b9beb43e64836f524539b5fc800091a08e9c3d4f9e0354e";
    const string Models="e2bb6d6c7521cfa79cc712b1a6a18cc15b6f2bcd4fadce498d4aa4dacfd92aab";
    const string Route="bc646c460fc1ee6247007fad5af5f3aa06dc519c1d31901acce4f00372430697";
    readonly System.Collections.Generic.Dictionary<string,int> remaining =
        new System.Collections.Generic.Dictionary<string,int>(StringComparer.Ordinal);
    int sequence;
    internal DiagnosticCapture(string mode) {
        switch(mode){
            case "--pairs": remaining.Add(Models,4); return;
            case "--survey":
                remaining.Add(Vertical,4); remaining.Add(Ensemble,4);
                remaining.Add(Marine,4); remaining.Add(Models,8); remaining.Add(Route,4);
                goto case "--features";
            case "--features":
                remaining.Add(London,1); remaining.Add(LondonAir,1);
                break;
            case "--polar":
                remaining.Add(North,1); remaining.Add(NorthAir,1);
                remaining.Add(South,1); remaining.Add(SouthAir,1);
                break;
            case "--controls": case "--oracle": break;
            default: return;
        }
        remaining.Add(Baghdad,1); remaining.Add(BaghdadAir,1);
    }
    internal int Reserve(string method,string address,int status) {
        if(method!="GET"||status!=200||String.IsNullOrEmpty(address)||address.Length>1152||
           !address.StartsWith("https://",StringComparison.Ordinal))return 0;
        foreach(char ch in address)if(ch<33||ch>126)return 0;
        string key;
        using(var digest=System.Security.Cryptography.SHA256.Create())
            key=BitConverter.ToString(digest.ComputeHash(System.Text.Encoding.ASCII.GetBytes(address))).Replace("-","").ToLowerInvariant();
        lock(remaining){
            int limit;
            if(!remaining.TryGetValue(key,out limit)||limit<=0)return 0;
            remaining[key]=limit-1;
            return ++sequence;
        }
    }
}

static partial class Probes {
    // Only used in an empty diagnostic profile with public locations. No headers or cookies.
    public static void Listen(CoreWebView2 web,string destination,string mode){
        var gate=new DiagnosticCapture(mode);
        web.WebResourceResponseReceived+=async(s,e)=>{
          try {
            var address=e.Request.Uri;
            int id=gate.Reserve(e.Request.Method,address,e.Response.StatusCode);
            if(id==0)return;
            long received=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            using(var stream=await e.Response.GetContentAsync()){
                if(stream==null)return;
                var b=new byte[524289];int n=0,k;
                // WebView2 COM streams may not implement reads at a non-zero array offset.
                var scratch=new byte[65536];
                while(n<b.Length&&(k=stream.Read(scratch,0,Math.Min(scratch.Length,b.Length-n)))>0){
                    Buffer.BlockCopy(scratch,0,b,n,k);
                    n+=k;
                }
                if(n<2||n==b.Length||(b[0]!='{'&&b[0]!='['))return;
                string f="public-"+id+".json";
                using(var a=new FileStream(Path.Combine(destination,f),FileMode.CreateNew))a.Write(b,0,n);
                File.AppendAllText(Path.Combine(destination,"sources.jsonl"),"{\"url\":"+Quote(address)+",\"at\":"+received+",\"file\":"+Quote(f)+"}\n");
            }
          } catch(Exception err){File.AppendAllText(Path.Combine(destination,"error.txt"),err.GetType().Name+"\n");}
        };
    }
    static async Task AcceptanceR8(System.Windows.Forms.Form window,double dpi){
        window.ClientSize=new Size((int)(1280*dpi),(int)(950*dpi));
        await Visit("home");
        if(await Js("document.documentElement.lang")!=Quote("ar"))await Js("document.querySelector('#lang').click()");
        await Js("document.querySelector('#graph [data-value=\"72\"]').click()");
        await Check("R8 full 72h","document.querySelectorAll('.cell').length===72&&document.querySelectorAll('.hour-wind').length===72&&document.querySelectorAll('#graph tbody tr').length===72");
        await Js("document.querySelector('.outlook-detail').open=true;document.querySelector('.outlook-detail').scrollIntoView({block:'center'})");
        await Capture("hours72");
        await Visit("settings");
        await Js("document.querySelector('.rule-card').scrollIntoView({block:'center'});document.querySelector('.watch-threshold').value='1';document.querySelector('.rule-form').requestSubmit()");
        await Check("R8 persisted watch","document.querySelector('.watch-result').textContent.includes('mm')&&JSON.parse(localStorage.getItem('wi:2:settings')).rules[0].limit===1");
        await Capture("watch");
        await Js("(()=>{const sel=[...document.querySelectorAll('.setting select')].find(x=>[...x.options].some(o=>o.value==='kt'));sel.value='kt';sel.dispatchEvent(new Event('change'))})()");
        await Visit("home");
        await Check("R8 watch visible","document.querySelector('.watch-banner')?.textContent.includes('mm')");
        await Check("R8 city wind knots","document.querySelector('#quick [data-field=wind]').innerText.includes('عقدة') && document.querySelector('.hour-wind').innerText.includes('عقدة')");
        await Visit("map");
        await Check("R8 map ready","document.querySelector('.ex-pin')&&document.querySelector('.ex-map').width>1");
        await Js("document.querySelector('.ex-pin').click();const m=document.querySelector('.ex-quality');m.value='1';m.dispatchEvent(new Event('change'));document.querySelector('.ex-map').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}))");
        await Check("R8 pinned value","document.querySelector('.ex-pair').textContent.includes('UTC')&&document.querySelector('.ex-quality').value==='1'&&document.querySelector('.ex-pin').getAttribute('aria-pressed')==='true'");
        await Js("document.querySelector('.ex-pair').scrollIntoView({block:'center'})");
        await Capture("pin");
        await Visit("lab");
        await Check("R8 lab ready","document.querySelector('.lab-load')");
        await Js("document.querySelector('.lab-load').click()");
        await Check("R8 humidity option","document.querySelector('.lab-field option[value=humidity]')",110);
        await Js("(()=>{const f=document.querySelector('.lab-field');f.value='humidity';f.dispatchEvent(new Event('change'));document.querySelector('.lab-products').scrollIntoView({block:'center'})})()");
        await Check("R8 humidity four models","[...document.querySelectorAll('.lab-model strong')].filter(n=>n.textContent.includes('%')&&/[0-9]/.test(n.textContent)).length===4");
        await Capture("models-humidity");
        await Visit("home");
    }
    static async Task Signature(System.Windows.Forms.Form window,double dpi){
        foreach(int width in new[]{1280,390,320,900,901,1160,1161}){
          bool narrow=width<=900;
          int height=narrow?844:950;
          window.ClientSize=new Size((int)(width*dpi),(int)(height*dpi));
          foreach(string theme in new[]{"light","dark"}){
            await Js("(()=>{let n=document.querySelector('#theme');n.value='"+theme+"';n.dispatchEvent(new Event('change'))})()");
            foreach(string lang in new[]{"ar","en"}){
              if(await Js("document.documentElement.lang")!=Quote(lang))await Js("document.querySelector('#lang').click()");
              string id=lang+"-"+theme+"-"+width;
                string credit=lang=="ar"?"حول التطبيق":"About";
                await Task.Delay(300);
                await Js(@"window.scrollTo(0,0);
                  window.noCredit=()=>!document.querySelector('#identity-page').open&&!document.querySelector('.mk-mark,.mk-picker,.id-owner,.maker')&&!/مراد عدنان|Murad Adnan|MURAD135|Mesopotamia Systems|R8|0\.4\.0/.test(document.body.innerText);
                  window.signButton=[...document.querySelectorAll('.app-about')].find(n=>n.offsetWidth);
                  window.mkAudit=()=>{
                    const b=signButton,n=b.querySelector('span'),r=b.getBoundingClientRect(),pos=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
                    const sidebar=!!b.closest('aside')
                    return {width:innerWidth,height:innerHeight,credit:b.textContent,lang:document.documentElement.lang,dir:document.dir,
                      theme:document.documentElement.dataset.theme,top:r.top,bottom:r.bottom,fit:document.body.scrollWidth<=innerWidth+1,
                      clear:noCredit()&&b.contains(pos)&&[...document.querySelectorAll('.app-about')].filter(x=>x.offsetWidth).length===1&&
                      r.left>=0&&r.right<=innerWidth+1&&r.top>0&&r.bottom<=innerHeight&&
                      b.scrollHeight<=b.clientHeight+1&&b.scrollWidth<=b.clientWidth+1&&n.scrollWidth<=n.clientWidth+1&&
                      b.getAttribute('aria-controls')==='identity-page'&&b.getAttribute('aria-haspopup')==='dialog'&&
                      (sidebar?r.bottom>=innerHeight-32&&r.top>=document.querySelector('.nav-scroll').getBoundingClientRect().bottom-6:
                        !!b.closest('footer')&&r.bottom<=document.querySelector('aside').getBoundingClientRect().top),
                      sidebar,scroll:scrollY,hit:b.contains(pos),dpr:devicePixelRatio,size:parseFloat(getComputedStyle(n).fontSize),button:b.offsetHeight,
                      ink:getComputedStyle(n).color,background:getComputedStyle(b.closest('aside')||document.body).backgroundColor}
                  }");
                await Check("private "+id,"window.noCredit()&&scrollY===0");
                bool capture=width==1280||width==390||width==320;
                if(capture)await Capture("home-"+id);
                if(narrow)await Js("window.scrollTo(0,document.body.scrollHeight)");
                await Task.Delay(100);
                await Read("layout "+id,"window.mkAudit()");
                await Check("visible "+id,"(()=>{const a=window.mkAudit();return a.clear&&a.fit&&a.sidebar==="+(narrow?"false":"true")+"&&a.credit==='"+credit+"'&&a.theme==='"+theme+"'&&a.lang==='"+lang+"'&&a.size>=14&&a.button>=44&&a.dir==='"+(lang=="ar"?"rtl":"ltr")+"'&&Math.abs(a.width-"+width+")<=1})()");
                if(narrow&&capture)await Capture("footer-"+id);
                await Js("signButton.focus();signButton.click()");
                await Check("profile "+id,@"(()=>{const d=document.querySelector('#identity-page'),text=d.innerText
                  return d.open&&document.activeElement.id==='identity-close'&&d.scrollWidth<=d.clientWidth+1&&
                    d.querySelector('.mk-other').getBoundingClientRect().bottom<innerHeight&&d.querySelectorAll('.mk-mark svg').length===1&&
                    !document.querySelector('.mk-option')&&d.contains(document.querySelector('.mk-mark'))&&
                    ['مراد عدنان خيون','Murad Adnan Khayoon','Mesopotamia Systems','MURAD135','R11a11','© 2026 Murad Adnan Khayoon',
                     document.dir==='rtl'?'المؤسس والمطوّر':'Founder & Developer'].every(v=>text.includes(v))&&
                     d.querySelector('a').href==='https://github.com/MURAD135'})()");
                if(capture)await Capture("profile-"+id);
                await Js("document.querySelector('#identity-close').click()");
                await Task.Delay(80);
                await Check("focus "+id,"document.activeElement===signButton&&noCredit()&&!document.querySelector('#identity-page').childElementCount");
                await Js("signButton.blur();window.scrollTo(0,0)");
            }
          }
        }
    }
    static async Task About(System.Windows.Forms.Form window,double dpi){
        await Signature(window,dpi);
        foreach(string display in new[]{"dark","light","narrow"}){
        bool narrow=display=="narrow";
        window.ClientSize=new Size((int)((narrow?390:1280)*dpi),(int)((narrow?844:950)*dpi));
        await Js("(()=>{let n=document.querySelector('#theme');n.value='"+(display=="dark"?"dark":"light")+"';n.dispatchEvent(new Event('change'))})()");
        foreach(string lang in new[]{"ar","en"}){
            if(await Js("document.documentElement.lang")!=Quote(lang))await Js("document.querySelector('#lang').click()");
            await Visit("settings");
            await Js("window.invoker=[...document.querySelectorAll('.app-about')].find(b=>b.offsetWidth);if(invoker.closest('footer'))window.scrollTo(0,document.body.scrollHeight);invoker.focus();invoker.click()");
            await Check("About "+lang,"document.querySelector('#identity-page').open&&document.activeElement.id==='identity-close'&&document.documentElement.lang==='"+lang+"'&&document.querySelector('#identity-page').innerText.includes('"+(lang=="ar"?"مراد عدنان خيون":"Murad Adnan Khayoon")+"')");
            await Js("document.querySelector('#identity-page details').open=true");
            await Check("modal fit "+lang+" "+display,"(()=>{const d=document.querySelector('#identity-page');return d.scrollWidth<=d.clientWidth+1&&d.offsetWidth<=innerWidth&&document.documentElement.dataset.theme==='"+(display=="dark"?"dark":"light")+"'})()");
            await Capture("about-"+lang+"-"+display);
            await Js("document.querySelector('.id-rights').scrollIntoView({block:'end'})");
            await Check("rights visible "+lang,"document.querySelector('.id-rights').getBoundingClientRect().bottom<=innerHeight+1");
            if(narrow)await Capture("rights-"+lang);
            await Read("viewport","[innerWidth,innerHeight,devicePixelRatio,document.documentElement.dataset.theme]");

            await Read(lang,"(()=>{const d=document.querySelector('#identity-page');return [d.innerText,d.scrollWidth,d.clientWidth,document.dir,d.querySelector('a').href,d.getAttribute('aria-labelledby')]})()");
            await Js("document.querySelector('#identity-close').click()");
            await Check("return focus "+lang,"document.activeElement===invoker&&!document.querySelector('#identity-page').open");
        }
    }
    }
    static async Task Experience(System.Windows.Forms.Form window,double dpi){
        foreach(string id in new[]{"ar-dark","en-light","ar-light-small","en-dark-small"}){
            bool small=id.EndsWith("small");
            window.ClientSize=new Size((int)((small?390:1280)*dpi),(int)((small?844:950)*dpi));
            await Visit("home");
            if(await Js("document.documentElement.lang")!=Quote(id.Substring(0,2)))await Js("document.querySelector('#lang').click()");
            await Js("(()=>{let n=document.querySelector('#theme');n.value='"+(id.Contains("dark")?"dark":"light")+"';n.dispatchEvent(new Event('change'))})()");
            await Js("(()=>{const q=document.querySelector('#query');q.focus();q.value='lon';q.dispatchEvent(new Event('input'));q.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))})()");
            await Check(id+" search","document.activeElement.matches('.local-place')&&document.activeElement.innerText.includes('Europe/London')");
            await Capture("search-"+id);
            await Js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
            await Check(id+" escape","document.activeElement.id==='query'&&document.querySelector('#results').hidden");
            await Visit("settings");
            await Js("document.querySelector('.quality-center').open=true");
            await Check(id+" archive","document.querySelector('.strict-count')?.innerText.includes('113')&&document.querySelector('.quality-counts').innerText.includes('164')&&document.body.scrollWidth<=innerWidth+1");
            await Js("document.querySelector('.quality-archive').scrollIntoView({block:'center',behavior:'instant'})");
            await Capture("archive-"+id);
            await Visit("map");
            await Check(id+" map","document.querySelector('.ex-map')?.width>0&&document.querySelector('.ex-jump')?.options.length>2");
            await Js("(()=>{let s=document.querySelector('.ex-jump');s.selectedIndex=1;s.dispatchEvent(new Event('change'));s.scrollIntoView({block:'center',behavior:'instant'});s=document.querySelector('.ex-layer');window.oldLayer=s.value;s.selectedIndex=(s.selectedIndex+1)%s.options.length;s.dispatchEvent(new Event('change'))})()");
            await Check(id+" switch","!document.querySelector('.ex-previous').disabled && document.querySelector('.ex-layer').value!==window.oldLayer");
            await Capture("map-"+id);
            await Js("document.querySelector('.ex-previous').click()");
            await Check(id+" restore","document.querySelector('.ex-layer').value===window.oldLayer&&document.body.scrollWidth<=innerWidth+1");
            await Read(id+" pin","[document.querySelector('.ex-coords').innerText,innerWidth,innerHeight,document.dir,document.documentElement.dataset.theme]");
            await Js("document.querySelector('.ex-particles').click()");
            await Check(id+" release","document.querySelector('.ex-flow').width===0&&document.querySelector('.ex-map').width>0");
            await Js("document.querySelector('.ex-particles').click()");
            await Check(id+" recover","document.querySelector('.ex-flow').width>0");
        }
    }
    static async Task Polar(){
        foreach(var place in new[]{"Longyearbyen","Antarctic"}){
        string prefix=place=="Antarctic"?"summer-":"";
        if(prefix!="")await Js("document.querySelector('#units').click()");
        await Visit("cities");
        await Js("[...document.querySelectorAll('.savedRow .location')].find(n=>n.innerText.includes('"+place+"')).click()");
        await Check("polar source","document.querySelector('#city').innerText.includes('"+place+"')&&document.querySelectorAll('.cell').length===24",130);
        foreach(string id in new[]{"ar-metric","en-metric","en-imperial","ar-imperial"}){
            if(id=="en-imperial")await Js("document.querySelector('#units').click()");
            else if(id!="ar-metric")await Js("document.querySelector('#lang').click()");
            await Visit("astro");
            await Check(id,"document.querySelector('.solar .notice') && document.querySelector('.solar .notice').checkVisibility({checkOpacity:true,checkVisibilityCSS:true})");
            await Js("document.querySelector('.solar .notice').scrollIntoView({block:'center',behavior:'instant'})");
            await Task.Delay(250);
            var result=await Js("(()=>{const n=document.querySelector('.solar .notice'),b=n.getBoundingClientRect();return {visible:b.height>0&&b.width>0&&b.top>=0&&b.bottom<=innerHeight&&document.visibilityState==='visible',text:n.innerText,header:document.querySelector('#extra .subhead').innerText,day:document.querySelector('#extra select').selectedOptions[0].innerText,unit:document.querySelector('#units').innerText,lang:document.documentElement.lang}})()");
            using(var writer=new StreamWriter(new FileStream(Path.Combine(folder,prefix+id+".json"),FileMode.CreateNew)))writer.Write(result);
            await Capture("polar-"+prefix+id);
            await Visit("home");
        }
    }
    }
    static async Task Survey(){
        foreach(string id in new[]{"ar-metric","en-metric","en-imperial","ar-imperial"}){
          if(id=="en-imperial")await Js("document.querySelector('#units').click()");
          else if(id!="ar-metric")await Js("document.querySelector('#lang').click()");
          await Js("window.surveyReady=false;window.err6=null");
          await Js(@"(async()=>{
const $=s=>document.querySelector(s),all=(s,n=document)=>[...n.querySelectorAll(s)]
const wait=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
const ready=async f=>{for(let i=0;i<130;i++){if(f()){await wait();return}await new Promise(r=>setTimeout(r,90))}throw Error('timeout '+f)}
const click=async s=>{$(s).click();await wait()}
const choose=async(s,k)=>{const n=$(s);n.value=k;n.dispatchEvent(new Event('change',{bubbles:true}));await wait()}
const page=async s=>click('[data-page='+s+']')
const visible=n=>{const b=n.getBoundingClientRect();return n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&b.width>0&&b.height>0&&b.top>=-1&&b.left>=-1&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1&&document.visibilityState==='visible'}
async function see(n){n.scrollIntoView({block:'center',inline:'center',behavior:'instant'});await wait();return visible(n)}
const cells=n=>all('tr',n).map(r=>all('th,td',r).map(x=>x.innerText))
const sample=async n=>({text:n.innerText,visible:await see(n)})
const graph=async n=>({visible:await see(n),html:n.outerHTML})
async function tab(n){let d=n.closest('details');if(d)d.open=true;await wait()
const a=n.rows[0],b=n.rows[n.rows.length-1]
return {rows:cells(n),first:await see(a.cells[0]),last:await see(b.cells[b.cells.length-1])}}
const o=window.r6={start:Date.now(),lang:document.documentElement.lang,dir:document.dir,unit:$('#units').innerText,errors:{}}
const section=async(key,f)=>{try{window.section=key;o[key]=await f()}catch(e){o.errors[key]=String(e)}}
await section('quality',async()=>{
 await page('settings');await click('.quality-center summary');await ready(()=>$('.quality-grid details'))
 all('.quality-grid details').forEach(d=>d.open=true);await wait()
 const items=all('.quality-grid p,.quality-grid section>div,.quality-grid summary').filter(n=>n.innerText.trim())
 const rows=[];for(const n of items)rows.push(await sample(n))
 return rows
})
await section('astro',async()=>{
 await page('astro')
 const items=[]
 for(const n of all('.solar .metrics>*,.lunar .metrics>*,.astroRow'))items.push(await sample(n))
 return {date:$('#extra select').value,label:$('#extra select').selectedOptions[0].text,items,view:$('#extra').innerText}
})
await section('cities',async()=>{
 await page('cities');if(!$('.compareStamp'))await click('.compare')
 await ready(()=>$('.compareStamp')&&$('.comparePlot .wx-field'))
 const series={},saved=[]
 for(const n of all('.savedRow small,.compareStamp'))saved.push(await sample(n))
 for(const opt of all('.comparePlot .wx-field option')){
   await choose('.comparePlot .wx-field',opt.value)
   const plot=await graph($('.comparePlot .wx-plot')),table=await tab($('.comparePlot table'))
   series[opt.value]={plot,table,unit:$('.comparePlot .wx-chart').innerText.split('\n').slice(0,5)}
 }
 return {saved,series}
})
await section('points',async()=>{
 await page('map');await click('.point-mode');const data={}
 for(const opt of all('.wx-layer option')){
  await choose('.wx-layer',opt.value)
  const station=[]
  for(const n of all('.wx-location'))station.push(await sample(n))
  data[opt.value]={station,time:$('.wx-stamp').innerText,markers:all('.wx-marker').map(n=>n.outerHTML),map:await see($('.wx-world')),legend:await sample($('.wx-legendbar'))}
 }
 return data
})
await page('lab');await ready(()=>$('.lab-stations'))
const at=async i=>{const v=$('.lab-time');v.value=i;v.dispatchEvent(new Event('input'));await wait();return $('.lab-stamp').innerText}
const readings=n=>all('bdi',n).map(k=>k.innerText)
await section('meteo',async()=>{
 const n=$('.lab-readings'),p=n.closest('section')
 return {time:await at(0),card:await sample(n),values:readings(n),plot:await graph(p.querySelector('svg[role=img]')),table:await tab(p.querySelector('table'))}
})
await section('stations',async()=>{
 await click('.lab-stations');await ready(()=>$('.st-site'))
 all('.st-site details').forEach(n=>n.open=true);await wait()
 const items=[]
 for(const n of all('.st-site')){
 const values=[];for(const v of all('bdi',n))values.push(await sample(v))
 items.push({text:n.innerText,values,table:cells(n)})}
 const times=await sample($('.st-times'));await click('.lab-stations')
 return {items,times}
})
$('.lab-tools').open=true
await section('upper',async()=>{
 await click('.lab-upper');await ready(()=>$('.lab-profile'))
 const out=[]
 for(const i of [0,6,23])out.push({time:await at(i),table:await tab($('.lab-profile')),caption:await sample($('.lab-caption'))})
 return {out,plot:await graph($('.lab-profile').closest('section').querySelector('svg[role=img]'))}
})
await section('ensemble',async()=>{
 await click('.lab-ensemble');await ready(()=>$('.lab-plume'))
 const rows={}
 for(const k of ['c','wind']){
 await choose('.lab-ensemble-field',k)
 const p=$('.lab-plume').closest('section')
 rows[k]={time:await at(0),values:await sample($('.lab-percentiles')),plot:await graph($('.lab-plume')),table:await tab(p.querySelector('table'))}
 }
 return rows
})
await section('marine',async()=>{
 await click('.lab-marine');const node=()=>all('.lab-readings').find(n=>n.children.length===7)
 await ready(node);const rows=[]
 for(const i of [0,6,23])rows.push({time:await at(i),card:await sample(node()),values:readings(node())})
 return {rows,plot:await graph(node().closest('section').querySelector('svg[role=img]'))}
})
await section('spread',async()=>{
 for(let i=0;i<2;i++){await click('.lab-load');await ready(()=>$('.lab-change')&&!$('.lab-load').disabled&&(i===0||!$('.lab-change').disabled))}
 const fields={}
 for(const k of ['c','wind','msl','precip','pop']){
  await choose('.lab-field',k);const rows={}
  for(const m of ['spread','difference','change']){
   await click('.lab-'+m);const v=$('.lab-spread-value')
   rows[m]={time:await at(0),value:await sample(v),plot:await graph(v.closest('section').querySelector('svg[role=img]'))}
  }
  fields[k]=rows
 }
 return fields
})
await section('trip',async()=>{
 await click('.lab-trip')
 const beforeRequest=Date.now()
 await click('.trip-submit');await ready(()=>$('.trip-results table'))
 const afterRequest=Date.now()
 const retrieval=$('.trip-planner > [role=status]').innerText
 const cards=[]
 for(const n of all('.trip-card'))cards.push(await sample(n))
 return {beforeRequest,afterRequest,retrieval,route:$('.trip-route textarea').value,start:$('.trip-departure input').value,speed:$('.trip-speed input').value,cards,table:await tab($('.trip-results table')),text:$('.trip-results').innerText}
})
o.end=Date.now()
window.surveyReady=true
})().catch(e=>window.err6=String(e))");
          await Check(id,"window.surveyReady||window.err6",500);
          await Read("progress","[window.section,window.err6,window.r6?.errors]");
          var result=await Js("window.r6");
          if(result=="null"||result.Length>8000000)throw new InvalidDataException();
          using(var writer=new StreamWriter(new FileStream(Path.Combine(folder,id+".json"),FileMode.CreateNew)))writer.Write(result);
          await Capture("survey-"+id);
          // A successful final section cannot cancel a recorded failure in an earlier one.
          await Check("all survey sections "+id,"window.surveyReady===true&&window.err6===null&&!!window.r6?.errors&&Object.keys(window.r6.errors).length===0",1);
          await Visit("home");
        }
        if(!File.Exists(Path.Combine(folder,"sources.jsonl"))||File.Exists(Path.Combine(folder,"error.txt")))throw new InvalidDataException();
    }
}
