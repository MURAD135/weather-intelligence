using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

static partial class Probes {
    // The 13 archived regional instants in the packaged assets. No synthetic clock
    // and no city provider. The profile uses six fixed and public test positions.
    static async Task LocationChecks(Form window,double dpi){
        string[] args=Environment.GetCommandLineArgs();
        string trace=Path.Combine(folder,"replay.txt");
        string before=File.ReadAllText(trace);
        if(args.Length!=3||args[1]!="--locations"||args[2]!="--offline-corpus"||
            !before.StartsWith("ARCHIVED NOAA REGIONAL / no transport / no clock override\n")||
            File.ReadAllLines(trace).Length!=2||
            !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("EMPTY STORAGE"))
            throw new InvalidDataException("disconnected locations only");
        await ToolsR11();
        await Js(@"window.at7=selector=>q11(selector)?.textContent??null;
          window.pick7=(point)=>set11('.ex-jump',String(point));
          window.step7=index=>{const el=q11('.ex-time');el.value=String(index);el.dispatchEvent(new Event('input',{bubbles:true}))};
          window.open7=()=>q11('.ex-across')?.open&&all11('.ex-across tbody tr').length===13;
          window.rows7=()=>all11('.ex-across tbody tr');
          window.scroll7=(s,block='center')=>q11(s).scrollIntoView({block,behavior:'instant'});
          window.read7=()=>{
            const pin=q11('.ex-anchor-dot'),r=el=>{const b=el.getBoundingClientRect();return [b.x,b.y,b.width,b.height]};
            const info=el=>({text:el.textContent,dir:el.dir,flags:el.dataset.quality??null,speech:el.getAttribute('aria-description'),box:r(el)});
            const display=(s)=>info(q11(s));
            const rowList=rows7().map(row=>{
              const b=row.querySelector('button')
              return {utc:+row.dataset.utc,selected:b.getAttribute('aria-current'),button:b.getAttribute('aria-label'),
                date:b.firstElementChild.textContent,clock:b.lastElementChild.textContent,target:r(b),heading:row.querySelector('th').scope,
                data:Array.from(row.querySelectorAll('td'),info)}
            })
            const bounds=s=>q11(s).getBoundingClientRect();
            const bar=bounds('.ex-time'),ticks=bounds('.ex-ticks'),plot=bounds('.ex-spark')
            const active=document.activeElement
            return {
              source:at7('.ex-source bdi'),run:at7('.ex-meta bdi'),field:q11('.ex-layer').value,
              timestamp:at7('.ex-valid'),summaryTime:display('.pair-time'),cursor:display('.ex-value'),
              method:at7('.ex-type'),step:q11('.ex-time').valueAsNumber,interval:+q11('.ex-time').step,
              direction:at7('.ex-direction bdi'),active:active.className,focused:document.hasFocus(),
              comparison:display('.ex-pair'),anchor:display('.pair-anchor'),pointer:display('.pair-cursor'),delta:display('.pair-delta'),
              sites:all11('.pair-site').map(info),methods:all11('.pair-support').map(n=>n.textContent),
              pin:pin.hidden?null:r(pin),map:r(q11('.ex-map')),status:at7('.pair-position'),
              chart:{viewBox:q11('.ex-spark').getAttribute('viewBox'),
                discrete:q11('.ex-spark').dataset.discrete==='true',cursorX:+q11('.ex-spark line').getAttribute('x1'),
                legend:at7('.ex-series-key'),series:all11('.ex-spark g[data-point]').map(g=>({point:g.dataset.point,
                  d:g.querySelector('path')?.getAttribute('d')??null,dash:g.querySelector('path')?.getAttribute('stroke-dasharray')??null,
                  points:[...g.querySelectorAll('circle')].map(n=>[+n.dataset.time,+n.getAttribute('cx'),+n.getAttribute('cy')])}))},
              table:{open:q11('.ex-across').open,caption:at7('.pair-table caption'),headers:all11('.pair-table thead th').map(n=>[n.scope,n.textContent]),
              units:all11('.pair-table thead bdi').map(n=>n.textContent),rows:rowList},
              language:document.documentElement.lang,rtl:document.dir==='rtl',theme:document.documentElement.dataset.theme,
              us:!!pref11().imperial,paused:pref11().networkPaused,window:[innerWidth,innerHeight,devicePixelRatio],
              extent:document.documentElement.scrollWidth,bands:[bar.top-plot.bottom,ticks.top-bar.bottom],slider:r(q11('.ex-time')),
              targets:all11('.ex-pin,.ex-exchange,.ex-across summary').map(r),
              clipped:all11('.ex-pair,.pair-value,.pair-time,.pair-cell,.ex-across,.pair-table td,.pair-table th,.ex-time-choice,.ex-ticks').filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.className),
              anchorStored:!!pref11().mapPrefs?.anchor,when:Date.now()
            }
          }
          window.scope7=()=>{
            const a=read7()
            return a.paused&&!a.anchorStored&&a.extent<=innerWidth+1&&!a.clipped.length&&a.bands.every(px=>px>=6)&&
              a.targets.every(b=>b[2]>=48&&b[3]>=(innerWidth<=900?48:42))&&a.timestamp===a.summaryTime.text&&
              a.cursor.text===a.pointer.text&&a.cursor.flags===a.pointer.flags&&a.summaryTime.dir==='ltr'&&
              a.table.headers.length===4&&a.table.headers.every(v=>v[0]==='col')&&a.table.rows.length===13&&
              a.table.rows.every(row=>row.heading==='row'&&row.target[2]>=48&&row.target[3]>=48&&row.data.length===3)
          }
          window.pairs7=()=>{
            const packet={}
            for(const key of ['c','wind','humidity','msl','cloud','rate','total','swe','dust','pm25','pm10']){
              set11('.ex-layer',key)
              step7(0)
              packet[key]=read7()
            }
            return packet
          }
          window.mode7=()=>[at7('.pair-site'),at7('.ex-coords'),at7('.ex-valid'),q11('.ex-layer').value,
            q11('.ex-time').valueAsNumber,q11('.ex-across').open,q11('.ex-pin').getAttribute('aria-pressed')]");
        for(int i=0;i<4;i++){
            string id=new[]{"ar-metric","en-metric","en-imperial","ar-imperial"}[i];
            int width=new[]{390,1280,320,1024}[i],height=new[]{844,950,700,850}[i];
            string lang=id.Substring(0,2),theme=i%2==0?"dark":"light";
            if(i>0)await Visit("home");
            window.ClientSize=new Size((int)(width*dpi),(int)(height*dpi));
            await Js("if(document.documentElement.lang!=='"+lang+"')q11('#lang').click();set11('#theme','"+theme+"');if(!!pref11().imperial!=="+(i>=2?"true":"false")+")q11('#units').click()");
            await Check("local locations "+id,"pref11().networkPaused&&q11('#welcome .offline-map')&&innerWidth==="+width+"&&document.documentElement.lang==='"+lang+"'&&document.documentElement.dataset.theme==='"+theme+"'");
            await Js("q11('#welcome .offline-map').click()");
            await Check("unmodified archive "+id,"q11('.ex-map')?.width>1&&q11('.ex-jump')?.options[2]?.text==='NODE'&&q11('.ex-pair')?.hidden&&q11('.ex-across')?.hidden&&!q11('.ex-query')");
            await Js("set11('.ex-layer','c');pick7(0);step7(0);q11('.ex-pin').click()");
            await Check("new anchor "+id,"q11('.ex-exchange')?.disabled&&q11('.ex-pin').getAttribute('aria-label')===at7('.ex-pin')&&q11('.ex-pin').getAttribute('aria-pressed')==='true'&&at7('.pair-delta').startsWith('0 ')&&!q11('.ex-across').open&&!q11('.pair-table')");
            await Js("pick7(1);scroll7('.ex-pair')");
            await Check("node versus interpolated anchor "+id,"!q11('.ex-exchange').disabled&&q11('.pair-anchor').dataset.quality.includes('Interpolated')&&!q11('.ex-value').dataset.quality.includes('Interpolated')&&q11('.pair-delta').dataset.quality.includes('Interpolated')&&at7('.pair-time')==='2026-12-14 09:00 UTC'");
            await Capture("summary-"+id);
            await Js("q11('.ex-across summary').click()");
            await Check("native forecast times "+id,"open7()&&scope7()");
            await Js("scroll7('.ex-across','start')");
            await Capture("native-"+id);
            File.WriteAllText(Path.Combine(folder,"cells-"+id+".json"),await Js("pairs7()"));
            await Js("set11('.ex-layer','msl');step7(0);scroll7('.ex-pair')");
            await Read("pressure-"+id,"read7()");
            await Check("pressure and UTC "+id,"scope7()&&(pref11().imperial?at7('.pair-delta')==='−0.01 < Δ < 0 inHg':at7('.pair-delta')==='-0.17 hPa')");
            await Capture("pressure-"+id);
            await Js("q11('.ex-exchange').click()");
            await Check("swap retains coordinates "+id,"scope7()&&at7('.pair-site')==='33.250°, 44.500°'&&at7('.ex-coords')==='33.320°, 44.370°'&&(pref11().imperial?at7('.pair-delta')==='0 < Δ < 0.01 inHg':at7('.pair-delta')==='+0.17 hPa')");
            await Read("swapped-"+id,"read7()");
            await Js("q11('.ex-exchange').click();set11('.ex-layer','wind');step7(1)");
            await Check("interpolated hour has no selected native row "+id,"!q11('.ex-time-choice[aria-current]')&&at7('.ex-valid')==='2026-12-14 10:00 UTC'&&q11('.ex-value').dataset.quality.includes('Interpolated')");
            await Read("intermediate-"+id,"read7()");
            await Js("rows7()[5].querySelector('button').click()");
            await Check("model hour selected after midnight "+id,"scope7()&&document.activeElement===q11('.ex-time')&&q11('.ex-time').valueAsNumber===15&&at7('.ex-valid')==='2026-12-15 00:00 UTC'&&rows7()[5].querySelector('[aria-current=time]')&&q11('.ex-play').getAttribute('aria-pressed')==='false'");
            await Capture("linked-"+id);
            await Read("linked-"+id,"read7()");
            await Js("window.origin7=JSON.stringify(mode7());q11('#units').click()");
            await Check("display preserves open pair "+id,"open7()&&q11('.ex-map')?.width>1&&JSON.stringify(mode7())===origin7&&scope7()");
            await Js("q11('#units').click()");
            await Check("back to units "+id,"open7()&&q11('.ex-map')?.width>1&&JSON.stringify(mode7())===origin7&&scope7()");
            await Js("pick7(5);scroll7('.ex-stage','center')");
            await Task.Delay(160);
            await Read("distant-"+id,"read7()");
            await Capture("distant-"+id);
            await Js("q11('.ex-pin').click();pick7(2);q11('.ex-pin').click();pick7(3);set11('.ex-layer','swe');step7(0);q11('.ex-across summary').click()");
            await Check("zero separate from missing "+id,"open7()&&at7('.pair-anchor').startsWith('0 ')&&at7('.ex-value')==='—'&&at7('.pair-delta')==='—'&&q11('.ex-pair').dataset.quality.includes('Unavailable')");
            await Read("masked-"+id,"read7()");
            await Js("scroll7('.ex-pair')");
            await Capture("missing-"+id);
            await Js("pick7(4);set11('.ex-layer','total');step7(0)");
            await Check("native accumulation "+id,"open7()&&q11('.ex-time').step==='3'&&at7('.ex-value')===(pref11().imperial?'0.47 in':'11.9 mm')");
            await Read("total-"+id,"read7()");
            await Js("(()=>{const const7=rows7()[0].querySelector('button');const7.focus();const7.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))})()");
            await Check("return to summary "+id,"!q11('.ex-across').open&&!q11('.pair-table')&&document.activeElement===q11('.ex-across summary')");
            await Js("q11('.ex-pin').click()");
            await Check("remove pin "+id,"q11('.ex-pair').hidden&&!at7('.ex-pair')&&q11('.ex-across').hidden&&q11('.ex-anchor-dot').hidden&&q11('.ex-exchange').hidden");
            if(before!=File.ReadAllText(trace))throw new InvalidDataException("unexpected request");
        }
        await Visit("home");
        await Check("all location panels disposed","!q11('.wx-explorer')&&q11('#welcome .offline-map')&&pref11().networkPaused");
        if(before!=File.ReadAllText(trace))throw new InvalidDataException("replay changed");
    }
}
