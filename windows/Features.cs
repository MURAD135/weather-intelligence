using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

// Restricted to the pinned offline corpus. Exercise the real controls, storage and layouts.
// No test-specific branches in the web UI. Assertions and raw DOM readings are separate.
static partial class Probes {
    // First exercise the normal world update, then explicitly pause it through
    // the real preference before walking the independent 50-file archive.
    static async Task OfflineCart(Microsoft.Web.WebView2.WinForms.WebView2 view,string output){
        var trace=Path.Combine(output,"replay.txt");
        var initial=File.ReadAllLines(trace);
        if(initial.Length!=6||!initial[4].StartsWith("capture ")||!initial[5].StartsWith("capture "))throw new InvalidDataException();
        await ToolsR11();
        await Visit("map");
        await Check("ordinary regional before world","q11('.atlas-mode')&&!q11('#refresh').disabled");
        var start=DateTime.UtcNow;
        await Js("q11('.atlas-mode').click()");
        for(int i=0;i<100&&File.ReadAllLines(trace).Length==6;i++)await Task.Delay(100);
        var stop=DateTime.UtcNow;
        string body=File.ReadAllText(trace);
        var lines=File.ReadAllLines(trace);
        if(lines.Length!=7||(stop-start).TotalSeconds>=11)throw new InvalidDataException();
        var cycle=start.Date.AddHours(start.Hour/6*6);
        if(stop>=cycle.AddHours(6))throw new InvalidDataException();
        string hour=cycle.ToString("yyyyMMddHH",System.Globalization.CultureInfo.InvariantCulture);
        string key="https://forecast.invalid/noaa/W/"+hour+"/018";
        using(var sha=System.Security.Cryptography.SHA256.Create()){
            var expected=BitConverter.ToString(sha.ComputeHash(System.Text.Encoding.ASCII.GetBytes(key))).Replace("-","").ToLowerInvariant();
            if(lines[6]!="unmatched "+expected)throw new InvalidDataException("unexpected atlas probe");
        }
        await Check("unpaused world can request only through offline rejection","q11('.atlas-region')?.value==='W'&&!q11('.pause-setting')");
        await Visit("settings");
        await Js("q11('.pause-setting input').click()");
        await Check("map replay explicitly paused","pref11().networkPaused&&q11('#refresh').disabled");
        File.AppendAllText(log,"isolated world denial "+start.ToString("o")+" "+stop.ToString("o")+" "+hour+"\n");
        await Visit("home");
        await Cart.Run(view,output);
        await Visit("map");
        await Js("q11('.atlas-mode').click()");
        await Check("paused world comes from local grid","pref11().networkPaused&&q11('#refresh').disabled&&q11('.atlas-check')?.disabled&&q11('.atlas-view .ex-map')?.width>0");
        await Visit("home");
        if(body!=File.ReadAllText(trace))throw new InvalidDataException("new request while paused");
        File.AppendAllText(log,"PASS no post-pause map request\n");
    }
    static async Task PublicGrid(Form window,double dpi){
        await ToolsR11();
        await Capture("recovery");
        await Js("q11('#welcome .public-map').click()");
        await Check("regional fixed area","q11('.atlas-region')?.value==='R'&&q11('.atlas-level').disabled&&q11('.atlas-check')");
        await Check("regional run settled","!q11('.atlas-check').disabled",980);
        await Read("regional-status","[q11('.atlas-status').innerText,q11('.atlas-notice').innerText,all11('.atlas-stats bdi').map(n=>n.textContent)]");
        await Check("regional cycle","q11('.atlas-view .ex-map')?.width>0&&q11('.ex-value')&&q11('.ex-time').max==='12'&&q11('.atlas-stats').textContent.includes('0.25°')");
        await Js("q11('.atlas-head').scrollIntoView({block:'start'})");
        await Capture("regional");
        await Js(@"window.gridSample11=(station,i,layer)=>{
          const e=q11('.ex-value'),b=e.getBoundingClientRect();
          return {station,step:i,requested:layer,layer:q11('.ex-layer').value,valid:q11('.ex-valid').innerText,
           run:q11('.ex-meta bdi').textContent,source:q11('.ex-source').textContent,position:q11('.ex-coords').innerText,
           value:e.innerText,from:q11('.ex-direction').innerText,quality:e.dataset.quality,
           spoken:q11('.ex-time').getAttribute('aria-valuetext'),slider:q11('.ex-time').valueAsNumber,
           at:new Date().toISOString(),visible:e.checkVisibility()&&document.visibilityState==='visible'&&
             b.width>0&&b.height>0&&b.top>=0&&b.bottom<=innerHeight&&b.left>=0&&b.right<=innerWidth}
        }");
        string[] names={"ORBI","ORER","ORMM","OMDB","OJAI"};
        for(int j=0;j<names.Length;j++){
            string station=names[j];
            await Check("saved "+station,"q11('.ex-jump').options["+(j+1)+"].text==='"+station+"'");
            await Set("ex-jump",j.ToString());
            await Js("q11('.ex-stage').scrollIntoView({block:'start',behavior:'instant'})");
            foreach(var layer in new[]{"c","wind"}){
                await Set("ex-layer",layer);
                for(int k=0;k<=12;k+=3){
                    await Js("(()=>{const time=q11('.ex-time');time.value="+k+";time.dispatchEvent(new Event('input',{bubbles:true}))})()");
                    await Task.Delay(160);
                    string snapshot=await Js("gridSample11('"+station+"',"+k+",'"+layer+"')");
                    if(snapshot==null||!snapshot.StartsWith("{")||!snapshot.EndsWith("}"))throw new InvalidDataException();
                    File.AppendAllText(Path.Combine(folder,"predictions.jsonl"),snapshot+"\n");
                    await Check("rendered "+station+" "+layer+" "+k,"q11('.ex-time').valueAsNumber==="+k+"&&q11('.ex-layer').value==='"+layer+"'&&q11('.ex-value').innerText!=='—'&&gridSample11().visible");
                    if(k==0)await Capture("regional-"+station+"-"+layer);
                }
            }
        }
        await Js("q11('.atlas-notes').open=true;q11('.atlas-notes').scrollIntoView({block:'end'})");
        await Capture("regional-metadata");
        await Visit("home");
        await Check("regional disposed","!q11('canvas')&&!q11('.atlas-view')&&q11('#welcome .public-map')");
    }
    static async Task ToolsR11() {
        await Js(@"window.q11=s=>document.querySelector(s);
          window.all11=s=>Array.from(document.querySelectorAll(s));
          window.set11=(s,k)=>{const n=q11(s);n.value=k;n.dispatchEvent(new Event('change',{bubbles:true}))};
          window.pref11=()=>JSON.parse(localStorage.getItem('wi:2:settings'));
          window.put11=(key,n)=>{set11('.watch-field',key);q11('.watch-threshold').value=String(n);q11('.rule-form').requestSubmit()};
          window.fit11=()=>document.visibilityState==='visible'&&document.documentElement.scrollWidth<=innerWidth+1&&
            Array.from(document.querySelectorAll('#extra button,#timeline button,#timeline select')).every(b=>{
              if(!b.getClientRects().length||b.closest('#hours'))return true;
              const r=b.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.height>=24&&r.width>=24
            });");
    }
    static async Task LocalPreferences(Form window,double dpi){
        await ToolsR11();
        await Js("q11('#star').click()");
        await Visit("cities");
        await Js("q11('.nickname').open=true;q11('.nickname-input').value='<not a label>';q11('.nickname-form').requestSubmit()");
        await Check("bad label refused","q11('.nickname-input').getAttribute('aria-invalid')==='true'&&!Object.keys(pref11().nicknames).length");
        await Js("q11('.nickname-input').value='حديقة ١';q11('.nickname-form').requestSubmit()");
        await Check("label saved","Object.values(pref11().nicknames)[0]==='حديقة ١'&&pref11().favorites[0].name==='بغداد'&&q11('.nickname summary').textContent.includes('حديقة ١')&&q11('.pin').innerText.includes('بغداد')");
        await Js("q11('.nickname').scrollIntoView({block:'center'})");
        await Capture("label-ar");
        await Js("q11('#query').value='حديقة ١';q11('#search').requestSubmit()");
        await Check("alias lookup stays local","q11('.local-place').textContent.includes('حديقة ١')&&q11('.local-place').textContent.includes('بغداد')");
        await Js("q11('.local-place').click()");
        await Check("geographic name remains primary","q11('#city').textContent.includes('بغداد')&&q11('#city').textContent.includes('حديقة ١')&&pref11().city.name==='بغداد'");
        await Visit("settings");
        await Js("q11('.pause-setting input').click()");
        await Check("network pause saved","pref11().networkPaused&&q11('#refresh').disabled&&q11('.pause-setting input').checked&&document.activeElement===q11('.pause-setting input')");
        await Js("q11('.pause-setting').scrollIntoView({block:'center'})");
        await Capture("pause-ar");
        await Js("window.beforeReload=true;location.reload()");
        await Check("offline restart keeps original place","!window.beforeReload&&document.querySelector('#city')?.innerText.includes('حديقة ١')&&document.querySelector('#refresh').disabled&&document.querySelectorAll('.cell').length===24");
        await ToolsR11();
        await Js("window.dispatchEvent(new Event('online'));q11('#lang').click();set11('#theme','light')");
        await Visit("settings");
        await Js("q11('.quality-center').open=true");
        await Check("quality center uses geography","all11('.quality-grid section').slice(0,2).every(n=>n.innerText.includes('Baghdad')&&!n.innerText.includes('حديقة'))&&q11('.quality-grid section')&&q11('#status').innerText.includes('paused')");
        await Js("q11('.quality-center').scrollIntoView({block:'start'})");
        await Capture("quality-en");
        await Visit("lab");
        await Check("online extras paused","!q11('.lab-load')&&q11('#extra').innerText.includes('paused')");
        await Js("q11('#query').value='Remote Weather';q11('#search').requestSubmit()");
        await Check("remote search paused","q11('#results').hidden&&q11('#status').innerText.includes('paused')");
        await Visit("map");
        await Check("archived map stays available","q11('.ex-map')?.width>0&&q11('.mode-bar').innerText.includes('Archive')");
        await Js("q11('.atlas-mode').click()");
        await Check("atlas cannot send","q11('.atlas-check')?.disabled&&q11('.atlas-view .ex-map')?.width>0");
        await Visit("home");
        await Js("Date.now=()=>1797384080256+31*60000;document.dispatchEvent(new Event('visibilitychange'))");
        await Check("original age on pause","q11('#status').innerText.includes('Stale')&&q11('#degree').dataset.quality.includes('Stale')");
        await Capture("stale-local");
        window.ClientSize=new Size((int)(360*dpi),(int)(810*dpi));
        await Visit("cities");
        await Js("q11('.nickname').open=true;q11('.nickname').scrollIntoView({block:'center'})");
        await Check("small screen fit","fit11()&&!q11('.locate')&&q11('.nickname-input').value==='حديقة ١'");
        await Capture("label-en-360");
        await Js("q11('.savedRow .remove').click()");
        await Check("label removed with favorite","!Object.keys(pref11().nicknames).length&&!q11('.nickname')");
        await Visit("home");
        await Js("Date.now=()=>1797384080256+86400000;document.dispatchEvent(new Event('visibilitychange'))");
        await Check("expired snapshot withheld","q11('#report').hidden&&q11('#welcome .offline-map')&&!q11('#welcome .public-map')&&q11('#status').innerText.includes('expired')&&!q11('#status').innerText.includes('Refresh')&&!q11('.cell')&&fit11()");
        await Capture("expired-local");
        await Visit("settings");
        await Js("q11('#extra .remove').click();q11('#accept').click()");
        await Check("erased paused profile","!Object.keys(localStorage).some(k=>k.startsWith('wi:2:'))&&q11('.pause-setting input')?.checked&&q11('.pause-setting input').disabled&&q11('.connection-offline')&&q11('.connection-online')&&q11('#refresh').disabled");
        await Js("window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'))");
        await Check("erased profile requires explicit fresh choice","!pref11()&&q11('.connection-panel')&&q11('#refresh').disabled");
        var trace=File.ReadAllLines(Path.Combine(folder,"replay.txt"));
        if(trace.Length!=6||!trace[4].StartsWith("capture ")||!trace[5].StartsWith("capture "))throw new InvalidDataException();
        File.AppendAllText(log,"PASS no further external requests beyond first two initial fixture reads\n");
    }
    static async Task Features(Form window,double dpi){
        await ToolsR11();
        await Check("valid Baghdad air and calendar","q11('.airNumber').innerText!=='—'&&all11('.day').length===7");
        await Visit("settings");
        await Js("put11('precip',1);put11('gust',4);put11('dust',20);put11('dust',21)");
        await Check("independent local watches","pref11().rules.length===3&&pref11().rules[0].limit===21&&q11('.watch-result').innerText.includes('CAMS')&&all11('.watch-picks button').length===3");
        await Js("q11('.watch-picks [data-field=gust]').click()");
        await Check("switch to saved threshold","q11('.watch-threshold').value==='4'&&q11('.watch-field').value==='gust'");
        await Js("q11('.watch-off').click()");
        await Check("remove one only","pref11().rules.map(x=>x.field).join(',')==='dust,precip'&&document.activeElement===q11('.watch-field')&&q11('.watch-off').disabled");
        await Visit("home");
        await Check("separate watch outcomes","all11('.watch-item').length===2&&q11('.watch-item[data-state=hit]').textContent.includes('21')&&q11('.watch-item[data-state=clear]').textContent.includes('mm')");
        await Js("q11('.cell').click();set11('#hour-field select','visibility')");
        await Check("inspect stays on selected instant","q11('.cell').getAttribute('aria-expanded')==='true'&&q11('.hour-slider').value==='0'&&q11('.cell strong').innerText.includes('15.9')&&q11('.cell strong').dataset.quality.includes('Conflicting')");
        await Js("q11('.cell').focus();q11('.cell').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))");
        await Check("Arabic keyboard goes to next hour","document.activeElement===all11('.cell')[1]&&q11('.hour-slider').value==='1'");
        await Js("window.old11=true;location.reload()");
        await Check("stored choices on fresh document","!window.old11&&document.querySelectorAll('.watch-item').length===2&&document.querySelector('#hour-field select')?.value==='visibility'&&document.querySelector('.airNumber')");
        await ToolsR11();
        foreach(var id in new[]{"ar-dark-1280","en-light-800","ar-light-360","en-dark-320","ar-dark-568","en-light-1280"}){
            var parts=id.Split('-');
            int w=Int32.Parse(parts[2]),h=w==568?340:w<500?780:950;
            string lang=parts[0],theme=parts[1];
            window.ClientSize=new Size((int)(w*dpi),(int)(h*dpi));
            if(await Js("document.documentElement.lang")!=Quote(lang))await Js("q11('#lang').click()");
            await Js("set11('#theme','"+theme+"')");
            await Visit("home");
            await Check("layout "+id,"innerWidth==="+w+"&&document.documentElement.dataset.theme==='"+theme+"'&&document.documentElement.lang==='"+lang+"'&&fit11()");
            await Js("q11('.watch-banner details').open=true;q11('#hero').scrollIntoView({block:'start'})");
            if(w==1280||w==800)await Capture("home-"+id);
            await Js("q11('.watch-edit').click()");
            await Check("watch focus "+id,"q11('.watch-field')&&document.activeElement===q11('.watch-field')&&fit11()&&q11('.watch-result').innerText.includes('CAMS')");
            await Js("q11('.rule-card').scrollIntoView({block:'center'})");
            await Read("watches-"+id,"q11('.watch-result').innerText");
            if(w!=568)await Capture("watch-"+id);
            await Visit("home");
            await Js("q11('.cell').click();q11('#timeline').scrollIntoView({block:'start'})");
            foreach(string k in new[]{"c","feels","gust","precip","uv","visibility"}){
                await Js("set11('#hour-field select','"+k+"')");
                await Check("cards "+id+" "+k,@"pref11().hourField==='"+k+@"'&&q11('.hour-slider').value==='0'&&all11('.cell').length===24&&
                   all11('.cell strong').every(n=>n.dataset.quality.includes('Forecast')&&n.innerText.length>0&&n.parentElement.getAttribute('aria-label').length>10)&&fit11()");
                await Read("cards-"+id+"-"+k,"all11('.cell strong').map(v=>[v.innerText,v.dataset.quality,v.parentElement.getAttribute('aria-label')])");
            }
            await Js("q11('#timeline').scrollIntoView({block:'start'})");
            if(w!=568)await Capture("visibility-"+id);
            await Js("q11('.wx-zoom').click()");
            await Check("expanded plot scrolls "+id,"q11('.wx-view').scrollWidth>q11('.wx-view').clientWidth&&getComputedStyle(q11('.wx-view')).overflowX==='auto'");
            await Js("q11('.wx-zoom').click()");
            await Check("plot returns "+id,"q11('.wx-zoom').getAttribute('aria-pressed')==='false'&&q11('.wx-view').scrollWidth<=q11('.wx-view').clientWidth+1");
            await Js("q11('#graph [data-value=\\\"72\\\"]').click();set11('#hour-field select','gust');all11('.cell')[52].click()");
            await Check("last day hour "+id,"all11('.cell').length===72&&q11('.hour-slider').value==='52'&&!q11('.hour-to-map').disabled");
            await Js("q11('.hour-to-map').click()");
            await Check("handoff "+id,"q11('.wx-map-time')?.value==='52'&&q11('.wx-map-time').max==='71'&&q11('.wx-layer').value==='gust'&&q11('.wx-stamp').dataset.instant==='1797573600000'&&document.activeElement===q11('.wx-layer')&&!q11('.ex-map')&&fit11()");
            await Read("to-map-"+id,"[Number(q11('.wx-stamp').dataset.instant),q11('.wx-layer').value,q11('.wx-marker .wx-value').textContent,q11('.wx-stamp').textContent,q11('.wx-map-time').valueAsNumber,q11('.wx-map-time').max]");
            if(w==1280||w==360)await Capture("forecast-point-"+id);
            await Visit("home");
            await Js("q11('#graph [data-value=\\\"24\\\"]').click()");
            await Visit("cities");
            await Js("if(!q11('.compareStamp'))q11('.compare').click()");
            await Check("saved cities "+id,"q11('.compareStamp')&&q11('.compare-picker')");
            await Js("q11('.compare-picker [data-value=airCompare]').click()");
            await Check("air switches "+id,"q11('.compare-sources')&&all11('.comparePlot .wx-field option').length===8&&q11('.comparePlot').innerText.includes('CAMS Global')");
            foreach(var k in new[]{"aqi","pm25","dust"}){
                await Js("set11('.comparePlot .wx-field','"+k+"')");
                await Check("air grid "+id+" "+k,"all11('.comparePlot tbody tr').length===24&&all11('.comparePlot td').length===48&&all11('.comparePlot td').every(x=>x.dataset.quality.includes('Interpolated'))&&fit11()");
                await Read("air-"+id+"-"+k,"[q11('.comparePlot .wx-unit').textContent,all11('.comparePlot tbody tr').map(r=>Array.from(r.children,n=>n.textContent)),q11('.comparePlot .wx-step').getAttribute('aria-valuetext')]");
            }
            await Js("q11('.compare-sources').open=true;q11('.comparePlot').scrollIntoView({block:'start'})");
            if(w!=568)await Capture("air-"+id);
            await Js("q11('.compare-picker [data-value=compare]').click()");
            await Check("weather restored "+id,"all11('.comparePlot .wx-field option').length===16&&!q11('.compare-sources')&&all11('.comparePlot td').length===48&&fit11()");
        }
        await Js("q11('.savedRow .location').click()");
        await Check("no leaked city watches","q11('#city').textContent.includes('London')&&all11('.cell').length===24&&!q11('.watch-banner')&&q11('.airNumber')");
        await Visit("map");
        await Check("outside grid warning","q11('.wx-explorer .ex-coverage')?.innerText.includes('33.32')&&q11('.ex-map')?.width>0&&fit11()");
        await Capture("outside-grid");
        await Visit("home");
        await Check("no regional resources on return","!q11('canvas')&&!q11('.ex-coverage')&&!q11('.watch-banner')&&pref11().rules.length===2");
    }
}
