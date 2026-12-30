using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

// Never executed in a normal profile. Deliberately corrupt a disposable copy
// only after the hash-bound public replay has loaded and all traffic is paused.
static partial class Probes {
    static async Task AmountInput(string phase){
        const string get="JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('wi:2:open-meteo-v2:'))))";
        var wire=await Js("new TextEncoder().encode(JSON.stringify("+get+".raw)).toBase64()");
        if(String.IsNullOrWhiteSpace(wire)||wire.Length<100||wire.Length>200000||wire[0]!='"'||wire[wire.Length-1]!='"')throw new InvalidDataException();
        var data=Convert.FromBase64String(wire.Substring(1,wire.Length-2));
        using(var sha=System.Security.Cryptography.SHA256.Create()){
            var hash=BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").ToLowerInvariant();
            File.AppendAllText(log,"cache-webview-sha256 "+phase+" "+hash+"\n");
        }
        await Read("input-"+phase,"(e=>{const r=e.raw;return {retrieved:e.retrieved,stamp:r.current.time,interval:r.current.interval??null,day:r.daily.time[0],timezone:r.timezone,offset:r.utc_offset_seconds,hours:r.hourly.time.slice(0,6),values:[r.current.precipitation,r.current.rain,r.hourly.precipitation.slice(0,6),r.hourly.rain.slice(0,6),r.daily.precipitation_sum[0],r.daily.rain_sum[0]]}})("+get+")");
    }
    static async Task AmountChecks(Form window,double dpi){
        string trace=Path.Combine(folder,"replay.txt");
        var args=Environment.GetCommandLineArgs();
        var original=File.ReadAllText(trace);
        if(args.Length!=3||args[1]!="--amounts"||args[2]!="--offline-corpus"||
           !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("EMPTY STORAGE")||
           !original.Contains("SHA256 e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2")||
           File.ReadAllLines(trace).Length!=6)throw new InvalidDataException();
        File.AppendAllText(log,"SYNTHETIC hourly, daily and current amount conflicts / disposable copy only / no forecasting evidence\n");
        await ToolsR11();
        await AmountInput("reference");
        await Visit("settings");
        await Js("q11('.pause-setting input').click();put11('precip',45)");
        await Check("source paused and local rule stored","pref11().networkPaused&&pref11().rules[0].limit===45&&q11('#refresh').disabled");
        await Js(@"(()=>{
          const key=Object.keys(localStorage).find(k=>k.startsWith('wi:2:open-meteo-v2:'))
          const entry=JSON.parse(localStorage.getItem(key)),r=entry.raw
          if(r.current.time!==1797383700||r.current.interval!==900||r.current.rain!==0||r.current.precipitation!==0||
             r.hourly.time[1]!==1797386400||r.daily.precipitation_sum[0]!==1.9||r.daily.rain_sum[0]!==.5)return
          const airKey=Object.keys(localStorage).find(k=>k.startsWith('wi:2:cams-global-v1:'))
          const air=JSON.parse(localStorage.getItem(airKey))
          if(air.retrieved!==1797384080256||entry.retrieved!==1797384080256)return
          // Staged comparison of two cache ages, not a real retrieval.
          air.retrieved-=120000
          localStorage.setItem(airKey,JSON.stringify(air))
          r.current.precipitation=3;r.current.rain=3.001
          r.hourly.rain[1]=.01;r.hourly.precipitation[1]=0
          r.hourly.rain[2]=3.0001;r.hourly.precipitation[2]=3
          r.hourly.rain[3]=r.hourly.precipitation[3]=1.23
          r.hourly.rain[4]=r.hourly.precipitation[4]=31.2
          r.daily.rain_sum[0]=1.901
          localStorage.setItem(key,JSON.stringify(entry))
          localStorage.setItem('wi:2:settings',JSON.stringify({...pref11(),advanced:true,hourField:'precip',theme:'dark'}))
          window.preAmount16=true;location.reload()
        })()");
        await Check("redecoded archive without request","!window.preAmount16&&!document.querySelector('#consistency').hidden&&document.querySelector('#refresh').disabled&&document.querySelectorAll('.cell').length===24&&document.querySelector('#hour-field select')?.value==='precip'");
        await ToolsR11();
        await AmountInput("conflict");
        await Read("synthetic-air-stamp","(e=>({synthetic:true,now:Date.now(),airReceived:e.retrieved,valid:e.raw.current.time}))(JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('wi:2:cams-global-v1:')))))");
        await Js(@"window.read16=n=>n&&({label:n.textContent,quality:n.dataset.quality??'',title:n.title??''});
          window.described16=(node,quality)=>node?.dataset.quality?.split(' ').includes(quality);
          window.hiddenAmount16=n=>n?.textContent.startsWith('—')&&['Conflicting','Unavailable'].every(k=>described16(n,k));
          window.values16=()=>['precip','rain','rate'].map(k=>q11('#conditions .figure[data-field='+k+']'));
          window.sampleAmount16=()=>({
             lang:document.documentElement.lang,dir:document.dir,imperial:pref11().imperial,now:Date.now(),
             notice:q11('#consistency').textContent,current:values16().map(read16),
             temperatures:q11('#degree').textContent,watch:q11('.watch-item').dataset.state,watchText:q11('.watch-item').textContent,
             strip:all11('.cell strong').slice(0,5).map(read16),hour:read16(q11('.hour-value[data-key=precip]')),
             fog:read16(q11('.hour-value[data-key=visibility]')),foot:q11('#hour-panel').textContent,
             pop:read16(q11('.cell .pop')),summary:q11('.outlook-detail').textContent,
             day:all11('.dailyInfo [data-day-field]').map(read16),daily:q11('.dailyInfo').textContent,
             dimensions:[innerWidth,innerHeight,devicePixelRatio]})
          window.counts16=()=>({issue:read16(q11('.amount-issue')),spans:all11('.amount-periods bdi').map(n=>n.textContent)})
          window.plot16=()=>({field:q11('.wx-field').value,unit:q11('.wx-unit').textContent,
             table:all11('.wx-table tbody td').slice(0,5).map(read16),speech:q11('.wx-step').getAttribute('aria-valuetext'),
             note:q11('.wx-note').textContent,tips:all11('.wx-point title').map(n=>n.textContent)})
          window.pointSource16=()=>{
             const p=q11('.point-source')
             return {layer:p.dataset.layer,model:p.dataset.model,received:p.dataset.retrieved,
               credit:p.textContent,links:Array.from(p.querySelectorAll('a'),a=>a.href)}
          }
          window.changeSource16=key=>{set11('.wx-layer',key);return pointSource16()}
          window.point16=i=>{
             const s=q11('.wx-map-time')
             s.value=String(i);s.dispatchEvent(new Event('input',{bubbles:true}))
             return {...pointSource16(),value:read16(q11('.wx-marker .wx-value')),location:read16(q11('.wx-location')),
               note:q11('.amount-note')?.textContent??'',stamp:q11('.wx-stamp').dataset.instant,
               color:q11('.wx-marker path').getAttribute('fill')}
          }");
        foreach(string variant in new[]{"ar-metric","en-imperial"}){
            var ar=variant=="ar-metric";
            window.ClientSize=new Size((int)((ar?1280:360)*dpi),(int)((ar?950:850)*dpi));
            if(!ar)await Js("q11('#lang').click();q11('#units').click();set11('#theme','light')");
            await Check("current liquid conflict "+variant,
                "document.documentElement.lang==='"+(ar?"ar":"en")+"'&&values16().every(hiddenAmount16)&&q11('#consistency').innerText.includes('"+(ar?"إجمالي الهطول":"total precipitation")+"')&&q11('#consistency').innerText.includes('45')");
            await Check("cumulative summary and watch withheld "+variant,
                "q11('.outlook-detail')?.textContent.includes('"+(ar?"مفقودة أو متعارضة":"Missing or conflicting")+"')&&q11('.watch-item')?.dataset.state==='unavailable'");
            await Js("q11('.cell').click();if(!q11('.dailyInfo'))q11('.day').click()");
            await Check("conflicting periods stay separate "+variant,
                "hiddenAmount16(q11('.hour-value[data-key=precip]'))&&described16(q11('.hour-value[data-key=visibility]'),'Conflicting')&&all11('.cell strong').slice(0,2).every(hiddenAmount16)&&all11('.dailyInfo [data-quality~=Conflicting]').length===2&&all11('.dailyInfo [data-quality~=Unavailable]').length>=2&&fit11()");
            await Read("home-"+variant,"sampleAmount16()");
            await Js("q11('#hour-panel').scrollIntoView({block:'center'})");
            await Capture("synthetic-hour-"+variant);
            await Visit("settings");
            await Js("q11('.quality-center').open=true");
            await Check("quality record present "+variant,"q11('.amount-issue')&&q11('.amount-periods')");
            await Js("q11('.amount-periods').open=true;q11('.amount-issue').scrollIntoView({block:'center'})");
            await Check("quality interval and withheld class "+variant,"all11('.amount-periods bdi').length===1&&described16(q11('.amount-issue'),'Conflicting')&&described16(q11('.amount-issue'),'Unavailable')&&fit11()");
            await Js("q11('.amount-periods summary').focus({preventScroll:true});q11('[data-section=history]').open=true;q11('.quality-center').dispatchEvent(new Event('toggle'))");
            await Check("UTC isolation and focus survive quality refresh "+variant,
              "q11('.amount-periods').open&&document.activeElement===q11('.amount-periods summary')&&q11('[data-section=history]').open&&"+
              "all11('.quality-grid section:first-child bdi[dir=ltr]').length===4&&q11('.cutoff bdi').dir==='ltr'&&"+
              "all11('.quality-grid section:first-child bdi')[2].textContent==='2026-12-16 01:15 UTC'&&fit11()");
            await Read("direction-"+variant,"all11('.quality-grid section:first-child bdi,.cutoff bdi').map(n=>[n.textContent,n.dir,getComputedStyle(n).direction,n.scrollWidth<=n.clientWidth+1])");
            await Read("quality-"+variant,"counts16()");
            await Capture("synthetic-issue-"+variant);
            await Visit("charts");
            foreach(var k in new[]{"precip","rain","visibility"}){
                await Js("set11('#extra .wx-field','"+k+"');q11('.wx-table').open=true");
                await Check("conflict table and accessibility "+variant+" "+k,
                    "q11('.wx-field').value==='"+k+"'&&all11('.wx-table tbody td').length>5&&described16(q11('.wx-table td'),'Conflicting')&&all11('.wx-point title').length>0&&"+
                    (k=="visibility"?"q11('.wx-point[data-quality=Conflicting] title')":"all11('.wx-table tbody td').slice(0,2).every(hiddenAmount16)"));
                await Read("plot-"+variant+"-"+k,"plot16()");
            }
            await Visit("map");
            await Check("mode bar "+variant,"q11('.point-mode')");
            await Js("q11('.point-mode').click();set11('.wx-layer','precip')");
            await Check("point forecast unqualified "+variant,"q11('.wx-layer')?.value==='precip'&&hiddenAmount16(q11('.wx-marker .wx-value'))&&q11('.amount-note')&&!q11('.wx-map-fetch')");
            await Js("q11('.amount-note').scrollIntoView({block:'center'})");
            await Capture("synthetic-points-"+variant);
            await Read("points-"+variant,"[0,1,2,3,4].map(point16)");
            await Check("verified zero after gaps "+variant,"q11('.wx-marker .wx-value').textContent==='0'&&!q11('.amount-note')&&!described16(q11('.wx-marker .wx-value'),'Conflicting')");
            await Js("window.transitions16=['dust','aqi'].map(changeSource16)");
            await Check("air credit switches with the active layer "+variant,"transitions16.every((r,i)=>r.layer===['dust','aqi'][i]&&r.model==='CAMS Global'&&r.credit.includes('CAMS ENSEMBLE')&&r.credit.includes('Open-Meteo')&&r.links.length===2)");
            await Js("transitions16.push(changeSource16('precip'))");
            await Check("weather source restored without CAMS "+variant,"pointSource16().model==='best_match'&&pointSource16().layer==='precip'&&!pointSource16().credit.includes('CAMS')&&pointSource16().links.join()==='https://open-meteo.com/'");
            await Read("layer-origin-"+variant,"transitions16");
            await Js(@"(()=>{
              const prior=Date.now
              try{
                Date.now=()=>1797384080256+29*60000
                window.ageProof16=['dust','aqi','precip'].map(key=>{
                  const r=changeSource16(key),group=q11('.point-source .origin-pair')
                  return {now:Date.now(),layer:key,model:r.model,received:r.received,shown:q11('.point-retrieved bdi').textContent,
                    stale:!!q11('.point-source .notice'),group:group?.textContent,dir:group?.dir,layout:getComputedStyle(group).direction}
                })
              }finally{Date.now=prior;set11('.wx-layer','precip')}
            })()");
            await Read("layer-age-"+variant,"ageProof16");
            await Check("synthetic source times separate and attribution is isolated "+variant,
               "ageProof16.every((r,i)=>r.now===1797385820256&&r.stale===(i<2)&&r.received===(i<2?'1797383960256':'1797384080256')&&"+
               "r.dir==='ltr'&&r.layout==='ltr'&&r.group===(i<2?'CAMS Global · Open-Meteo':'Open-Meteo · best_match'))&&"+
               "ageProof16[0].shown!==ageProof16[2].shown&&!q11('.point-source .notice')&&Date.now()===1797384080256");
            await Visit("home");
        }
        await Js(@"(()=>{
          const key=Object.keys(localStorage).find(k=>k.startsWith('wi:2:open-meteo-v2:'))
          const entry=JSON.parse(localStorage.getItem(key))
          if(entry.raw.current.rain!==3.001||entry.raw.hourly.rain[2]!==3.0001||entry.raw.daily.rain_sum[0]!==1.901)return
          delete entry.raw.current.interval
          localStorage.setItem(key,JSON.stringify(entry));window.priorAmount16=true;location.reload()
        })()");
        await Check("no interval means unknown, not confirmed conflict",
          "!window.priorAmount16&&document.querySelector('#consistency')?.innerText.includes('interval is unknown')&&!document.querySelector('#consistency').innerText.includes('Rain exceeds')&&document.querySelectorAll('#conditions .figure[data-quality~=Unavailable]').length>=4");
        await ToolsR11();
        await AmountInput("unknown");
        await Read("period-unknown","[q11('#consistency').textContent,...['rain','precip','rate','snow'].map(k=>[q11('#conditions .figure[data-field='+k+']').textContent,q11('#conditions .figure[data-field='+k+']').dataset.quality])]");
        await Check("no hidden number while support unknown","['rain','precip','rate','snow'].every(k=>q11('#conditions .figure[data-field='+k+']').textContent==='—'&&!q11('#conditions .figure[data-field='+k+']').dataset.quality.includes('Conflicting'))");
        await Task.Delay(400);
        if(original!=File.ReadAllText(trace))throw new InvalidDataException();
        File.AppendAllText(log,"PASS no calls after the two verified replay inputs\n");
    }
}
