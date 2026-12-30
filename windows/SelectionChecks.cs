using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

static partial class Probes {
    // A separate QA entry with the same sealed bytes as RunComparison.
    static async Task SelectionChecks(Form window,double dpi) {
        var trace=Path.Combine(folder,"replay.txt");
        if(!File.ReadAllText(trace).StartsWith("ARCHIVED NOAA REGIONAL / no transport / no clock override\n")||
            File.ReadAllLines(trace).Length!=2)throw new InvalidDataException();
        await ToolsR11();
        await PutRuns();
        await Js("set11('#theme','dark')");
        File.AppendAllText(trace,"SHA256 "+RunsSeal+"\n");
        string before=File.ReadAllText(trace);
        await Js(@"window.readPlace=()=>{
            const txt=s=>q11(s)?.textContent??null,sel=s=>q11(s)?.value??null;
            const cmp=q11('.run-choose[aria-current=time]')?.closest('tr')
            return {
              site:txt('.ex-coords'),fix:q11('.ex-pin')?.getAttribute('aria-pressed'),anchor:txt('.ex-pair'),
              valid:txt('.ex-valid'),layer:sel('.ex-layer'),region:sel('.atlas-region'),level:sel('.atlas-level'),
              run:txt('.atlas-notice bdi'),value:txt('.ex-value'),step:sel('.ex-time'),
              lang:document.documentElement.lang,imperial:!!pref11().imperial,theme:document.documentElement.dataset.theme,
              open:q11('.run-history')?.open??false,field:sel('.run-field'),chosen:cmp?.dataset.utc??null,
              comparison:cmp?.querySelector('.run-latest')?.textContent??null,ref:txt('.run-position'),
              unit:txt('.run-table caption bdi'),tag:q11('.ex-value')?.dataset.quality,paused:pref11().networkPaused,
              agenda:all11('.run-period bdi').map(b=>b.textContent),
              fit:document.documentElement.scrollWidth<=innerWidth+1
            }
        };
        window.safePlace=()=>{
          const now=readPlace(),then=window.frozenPlace;
          return ['site','valid','layer','region','level','run','step','fix','open','field','chosen','ref','paused'].every(k=>now[k]===then[k])&&
            now.fix==='true'&&now.anchor.includes('36.232')&&now.anchor.includes('43.951')&&now.fit&&now.value!=='—'&&now.comparison!==null&&
            now.agenda.length===4&&now.agenda.join('|')===then.agenda.join('|')
        }");
        string[] actions={"q11('#units').click()","q11('#lang').click()","set11('#theme','light')"};
        for(int i=0;i<actions.Length;i++) {
            if(i>0)await Visit("home");
            await OpenRunAtlas();
            await ShowRuns();
            await Check("region primed "+i,"q11('.ex-jump').options[4]?.text==='OMDB'&&q11('.ex-map').clientWidth>=180&&q11('.ex-map').width>1");
            await Set("ex-jump","1");
            await Check("first station "+i,"q11('.ex-coords').textContent==='36.232°, 43.951°'");
            await Js("q11('.ex-pin').click()");
            await Set("ex-jump","3");
            await Set("run-field","wind");
            await Check("new station "+i,"q11('.run-position').textContent==='25.254°, 55.366°'&&all11('.run-choose').length===3");
            await Js("row16(2).querySelector('button').click()");
            await Check("linked time "+i,"q11('.ex-layer').value==='wind'&&row16(2).querySelector('button').getAttribute('aria-current')==='time'");
            await Js("window.frozenPlace=readPlace();q11('.ex-value').scrollIntoView({block:'center',behavior:'instant'})");
            await Read("before-"+i,"frozenPlace");
            if(i<2)await Capture("before-"+i);
            await Js(actions[i]);
            await Check("new rendering "+i,"q11('.ex-map')?.width>1&&q11('.ex-value')&&(!q11('.run-history')?.open||all11('.run-choose').length===3)");
            await Task.Delay(350);
            await Js("q11('.ex-value').scrollIntoView({block:'center',behavior:'instant'})");
            await Read("after-"+i,"readPlace()");
            await Read("same-"+i,"safePlace()");
            await Capture("after-"+i);
        }
        await Visit("home");
        await Js("q11('#welcome .offline-map').click()");
        await Check("independent static field mounted","q11('.ex-map')?.clientWidth>0&&!q11('.atlas-region')&&q11('.ex-jump').options[4].text==='OMDB'");
        await Js(@"window.pickPoint5=()=>{
           set11('.ex-layer','wind')
           set11('.ex-jump','1')
           q11('.ex-pin').click()
           set11('.ex-jump','3')
           const step=q11('.ex-time')
           step.value=String(+step.max-1)
           step.dispatchEvent(new Event('input',{bubbles:true}))
        };
        window.point5=()=>[q11('.ex-coords').textContent,q11('.ex-valid').textContent,q11('.ex-time').value,
          q11('.ex-meta bdi').textContent,q11('.ex-pin').getAttribute('aria-pressed'),q11('.ex-layer').value,
          q11('.atlas-region')?.value??null,JSON.stringify(pref11().mapPrefs)]
        pickPoint5();window.oldPoint5=point5()");
        await Read("fixed-before","oldPoint5");
        await Check("selected fixed hour","oldPoint5[0]==='25.254°, 55.366°'&&oldPoint5[4]==='true'&&oldPoint5[5]==='wind'");
        await Js("q11('#units').click();q11('#lang').click()");
        await Check("selected fixed hour after two immediate switches","q11('.ex-value')&&JSON.stringify(oldPoint5)===JSON.stringify(point5())");
        await Read("fixed-after","point5()");
        await Js("q11('.atlas-mode').click()");
        await Check("world surface ready","q11('.atlas-region')?.value==='W'&&q11('.ex-map')?.clientWidth>0&&q11('.ex-time')?.max==='12'");
        await Js("pickPoint5();window.oldPoint5=point5()");
        await Check("world surface has new point","oldPoint5[0]==='25.254°, 55.366°'&&oldPoint5[4]==='true'&&oldPoint5[5]==='wind'&&oldPoint5[6]==='W'");
        await Read("world-before","oldPoint5");
        await Js("q11('#units').click();q11('#lang').click()");
        await Check("world hour pin and public viewport unchanged","q11('.ex-value')&&JSON.stringify(oldPoint5)===JSON.stringify(point5())");
        await Read("world-after","point5()");
        await Js("set11('.atlas-level','500');q11('#units').click()");
        await Check("pressure retained without hidden surface","q11('.atlas-region').value==='W'&&q11('.atlas-level').value==='500'&&!q11('.atlas-level').disabled&&!q11('.ex-value')&&q11('.atlas-notice').textContent.length>0");
        await Js("set11('.atlas-region','A');q11('#lang').click()");
        await Check("aerosol retained without hidden surface","q11('.atlas-region').value==='A'&&q11('.atlas-level').value==='surface'&&q11('.atlas-level').disabled&&!q11('.ex-value')&&q11('.atlas-notice').textContent.length>0");
        await Js("set11('.atlas-region','R');q11('#lang').click();q11('#units').click()");
        await Check("in-flight regional open settles after redraw","q11('.atlas-region')?.value==='R'&&q11('.ex-map')?.clientWidth>0&&q11('.run-history')&&!q11('.run-history').open&&!q11('.run-table')&&q11('.ex-pin').getAttribute('aria-pressed')==='false'");
        await Visit("home");
        await Check("cycle probe released","!q11('.run-history')&&!q11('canvas')&&pref11().networkPaused");
        if(before!=File.ReadAllText(trace))throw new InvalidDataException("unexpected transport");
        var record=File.ReadAllText(log);
        for(int i=0;i<actions.Length;i++)if(!record.Contains("same-"+i+" true\n"))
            throw new InvalidDataException("location time or level changed");
    }
    static async Task SelectKey(bool escape){
        foreach(string phase in new[]{"keyDown","keyUp"}){
            string key=escape?"Escape":"ArrowDown",num=escape?"27":"40";
            string json="{\"type\":\""+phase+"\",\"key\":\""+key+"\",\"code\":\""+key+
                "\",\"windowsVirtualKeyCode\":"+num+",\"nativeVirtualKeyCode\":"+num+"}";
            await v.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent",json);
        }
    }
    static async Task LinkedHours(Form window,double dpi){
        await Visit("home");
        var trace=Path.Combine(folder,"replay.txt");
        string initial=File.ReadAllText(trace);
        await Js(@"window.readHour5=()=>{
          const g=s=>q11('#graph .wx-'+s),s=g('step'),index=s.valueAsNumber,
            row=g('table').querySelectorAll('tbody tr')[index],linked=q11('.hour-to-chart'),
            clock=q11('.cell[aria-expanded=true]'),label=clock?.getAttribute('aria-label')
          return {length:all11('.cell').length,lang:document.documentElement.lang,
            narrow:innerWidth,theme:document.documentElement.dataset.theme,step:index,selected:q11('.hour-slider').valueAsNumber,
            utc:Number(q11('#hour-panel').dataset.at),button:linked.getAttribute('aria-label'),target:[linked.offsetWidth,linked.offsetHeight],
            clock:label,large:clock?.querySelector('strong')?.textContent,main:q11('#hour-field select').value,
            field:g('field').value,unit:g('unit').textContent,instant:g('stamp').textContent,
            tableAt:row.querySelector('th').textContent,tableValue:row.querySelector('td').textContent,
            quality:row.querySelector('td').dataset.quality,spoken:s.getAttribute('aria-valuetext'),shown:g('number').textContent,
            focus:document.activeElement===s,layout:document.documentElement.scrollWidth<=innerWidth+1}
        };
        window.visible5=n=>{
          if(!n||!n.checkVisibility({checkVisibilityCSS:true}))return false
          const r=n.getBoundingClientRect(),target=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
          const bottom=innerWidth<=900?q11('aside').getBoundingClientRect().top:innerHeight
          return r.top>=0&&r.bottom<=bottom+1&&r.left>=-1&&r.right<=innerWidth+1&&(target===n||n.contains(target))
        };
        window.table5=()=>{
          const panel=q11('#graph .wx-table'),s=q11('#graph .wx-step')
          const selected=panel.querySelectorAll('input:checked'), rows=panel.querySelectorAll('tr[aria-current=time]'),
            check=selected[0], row=rows[0]
          return !!(panel.open&&selected.length===1&&rows.length===1&&row.contains(check)&&check.value===s.value&&
            row.querySelector('td').textContent===q11('#graph .wx-number').textContent&&
            s.getAttribute('aria-valuetext').startsWith(row.querySelector('th').textContent)&&
            check.closest('label').offsetHeight>=48&&check.closest('label').offsetWidth>=48)
        }");
        int total=0;
        var vars=new[]{"c","feels","precip","gust","visibility","uv"};
        for(int turn=0;turn<4;turn++){
            int width=new[]{320,800,390,1280}[turn],height=new[]{704,932,844,950}[turn],n=new[]{24,48,72,72}[turn];
            window.ClientSize=new System.Drawing.Size((int)(width*dpi),(int)(height*dpi));
            string language=turn%2==0?"ar":"en",theme=turn<2?"light":"dark",id=language+"-"+width;
            await Js("if(document.documentElement.lang!=='"+language+"')q11('#lang').click();set11('#theme','"+theme+"');if(!!pref11().imperial!=="+(turn==1||turn==2?"true":"false")+")q11('#units').click();q11('#graph [data-value=\""+n+"\"]').click()");
            await Check("chart scope "+id,"innerWidth==="+width+"&&all11('.cell').length==="+n+"&&document.documentElement.lang==='"+language+"'&&document.documentElement.dataset.theme==='"+theme+"'");
            for(int j=0;j<vars.Length;j++){
                int k=new[]{0,3,n-1,7,1,n-2}[j];
                string key=vars[j];
                await Js("set11('#hour-field select','"+key+"');all11('.cell')["+k+"].click()");
                await Check("hour "+id+" "+key,"!q11('#hour-panel').hidden&&q11('.hour-slider').valueAsNumber==="+k+"&&!q11('.hour-to-chart').disabled");
                await Js("q11('.hour-actions').scrollIntoView({block:'center',behavior:'instant'})");
                if(j==3)await Capture("actions-"+id);
                await Js("q11('.hour-to-chart').click()");
                await Task.Delay(100);
                await Read("link-"+id+"-"+key,"readHour5()");
                await Check("hour reading "+id+" "+key,"(()=>{const r=readHour5();return r.focus&&r.layout&&r.main===r.field&&r.step===r.selected&&r.field==='"+key+"'&&r.step==="+k+"&&r.shown===r.tableValue&&r.spoken.startsWith(r.tableAt)&&r.instant.startsWith(r.tableAt)&&r.target.every(x=>x>=48)&&visible5(q11('#graph .wx-step'))})()",2);
                if(j==3)await Capture("chart-"+id);
                total++;
            }
            await Js(@"(()=>{
              const b=q11('.hour-value[data-key=bearing] .wi-angle'),p=q11('#conditions .figure[data-field=bearing] .wi-angle')
              const bounds=n=>{
                if(!n||n.dir!=='ltr'||n.childNodes.length!==1||!/^\d{1,3}°$/.test(n.textContent))return null
                const c=n.firstChild,len=c.length,measure=(a,b)=>{
                  const range=document.createRange();range.setStart(c,a);range.setEnd(c,b)
                  const r=range.getBoundingClientRect()
                  return [r.left,r.right,r.top,r.bottom]
                }
                return {text:n.textContent,lastDigit:measure(len-2,len-1),degree:measure(len-1,len)}
              }
              window.angles5=[bounds(b),bounds(p)]
            })()");
            await Read("angles-"+id,"angles5");
            await Check("degree follows digits "+id,"angles5.length===2&&angles5.every(a=>a&&a.degree[0]>=a.lastDigit[1]-.5&&a.degree[1]>a.degree[0]&&Math.abs(a.degree[2]-a.lastDigit[2])<1)");
            await Js("q11('#graph .wx-table').open=true");
            await Check("current sample in table "+id,"table5()");
            await Js("(()=>{const radios5=all11('#graph .wx-table input[type=radio]');radios5[3].closest('label').click();radios5[3].focus();radios5[3].scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})})()");
            await Check("native table control "+id,"table5()&&q11('#graph .wx-step').value==='3'&&visible5(q11('#graph .wx-table input:checked'))");
            await SelectKey(false);
            await Check("next sample with keyboard "+id,"table5()&&q11('#graph .wx-step').value==='4'&&document.activeElement===q11('#graph .wx-table input:checked')");
            await Read("table-"+id,"[readHour5(),all11('#graph .wx-table input').length,q11('#graph .wx-table input:checked').getAttribute('aria-label')]");
            await Capture("table-"+id);
            await Js(@"window.hold5=readHour5();q11('#units').click()");
            await Check("same chart time after unit switch "+id,"(()=>{const r=readHour5();return table5()&&r.step===hold5.step&&r.selected===hold5.selected&&r.utc===hold5.utc&&r.field===hold5.field&&r.instant===hold5.instant&&r.main===hold5.main&&r.tableAt===hold5.tableAt&&r.layout})()");
            await Read("retained-"+id,"readHour5()");
            await Js("q11('#graph .wx-table input:checked').focus()");
            await SelectKey(true);
            await Check("escape returns to visible card "+id,"q11('#hour-panel').hidden&&document.activeElement===all11('.cell')["+(n-2)+"]&&visible5(document.activeElement)");
            await Check("hour fully inside strip "+id,@"(()=>{
                const card=document.activeElement.getBoundingClientRect(),strip=q11('#hours').getBoundingClientRect()
                return card.left>=strip.left-.5&&card.right<=strip.right+.5
            })()");
            await Read("card-"+id,"[document.activeElement.getBoundingClientRect().toJSON(),q11('#hours').getBoundingClientRect().toJSON()]");
            if(width==320||width==1280)await Capture("return-"+id);
            await Js("q11('#graph .wx-table').open=false");
        }
        if(total!=24||initial!=File.ReadAllText(trace))throw new InvalidDataException("unexpected traffic or missing samples");
        File.AppendAllText(log,"PASS twenty four hour links with no new requests\n");
    }
    // An isolated simulation of elapsed time on the existing Baghdad packet.
    // Never modifies any real clock or serves a new forecast or observation.
    static async Task RolloverChecks(Form window,double dpi){
        string[] args=Environment.GetCommandLineArgs();
        var trace=Path.Combine(folder,"replay.txt");
        string first=File.ReadAllText(trace);
        if(args.Length!=3||args[1]!="--rollover"||args[2]!="--offline-corpus"||
            !first.Contains("e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2")||
            File.ReadAllLines(trace).Length!=6)throw new InvalidDataException("fixture");
        await ToolsR11();
        window.ClientSize=new System.Drawing.Size((int)(390*dpi),(int)(844*dpi));
        await Check("archived city time","Date.now()===1797384080256&&innerWidth===390");
        await Js(@"window.read5=()=>{
          const row=q11('#graph .wx-step'),card=q11('#hour-panel'),chart=q11('#graph .plot-holder')?._reading?.();
          return {now:Date.now(),field:chart?.field??null,stamp:chart?.at??null,display:q11('#graph .wx-stamp')?.textContent,
            at:card.hidden?null:Number(card.dataset.at),step:row?.valueAsNumber??null,slot:card.hidden?null:q11('.hour-slider')?.valueAsNumber,
            visible:!q11('#report').hidden&&!!row,chosen:document.activeElement===row&&!!row,
            inTable:q11('#graph .wx-table input:checked')===document.activeElement,
            speech:row?.getAttribute('aria-valuetext'),text:q11('#graph .wx-number')?.textContent,
            quality:q11('#graph .wx-legend')?.dataset.quality,zoom:q11('#graph .wx-zoom')?.getAttribute('aria-pressed'),
            table:q11('#graph .wx-table')?.open,notice:q11('#graph .wx-note')?.textContent,status:q11('#status')?.textContent}
        };
        window.advance5=delta=>{
          if(!Number.isSafeInteger(delta)||delta<0||delta>90000000)throw Error()
          const next=1797384080256+delta
          if(next<=Date.now())throw Error()
          Date.now=()=>next
          document.dispatchEvent(new Event('visibilitychange'))
        };
        set11('#hour-field select','gust')
        all11('.cell')[5].click();q11('.hour-to-chart').click()
        q11('#graph .wx-zoom').click();q11('#graph .wx-step').focus({preventScroll:true});
        window.initial5=read5()");
        await Check("linked at the original time","initial5.at===initial5.stamp&&initial5.stamp===1797404400000&&initial5.step===5&&initial5.chosen&&initial5.slot===5&&initial5.zoom==='true'&&initial5.field==='gust'");
        await Read("initial","read5()");
        await Js(@"window.anchor5=i=>{
          const x=read5()
          return x.at===initial5.at&&x.stamp===initial5.stamp&&x.display===initial5.display&&x.text===initial5.text&&
            x.field==='gust'&&x.step===i&&x.slot===i&&x.zoom==='true'
        };advance5(900000)");
        await Read("quarter","read5()");
        await Check("quarter hour preserves both readings","anchor5(5)&&read5().chosen",3);
        await Js("advance5(3600000)");
        await Read("hour","read5()");
        await Check("hour rollover retains UTC rather than index","anchor5(4)&&read5().chosen&&read5().quality.includes('Stale')",3);
        await Js("q11('#graph .wx-table').open=true");
        await Check("rows ready","q11('#graph .wx-table input:checked')?.value==='4'");
        await Js("q11('#graph .wx-table input:checked').focus();advance5(7200000)");
        await Read("table","read5()");
        await Check("table selection and focus follow UTC","anchor5(3)&&read5().table&&read5().inTable&&q11('#graph .wx-table input:checked')?.value==='3'",3);
        await Capture("same-hour");
        await Read("kept-box","[q11('.cell[aria-expanded=true]').getBoundingClientRect().toJSON(),q11('#hours').getBoundingClientRect().toJSON()]");
        await Check("highlight fully in strip after time refresh",@"(()=>{
          const b=q11('.cell[aria-expanded=true]').getBoundingClientRect(),s=q11('#hours').getBoundingClientRect()
          return b.left>=s.left-.5&&b.right<=s.right+.5
        })()",2);
        await Js("q11('#graph .wx-table').open=false;q11('#graph .wx-step').focus();advance5(21600000)");
        await Read("outside","read5()");
        await Check("old hour left the window and is disclosed","read5().at===null&&read5().step===0&&read5().stamp>initial5.stamp&&read5().notice.includes('العينة السابقة')&&read5().status.includes('الساعة السابقة')",3);
        await Capture("moved");
        await Js("advance5(86400000)");
        await Read("expired","read5()");
        await Check("expired forecast is never shown as current","!read5().visible&&q11('#report').hidden&&!q11('#graph .wx-step')&&q11('#welcome .offline-map')",3);
        if(first!=File.ReadAllText(trace))throw new InvalidDataException("unrequested refresh");
        File.AppendAllText(log,"PASS elapsed-time simulation without transport\n");
    }
    static async Task CursorChecks(Form window,double dpi) {
        await ToolsR11();
        await Js("set11('#theme','dark')");
        await Visit("charts");
        await Check("main hourly chart ready","q11('#extra .wx-step')?.max>=17&&q11('#extra .wx-field')&&q11('#extra .wx-table')");
        await Js(@"window.cursor16=()=>{
          const q=s=>q11('#extra .wx-'+s),step=q('step')
          return {row:step.valueAsNumber,field:q('field').value,unit:q('unit').textContent,lang:document.documentElement.lang,
            theme:document.documentElement.dataset.theme,expanded:q('zoom').getAttribute('aria-pressed'),table:q('table').open,
            choice:step.getAttribute('aria-valuetext'),data:q('table').querySelectorAll('tbody tr')[step.valueAsNumber].textContent}
        }");
        string[] actions={"q11('#units').click()","q11('#lang').click()","set11('#theme','light')"};
        for(int i=0;i<actions.Length;i++) {
            await Js(@"(()=>{
              const q=s=>q11('#extra .wx-'+s)
              set11('#extra .wx-field','wind')
              if(q('zoom').getAttribute('aria-pressed')!=='true')q('zoom').click()
              const step=q('step');step.value=17;step.dispatchEvent(new Event('input',{bubbles:true}))
              q('table').open=true
              step.scrollIntoView({behavior:'instant',block:'center'})
            })()");
            await Check("cursor primed "+i,"(()=>{const s=cursor16();return s.expanded==='true'&&s.table&&s.field==='wind'&&s.row===17})()");
            await Read("before-"+i,"cursor16()");
            if(i==0)await Capture("selected-hour");
            await Js(actions[i]);
            await Check("chart active "+i,"q11('#extra .wx-step')?.max>=17");
            await Task.Delay(220);
            await Read("after-"+i,"cursor16()");
            await Read("same-"+i,"(()=>{const s=cursor16();return s.expanded==='true'&&s.table&&s.field==='wind'&&s.row===17})()");
            await Js("q11('#extra .wx-step').scrollIntoView({behavior:'instant',block:'center'})");
            await Capture("after-"+i);
        }
        var record=File.ReadAllText(log);
        for(int i=0;i<actions.Length;i++)if(!record.Contains("same-"+i+" true\n"))
            throw new InvalidDataException("chart selection changed");
        await LinkedHours(window,dpi);
    }
}
