using System;
using System.IO;
using System.Drawing;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;

// Fixed, opt-in self-check. No remote debugging port or user profile access.
static class Verification
{
    // Only process IDs belonging to the opt-in test profile and this host.
    static long[] Resources(WebView2 view,out string identity)
    {
        var set=new System.Collections.Generic.List<string>();
        long bytes=0, ticks=0, count=0;
        var ids=new System.Collections.Generic.HashSet<int>();
        ids.Add(Process.GetCurrentProcess().Id);
        foreach(var info in view.CoreWebView2.Environment.GetProcessInfos()) ids.Add(info.ProcessId);
        foreach(int id in ids) {
            try {
                using (var p=Process.GetProcessById(id)){
                    set.Add(id+"/"+p.StartTime.Ticks);
                    bytes+=p.PrivateMemorySize64;
                    ticks+=p.TotalProcessorTime.Ticks;
                    count++;
                }
            } catch(ArgumentException) { } catch(InvalidOperationException) { }
        }
        set.Sort();identity=String.Join(",",set);
        return new long[]{count,bytes,ticks};
    }
    static async Task Sample(WebView2 view,string folder)
    {
        string before,after;
        var input=Resources(view,out before);
        var timer=Stopwatch.StartNew();
        await Task.Delay(5200);
        var output=Resources(view,out after);
        double cpu=(output[2]-input[2])*100.0/timer.Elapsed.Ticks/Environment.ProcessorCount;
        if(before!=after || cpu<0)cpu=Double.NaN;
        string result=String.Format(System.Globalization.CultureInfo.InvariantCulture,
            "Idle sample {0} ms | processes {1}/{2} | private bytes {3}/{4} | CPU {5:0.000}% of machine | logical CPUs {6}\n",
            timer.ElapsedMilliseconds,input[0],output[0],input[1],output[1],cpu,Environment.ProcessorCount);
        File.AppendAllText(Path.Combine(folder,"check.txt"),result);
    }
    static async Task Require(WebView2 view, string folder, string name, string expression)
    {
        for (int i=0; i<100; i++) {
            if (await view.ExecuteScriptAsync("Boolean(" + expression + ")") == "true") {
                File.AppendAllText(Path.Combine(folder,"check.txt"),"PASS "+name+"\n");
                return;
            }
            await Task.Delay(150);
        }
        File.AppendAllText(Path.Combine(folder,"check.txt"), "FAIL "+name+"\n");
        await Capture(view,folder,"failure");
        throw new InvalidOperationException();
    }
    static async Task Capture(WebView2 view, string folder, string name)
    {
        await Task.Delay(350);
        using (var stream=File.Create(Path.Combine(folder,name+".png")))
            await view.CoreWebView2.CapturePreviewAsync(Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat.Png,stream);
    }
    public static async Task Run(Form window, WebView2 view, string folder, Stopwatch watch, OfflineReplay replay)
    {
        var web = view.CoreWebView2;
        File.WriteAllText(Path.Combine(folder,"check.txt"),"Runtime "+web.Environment.BrowserVersionString+"\n");
        await Require(view,folder,"Baghdad","!document.getElementById('report').hidden && document.querySelectorAll('.cell').length===24 && document.querySelectorAll('.day').length===7 && document.querySelector('#degree').innerText.includes('°C') && document.querySelector('#city').innerText.includes('بغداد')");
        File.AppendAllText(Path.Combine(folder,"check.txt"),"Form to validated report ms "+watch.ElapsedMilliseconds+"\n");
        const string fit = "document.documentElement.scrollWidth<=innerWidth";
        double dpi = Double.Parse(await view.ExecuteScriptAsync("devicePixelRatio"),System.Globalization.CultureInfo.InvariantCulture);
        window.ClientSize=new Size((int)(1280*dpi),(int)(950*dpi));
        await Task.Delay(350);
        const string button = " && document.querySelector('#go').offsetHeight<=48";
        await Require(view,folder,"desktop fits",fit+" && document.dir==='rtl' && innerWidth>=1150"+button);
        await view.ExecuteScriptAsync("const initialTheme=document.querySelector('#theme'); initialTheme.value='light';initialTheme.dispatchEvent(new Event('change'))");
        await Task.Delay(3500);
        File.AppendAllText(Path.Combine(folder,"check.txt"),"Before screenshots\n");
        await Sample(view,folder);
        await Capture(view,folder,"baghdad");
        File.AppendAllText(Path.Combine(folder,"check.txt"),"After screenshot\n");
        await Sample(view,folder);
        await Require(view,folder,"initial network pair","performance.getEntriesByType('resource').filter(r=>r.initiatorType==='fetch').length===2");
        await Require(view,folder,"local font and chart ready","document.fonts.check('16px Vazirmatn') && document.querySelectorAll('.wx-point').length>=24 && document.querySelectorAll('.wx-table tbody tr').length===24 && !!document.querySelector('.insight')");
        await view.ExecuteScriptAsync("document.querySelector('#star').click();document.querySelector('#graph [data-value=\"48\"]').click();document.querySelector('#dayPick [data-value=\"10\"]').click()");
        await Require(view,folder,"48 hours and 10 days","document.querySelectorAll('.cell').length===48 && document.querySelectorAll('.day').length===10 && document.querySelectorAll('.wx-table tbody tr').length===48");
        await view.ExecuteScriptAsync("document.querySelector('#dayPick [data-value=\"14\"]').click();document.querySelector('.day').click();document.querySelector('.wx-zoom').click()");
        await Require(view,folder,"14 days expanded and zoom","document.querySelectorAll('.day').length===14 && document.querySelector('.dailyInfo') && document.querySelector('.wx-zoom').getAttribute('aria-pressed')==='true'");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=charts]').click();document.querySelector('[data-value=daily]').click()");
        await Require(view,folder,"daily high low","document.querySelectorAll('.wx-legend').length===2 && document.querySelectorAll('.wx-table tbody tr').length===14");
        await Capture(view,folder,"daily");
        await view.ExecuteScriptAsync("document.querySelector('[data-value=weather]').click();document.querySelector('.wx-table summary').click();var step=document.querySelector('.wx-step');step.value=10;step.dispatchEvent(new Event('input'))");
        await Require(view,folder,"chart slider and table","document.querySelector('.wx-table').open && document.querySelector('.wx-step').value==='10' && document.querySelector('.wx-stamp').textContent.length>3");
        await Capture(view,folder,"hourly");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=air]').click()");
        await Require(view,folder,"CAMS and dust","document.querySelector('.airNumber')?.innerText.match(/^[0-9]+$/) && document.querySelectorAll('#extra .metric').length===7 && document.querySelectorAll('.wx-field option').length===8");
        await view.ExecuteScriptAsync("var dust=document.querySelector('.wx-field');dust.value='dust';dust.dispatchEvent(new Event('change'))");
        await Require(view,folder,"dust series","document.querySelectorAll('.wx-table tbody tr').length===48 && document.querySelector('.wx-number')?.textContent.match(/[0-9]/)");
        await Capture(view,folder,"air");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=astro]').click()");
        await Require(view,folder,"astronomy","document.querySelectorAll('.astroRow').length===6 && document.querySelector('.lunar').innerText.includes('%')");
        await Capture(view,folder,"astronomy");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=home]').click();document.querySelector('#graph [data-value=\"24\"]').click();document.querySelector('#dayPick [data-value=\"7\"]').click()");
        await view.ExecuteScriptAsync("document.querySelector('#lang').click(); document.querySelector('#units').click(); const sel=document.querySelector('#theme');sel.value='dark';sel.dispatchEvent(new Event('change'))");
        await Require(view,folder,"English dark imperial","document.dir==='ltr' && document.querySelector('#degree').innerText.includes('°F') && document.documentElement.dataset.theme==='dark'");
        await Capture(view,folder,"english");
        await view.ExecuteScriptAsync("var pressure=document.querySelector('.wx-field');pressure.value='msl';pressure.dispatchEvent(new Event('change'))");
        await Require(view,folder,"imperial pressure and no rerender fetch","document.querySelector('.wx-unit').innerText==='inHg' && document.querySelector('.wx-number').textContent.match(/^[0-9]+[.][0-9]{2}$/) && performance.getEntriesByType('resource').filter(r=>r.initiatorType==='fetch').length===2");
        await view.ExecuteScriptAsync("document.querySelector('#query').value='Tokyo';document.querySelector('#go').click()");
        await Require(view,folder,"Tokyo search","document.querySelector('#results button')?.innerText.includes('Asia/Tokyo')");
        await view.ExecuteScriptAsync("document.querySelector('#results button').click()");
        await Require(view,folder,"Tokyo loaded","document.querySelector('#zone').innerText.includes('Asia/Tokyo') && !document.querySelector('#report').hidden");
        window.ClientSize=new Size((int)(360*dpi),(int)(820*dpi));
        await Task.Delay(350);
        await Require(view,folder,"narrow viewport",fit+" && innerWidth<=360 && innerWidth>=340"+button);
        await Capture(view,folder,"narrow");
        await Require(view,folder,"all mobile navigation visible","[...document.querySelectorAll('.nav-item')].length===8 && [...document.querySelectorAll('.nav-item')].every(b=>b.getBoundingClientRect().left>=0 && b.getBoundingClientRect().right<=innerWidth && b.scrollWidth<=b.offsetWidth+1)");
        if(replay!=null)replay.Disconnected=true;
        await web.CallDevToolsProtocolMethodAsync("Network.enable","{}");
        await web.CallDevToolsProtocolMethodAsync("Network.emulateNetworkConditions","{\"offline\":true,\"latency\":0,\"downloadThroughput\":0,\"uploadThroughput\":0}");
        web.Reload();
        await Require(view,folder,"offline reload and preferences","document.querySelector('#status')?.innerText.includes('Saved snapshot') && document.documentElement.dataset.theme==='dark' && document.querySelector('#degree').innerText.includes('°F') && document.querySelector('#zone').innerText.includes('Asia/Tokyo')");
        await Require(view,folder,"favorite restored","document.querySelector('#pins .pin')?.innerText.includes('Baghdad')");
        await view.ExecuteScriptAsync("document.querySelector('#refresh').click()");
        await Require(view,folder,"offline forced refresh","document.querySelector('#status').innerText.includes('Connection failed') && !document.querySelector('#report').hidden");
        await view.ExecuteScriptAsync("document.querySelector('#lang').click()");
        await Require(view,folder,"narrow Arabic",fit+" && document.dir==='rtl'"+button);
        await Capture(view,folder,"offline");
        await Require(view,folder,"Tokyo cache key present","Object.keys(localStorage).some(k=>k.startsWith('wi:2:open-meteo-v2:')&&k.endsWith('/Asia/Tokyo'))");
        await view.ExecuteScriptAsync("localStorage.setItem(Object.keys(localStorage).find(k=>k.startsWith('wi:2:open-meteo-v2:')&&k.endsWith('/Asia/Tokyo')),'{')");
        web.Reload();
        await Require(view,folder,"corrupt cache while offline","document.querySelector('#status')?.innerText.includes('تعذر الاتصال') && document.querySelector('#report').hidden && document.querySelector('#degree').innerText===''");
        await Capture(view,folder,"missing");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=map]').click()");
        await Require(view,folder,"offline local grid without city snapshot",fit+" && document.querySelector('.ex-map')?.width>200 && !document.querySelector('.point-mode')?.disabled");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=home]').click()");
        if(replay!=null)replay.Disconnected=false;
        await web.CallDevToolsProtocolMethodAsync("Network.emulateNetworkConditions","{\"offline\":false,\"latency\":0,\"downloadThroughput\":-1,\"uploadThroughput\":-1}");
        await view.ExecuteScriptAsync("document.querySelector('#refresh').click()");
        await Require(view,folder,"network recovery","!document.querySelector('#report').hidden && document.querySelector('#zone').innerText.includes('Asia/Tokyo') && document.querySelectorAll('.cell').length===24");
        await view.ExecuteScriptAsync("document.querySelector('#query').value='اربيل';document.querySelector('#go').click()");
        await Require(view,folder,"Arabic search","document.querySelector('#results button')?.innerText.includes('أربيل')");
        await view.ExecuteScriptAsync("document.querySelector('#results button').click()");
        await Require(view,folder,"switch to Erbil","document.querySelector('#city').innerText.includes('أربيل') && document.querySelector('#zone').innerText.includes('Asia/Baghdad') && !document.querySelector('#report').hidden");
        await view.ExecuteScriptAsync("document.querySelector('#next').click()");
        await Require(view,folder,"RTL hours scroll","document.querySelector('#hours').scrollLeft<0");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=charts]').click()");
        await Require(view,folder,"mobile chart",fit+" && document.querySelectorAll('.wx-point').length>=24");
        await Capture(view,folder,"mobile-chart");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=map]').click()");
        await Require(view,folder,"mobile regional grid",fit+" && document.querySelector('.ex-map')?.width>200 && document.querySelector('.point-mode')");
        await Capture(view,folder,"mobile-grid");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=lab]').click()");
        await Require(view,folder,"mobile lab",fit+" && document.querySelector('.lab-meteogram')");
        await Capture(view,folder,"mobile-lab");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=map]').click();document.querySelector('.point-mode').click()");
        await Require(view,folder,"mobile map",fit+" && document.querySelector('.wx-world') && document.querySelectorAll('.wx-layer option').length===9");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=home]').click();document.querySelector('#star').click();document.querySelector('[data-page=cities]').click()");
        await Require(view,folder,"mobile favorites",fit+" && document.querySelectorAll('.savedRow').length===2");
        await view.ExecuteScriptAsync("document.querySelectorAll('.savedRow .move')[1].click()");
        await Require(view,folder,"favorite reordered","document.querySelector('.savedRow').innerText.includes('أربيل')");
        await view.ExecuteScriptAsync("document.querySelector('.compare').click()");
        await Require(view,folder,"two cities matching time","document.querySelectorAll('.wx-legend').length===2 && document.querySelector('.wx-table tbody tr')?.querySelectorAll('td').length===2");
        await view.ExecuteScriptAsync("document.querySelector('.wx-table summary').click()");
        File.AppendAllText(Path.Combine(folder,"check.txt"),"Comparison "+await view.ExecuteScriptAsync("[...document.querySelectorAll('.wx-table tbody tr:first-child td')].map(c=>[c.innerText,c.textContent])")+"\n");
        await Require(view,folder,"finite comparison pair","document.querySelector('.wx-table').open && [...document.querySelectorAll('.wx-table tbody tr:first-child td')].every((c,i)=>c.innerText.trim()!=='' && Number.isFinite(+c.innerText) && c.innerText.trim()===document.querySelectorAll('.wx-number')[i].textContent)");
        await view.ExecuteScriptAsync("document.querySelector('.wx-table summary').click()");
        window.ClientSize=new Size((int)(1280*dpi),(int)(950*dpi));
        await Task.Delay(450);
        await Capture(view,folder,"comparison");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=map]').click();document.querySelector('.point-mode').click();var layer=document.querySelector('.wx-layer');layer.value='wind';layer.dispatchEvent(new Event('change'));document.querySelector('.wx-map-in').click();var track=document.querySelector('.wx-map-time');window.beforeMove=document.querySelector('.wx-stamp').textContent;track.value=9;track.dispatchEvent(new Event('input'))");
        await Require(view,folder,"map timeline",fit+" && document.querySelector('.wx-map-time').value==='9' && document.querySelectorAll('.wx-marker').length>=1");
        await Require(view,folder,"map time changed and separate readings","document.querySelector('.wx-stamp').textContent!==window.beforeMove && document.querySelectorAll('.wx-marker .wx-value').length===2 && [...document.querySelectorAll('.wx-marker .wx-value')].every(t=>t.textContent.match(/[0-9]/)) && (function(){let [a,b]=[...document.querySelectorAll('.wx-marker')].map(n=>n.getBoundingClientRect());return a.height>0&&b.height>0 && a.bottom<b.top && a.top>document.querySelector('.wx-world').getBoundingClientRect().top && b.bottom<document.querySelector('.wx-world').getBoundingClientRect().bottom})()");
        await Capture(view,folder,"map");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=cities]').click();document.querySelector('.savedRow .remove').click()");
        await Require(view,folder,"favorite removed","document.querySelectorAll('.savedRow').length===1 && document.querySelector('.savedRow').innerText.includes('بغداد')");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=settings]').click();document.querySelector('.checks input').click();document.querySelector('.move:not(:disabled)').click()");
        await Require(view,folder,"settings persisted","JSON.parse(localStorage['wi:2:settings']).hide.includes('feels') && JSON.parse(localStorage['wi:2:settings']).order[1]==='hours'");
        await Capture(view,folder,"settings");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=home]').click();window.frameTimes=[];let prior=0;function sample(t){if(prior)frameTimes.push(t-prior);prior=t;scrollTo(0,frameTimes.length*5);if(frameTimes.length<100)requestAnimationFrame(sample)};requestAnimationFrame(sample)");
        await Require(view,folder,"100 animation frame intervals","window.frameTimes?.length===100 && scrollY>0");
        File.AppendAllText(Path.Combine(folder,"check.txt"),"Scroll frames "+await view.ExecuteScriptAsync("frameTimes.map(x=>+x.toFixed(2))")+"\n");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=charts]').click()");
        await Task.Delay(500);
        string log=Path.Combine(folder,"check.txt");
        for(int lap=0;lap<4;lap++){
            await web.CallDevToolsProtocolMethodAsync("HeapProfiler.collectGarbage","{}");
            File.AppendAllText(log,"Heap "+lap+" "+await web.CallDevToolsProtocolMethodAsync("Runtime.getHeapUsage","{}")+" DOM "+await web.CallDevToolsProtocolMethodAsync("Memory.getDOMCounters","{}")+"\n");
            if(lap==3)break;
            File.AppendAllText(log,"Chart switches ms "+await view.ExecuteScriptAsync("Array.from({length:10},(_,i)=>{const start=performance.now();const f=document.querySelector('.wx-field');f.value=i%2?'c':'wind';f.dispatchEvent(new Event('change'));document.querySelector('.wx-plot').getBoundingClientRect();return +(performance.now()-start).toFixed(2)})")+"\n");
            await Task.Delay(500);
        }
        await Require(view,folder,"30 switches preserve single chart","document.querySelectorAll('.wx-plot').length===1 && document.querySelectorAll('.wx-point').length===48");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=cities]').click();var coordinate=document.querySelector('.coord input');coordinate.value='٣٣٫٣٤، ٤٤٫٤٠';document.querySelector('.coord button').click()");
        await Require(view,folder,"Arabic coordinate entry","document.querySelector('#city')?.innerText.includes('33.3400, 44.4000') && document.querySelector('#zone').innerText.includes('Asia/Baghdad') && !document.querySelector('#report').hidden");
        await Require(view,folder,"air settled after coordinates","document.querySelector('#airPeek .airNumber')?.innerText.match(/[0-9]/)");
        await view.ExecuteScriptAsync("document.querySelector('#units').click();document.querySelector('[data-page=map]').click()");
        await Require(view,folder,"regional grid and controls",fit+" && document.querySelector('.point-mode') && document.querySelector('.ex-map')?.width>300 && document.querySelectorAll('.ex-layer option').length===17 && document.querySelector('.ex-time').max==='36' && /[0-9]/.test(document.querySelector('.ex-value').textContent)");
        await Task.Delay(950);
        await Capture(view,folder,"explorer");
        await view.ExecuteScriptAsync("window.flowBefore=document.querySelector('.ex-flow').toDataURL();window.exTime=document.querySelector('.ex-valid').innerText;document.querySelector('.ex-play').click()");
        await Require(view,folder,"playback changes validity and wind trails","window.exTime!==document.querySelector('.ex-valid').innerText && document.querySelector('.ex-flow').toDataURL()!==window.flowBefore");
        await view.ExecuteScriptAsync("delete window.flowBefore;document.querySelector('.ex-play').click();document.querySelector('.ex-particles').click();window.exSwitches=[];let n=0;function cycle(){let f=document.querySelector('.ex-layer');f.selectedIndex=n%17;f.dispatchEvent(new Event('change'));requestAnimationFrame(()=>{exSwitches.push(document.querySelector('.ex-value').textContent);if(++n<51)requestAnimationFrame(cycle)})}cycle()");
        await Require(view,folder,"51 layer switches with readings and paused animation","window.exSwitches.length===51 && exSwitches.every(x=>/\\d/.test(x)) && document.querySelector('.ex-particles').getAttribute('aria-pressed')==='false' && document.querySelectorAll('.ex-map').length===1");
        // Recompute this reference with tools/probe-reference.py and the original GRIB2 inputs.
        const string expected="[['wind','2026-12-14 09:00 UTC','9.7 km/h','353°'],['rate','2026-12-14 09:00 UTC','0 mm/h','353°'],['total','2026-12-14 09:00 UTC','0 mm','353°'],['swe','2026-12-14 09:00 UTC','0 mm','353°'],['cin','2026-12-14 09:00 UTC','-3.1 J/kg','353°'],['c','2026-12-14 09:00 UTC','15.9 °C','353°'],['skin','2026-12-14 09:00 UTC','21.4 °C','353°'],['gust','2026-12-14 09:00 UTC','8.6 km/h','353°'],['msl','2026-12-14 09:00 UTC','1017.2 hPa','353°'],['humidity','2026-12-14 09:00 UTC','58.8 %','353°'],['cloud','2026-12-14 09:00 UTC','77.9 %','353°'],['dew','2026-12-14 09:00 UTC','7.9 °C','353°'],['visibility','2026-12-14 09:00 UTC','24.1 km','353°'],['cape','2026-12-14 09:00 UTC','0 J/kg','353°'],['dust','2026-12-14 09:00 UTC','19 µg/m³','353°'],['pm25','2026-12-14 09:00 UTC','11.7 µg/m³','353°'],['pm10','2026-12-14 09:00 UTC','25.1 µg/m³','353°'],['wind','2026-12-15 03:00 UTC','14.7 km/h','338°'],['rate','2026-12-15 03:00 UTC','0 mm/h','338°'],['total','2026-12-15 03:00 UTC','0 mm','338°'],['swe','2026-12-15 03:00 UTC','0 mm','338°'],['cin','2026-12-15 03:00 UTC','0.29 J/kg','338°'],['c','2026-12-15 03:00 UTC','10.9 °C','338°'],['skin','2026-12-15 03:00 UTC','9.9 °C','338°'],['gust','2026-12-15 03:00 UTC','27 km/h','338°'],['msl','2026-12-15 03:00 UTC','1018.9 hPa','338°'],['humidity','2026-12-15 03:00 UTC','70.6 %','338°'],['cloud','2026-12-15 03:00 UTC','49.9 %','338°'],['dew','2026-12-15 03:00 UTC','5.8 °C','338°'],['visibility','2026-12-15 03:00 UTC','24.1 km','338°'],['cape','2026-12-15 03:00 UTC','0 J/kg','338°'],['dust','2026-12-15 03:00 UTC','18.9 µg/m³','338°'],['pm25','2026-12-15 03:00 UTC','12.7 µg/m³','338°'],['pm10','2026-12-15 03:00 UTC','28.6 µg/m³','338°'],['wind','2026-12-15 21:00 UTC','6 km/h','306°'],['rate','2026-12-15 21:00 UTC','0 mm/h','306°'],['total','2026-12-15 21:00 UTC','0 mm','306°'],['swe','2026-12-15 21:00 UTC','0 mm','306°'],['cin','2026-12-15 21:00 UTC','0.24 J/kg','306°'],['c','2026-12-15 21:00 UTC','13.1 °C','306°'],['skin','2026-12-15 21:00 UTC','11.5 °C','306°'],['gust','2026-12-15 21:00 UTC','6.2 km/h','306°'],['msl','2026-12-15 21:00 UTC','1017.7 hPa','306°'],['humidity','2026-12-15 21:00 UTC','63.4 %','306°'],['cloud','2026-12-15 21:00 UTC','0 %','306°'],['dew','2026-12-15 21:00 UTC','6.3 °C','306°'],['visibility','2026-12-15 21:00 UTC','24.1 km','306°'],['cape','2026-12-15 21:00 UTC','0 J/kg','306°'],['dust','2026-12-15 21:00 UTC','33.6 µg/m³','306°'],['pm25','2026-12-15 21:00 UTC','19.4 µg/m³','306°'],['pm10','2026-12-15 21:00 UTC','48.8 µg/m³','306°']]";
        await view.ExecuteScriptAsync(@"(()=>{
          const q=s=>document.querySelector('.ex-'+s), city=q('city'),layer=q('layer'),time=q('time');
          city.value='0'; city.dispatchEvent(new Event('change'));
          window.probes=[];
          const cycle=()=>{
            const i=probes.length;
            time.value=Math.floor(i/17)*18;time.dispatchEvent(new Event('input'));
            layer.selectedIndex=i%17;layer.dispatchEvent(new Event('change'));
            requestAnimationFrame(()=>{
              if(q('coords').textContent!=='33.320°, 44.370°'||q('scale').querySelector('strong').textContent!==q('value').textContent.split(' ').at(-1))throw Error('probe metadata');
              probes.push([layer.value,q('valid').textContent,q('value').textContent,q('direction').textContent.split(' ').at(-1)]);
              if(probes.length<51)requestAnimationFrame(cycle);
            });
          };cycle();
        })()");
        await Require(view,folder,"51 numeric probes at three exact times","window.probes?.length===51");
        File.AppendAllText(log,"Probes "+await view.ExecuteScriptAsync("probes")+"\n");
        await Require(view,folder,"every layer, UTC, value, unit and bearing match reference and reject stale reading",
             "(()=>{const match=rows=>JSON.stringify(rows)===JSON.stringify("+expected+");const stale=structuredClone(probes);stale[17][2]=stale[0][2];return match(probes)&&!match(stale)})()");
        await view.ExecuteScriptAsync("delete window.probes;var exfield=document.querySelector('.ex-layer'),extime=document.querySelector('.ex-time');exfield.value='dust';exfield.dispatchEvent(new Event('change'));extime.value=13;extime.dispatchEvent(new Event('input'));document.querySelector('.ex-in').click()");
        await Require(view,folder,"dust from chemistry, intermediate time","document.querySelector('.wx-explorer').innerText.includes('GEFS') && document.querySelector('.ex-time').value==='13' && document.querySelector('.wx-explorer').innerText.includes('µg/m³')");
        await Capture(view,folder,"dust");
        await view.ExecuteScriptAsync("exfield.value='total';exfield.dispatchEvent(new Event('change'));extime.value=36;extime.dispatchEvent(new Event('input'));document.querySelector('.ex-out').click()");
        await Require(view,folder,"precipitation uses exact forecast intervals","extime.step==='3' && document.querySelector('.ex-valid').innerText.includes('21:00') && document.querySelector('.ex-value').textContent.includes('mm')");
        await view.ExecuteScriptAsync("document.querySelector('.ex-max').click()");
        await Require(view,folder,"maximum from the full grid","document.querySelector('.ex-value').textContent.includes('84.1 mm') && document.querySelector('.ex-coords').textContent.includes('36.250')");
        await Capture(view,folder,"precipitation");
        await view.ExecuteScriptAsync("document.querySelector('.ex-city').value='0';document.querySelector('.ex-city').dispatchEvent(new Event('change'));document.querySelector('.ex-in').click();document.querySelector('.ex-in').click();exfield.value='msl';exfield.dispatchEvent(new Event('change'))");
        await Require(view,folder,"Iraq detail and pressure","document.querySelector('.ex-value').textContent.includes('hPa') && JSON.parse(localStorage['wi:2:settings']).mapPrefs.zoom>=2.15 && document.querySelector('.ex-coords').textContent.includes('33.320')");
        await Capture(view,folder,"iraq");
        await view.ExecuteScriptAsync("document.querySelector('.ex-home').click()");
        await view.ExecuteScriptAsync("exfield.value='c';exfield.dispatchEvent(new Event('change'));document.querySelector('.ex-particles').click();extime=null;exfield=null;window.canvasUnderTest=document.querySelector('.ex-flow');document.querySelector('[data-page=lab]').click()");
        await Require(view,folder,"grid resources released and lab drawn",fit+" && canvasUnderTest.width===0 && !document.querySelector('.ex-map') && document.querySelector('.lab-meteogram') && document.querySelector('.lab-rose')");
        await view.ExecuteScriptAsync("delete window.canvasUnderTest");
        await Capture(view,folder,"lab");
        await view.ExecuteScriptAsync("document.querySelector('.lab-rose').closest('section').scrollIntoView({block:'center'})");
        await Capture(view,folder,"wind-rose");
        await view.ExecuteScriptAsync("scrollTo(0,0)");
        await view.ExecuteScriptAsync("document.querySelector('.lab-stations').click()");
        await Require(view,folder,"dated Iraq observations separated",fit+" && document.querySelectorAll('.st-site').length===5 && document.querySelectorAll('.st-site table').length===3 && document.querySelector('.lab-panels').hidden");
        await Capture(view,folder,"observations");
        await view.ExecuteScriptAsync("document.querySelector('.lab-load').click()");
        await Require(view,folder,"four aligned model readings",fit+" && document.querySelector('.lab-comparison') && document.querySelectorAll('.lab-model strong').length===4 && [...document.querySelectorAll('.lab-model strong')].every(n=>/[0-9]/.test(n.innerText))");
        await Capture(view,folder,"models");
        await view.ExecuteScriptAsync("window.labBefore=document.querySelector('.lab-stamp').innerText;document.querySelector('.lab-model').click();var comp=document.querySelector('.lab-field');comp.value='wind';comp.dispatchEvent(new Event('change'));var shared=document.querySelector('.lab-time');shared.value=6;shared.dispatchEvent(new Event('input'));comp=null;shared=null");
        await Require(view,folder,"wind, model subset and common time","document.querySelector('.lab-stamp').innerText!==labBefore && document.querySelectorAll('.lab-model[aria-pressed=true]').length===3 && document.querySelector('.lab-field').value==='wind'");
        await view.ExecuteScriptAsync("document.querySelector('.lab-upper').click()");
        await Require(view,folder,"seven-level airgram with real values",fit+" && document.querySelector('.lab-airgram') && document.querySelectorAll('.lab-profile tbody tr').length===7 && [...document.querySelectorAll('.lab-profile tbody tr td:nth-child(3)')].some(n=>/[0-9]/.test(n.textContent))");
        await Capture(view,folder,"airgram");
        view.ZoomFactor=1.5;
        await Task.Delay(750);
        await Require(view,folder,"150 percent lab zoom","innerWidth<900 && document.documentElement.scrollWidth<=innerWidth && document.querySelector('.lab-airgram')?.getBoundingClientRect().width>0");
        await Capture(view,folder,"zoom");
        view.ZoomFactor=1;
        await Task.Delay(500);
        await view.ExecuteScriptAsync("document.querySelector('[data-page=settings]').click();document.querySelectorAll('#extra .duo input[type=checkbox]')[2].click();document.querySelector('#lang').click();document.querySelector('[data-page=map]').click()");
        await Require(view,folder,"reduced motion and English map","document.dir==='ltr' && document.body.classList.contains('quiet') && document.querySelector('.ex-particles')?.disabled && document.querySelector('.ex-particles').getAttribute('aria-pressed')==='false'");
        await view.ExecuteScriptAsync("document.querySelector('.ex-full').click()");
        await Require(view,folder,"full map and accessible keyboard","document.querySelector('.ex-expanded') && document.querySelector('.ex-map').tabIndex===0 && !!document.querySelector('.ex-map').getAttribute('aria-label')");
        await Capture(view,folder,"full-map");
        await view.ExecuteScriptAsync("(()=>{const map=document.querySelector('.ex-map'); map.focus();window.probeBefore=document.querySelector('.ex-coords').textContent;map.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))})()");
        await Require(view,folder,"focused map arrow moves probe east","document.activeElement===document.querySelector('.ex-map') && ((a,b)=>a[0]===b[0] && Math.abs(parseFloat(b[1])-parseFloat(a[1])-.25)<1e-6)(probeBefore.split(','),document.querySelector('.ex-coords').textContent.split(','))");
        await view.ExecuteScriptAsync("document.querySelector('.ex-full').click()");
        await Require(view,folder,"exit full map","!document.querySelector('.ex-expanded')");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=home]').click()");
        await Require(view,folder,"lab disposed","!document.querySelector('.lab') && document.querySelectorAll('.wx-plot').length===1");
        await view.ExecuteScriptAsync("document.querySelector('[data-page=settings]').click();document.querySelector('#extra .remove').click();document.querySelector('#cancel').click()");
        await Require(view,folder,"erase cancelled","localStorage['wi:2:settings'] && !document.querySelector('dialog').open");
        await view.ExecuteScriptAsync("document.querySelector('#extra .remove').click()");
        await Require(view,folder,"confirm erase targets actual dialog","document.querySelector('#confirm').open && document.querySelector('#accept').offsetHeight>0");
        await view.ExecuteScriptAsync("document.querySelector('#accept').click();window.dispatchEvent(new Event('online'))");
        await Require(view,folder,"isolated profile erased","!Object.keys(localStorage).some(k=>k.startsWith('wi:2:'))");
        await view.ExecuteScriptAsync("localStorage.setItem('wi:2:settings','{}');localStorage.setItem('wi:2:example','123');window.saveWriter=Storage.prototype.setItem;Storage.prototype.setItem=function(){if(Object.keys(localStorage).some(k=>k.startsWith('wi:2:')))throw new DOMException('full','QuotaExceededError');return window.saveWriter.apply(this,arguments)};document.querySelector('#extra .remove').click();document.querySelector('#accept').click();Storage.prototype.setItem=window.saveWriter;delete window.saveWriter");
        await Require(view,folder,"quota exhaustion cannot block deletion","!Object.keys(localStorage).some(k=>k.startsWith('wi:2:'))");

        File.AppendAllText(Path.Combine(folder,"check.txt"),"COMPLETE\n");
    }
}
