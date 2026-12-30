using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

static partial class Probes {
    // Dedicated empty replay profile only. Static public waypoints from the
    // existing archived test response, never an owner's route or coordinates.
    static async Task ItineraryChecks(Form window,double dpi) {
        string[] args=Environment.GetCommandLineArgs();
        string trace=Path.Combine(folder,"replay.txt");
        string first=File.ReadAllText(trace);
        if(args.Length!=3||args[1]!="--itinerary"||args[2]!="--offline-corpus"||
            !first.Contains("e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2")||
            File.ReadAllLines(trace).Length!=6||
            !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("EMPTY STORAGE"))throw new InvalidDataException("itinerary fixture");
        // Observe the ordinary product focus path. Do not move native focus.
        await ToolsR11();
        File.AppendAllText(log,"host-focus-before "+window.ContainsFocus+" "+v.ContainsFocus+" "+await Js("document.hasFocus()")+"\n");
        await Task.Delay(120);
        File.AppendAllText(log,"host-focus-after "+window.ContainsFocus+" "+v.ContainsFocus+" "+await Js("document.hasFocus()")+"\n");
        await Js(@"(()=>{
          const send=window.fetch;
          window.tripWitness=[];
          window.fetch=(url,...args)=>{
            const u=new URL(url);
            if(u.hostname==='api.open-meteo.com'&&u.searchParams.get('latitude')?.includes(','))
              tripWitness.push(Date.now());
            return send.call(window,url,...args)
          };
          const root=()=>q11('.trip-planner');
          const els=(sel,n=root())=>Array.from(n.querySelectorAll(sel));
          const text=n=>n.innerText;
          const rect=n=>{const b=n.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom]};
          const segment=n=>{
            const box=rect(n),s=n.firstChild;
            if(!s||s.nodeType!==3||n.childNodes.length!==1||!s.length)throw Error('non-atomic text');
            const half=i=>{const range=new Range();range.setStart(s,i);range.setEnd(s,i+1);return rect(range)};
            const a=half(0),b=half(s.length-1),same=Math.abs(a[1]-b[1])<1.5;
            return {text:n.textContent,dir:n.dir,box,first:same?[a[0],a[2]]:null,last:same?[b[0],b[2]]:null}
          };
          const table=n=>({
            rows:Array.from(n.rows,r=>Array.from(r.cells,text)),scopes:els('th',n).map(x=>x.scope),
            outer:n.parentElement.clientWidth,inner:n.parentElement.scrollWidth
          });
          const announced=()=>q11('.trip-planner > [role=status]');
          const counts=()=>({at:Date.now(),requests:tripWitness.length});
          const area=()=>q11('.trip-comparison');
          const actions=()=>els('.trip-delays button');
          window.tripStart=()=>{
            const cfg=pref11();
            window.tripArchive={lang:document.documentElement.lang,dir:document.dir,theme:document.documentElement.dataset.theme,
              width:innerWidth,height:innerHeight,scale:devicePixelRatio,unit:cfg.imperial?'imperial':'metric',start:Date.now(),
              route:q11('.trip-route textarea').value,speed:q11('.trip-speed input').value,departure:q11('.trip-departure input').value,
              receivedIndex:tripWitness.length,states:[],errors:[]};
            window.tripStore=JSON.stringify([localStorage,sessionStorage]);window.tripFocus=[];
          };
          window.tripState=name=>{
            const open=area().open;
            const pressed=actions().map(b=>b.getAttribute('aria-pressed')==='true');
            const active=document.activeElement;
            if(name!=='closed'){
              const aside=q11('aside'), viewBottom=getComputedStyle(aside).position==='fixed'?rect(aside)[1]:innerHeight;
              const [left,top,right,bottom]=rect(active);
              const visible=left>=0&&right<=innerWidth&&top>=0&&bottom<=viewBottom&&active.checkVisibility({checkVisibilityCSS:true})&&
                active.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2));
              tripFocus.push({name,active:area().contains(active)?text(active):null,documentFocus:document.hasFocus(),
                left,top,right,bottom,viewBottom,visible});
            }
            const isolates=els('bdi').filter(n=>n.getClientRects().length&&n.checkVisibility({checkVisibilityCSS:true})).map(segment);
            tripArchive.states.push({...counts(),name,open,delay:open?pressed.indexOf(true)+1:null,pressed,
              focus:active&&area().contains(active)&&active.matches('summary,button')?text(active):null,
              documentFocus:document.hasFocus(),bodyWidth:document.documentElement.scrollWidth,header:text(announced()),
              cards:els('.trip-card').map(text),notes:els('.trip-results > p').map(text),
              table:table(q11('.trip-results > .lab-scroll table')),comparison:open?els('.trip-comparison table').map(table):null,
              isolates});
          };
          window.tripButton=b=>{b.focus();b.click()};
          window.tripEdit=()=>{
            const input=q11('.trip-speed input');input.value=String(Number(input.value)-1);
            input.dispatchEvent(new Event('input',{bubbles:true}));
            tripArchive.edited={...counts(),remainingCards:els('.trip-card').length,remainingTables:els('.trip-results table').length,
              oldStatus:!!announced().textContent,compareVisible:!!area()};
            if(tripStore!==JSON.stringify([localStorage,sessionStorage]))tripArchive.errors.push('storage changed');
            tripArchive.end=Date.now();
            return tripArchive
          };
        })()");
        string expected=first;
        for(int i=0;i<4;i++){
            var id=new[]{"ar-metric","en-metric","en-imperial","ar-imperial"}[i];
            int width=new[]{390,1280,320,1024}[i],height=new[]{844,950,700,850}[i];
            string lang=id.Substring(0,2),theme=i%2==0?"dark":"light";
            if(i>0)await Visit("home");
            window.ClientSize=new System.Drawing.Size((int)(width*dpi),(int)(height*dpi));
            await Js("if(document.documentElement.lang!=='"+lang+"')q11('#lang').click();set11('#theme','"+theme+"');if(!!pref11().imperial!=="+(i>=2?"true":"false")+")q11('#units').click()");
            await Visit("lab");
            await Check("route shell "+id,"q11('.lab-trip')&&innerWidth==="+width+"&&innerHeight==="+height+"&&document.documentElement.lang==='"+lang+"'&&document.documentElement.dataset.theme==='"+theme+"'&&Date.now()===1797384080256");
            await Js("q11('.lab-tools').open=true;q11('.lab-trip').click();tripStart();q11('.trip-submit').click()");
            await Check("route results "+id,"q11('.trip-results table')&&q11('.trip-comparison summary')&&all11('.trip-card').length===4&&tripWitness.length==="+(i+1));
            await Js("q11('.trip-results > .lab-scroll table thead tr').cells[2].scrollIntoView({block:'center',inline:'center',behavior:'instant'})");
            await Capture("baseline-"+id);
            await Js("tripState('closed');tripButton(q11('.trip-comparison summary'))");
            await Check("departure alternatives "+id,"q11('.trip-comparison').open&&all11('.trip-pairs table').length===4");
            for(int j=0;j<3;j++){
                await Js("tripButton(all11('.trip-delays button')["+j+"])");
                await Task.Delay(130);
                string label=new[]{"one","two","three"}[j];
                await Js("tripState('"+label+"')");
                if(j==1){
                    await Js("q11('.trip-comparison').scrollIntoView({block:'start',behavior:'instant'})");
                    await Capture("itinerary-"+id);
                }
            }
            await Js("tripButton(q11('.trip-comparison summary'))");
            await Check("collapsed departures "+id,"!q11('.trip-comparison').open&&!q11('.trip-pairs table')");
            var result=await Js("(()=>{tripState('closedAgain');return tripEdit()})()");
            using(var w=new StreamWriter(new FileStream(Path.Combine(folder,id+".json"),FileMode.CreateNew)))w.Write(result);
            var keyboard=await Js("tripFocus");
            using(var w=new StreamWriter(new FileStream(Path.Combine(folder,"focus-"+id+".json"),FileMode.CreateNew)))w.Write(keyboard);
            expected+="capture bc646c460fc1ee6247007fad5af5f3aa06dc519c1d31901acce4f00372430697\n";
            if(File.ReadAllText(trace)!=expected)throw new InvalidDataException("route request ledger");
            await Check("itinerary "+id,@"(()=>{
              const o=tripArchive;
              return o.errors.length===0&&o.states.length===5&&o.edited.remainingTables===0&&!o.edited.oldStatus&&!o.edited.compareVisible&&
                o.states.every(s=>s.requests===o.receivedIndex+1&&s.bodyWidth<=innerWidth&&s.at===o.start&&s.cards.length===4&&s.table.rows.length===5&&
                  s.pressed.filter(Boolean).length===1&&(!s.open||s.comparison.length===4));
            })()");
        }
    }
}
