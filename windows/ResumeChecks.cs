using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

static partial class Probes {
    // One closed corpus and explicit static public examples only. The point
    // request is refused inside this test. It cannot reach the relay or NOAA.
    const string ResumeProbe=@"(()=>{
  const source=window.fetch, demo=1797384080256, eta=1797384240000
  let clock=demo,mode,release,editor,chosen,panel
  Date.now=()=>clock
  window.start8=id=>{
    clock=demo
    release=null
    mode='ordinary'
    window.history8={id,source:'public archived test',device:false,approval:false,calls:[],centre:[],position:[],popup:[],steps:[],cityReceipt:demo}
  }
  window.fetch=async(url,...args)=>{
    const u=new URL(url)
    if(u.origin==='https://weather.example'&&/^\/(?:f\d{3}|hydro|world\d{1,2})\.bin$/.test(u.pathname))
      return source.call(window,url,...args)
    const p=u.searchParams
    let record='unexpected'
    if(u.origin==='https://api.open-meteo.com'&&u.pathname==='/v1/forecast'){
      if(p.get('latitude')?.includes(',')){
        if(p.get('models')==='gfs_global'&&p.has('hourly'))record='route'
      }else if(p.has('hourly'))record=mode==='fail'?'city-failed':'city'
      else if(p.get('timezone')==='auto'&&p.has('latitude')&&p.has('longitude')&&[...p.keys()].length===3)record='point'
    }else if(u.origin==='https://air-quality-api.open-meteo.com'&&u.pathname==='/v1/air-quality')record='air'
    history8.calls.push(record)
    if(record==='unexpected')throw Error('unexpected request')
    if(record==='point'){
      history8.point=[Number(p.get('latitude')),Number(p.get('longitude'))]
      throw Error('point refused')
    }
    if(record==='city-failed')throw Error('offline')
    const body=await source.call(window,url,...args)
    if(record==='city'&&mode==='hold')await new Promise(done=>{release=done})
    return body
  }
  const press=(el,key,props={bubbles:true,cancelable:true})=>el.dispatchEvent(new KeyboardEvent('keydown',{key,...props}))
  const tap=x=>q11(x).click()
  const label=s=>q11(s)?.textContent
  const old=s=>q11(s)?.dataset.quality?.split(' ').includes('Historical')===true
  const fit=()=>document.hasFocus()&&document.documentElement.scrollWidth<=innerWidth+1
  window.scroll8=selector=>q11(selector).scrollIntoView({behavior:'instant',block:'center',inline:'nearest'})
  window.visible8=selector=>{
    const el=q11(selector)
    if(!el?.getClientRects().length)return false
    const b=el.getBoundingClientRect(),at=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)
    return b.left>=-1&&b.right<=innerWidth+1&&b.top>=-1&&b.bottom<=innerHeight+1&&
      el.contains(at)&&el.scrollWidth<=el.clientWidth+2
  }
  const centre=()=>{
    const v=pref11()?.mapPrefs
    history8.centre.push(v&&('lat' in v||'lon' in v)?[v.lat,v.lon]:null)
  }
  window.swap8=()=>{
    const h=history8
    h.lang=document.documentElement.lang;h.rtl=document.dir==='rtl';h.theme=document.documentElement.dataset.theme
    h.imperial=!!pref11().imperial;h.view=[innerWidth,innerHeight,devicePixelRatio]
    const canvas=q11('.ex-map')
    canvas.focus()
    for(let i=0;i<7;i++)press(canvas,'+')
    press(canvas,'ArrowRight')
    h.position.push(label('.ex-coords'));centre()
    tap('.ex-pin')
    press(canvas,'ArrowUp')
    h.position.push(label('.ex-coords'))
    tap('.ex-exchange')
    h.outgoing=label('.ex-outgoing')
    h.cursor=label('.ex-coords')
    h.fit=fit()
    centre()
    tap('.ex-across summary')
    scroll8('.ex-query')
  }
  window.search8=()=>{
    const h=history8,box=q11('#results'),query=q11('#query'),list=q11('.ex-across'),settings=q11('.ex-settings')
    const begin=focus=>{
      query.value=''
      query.focus()
      query.dispatchEvent(new Event('input',{bubbles:true}))
      if(box.hidden||!box.querySelector('button'))throw Error('missing search result')
      if(focus)box.querySelector('button').focus()
    }
    for(const type of ['editor','result','document','composition','preferences']){
      if(!list.open)list.open=true
      if(type==='preferences')settings.open=true
      begin(type==='result')
      if(type==='document')press(document,'Escape',{})
      else press(document.activeElement,'Escape',{bubbles:true,cancelable:true,isComposing:type==='composition'})
      const searchOnly=type==='composition'?!box.hidden:box.hidden
      h.popup.push(searchOnly&&list.open&&document.activeElement===query&&(type!=='preferences'||settings.open))
      if(!box.hidden)press(query,'Escape')
      if(settings.open)settings.open=false
    }
    press(document,'Escape',{})
    h.nextClose=!list.open&&document.activeElement===list.querySelector('summary')
    list.open=true
    h.local=h.calls.length===2
    h.focus=document.hasFocus()
  }
  window.prefs8=()=>{
    const r=q11('.ex-settings input[type=range]')
    r.value=r.value===r.max?r.min:r.max
    r.dispatchEvent(new Event('input',{bubbles:true}))
    r.dispatchEvent(new Event('change',{bubbles:true}))
    centre()
    tap('.ex-exchange');tap('.ex-exchange');tap('.ex-pin')
    centre()
    history8.fit=history8.fit&&fit()
    history8.local=history8.local&&history8.calls.length===2
    if(history8.outgoing!==label('.ex-outgoing'))throw Error('point changed')
    tap('.ex-query')
  }
  window.beginTrip8=()=>{
    q11('.lab-tools').open=true
    tap('.lab-trip')
    const departure=q11('.trip-departure input')
    departure.value='2026-12-16T01:24'
    departure.dispatchEvent(new Event('input',{bubbles:true}))
    editor=q11('.trip-route textarea')
    editor.value=' '+editor.value
    editor.dispatchEvent(new Event('input',{bubbles:true}))
    tap('.trip-submit')
  }
  const original='.trip-pair tbody tr:nth-child(2) td:nth-child(2)'
  const later='.trip-pair tbody tr:nth-child(2) td:last-child'
  const at=ms=>{clock=ms;document.dispatchEvent(new Event('visibilitychange'))}
  let stamps
  const read8=node=>({
    text:node.textContent,
    bdi:[...node.querySelectorAll('bdi')].map(x=>x.textContent),
    flags:node.dataset.quality,description:node.getAttribute('aria-description')
  })
  const snapshot8=()=>{
    const cards=all11('.trip-card').map(c=>['arrival','sample','value'].map(key=>read8(c.querySelector('.trip-'+key))))
    const body=all11('.trip-results tbody').find(b=>!b.closest('.trip-pair'))
    const original=[...body.rows].map(r=>[...r.cells].filter(c=>c.dataset.quality).map(read8))
    const pairs=all11('.trip-pair tbody').map(b=>[...b.rows].map(r=>[...r.cells].slice(1).map(read8)))
    stamps.push({at:clock,cards,original,pairs})
  }
  window.readStamps8=()=>stamps
  window.restoreAt8=ms=>{clock=ms;window.dispatchEvent(new Event('pageshow'))}
  window.activate8=()=>{
    chosen=all11('.trip-delays button')[1];chosen.focus();chosen.click()
    panel=q11('.trip-comparison')
    const h=history8
    h.lateControls=all11('.trip-delays button').indexOf(q11('.trip-delays [aria-pressed=true]'))+1
    h.first=[old('.trip-arrival'),old('.trip-sample'),old(original),old(later)]
    h.historyQuality=q11('.trip-value').dataset.quality
    h.sampleUTC=label('.trip-sample bdi');h.departureUTC=label('.trip-arrival bdi')
    h.fit=h.fit&&fit()
    stamps=[];snapshot8()
    at(eta);h.equality=old('.trip-arrival')
    at(eta+1);h.after=old('.trip-arrival');snapshot8()
    scroll8('.trip-card')
  }
  const state=()=>{
    const h=history8
    const row={offset:clock-demo,valid:!!q11('.trip-card')&&!!q11('.trip-card .trip-clock:not([hidden])'),
      same:editor.isConnected&&editor===q11('.trip-route textarea')&&editor.value.startsWith(' ')&&panel===q11('.trip-comparison')&&panel.open,
      focused:chosen===document.activeElement&&document.hasFocus()&&chosen.getAttribute('aria-pressed')==='true',
      elapsed:old('.trip-arrival'),sample:old('.trip-sample')&&old(original),late:old(later)}
    h.steps.push(row)
    return Object.keys(row).every(k=>k==='offset'||row[k]===(k!=='late'))
  }
  window.startRefresh8=()=>{
    at(demo+899999);state()
    const count=history8.calls.length
    mode='hold'
    Object.defineProperty(document,'hidden',{value:true,configurable:true})
    at(demo+900000)
    history8.hiddenPolls=history8.calls.length-count
    delete document.hidden
    at(demo+900000)
  }
  window.ready8=()=>!!release
  window.finishRefresh8=()=>{
    state()
    mode='ordinary';release();release=null
  }
  window.failedCity8=()=>{
    at(demo+960000);snapshot8()
    history8.recovered=editor.isConnected&&chosen===document.activeElement&&panel.open
    mode='fail';tap('#refresh')
  }
  window.testExpiry8=()=>{
    const h=history8
    mode='ordinary'
    state()
    at(demo+1799999);state()
    at(demo+1800000)
    h.expiry=clock-demo
    h.expired=!q11('.trip-card')&&!q11('.trip-comparison')
    h.expiryNotice=editor.isConnected&&/انته|تقادم|expired/i.test(label('.trip-planner [role=status]'))
    h.stored=Array.from({length:localStorage.length},(_,i)=>localStorage.getItem(localStorage.key(i))).some(x=>x.includes('32.51,45.82'))
    h.fit=h.fit&&fit()
    scroll8('.trip-submit')
  }
  window.release8=()=>{
    history8.released=!editor.isConnected&&!panel.isConnected&&!q11('.trip-planner')
    editor=chosen=panel=null
    return history8
  }
})()";

    static async Task ResumeChecks(Form window,double dpi){
        string[] args=Environment.GetCommandLineArgs();
        string trace=Path.Combine(folder,"replay.txt");
        string[] lines=File.ReadAllLines(trace);
        string session=new DirectoryInfo(folder).Name;
        Guid id;
        if(args.Length!=3||args[1]!="--resume"||args[2]!="--offline-corpus"||
            !Guid.TryParseExact(session,"N",out id)||lines.Length!=6||
            lines[3]!="SHA256 e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2"||
            !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("MATCH "+session+" --resume\nEMPTY STORAGE"))
            throw new InvalidDataException("resume fixture");
        await ToolsR11();
        // Record only the test window's own foreground transitions. An inactive
        // owner must never be promoted, and a visible document is not proof of focus.
        int changes=0;
        Action<string> traceFocus=delegate(string boundary){
            if(changes++>=48||window.IsDisposed||v.IsDisposed)return;
            File.AppendAllText(Path.Combine(folder,"focus.txt"),DateTime.UtcNow.ToString("o")+" "+boundary+
                " containsFocus="+window.ContainsFocus+" viewFocus="+v.ContainsFocus+
                " activeWindow="+(Form.ActiveForm==window)+" state="+window.WindowState+"\n");
        };
        window.Activated+=delegate{traceFocus("activated");};
        window.Deactivate+=delegate{traceFocus("deactivate");};
        v.Enter+=delegate{traceFocus("enter");};
        v.Leave+=delegate{traceFocus("leave");};
        traceFocus("start");
        await Read("entry focus boundary","({clock:Date.now()===1797384080256,focus:document.hasFocus(),visible:document.visibilityState,star:!!q11('#star')})");
        await Check("resume clock","Date.now()===1797384080256&&document.hasFocus()&&document.visibilityState==='visible'&&q11('#star')");
        await Js("q11('#star').click()");
        await Visit("settings");
        await Check("resume interval ready","!!q11('[data-pref=interval] select')");
        await Js("set11('[data-pref=interval] select','15')");
        await Check("resume public favourite","pref11().favorites.length===1&&pref11().interval===15&&!pref11().networkPaused");
        await Js(ResumeProbe);
        for(int i=0;i<4;i++){
            string key=new[]{"ar-metric","en-metric","en-imperial","ar-imperial"}[i];
            int width=new[]{390,1280,320,1024}[i],height=new[]{844,950,700,850}[i];
            string lang=key.Substring(0,2),theme=i%2==0?"dark":"light";
            window.ClientSize=new System.Drawing.Size((int)(width*dpi),(int)(height*dpi));
            await Visit("home");
            await Js("start8('"+key+"');if(document.documentElement.lang!=='"+lang+"')q11('#lang').click();set11('#theme','"+theme+"');if(!!pref11().imperial!=="+(i>=2?"true":"false")+")q11('#units').click();q11('#refresh').click()");
            await Check("resume city "+key,"innerWidth==="+width+"&&innerHeight==="+height+"&&history8.calls.length===2&&!q11('#refresh').disabled&&q11('#airPeek .airNumber')&&document.hasFocus()");
            await Visit("map");
            await Check("resume map "+key,"q11('.ex-map')?.width>0&&!!q11('.ex-query')&&!!q11('.ex-outgoing')");
            await Js("swap8()");
            await Read("positions "+key,"history8");
            await Check("resume local swap "+key,"pref11().mapPrefs.zoom===8&&history8.centre.every(x=>x===null)&&history8.cursor===history8.position[0]&&history8.outgoing==='Open-Meteo · 33.3406°, 44.6509°'&&q11('.ex-across').open&&visible8('.ex-query')");
            await Capture("local-"+key);
            await Js("search8()");
            await Read("popup "+key,"history8");
            await Check("resume one layer "+key,"history8.focus&&history8.popup.length===5&&history8.popup.every(Boolean)&&history8.nextClose&&history8.local");
            await Js("q11('#units').click()");
            await Check("resume transient after units "+key,"q11('.ex-across')?.open&&q11('.ex-coords')?.textContent===history8.cursor");
            await Js("q11('#units').click()");
            await Check("resume prior units "+key,"q11('.ex-across')?.open&&pref11().imperial===history8.imperial");
            await Js("prefs8()");
            await Read("storage "+key,"history8");
            await Check("resume point refused "+key,"history8.centre.length===4&&history8.centre.every(x=>x===null)&&history8.local&&history8.point?.[0]===33.3406&&history8.point[1]===44.6509&&history8.calls.length===3");
            await Js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));q11('#query').value=''");
            await Visit("lab");
            await Check("resume lab "+key,"q11('.lab-trip')&&!q11('.ex-map')");
            await Js("beginTrip8()");
            await Check("resume public trip "+key,"all11('.trip-card').length===4&&q11('.trip-comparison summary')&&history8.calls.length===4");
            await Js("q11('.trip-comparison summary').click()");
            await Check("resume timing "+key,"all11('.trip-pair tbody').length===4&&all11('.trip-delays button').length===3");
            await Js("activate8()");
            await Read("initial "+key,"history8");
            await Check("resume distinct ages "+key,"history8.first.join(',')==='false,true,true,false'&&!history8.equality&&history8.after&&history8.fit&&visible8('.trip-card .trip-clock')");
            await Capture("past-"+key);
            await Js("startRefresh8()");
            await Check("resume priority "+key,"ready8()&&history8.hiddenPolls===0&&history8.steps.length===1&&q11('#refresh').disabled");
            await Js("finishRefresh8()");
            await Check("resume refreshed "+key,"!q11('#refresh').disabled&&q11('.trip-comparison').open&&history8.steps.length===2");
            await Js("failedCity8()");
            await Check("resume failed city "+key,"!q11('#refresh').disabled&&history8.calls.length===8&&history8.recovered&&q11('.trip-comparison')?.open");
            await Js("scroll8('.trip-delays')");
            await Capture("kept-"+key);
            await Js("testExpiry8()");
            await Read("expiry "+key,"history8");
            await Check("resume exact expiry "+key,@"history8.expired&&history8.expiryNotice&&!history8.stored&&
                history8.steps.length===4&&history8.steps.every(s=>s.valid&&s.focused&&s.same&&s.sample&&s.elapsed&&!s.late)&&
                history8.calls.join(',')==='city,air,point,route,city,air,city-failed,air'&&history8.fit");
            await Capture("expired-"+key);
            await Visit("home");
            string snapshots=await Js("readStamps8()");
            if(snapshots.Length>100000||snapshots.Length<2000)throw new InvalidDataException("unexpected clock evidence length");
            using(var file=new StreamWriter(new FileStream(Path.Combine(folder,"clock-"+key+".json"),FileMode.CreateNew)))file.Write(snapshots);
            string result=await Js("release8()");
            using(var file=new StreamWriter(new FileStream(Path.Combine(folder,"resume-"+key+".json"),FileMode.CreateNew)))file.Write(result);
            await Read("release focus boundary "+key,"({released:history8.released,planner:!!q11('.trip-planner'),focus:document.hasFocus(),visible:document.visibilityState,active:document.activeElement?.tagName})");
            File.AppendAllText(log,"release-window "+key+" containsFocus="+window.ContainsFocus+" viewFocus="+v.ContainsFocus+" activeWindow="+(Form.ActiveForm==window)+" state="+window.WindowState+"\n");
            await Check("resume released "+key,"history8.released&&!q11('.trip-planner')&&document.hasFocus()");
            if(File.ReadAllLines(trace).Length!=6+(i+1)*6)throw new InvalidDataException("unexpected public packet count");
        }
        await Check("resume fixture complete","q11('#report')&&!q11('#report').hidden&&!q11('.ex-map')");
        // The fixed world run and the three simulated document clocks are local.
        // Validate the last receipt and one millisecond of rollback outside the route.
        await Visit("settings");
        await Js("q11('.pause-setting input').click()");
        await Check("resume pause before clock test","pref11().networkPaused&&q11('#refresh').disabled");
        await Visit("map");
        await Js("q11('.atlas-mode').click()");
        await Check("resume world sample","q11('.atlas-view .ex-map')?.width>0&&q11('.atlas-check')?.disabled&&!!q11('.atlas-notice')&&q11('.atlas-stats').children.length===6");
        await Js("restoreAt8(1797247827276);scroll8('.atlas-notice')");
        await Check("resume source Clock equality","Date.now()===1797247827276&&q11('.atlas-notice').textContent.includes('5h 30m')&&q11('.atlas-view .ex-map')?.width>0");
        await Read("world-equality","[Date.now(),q11('.atlas-notice').textContent,q11('.atlas-stats').children.length,pref11().networkPaused,history8.calls.length]");
        await Capture("receipt-equality");
        await Js("restoreAt8(1797247827275);scroll8('.atlas-notice')");
        await Check("resume clock withheld","Date.now()===1797247827275&&!q11('.ex-map')&&!q11('.wx-explorer')&&q11('.atlas-status').textContent==='تعارض الساعة'&&q11('.atlas-stats').children.length===0&&q11('.atlas-check').disabled");
        await Read("world-conflict","[Date.now(),q11('.atlas-notice').textContent,q11('.atlas-stats').children.length,pref11().networkPaused,history8.calls.length]");
        await Capture("receipt-withheld");
        await Js("restoreAt8(1797384080256)");
        await Check("resume no implicit recovery","!q11('.ex-map')&&q11('.atlas-status').textContent==='تعارض الساعة'&&history8.calls.length===8");
        if(File.ReadAllLines(trace).Length!=30)throw new InvalidDataException("world replay network attempt");
    }
}
