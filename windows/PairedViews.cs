using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// Runs only under --privacy --offline-corpus, after an empty profile and corpus check.
// Shares only the test environment. The second controller cannot contact a provider.
static partial class Probes {
    // Keyboard injection is scoped to this offline WebView target alone.
    static async Task ToggleSettingsKey(){
        foreach(string phase in new[]{"keyDown","keyUp"}){
            string json="{\"type\":\""+phase+"\",\"key\":\" \",\"code\":\"Space\",\"windowsVirtualKeyCode\":32,\"nativeVirtualKeyCode\":32}";
            await v.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent",json);
        }
    }
    static async Task ConnectionAudit(Form window,double dpi){
        var args=Environment.GetCommandLineArgs();
        string trace=Path.Combine(folder,"replay.txt");
        string begin=File.ReadAllText(trace);
        if(args.Length!=3||args[1]!="--choice"||args[2]!="--offline-corpus"||
            !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("EMPTY STORAGE")||
            !begin.Contains("SHA256 e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2")||
            File.ReadAllLines(trace).Length!=4)throw new InvalidDataException();
        await ToolsR11();
        await Check("fresh profile has no saved decision","!pref11()&&q11('#refresh').disabled&&q11('#report').hidden&&q11('.connection-offline')?.innerText.includes('البقاء دون اتصال')");
        await Js(@"window.boundary10=()=>{
            const c=q11('.connection-panel')
            const buttons=all11('.connection-actions button')
            const safe=buttons.length===2&&buttons.every(b=>{
                const r=b.getBoundingClientRect(),css=getComputedStyle(b)
                return r.width>=48&&r.height>=48&&r.left>=0&&r.right<=innerWidth+1&&!b.disabled&&css.visibility==='visible'&&b.innerText.trim()
            })
            return !!c&&c.getAttribute('aria-labelledby')==='connection-title'&&
                q11('#connection-title')?.innerText.trim()&&c.innerText.includes('Open-Meteo')&&safe&&fit11()
        }");
        await Check("opening is actionable and named","boundary10()");
        await Capture("first-launch");
        await Js("window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));q11('#query').value='Demo Town';q11('#search').requestSubmit();q11('#units').click()");
        await Check("offline search notice in Arabic","q11('#status').innerText.includes('البحث محلي')&&q11('#query').value==='Demo Town'");
        await Js("q11('#lang').click()");
        await Check("no stale Arabic or translated duplicate after language switch","document.dir==='ltr'&&!q11('#status').innerText.trim()&&q11('#privacy').innerText.includes('optional')");
        await Js("q11('#search').requestSubmit()");
        await Check("offline search notice in English","q11('#status').innerText.includes('Search stays local')");
        await Js("q11('#lang').click();q11('#query').value=''");
        await Check("no stale English on return","document.dir==='rtl'&&!q11('#status').innerText.trim()");
        await Check("search and display changes preserve choice","!pref11().connectionChosen&&pref11().networkPaused&&boundary10()");
        foreach(string state in new[]{"ar-light-1280","ar-dark-390","en-dark-1280","en-light-320","en-dark-800","ar-light-320"}){
            var parts=state.Split('-');
            int width=Int32.Parse(parts[2]);
            window.ClientSize=new Size((int)(width*dpi),(int)((width<500?820:950)*dpi));
            await Js("if(document.documentElement.lang!=='"+parts[0]+"')q11('#lang').click();set11('#theme','"+parts[1]+"');window.scrollTo(0,0)");
            await Check("layout "+state,"innerWidth==="+width+"&&document.documentElement.lang==='"+parts[0]+"'&&document.documentElement.dataset.theme==='"+parts[1]+"'&&boundary10()&&pref11().networkPaused&&!pref11().connectionChosen");
            await Js("q11('.connection-offline').focus({preventScroll:true})");
            await Check("keyboard target "+state,"document.activeElement===q11('.connection-offline')");
            await Capture("choice-"+state);
            await Js("q11('.connection-details summary').click()");
            await Check("provider disclosure "+state,"q11('.connection-details').open&&q11('.connection-details').innerText.includes('NOAA')&&q11('.connection-details').innerText.includes('90')&&boundary10()");
            if(width==1280)await Capture("details-"+state);
            if(width==320){
                await Js("document.documentElement.style.fontSize='150%';q11('.connection-online').scrollIntoView({block:'center'})");
                await Check("large text "+state,"boundary10()&&getComputedStyle(document.documentElement).fontSize==='24px'&&q11('.connection-online').getBoundingClientRect().top>=0");
                await Capture("large-"+state);
                await Js("document.documentElement.style.fontSize=''");
            }
            await Js("q11('.connection-details summary').click()");
        }
        await Visit("settings");
        await Check("settings also require a decision","q11('#extra .connection-offline')&&q11('.pause-setting input')?.disabled&&q11('.pause-setting input').checked");
        await Visit("home");
        await Js("q11('.connection-offline').focus();window.detached10=q11('.connection-online')");
        await ToggleSettingsKey();
        await Check("space chooses offline","!q11('.connection-panel')&&pref11().connectionChosen&&pref11().networkPaused&&q11('#welcome .offline-map')&&document.activeElement===q11('#welcome .offline-map')");
        await Js("detached10.click();window.dispatchEvent(new Event('online'));q11('#lang').click();window.old10=true");
        await Check("detached online handler refused","pref11().networkPaused&&q11('#refresh').disabled");
        v.CoreWebView2.Reload();
        await Check("offline survives restart","!window.old10&&document.documentElement.lang==='en'&&document.querySelector('#welcome .offline-map')&&!document.querySelector('.connection-panel')&&document.querySelector('#refresh').disabled");
        await ToolsR11();
        await Capture("offline-after-reload");
        await Js(@"window.old10=true
            const old=pref11()
            delete old.connectionChosen
            old.networkPaused=false
            old.imperial=false
            old.ar=true
            localStorage.setItem('wi:2:settings',JSON.stringify(old))");
        v.CoreWebView2.Reload();
        await Check("unconfirmed legacy online default asks again","!window.old10&&document.querySelector('.connection-online')&&document.querySelector('#refresh').disabled&&document.documentElement.lang==='ar'");
        await ToolsR11();
        await Js(@"window.quota10=Storage.prototype.setItem
            Storage.prototype.setItem=function(k,v){if(k==='wi:2:settings')throw new DOMException('test','QuotaExceededError');return quota10.call(this,k,v)}
            q11('.connection-online').click()");
        await Check("failed opt in stays offline","q11('.connection-online')&&q11('#refresh').disabled&&!pref11().connectionChosen&&q11('#status').innerText.includes('تعذّر حفظ الاختيار')");
        await Capture("write-failed");
        window.ClientSize=new Size((int)(1280*dpi),(int)(950*dpi));
        await Js("Storage.prototype.setItem=quota10;q11('#query').value='Unsent draft';q11('.connection-online').focus();window.detached10=q11('.connection-online')");
        if(begin!=File.ReadAllText(trace))throw new InvalidDataException("Provider request before activation");
        File.AppendAllText(log,"PASS zero requests through offline and failure paths\n");
        await ToggleSettingsKey();
        await Check("explicit online grants the original pair","pref11()?.connectionChosen&&!pref11().networkPaused&&!q11('.connection-panel')&&!q11('#query').value&&all11('.cell').length===24&&q11('#airPeek .airNumber')");
        await Js("detached10.click()");
        string connected=File.ReadAllText(trace);
        if(File.ReadAllLines(trace).Length!=6||!connected.StartsWith(begin,StringComparison.Ordinal))throw new InvalidDataException();
        await Capture("after-online");
        await Visit("settings");
        await Check("pause available after grant","!q11('.pause-setting input').disabled&&!q11('.pause-setting input').checked");
        await Check("first grant recorded separately","localStorage.getItem('wi:2:online')==='1'");
        await Js(@"window.realWrite10=Storage.prototype.setItem
            Storage.prototype.setItem=function(k,v){if(k==='wi:2:settings')throw new DOMException('test','QuotaExceededError');return realWrite10.call(this,k,v)}
            q11('.pause-setting input').click()");
        await Check("quota cannot retain the access marker","!localStorage.getItem('wi:2:online')&&pref11().networkPaused===false&&q11('.pause-setting input').checked&&q11('#refresh').disabled");
        await Js("q11('.pause-setting input').click()");
        await Check("quota cannot silently resume","q11('.pause-setting input').checked&&!localStorage.getItem('wi:2:online')&&q11('#refresh').disabled");
        await Js("Storage.prototype.setItem=realWrite10;window.stale10=q11('.pause-setting input');q11('#units').click()");
        await Check("old switch has detached","!stale10.isConnected");
        await Js("stale10.checked=false;stale10.dispatchEvent(new Event('change',{bubbles:true}));window.dispatchEvent(new Event('online'))");
        await Check("stale switch never resumes","q11('.pause-setting input').checked&&!localStorage.getItem('wi:2:online')&&pref11().networkPaused&&q11('#refresh').disabled");
        await Js("q11('#query').value='Offline draft';q11('.pause-setting input').click()");
        await Check("resume clears a draft without sending it","!q11('#query').value&&!pref11().networkPaused&&localStorage.getItem('wi:2:online')==='1'&&!q11('.pause-setting input').checked");
        await Js("window.old10=true;localStorage.removeItem('wi:2:online')");
        await Visit("map");
        await Js("q11('.atlas-mode').click()");
        await Check("atlas refuses missing permission before storage event","q11('.atlas-check')?.disabled&&q11('.atlas-view .ex-map')?.width>0");
        if(connected!=File.ReadAllText(trace))throw new InvalidDataException("Lost grant permitted a map check");
        await Js("window.dispatchEvent(new StorageEvent('storage',{key:'wi:2:online',oldValue:'1',newValue:null}))");
        await Check("active writer stops on lost grant","!window.old10&&document.querySelector('#welcome .connection-panel')&&document.querySelector('#refresh').disabled&&document.querySelector('#report').hidden===false");
        await ToolsR11();
        await Js("q11('.connection-online').click()");
        await Check("regrants before cached reuse","localStorage.getItem('wi:2:online')==='1'&&!q11('#refresh').disabled");
        await Visit("settings");
        await Js(@"window.remove10=Storage.prototype.removeItem
            window.erased10=0
            Storage.prototype.removeItem=function(k){
              if(k.startsWith('wi:2:')&&k!=='wi:2:online'&&k!=='wi:2:settings'&&++window.erased10===2)
                throw new DOMException('test','SecurityError')
              return remove10.call(this,k)
            }
            q11('#extra .remove').click();q11('#accept').click()");
        await Check("partial reset prevents further writes and requests","!q11('#confirm').open&&erased10===2&&q11('#refresh').disabled&&q11('.pause-setting input')?.disabled&&!localStorage.getItem('wi:2:online')&&pref11().connectionChosen&&q11('#status').innerText.includes('لم يكتمل المسح')");
        await Capture("reset-interrupted");
        await Js("Storage.prototype.removeItem=remove10;window.state10=localStorage.getItem('wi:2:settings');q11('#units').click();window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'))");
        await Check("pre-reset decision is not recreated","!localStorage.getItem('wi:2:online')&&localStorage.getItem('wi:2:settings')===state10&&q11('#refresh').disabled");
        await Js("q11('#extra .remove').click()");
        await Check("reset disclosure","q11('#confirm').open&&q11('#explain').innerText.includes('اختيار الاتصال')");
        await Js("window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));q11('#accept').click()");
        await Check("full reset forgets the grant","!q11('#confirm').open&&pref11()===null&&q11('.connection-panel')&&q11('#refresh').disabled");
        await Js("window.old10=true;window.dispatchEvent(new Event('online'))");
        v.CoreWebView2.Reload();
        await Check("reset has no implicit resumption","!window.old10&&document.querySelector('#welcome .connection-panel')&&document.querySelector('#report').hidden&&document.querySelector('#refresh').disabled");
        await Capture("after-reset");
        if(connected!=File.ReadAllText(trace))throw new InvalidDataException("Implicit resumption");
        File.AppendAllText(log,"PASS request count remains two after reset\n");
    }
    // Only the same immutable offline fixture as --choice. No live geocoding or real user profile.
    static async Task NamesAudit(Form window,double dpi){
        var args=Environment.GetCommandLineArgs();
        var trace=Path.Combine(folder,"replay.txt");
        var before=File.ReadAllText(trace);
        if(args.Length!=3||args[1]!="--names"||args[2]!="--offline-corpus"||
           !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("EMPTY STORAGE")||
           !before.Contains("SHA256 e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2")||
           File.ReadAllLines(trace).Length!=6)throw new InvalidDataException();
        await ToolsR11();
        await Js("q11('#star').click()");
        await Visit("settings");
        await Check("independent name option","pref11().favorites.length===1&&!pref11().localNamesOnly&&!pref11().networkPaused&&!q11('.local-names-setting input').disabled");
        await Js(@"window.nameBox=()=>q11('.local-names-setting input')
            window.sendName=name=>{q11('#query').value=name;q11('#search').requestSubmit()}
            q11('#query').value='Tokyo'
            window.oldName=nameBox()
            nameBox().scrollIntoView({block:'center'});nameBox().focus({preventScroll:true})");
        await ToggleSettingsKey();
        await Check("space protects names without changing weather","pref11().localNamesOnly&&!pref11().networkPaused&&!q11('#refresh').disabled&&nameBox().checked&&!q11('#query').value&&document.activeElement===nameBox()");
        await Js("oldName.click();sendName('البصرة')");
        await Check("stale switch and remote name suppressed","pref11().localNamesOnly&&q11('#results').hidden&&q11('#status').innerText.includes('بحث الأسماء محلي')");
        await Js("sendName('بغداد')");
        await Check("local saved result","!q11('#results').hidden&&q11('.local-place').innerText.includes('بغداد')");
        await Js("q11('#query').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));q11('#query').value=''");
        foreach(var variant in new[]{"ar-dark-390","ar-light-1280","en-light-320","en-dark-800"}){
            var fields=variant.Split('-');
            int width=Int32.Parse(fields[2]);
            window.ClientSize=new Size((int)(width*dpi),(int)((width<500?844:950)*dpi));
            await Js("if(document.documentElement.lang!=='"+fields[0]+"')q11('#lang').click();set11('#theme','"+fields[1]+"')");
            await Check("name layout "+variant,"innerWidth==="+width+"&&document.documentElement.lang==='"+fields[0]+"'&&document.documentElement.dataset.theme==='"+fields[1]+"'&&nameBox()?.checked&&fit11()");
            await Js("nameBox().scrollIntoView({block:'center',behavior:'instant'});nameBox().focus({preventScroll:true})");
            await Task.Delay(180);
            await Check("name description "+variant,@"(()=>{
                const n=nameBox(),l=n.closest('label'),r=l.getBoundingClientRect()
                const d=q11('#local-names-note'),foot=innerWidth<=900?q11('aside').getBoundingClientRect().top:innerHeight
                return document.activeElement===n&&n.labels.length===1&&l.control===n&&n.getAttribute('role')==='switch'&&
                 l.innerText.includes(document.dir==='rtl'?'إبقاء البحث بأسماء المدن على الجهاز':'Keep city name searches on this device')&&
                 n.getAttribute('aria-describedby')===d.id&&d.textContent.includes(document.dir==='rtl'?'إحداثيات':'coordinates')&&
                 r.height>=48&&r.top>=0&&r.bottom<foot&&r.left>=-1&&r.right<=innerWidth+1&&!pref11().rememberRecent
            })()");
            await Capture("names-"+variant);
        }
        await Js("window.leavingNames=true");
        v.CoreWebView2.Reload();
        await Check("name block survives reload","!window.leavingNames&&document.dir==='ltr'&&document.querySelectorAll('.cell').length===24&&!document.querySelector('#refresh').disabled");
        await ToolsR11();
        await Visit("settings");
        await Js(@"window.nameBox=()=>q11('.local-names-setting input')
            window.sendName=name=>{q11('#query').value=name;q11('#search').requestSubmit()}
            sendName('Tokyo')");
        await Check("blocked after reload","nameBox().checked&&pref11().localNamesOnly&&q11('#results').hidden&&q11('#status').innerText.includes('Name search is local')");
        await Js(@"window.persistNames=Storage.prototype.setItem
            Storage.prototype.setItem=function(k,v){if(k==='wi:2:settings')throw new DOMException('test','QuotaExceededError');return persistNames.call(this,k,v)}
            nameBox().click()");
        await Check("quota cannot relax protection","pref11().localNamesOnly&&nameBox().checked&&q11('#status').innerText.includes('stays local')");
        await Js("Storage.prototype.setItem=persistNames;q11('.pause-setting input').click()");
        await Check("paused explanation matches policy","pref11().networkPaused&&nameBox().checked&&q11('#extra').innerText.includes('name searches stay local')");
        await Capture("paused-local");
        await Js("q11('.pause-setting input').click();sendName('Tokyo')");
        await Check("weather resumes but names stay protected","!pref11().networkPaused&&nameBox().checked&&q11('#results').hidden&&q11('#status').innerText.includes('Name search is local')");
        await Js("nameBox().click()");
        await Check("release never submits a saved draft","!pref11().localNamesOnly&&!nameBox().checked&&!q11('#query').value&&q11('#results').hidden");
        await Js(@"Storage.prototype.setItem=function(k,v){if(k==='wi:2:settings')throw new DOMException('test','QuotaExceededError');return persistNames.call(this,k,v)}
            nameBox().click()");
        await Check("quota keeps session protection","!pref11().localNamesOnly&&nameBox().checked&&q11('#status').innerText.includes('Names stay local this session')");
        await Check("warning at the blocked control","q11('#local-names-error')?.innerText.includes('Names stay local this session')&&nameBox().getAttribute('aria-describedby').startsWith('local-names-error ')&&q11('#local-names-error').getBoundingClientRect().top>0&&q11('#local-names-error').getBoundingClientRect().bottom<innerHeight");
        await Capture("quota-local");
        window.ClientSize=new Size((int)(320*dpi),(int)(844*dpi));
        await Js("q11('#lang').click();nameBox().scrollIntoView({block:'center',behavior:'instant'})");
        await Task.Delay(150);
        await Check("narrow Arabic warning stays at switch","document.dir==='rtl'&&innerWidth===320&&fit11()&&nameBox().checked&&q11('#local-names-error')?.innerText.includes('لهذه الجلسة')&&!q11('#local-names-error').innerText.includes('session')&&q11('#local-names-error').getBoundingClientRect().top>0&&q11('#local-names-error').getBoundingClientRect().bottom<=q11('aside').getBoundingClientRect().top");
        await Capture("quota-ar-320");
        await Js("q11('#lang').click()");
        await Js("sendName('Tokyo');Storage.prototype.setItem=persistNames");
        await Check("session restriction effective","q11('#results').hidden&&q11('#status').innerText.includes('Name search is local')");
        if(File.ReadAllText(trace)!=before)throw new InvalidDataException("Unexpected request count");
        File.AppendAllText(log,"PASS only original two archived responses before explicit search\n");
        await Js(@"set11('#theme','light')");
        await Check("ordinary save preserves stricter policy","pref11().localNamesOnly&&nameBox().checked&&!q11('#local-names-error')");
        await Js(@"window.getNames=Storage.prototype.getItem
            window.readGap=0
            Storage.prototype.getItem=function(k){
              if(k==='wi:2:settings'&&readGap>0){readGap--;throw new DOMException('test','SecurityError')}
              return getNames.call(this,k)
            }
            Storage.prototype.setItem=function(k,v){
              persistNames.call(this,k,v)
              if(k==='wi:2:settings')readGap=2
            }
            nameBox().click()
            Storage.prototype.setItem=persistNames
            Storage.prototype.getItem=getNames");
        await Check("unconfirmed readback never claims persistence","readGap===0&&!pref11().localNamesOnly&&nameBox().checked&&q11('#local-names-error')?.innerText.includes('Could not verify')&&fit11()");
        await Capture("unconfirmed-320");
        await Js("sendName('Tokyo')");
        await Check("no lookup on unconfirmed release","q11('#results').hidden&&q11('#status').innerText.includes('Name search is local')");
        await Js("nameBox().click();sendName('Tokyo')");
        await Check("explicit search after release","!q11('#local-names-error')&&!pref11().localNamesOnly&&!q11('#results').hidden&&q11('#results button')?.textContent.includes('Tokyo')");
        var rows=File.ReadAllLines(trace);
        if(rows.Length!=7||!rows[6].StartsWith("synthetic ",StringComparison.Ordinal))throw new InvalidDataException();
        File.AppendAllText(log,"PASS only one explicit name attempt after release\n");
    }
    static async Task SettingsAudit(Form window,double dpi){
        var args=Environment.GetCommandLineArgs();
        var trace=Path.Combine(folder,"replay.txt");
        string baseline=File.ReadAllText(trace);
        if(args.Length!=3||args[1]!="--settings"||args[2]!="--offline-corpus"||
           !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("EMPTY STORAGE")||
           !baseline.Contains("SHA256 e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2")||
           File.ReadAllLines(trace).Length!=6)throw new InvalidDataException();
        await ToolsR11();
        await Visit("settings");
        await Js(@"window.units16=()=>all11('#extra .setting select').find(n=>n.options[0]?.text.includes('km/h'))
          window.panel16=()=>units16().closest('section')
          window.compact16=()=>panel16().querySelectorAll('.setting input[type=checkbox]')[1]
          window.observe16=(n,kind)=>{
            const box=n.getBoundingClientRect(),label=n.closest('label'),r=label.getBoundingClientRect()
            const css=getComputedStyle(n),nav=q11('aside').getBoundingClientRect()
            const bottom=innerWidth<=900?nav.top:innerHeight
            const inBounds=box.top>=0&&box.bottom<=bottom+1&&box.left>=0&&box.right<=innerWidth+1
            const focus=document.activeElement===n
            const role=n.getAttribute('role'),title=label.querySelector('span').textContent
            const text=n.options?n.selectedOptions[0]?.text:null
            const dir=css.direction
            const linked=label.control===n&&n.labels?.length===1
            const visibility=css.visibility==='visible'&&inBounds&&r.height>=48&&r.width>=48&&fit11()
            const keyboard=kind==='visibility'||focus
            const units=kind!=='units'||(dir==='ltr'&&text===(pref11().imperial?'°F · mph':'°C · km/h'))
            const ok=linked&&visibility&&keyboard&&units&&title.length>0
            const record={ok,kind,dir,text,role,title,focus,linked,visibility,inBounds,theme:document.documentElement.dataset.theme,
             width:innerWidth,height:innerHeight,screenDir:document.dir,cssHeight:box.height,labelHeight:r.height,checked:n.checked,
             outline:css.outlineStyle,compact:pref11().compact,paused:pref11().networkPaused}
            window.review16.push(record);return record
          }
          window.review16=[]");
        int step=0;
        foreach(string state in new[]{"ar-dark-1280","ar-light-360","ar-dark-800","en-light-1280","en-dark-320","en-light-800"}){
            string[] parts=state.Split('-');
            int width=Int32.Parse(parts[2]);
            window.ClientSize=new Size((int)(width*dpi),(int)((width<500?820:950)*dpi));
            await Js("if(document.documentElement.lang!=='"+parts[0]+"')q11('#lang').click();set11('#theme','"+parts[1]+"')");
            await Check("settings panel "+state,"innerWidth==="+width+"&&document.documentElement.lang==='"+parts[0]+"'&&document.documentElement.dataset.theme==='"+parts[1]+"'&&units16()&&compact16()&&fit11()");
            await Js(@"(()=>{
                const c=units16()
                c.scrollIntoView({block:'center'});c.focus({preventScroll:true})
                c.value=String(!pref11().imperial)
                c.dispatchEvent(new Event('change',{bubbles:true}))
            })()");
            await Task.Delay(240);
            await Read("units-"+state,"observe16(units16(),'units')");
            await Capture((++step).ToString("D2")+"-units-"+state);
            await Js("window.before16=!!pref11().compact;compact16().scrollIntoView({block:'center'});compact16().focus({preventScroll:true})");
            await Check("keyboard target "+state,"document.activeElement===compact16()");
            await ToggleSettingsKey();
            await Check("space toggles compact "+state,"pref11().compact!==before16&&compact16().checked===pref11().compact");
            await Task.Delay(240);
            await Read("switch-"+state,"observe16(compact16(),'switch')");
            await Capture((++step).ToString("D2")+"-switch-"+state);
        }
        await Js("q11('.pause-setting input').scrollIntoView({block:'center'});q11('.pause-setting input').focus({preventScroll:true})");
        await ToggleSettingsKey();
        await Check("space pauses updates","pref11().networkPaused&&q11('#refresh').disabled&&q11('.pause-setting input').checked");
        await Task.Delay(180);
        await Read("paused-setting","observe16(q11('.pause-setting input'),'pause')");
        await Capture("13-pause-en-light-800");
        // Confined to the empty, paused, offline profile bound above. Never call a provider.
        await Check("recents off before opt-in","!pref11().rememberRecent&&!q11('.recent-setting input').checked&&q11('.clear-recent').disabled&&pref11().recent.length===0");
        await Js("q11('#star').click();q11('[data-page=cities]').click();q11('.savedRow button.location').click()");
        await Check("paused selection leaves history empty","pref11().favorites.length===1&&pref11().recent.length===0&&pref11().networkPaused");
        await Visit("settings");
        await Js("q11('.recent-setting input').focus();q11('.recent-setting').scrollIntoView({block:'center'})");
        await ToggleSettingsKey();
        await Check("keyboard opt-in to history","pref11().rememberRecent&&q11('.recent-setting input').checked&&document.activeElement===q11('.recent-setting input')");
        await Visit("cities");
        await Js("q11('.savedRow button.location').click()");
        await Check("one saved recent while paused","pref11().recent.length===1&&pref11().recent[0].lat===pref11().city.lat&&pref11().networkPaused");
        await Visit("settings");
        await Js("q11('.recent-setting input').click()");
        await Check("opt-out leaves prior entries intact","!pref11().rememberRecent&&pref11().recent.length===1&&!q11('.clear-recent').disabled");
        await Js("window.historyBefore17=localStorage.getItem('wi:2:settings');window.historyWeather17=Object.keys(localStorage).filter(k=>k!=='wi:2:settings').sort().map(k=>[k,localStorage.getItem(k)])");
        foreach(string style in new[]{"en-light-800","ar-dark-390","en-dark-320","ar-light-1280"}){
            string[] parts=style.Split('-');
            int width=Int32.Parse(parts[2]);
            window.ClientSize=new Size((int)(width*dpi),(int)((width<500?820:950)*dpi));
            await Js("if(document.documentElement.lang!=='"+parts[0]+"')q11('#lang').click();set11('#theme','"+parts[1]+"')");
            await Check("recent setting fit "+style,"innerWidth==="+width+"&&q11('.recent-setting input').labels.length===1&&q11('.recent-setting input').getAttribute('role')==='switch'&&fit11()");
            await Js("q11('.clear-recent').scrollIntoView({block:'center'});q11('.clear-recent').focus({preventScroll:true})");
            await Task.Delay(160);
            await Capture("recents-"+style);
            await Js("window.cancelBefore17=localStorage.getItem('wi:2:settings');q11('.clear-recent').click()");
            await Check("safe cancel target "+style,"q11('#confirm').open&&document.activeElement===q11('#cancel')&&q11('#question').innerText.length>0&&q11('#explain').innerText.length>0");
            await Capture("recent-confirm-"+style);
            await Js("q11('#cancel').click()");
            await Check("cancel keeps previous history "+style,"!q11('#confirm').open&&cancelBefore17===localStorage.getItem('wi:2:settings')");
        }
        window.ClientSize=new Size((int)(800*dpi),(int)(950*dpi));
        await Js("if(document.documentElement.lang!=='en')q11('#lang').click();set11('#theme','light')");
        await Check("restore English before clear","innerWidth===800&&document.documentElement.lang==='en'&&q11('.clear-recent')&&!q11('.clear-recent').disabled");
        await Js(@"(()=>{
            const previous=Storage.prototype.setItem
            window.historyDenied17=0
            window.historyBefore17=localStorage.getItem('wi:2:settings')
            try{
              Storage.prototype.setItem=function(k,v){
                 if(k==='wi:2:settings'){historyDenied17++;throw new DOMException('Quota in offline test','QuotaExceededError')}
                 return previous.call(this,k,v)
              }
              q11('.clear-recent').click();q11('#accept').click()
            }finally{Storage.prototype.setItem=previous}
        })()");
        await Check("failed history clear stays visible","historyDenied17===1&&historyBefore17===localStorage.getItem('wi:2:settings')&&!q11('.clear-recent').disabled&&!q11('#confirm').open&&q11('#status').textContent.includes('not saved')");
        await Js("q11('.clear-recent').click();q11('#accept').click()");
        await Check("selective history reset","pref11().recent.length===0&&!pref11().rememberRecent&&pref11().networkPaused&&pref11().favorites.length===1&&q11('.clear-recent').disabled&&!q11('#confirm').open&&document.activeElement===q11('.recent-setting input')");
        await Check("all non-history values retained","JSON.stringify({...JSON.parse(historyBefore17),recent:[]})===JSON.stringify(pref11())&&JSON.stringify(historyWeather17)===JSON.stringify(Object.keys(localStorage).filter(k=>k!=='wi:2:settings').sort().map(k=>[k,localStorage.getItem(k)]))");
        await Read("recents-result","({cleared:!pref11().recent.length,record:pref11().rememberRecent,paused:pref11().networkPaused,denials:historyDenied17,favorites:pref11().favorites.length,otherStores:historyWeather17.length})");
        await Js("q11('#star').click()");
        await Check("empty favourite for subsequent probe","pref11().favorites.length===0&&pref11().networkPaused");
        // Persistent name from the archive-only workspace, then a denied write.
        // The probe intercepts every possible new fetch without using the network.
        await Js(@"window.attempts16=0
          window.fetch=()=>{attempts16++;return Promise.reject(Error('offline probe'))}
          q11('.pause-setting input').click()
          q11('#star').click()
          q11('[data-page=cities]').click()");
        await Check("settings authorized writer for local privacy probe","!pref11().networkPaused&&pref11().favorites.length===1&&q11('.nickname-input')");
        await Js(@"q11('.nickname').open=true;q11('.nickname-input').value='Quiet Orchard';q11('.nickname-form').requestSubmit()");
        await Check("labelling saved before synthetic quota","Object.values(pref11().nicknames)[0]==='Quiet Orchard'&&!q11('.clear-nickname').disabled");
        await Js(@"(()=>{
          const set=Storage.prototype.setItem
          window.denied16=0
          try{
            Storage.prototype.setItem=function(k,v){
              if(k==='wi:2:settings'){denied16++;throw new DOMException('Quota in QA','QuotaExceededError')}
              return set.call(this,k,v)
            }
            q11('.clear-nickname').click()
          }finally{Storage.prototype.setItem=set}
          q11('#query').value='Quiet Orchard';q11('#search').requestSubmit()
        })()");
        await Task.Delay(300);
        await Check("unsaved deletion cannot leak the previous local name",
          "denied16===1&&attempts16===0&&Object.values(pref11().nicknames)[0]==='Quiet Orchard'&&q11('.clear-nickname').disabled&&q11('#status').textContent.includes('stayed on this device')");
        await Read("quota-protection","({mockDenied:denied16,fetchCalls:attempts16,settingsRetained:!!Object.keys(pref11().nicknames).length})");
        await Js("q11('#status').scrollIntoView({block:'center'})");
        await Capture("14-quota-en-light-800");
        await Check("units direction and focus across all settings","review16.length===13&&review16.every(row=>row.ok)",1);
        if(baseline!=File.ReadAllText(trace))throw new InvalidDataException();
        File.AppendAllText(log,"PASS no network beyond both local replay entries\n");
    }
    static async Task DepartedLock(WebView2 target,bool writer,string assertion){
        if(v!=target)throw new InvalidDataException();
        // Querying the lock service once in the dispatching task can read its
        // pre-release snapshot. Require two consecutive empty results. Record
        // the first sample too and never retry a real command or an abort.
        await Js(@"(()=>{
            const began=performance.now()
            const held=x=>x.held.filter(e=>e.name==='wi2-writer').length
            const aborted=()=>window.pending16?.map(x=>!!x.signal?.aborted)??[]
            const t=window.trace16={samples:[],initial:aborted(),done:false}
            window.free16=false
            window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))
            t.after=aborted()
            async function observe(){
                try{
                    let empty=0
                    for(let i=0;i<24;i++){
                        const x=await navigator.locks.query(),n=held(x)
                        const queued=x.pending.filter(e=>e.name==='wi2-writer').length
                        t.samples.push({ms:performance.now()-began,n,queued})
                        empty=n||queued?0:empty+1
                        if(empty===2){window.free16=true;break}
                        await new Promise(done=>setTimeout(done,40))
                    }
                }catch{t.fault=true}
                t.done=true
            }
            observe()
        })()");
        Exception error=null;
        try{
            await Check(assertion,writer?
                "trace16.initial.join()==='false,false'&&trace16.after.join()==='true,true'&&pending16.every(e=>e.signal.aborted)&&trace16.done&&free16===true":
                "trace16.done&&window.free16===true&&pref11().networkPaused");
        }catch(Exception e){error=e;}
        var data=await Js("window.trace16");
        if(data!=null&&data.Length<=4096)
            File.WriteAllText(Path.Combine(folder,writer?"lock-former.json":"lock-next.json"),data);
        if(error!=null)throw new InvalidDataException("Lock transition",error);
    }
    // Synthetic lifecycle, real Web Locks and controllers. Called only in the
    // disposable offline run. No real close can guarantee delivery of a pending
    // callback, so hold two local responses and finish them after the handoff.
    static async Task HandOver(WebView2 writer,WebView2 reader,string trace,string baseline){
        File.AppendAllText(log,"HANDOVER synthetic pagehide and local delayed replies, native lock and storage, no BFCache claim\n");
        try{
            v=writer;
            await Check("handover starts paused in writer","q11('.pause-setting input')?.checked&&!q11('.pause-setting input').disabled&&pref11().networkPaused");
            await Js(@"(()=>{
              const pending=window.pending16=[]
              window.fetch=(url,init)=>new Promise((done,fail)=>{
                const name=new URL(url).hostname
                const key=name==='api.open-meteo.com'?'open-meteo-v2':name==='air-quality-api.open-meteo.com'?'cams-global-v1':null
                const entry=key&&Object.keys(localStorage).find(k=>k.startsWith('wi:2:'+key+':'))
                if(!entry){pending.push({key:'unexpected'});fail(Error('offline'));return}
                const bytes=JSON.stringify(JSON.parse(localStorage.getItem(entry)).raw)
                pending.push({key,signal:init.signal,finish:()=>done(new Response(bytes,{headers:{'Content-Type':'application/json'}}))})
              })
              q11('.pause-setting input').click()
              q11('#refresh').click()
            })()");
            await Check("handover two active channels held locally",
                "pending16.length===2&&pending16.map(e=>e.key).sort().join(',')==='cams-global-v1,open-meteo-v2'&&pending16.every(e=>!e.signal.aborted)&&!pref11().networkPaused");
            await DepartedLock(writer,true,"departed writer aborts both channels and releases the native lock");
            v=reader;
            await Js("window.wasReader16=true");
            reader.CoreWebView2.Reload();
            await Check("former companion obtains an independent writer session",
                "!window.wasReader16&&document.querySelectorAll('.cell').length===24&&document.querySelector('#refresh')?.disabled===false&&document.querySelector('#star')?.disabled===false");
            await ToolsR11();
            await Visit("settings");
            await Js("q11('.pause-setting input').click();navigator.locks.query().then(x=>window.held16=x.held.filter(e=>e.name==='wi2-writer').length)");
            await Check("new writer pause saved under single lock","window.held16===1&&pref11().networkPaused&&q11('.pause-setting input').checked&&!q11('.pause-setting input').disabled");
            v=writer;
            await Check("old writer sees updated persisted pause","window.pending16?.length===2&&pref11().networkPaused");
            await Js(@"(()=>{
              window.capture16=()=>JSON.stringify(Object.keys(localStorage).sort().map(k=>[k,localStorage.getItem(k)]))
              window.before16=capture16()
              const at=Date.now()
              Date.now=()=>at+777
              for(const e of pending16)e.finish()
              q11('#lang').click()
              q11('#query').value='12,34'
              q11('#search').requestSubmit()
              window.dispatchEvent(new Event('online'))
            })()");
            await Task.Delay(600);
            await Read("handover-result","({pending:pending16.map(e=>[e.key,e.signal.aborted]),unchanged:before16===capture16(),paused:pref11().networkPaused,free:free16})");
            await Check("late replies and stale commands leave new settings and snapshots intact",
                "pending16.length===2&&pending16.every(e=>e.signal.aborted)&&capture16()===before16&&pref11().networkPaused");
            v=reader;
            await DepartedLock(reader,false,"successor also retires on departure");
            v=writer;
            await Js("window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))");
            await Check("restored document reloads and honours successor pause",
                "!window.pending16&&document.querySelectorAll('.cell').length===24&&document.querySelector('#star')?.disabled===false&&document.querySelector('#refresh')?.disabled===true&&document.dir==='rtl'");
            await ToolsR11();
            if(baseline!=File.ReadAllText(trace))throw new InvalidDataException();
        }finally{v=reader;}
    }

    static async Task ConcurrentViews(Form owner,double scale){
        const string home="https://weather.example/index.html";
        var writer=v;
        var env=writer.CoreWebView2.Environment;
        var trace=Path.Combine(folder,"replay.txt");
        string baseline=File.ReadAllText(trace);
        if(!baseline.Contains("SHA256 e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2")||
           baseline.Split(new[]{"capture "},StringSplitOptions.None).Length!=3)throw new InvalidDataException();
        await ToolsR11();
        await Check("writer ready","navigator.locks&&!q11('#star').disabled&&!q11('#refresh').disabled");
        await Js("q11('#star').click()");
        await Visit("cities");
        await Check("writer saved one","pref11().favorites.length===1&&q11('.nickname-form')");
        int requests=0;
        using(var window=new Form())
        using(var reader=new WebView2()){
            window.StartPosition=FormStartPosition.CenterParent;
            window.ShowInTaskbar=false;
            window.Text="Weather Intelligence / offline two-window privacy verification";
            reader.Dock=DockStyle.Fill;
            reader.AllowExternalDrop=false;
            window.Controls.Add(reader);
            window.ClientSize=new Size((int)(960*scale),(int)(780*scale));
            window.Show(owner);
            try{
                await reader.EnsureCoreWebView2Async(env);
                var web=reader.CoreWebView2;
                if(!String.Equals(web.Environment.UserDataFolder,env.UserDataFolder,StringComparison.OrdinalIgnoreCase)||
                    web.BrowserProcessId!=writer.CoreWebView2.BrowserProcessId)throw new InvalidDataException();
                web.Settings.AreDevToolsEnabled=false;
                web.Settings.AreDefaultContextMenusEnabled=false;
                web.Settings.AreHostObjectsAllowed=false;
                web.Settings.IsWebMessageEnabled=false;
                web.Settings.IsPasswordAutosaveEnabled=false;
                web.Settings.IsGeneralAutofillEnabled=false;
                web.SetVirtualHostNameToFolderMapping("weather.example",Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"web"),CoreWebView2HostResourceAccessKind.Deny);
                web.NavigationStarting+=(s,e)=>e.Cancel=e.Uri!=home;
                web.NewWindowRequested+=(s,e)=>e.Handled=true;
                web.PermissionRequested+=(s,e)=>{e.State=CoreWebView2PermissionState.Deny;e.SavesInProfile=false;};
                web.DownloadStarting+=(s,e)=>e.Cancel=true;
                web.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All,CoreWebView2WebResourceRequestSourceKinds.All);
                web.WebResourceRequested+=(s,e)=>{
                    if(e.Request.Method=="GET"&&e.Request.Uri.StartsWith("https://weather.example/",StringComparison.Ordinal))return;
                    requests++;
                    e.Response=env.CreateWebResourceResponse(null,403,"Offline reader","Content-Type: text/plain");
                };
                await web.AddScriptToExecuteOnDocumentCreatedAsync("Date.now=()=>1797384080256;window.seen=0;addEventListener('storage',e=>{if(e.key==='wi:2:settings')seen++})");
                v=reader;
                web.Navigate(home);
                await Check("reader shares tested cache only","document.querySelectorAll('.cell').length===24&&document.querySelector('#star').disabled&&document.querySelector('#refresh').disabled&&document.querySelector('#status').innerText.includes('نافذة إضافية')");
                await ToolsR11();
                await Check("reader no label initially","pref11().favorites.length===1&&!Object.keys(pref11().nicknames).length&&fit11()");
                await writer.ExecuteScriptAsync("q11('.nickname').open=true;q11('.nickname-input').value='Quiet Orchard';q11('.nickname-form').requestSubmit()");
                await Check("saved label synchronized","seen>=1&&q11('#pins').textContent.includes('Quiet Orchard')&&q11('#city').textContent.includes('Quiet Orchard')");
                await Js("q11('#query').value='Quiet Orchard';q11('#search').requestSubmit()");
                await Check("reader label match stays local","!q11('#results').hidden&&q11('.local-place').innerText.includes('Quiet Orchard')&&fit11()");
                await Capture("reader-match-ar");
                await writer.ExecuteScriptAsync("q11('[data-page=settings]').click();q11('.saved-search-setting input').click()");
                await Check("hide dismisses reader suggestions","pref11().privacySearch&&q11('#results').hidden&&q11('#query').value===''&&!q11('.local-place')");
                await Js("q11('#query').value='Quiet Orchard';q11('#search').requestSubmit()");
                await Check("hidden query never dispatched","!q11('.local-place')&&q11('#results').hidden");
                await writer.ExecuteScriptAsync("q11('.saved-search-setting input').click();q11('[data-page=cities]').click();q11('.nickname').open=true;q11('.clear-nickname').click()");
                await Check("removal clears reader identity","!Object.keys(pref11().nicknames).length&&!q11('#pins').textContent.includes('Quiet Orchard')&&!q11('#city').textContent.includes('Quiet Orchard')&&!q11('.local-place')");
                await Js("q11('#query').value='Quiet Orchard';q11('#search').requestSubmit();window.dispatchEvent(new Event('online'));q11('#lang').click()");
                await Visit("settings");
                await Check("paused controls and explanation in reader","q11('.pause-setting input').disabled&&q11('.pause-setting input').checked&&q11('.saved-search-setting input').disabled&&q11('#status').innerText.includes('Saved content only')&&!q11('#status').innerText.includes('Resume')");
                window.ClientSize=new Size((int)(360*scale),(int)(810*scale));
                await Check("read-only history controls","q11('.recent-setting input').disabled&&q11('.clear-recent').disabled");
                await writer.ExecuteScriptAsync("q11('[data-page=settings]').click();q11('.recent-setting input').click()");
                await Check("reader follows writer opt-in","pref11().rememberRecent&&q11('.recent-setting input').checked&&q11('.recent-setting input').disabled");
                await writer.ExecuteScriptAsync("q11('.recent-setting input').click()");
                await Check("reader follows writer opt-out","!pref11().rememberRecent&&!q11('.recent-setting input').checked&&q11('.recent-setting input').disabled");
                await Check("narrow reader fits","innerWidth===360&&fit11()");
                await Capture("reader-settings-en");
                await Visit("home");
                await Js("q11('#query').value='Vienna';q11('#search').requestSubmit()");
                await Check("reader cannot resume on its own","q11('#results').hidden&&q11('#refresh').disabled&&q11('#status').innerText.includes('Saved content only')&&!q11('#status').innerText.includes('Resume')");
                await writer.ExecuteScriptAsync("q11('[data-page=settings]').click();q11('.pause-setting input').click()");
                await Check("writer pause persists without reloading reader","pref11().networkPaused===true&&seen>=5&&document.dir==='ltr'&&q11('#refresh').disabled");
                await Read("shared storage events","[seen,location.href,document.visibilityState,innerWidth,innerHeight]");
                await HandOver(writer,reader,trace,baseline);
                // Denial is synthetic, confined to this secondary controller. The
                // primary stays open and retains the live writer lock.
                await web.AddScriptToExecuteOnDocumentCreatedAsync(
                   "Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage denied in QA','SecurityError')}});window.testNoStorage=true");
                web.Reload();
                await Check("reader has no storage and a competing writer",
                    "window.testNoStorage&&navigator.locks&&document.querySelector('#star')?.disabled&&document.querySelector('#status')?.innerText.includes('نافذة إضافية')");
                await ToolsR11();
                await Visit("settings");
                await Check("reader cannot offer a session resume without storage",
                    "q11('.pause-setting input')?.checked&&q11('.pause-setting input').disabled&&!q11('.retry-settings')");
                await Js("q11('.pause-setting input').click();q11('#query').value='33.34,44.40';q11('#search').requestSubmit();window.dispatchEvent(new Event('online'))");
                await Check("reader coordinates stay offline without storage","q11('#refresh').disabled&&q11('#results').hidden");
                await web.AddScriptToExecuteOnDocumentCreatedAsync(
                   "Object.defineProperty(navigator,'locks',{value:undefined});window.testNoLocks=true");
                web.Reload();
                await Check("reader without both capabilities remains local",
                    "window.testNoLocks&&window.testNoStorage&&!navigator.locks&&document.querySelector('#refresh')?.disabled&&document.querySelector('#status').innerText.includes('تأمين حفظ')");
                await ToolsR11();
                await Js("q11('#query').value='Vienna';q11('#search').requestSubmit();window.dispatchEvent(new Event('online'))");
                await Check("uncoordinated reader search has no online path","q11('#results').hidden&&!q11('#welcome .public-map')&&q11('#welcome .offline-map')&&fit11()");
                await Capture("reader-no-locks-ar");
                await Task.Delay(400);
                File.AppendAllText(log,"secondary external attempts "+requests+"\n");
                if(requests!=0||baseline!=File.ReadAllText(trace))throw new InvalidDataException();
            }finally{v=writer;window.Close();}
        }
        // Simulate a torn settings write only in this disposable browser folder.
        await Js("localStorage.setItem('wi:2:settings','{');window.oldDocument=true;location.reload()");
        await Check("corrupt profile stays paused","!window.oldDocument&&document.querySelector('#status')?.innerText.includes('استرجاع الإعدادات')&&document.querySelector('#refresh').disabled&&document.querySelectorAll('.cell').length===24");
        await ToolsR11();
        await Visit("settings");
        await Check("recovery action exists","q11('.retry-settings')&&q11('.pause-setting input').checked&&localStorage.getItem('wi:2:settings')==='{'&&fit11()");
        await Js("q11('.retry-settings').scrollIntoView({block:'center'})");
        await Capture("recovery-ar");
        owner.ClientSize=new Size((int)(360*scale),(int)(810*scale));
        await Js("q11('#lang').click()");
        await Check("damaged settings preserved on language change","q11('.retry-settings')&&localStorage.getItem('wi:2:settings')==='{'&&q11('#status').innerText.includes('Settings unavailable')&&innerWidth===360&&fit11()");
        await Js("q11('.retry-settings').scrollIntoView({block:'center'})");
        await Capture("recovery-en");
        await Js("q11('#query').value='Quiet Orchard';q11('#search').requestSubmit();window.dispatchEvent(new Event('online'))");
        await Check("damaged settings protect search","q11('#results').hidden&&q11('#refresh').disabled&&q11('#status').innerText.includes('name search is off')");
        await Js("window.oldDocument=true;q11('.retry-settings').click()");
        await Check("still paused after bad re-read","!window.oldDocument&&document.querySelector('#status')?.innerText.includes('استرجاع الإعدادات')&&document.querySelector('#refresh').disabled");
        await Visit("settings");
        await Js("window.oldDocument=true;localStorage.setItem('wi:2:settings',JSON.stringify({networkPaused:true,ar:false}));document.querySelector('.retry-settings').click()");
        await Check("restored valid opt-out","!window.oldDocument&&document.dir==='ltr'&&document.querySelector('#refresh')?.disabled&&document.querySelectorAll('.cell').length===24&&!document.querySelector('#status').innerText.includes('Settings unavailable')");
        await Task.Delay(300);
        if(baseline!=File.ReadAllText(trace))throw new InvalidDataException();
        File.AppendAllText(log,"PASS no new primary requests in protected paths\n");
        // A restricted primary cannot be told to close a non-existent
        // second window. No deletion, implicit resume or real network.
        var host=v.CoreWebView2;
        string denied=await host.AddScriptToExecuteOnDocumentCreatedAsync(
            "Object.defineProperty(window,'localStorage',{get(){throw new DOMException('QA','SecurityError')}});window.qaPrimary16=true");
        host.Reload();
        await Check("primary storage failure is distinct from a competing window",
            "window.qaPrimary16&&document.querySelector('#status')?.innerText.includes('استرجاع الإعدادات')&&!document.querySelector('#status').innerText.includes('نافذة')&&document.querySelector('#refresh').disabled");
        await ToolsR11();
        await Visit("settings");
        await Check("primary unavailable storage cannot request erasure",
            "q11('.pause-setting input')?.checked&&!q11('.pause-setting input').disabled&&q11('.remove').disabled&&q11('.retry-settings')&&q11('#extra').innerText.includes('استعادة التخزين المحلي')&&!q11('#extra').innerText.includes('امسح جميع البيانات')");
        await Js("q11('#lang').click()");
        await Check("unknown snapshot size stays unknown and no false recovery advice",
            "q11('#extra').innerText.includes('Snapshots · —')&&q11('#extra').innerText.includes('when local storage is available')&&!q11('#status').innerText.includes('other window')&&q11('.remove').disabled");
        await Js("q11('.retry-settings').scrollIntoView({block:'center'})");
        await Capture("storage-absent-en");
        host.RemoveScriptToExecuteOnDocumentCreated(denied);
        string cannot=await host.AddScriptToExecuteOnDocumentCreatedAsync(
            "Object.defineProperty(navigator,'locks',{get(){throw new DOMException('QA','SecurityError')}});window.qaDenied16=true");
        host.Reload();
        await Check("primary lock manager access denial has distinct recovery",
            "window.qaDenied16&&!window.qaPrimary16&&document.querySelector('#status')?.innerText.includes('could not coordinate')&&!document.querySelector('#status').innerText.includes('first window')&&document.querySelector('#refresh').disabled");
        await ToolsR11();
        await Visit("settings");
        await Check("denied lock UI offers no unsafe recovery",
            "q11('.pause-setting input')?.disabled&&q11('.saved-search-setting input').disabled&&!q11('.retry-settings')&&q11('.remove').disabled");
        await Js("q11('.pause-setting').scrollIntoView({block:'center'})");
        await Capture("lock-denied-en");
        host.RemoveScriptToExecuteOnDocumentCreated(cannot);
        await Task.Delay(350);
        if(baseline!=File.ReadAllText(trace))throw new InvalidDataException();
        File.AppendAllText(log,"PASS no request during primary storage and coordination denials\n");
    }
}
