using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Drawing;
using Microsoft.Web.WebView2.WinForms;

// Separate minute-boundary evidence. Keep exact Windows start ticks as strings:
// they exceed the integer precision of JSON readers based on IEEE-754 doubles.
sealed class ProfilePoint {
    sealed class Counters {
        internal string Kind;
        internal long Started, Private, Resident, Cpu;
        internal int Handles;
    }
    readonly SortedDictionary<int,Counters> rows=new SortedDictionary<int,Counters>();
    readonly long targetMs, begin;
    readonly DateTime utc;
    long end=-1;
    string issue;

    internal ProfilePoint(long target,long ticks,DateTime time) {
        targetMs=target;begin=ticks;utc=time;
    }
    internal void Reject(string cause) { if(issue==null)issue=cause; }
    internal void Add(int id,long started,string kind,long committed,long resident,long cpu,int handles) {
        if(rows.ContainsKey(id)){Reject("duplicate-pid");return;}
        if(id<=0||started<=0||committed<0||resident<0||cpu<0||handles<0){Reject("invalid-counter");return;}
        rows.Add(id,new Counters{Started=started,Kind=kind,Private=committed,Resident=resident,Cpu=cpu,Handles=handles});
    }
    internal void Finish(long ticks,bool visibleHome) {
        end=ticks;
        long target=targetMs*TimeSpan.TicksPerMillisecond;
        // Keep late evidence for inspection without presenting it as the scheduled point.
        if(begin<target||end<begin||end-target>250*TimeSpan.TicksPerMillisecond)Reject("off-schedule");
        if(!visibleHome)Reject("not-visible-home");
        var kinds=new HashSet<string>();
        foreach(var p in rows.Values)kinds.Add(p.Kind);
        if(!kinds.IsSupersetOf(new[]{"Host","Browser","Gpu","Renderer"}))Reject("incomplete-tree");
    }
    string Compare(ProfilePoint earlier) {
        if(earlier.issue!=null)return "invalid-predecessor";
        if(earlier.end>=begin)return "overlapping-window";
        if(rows.Count!=earlier.rows.Count)return "process-churn";
        foreach(var item in rows){
            Counters p;
            if(!earlier.rows.TryGetValue(item.Key,out p)||p.Started!=item.Value.Started||p.Kind!=item.Value.Kind)
                return "process-churn";
            if(p.Cpu>item.Value.Cpu)return "cpu-reversed";
        }
        return null;
    }
    internal string Line(int cycle,ProfilePoint previous,ProfilePoint idle,int processors) {
        var inv=CultureInfo.InvariantCulture;
        string phase=cycle==0?"anchor":idle==null?"idleStart":"terminal";
        string reason=issue;
        if(processors<1||cycle<0||end<begin||(cycle==0)!=(previous==null)||
            (cycle==0&&idle!=null)||targetMs!=cycle*60000L-(phase=="idleStart"?5200:0)||
            (previous!=null&&previous.targetMs!=(cycle-1)*60000L)||
            (idle!=null&&idle.targetMs!=targetMs-5200))
            reason=reason??"invalid-window";
        if(previous!=null)reason=reason??Compare(previous);
        if(idle!=null)reason=reason??Compare(idle);
        bool valid=reason==null;
        bool timed=valid&&idle!=null;
        // Use actual midpoints of the two sweeps. Never divide by a nominal delay.
        long span=timed?((begin-idle.begin)+(end-idle.end))/2:0;
        long committed=0,resident=0,handles=0,cpu=0;
        var byKind=new SortedDictionary<string,long>(StringComparer.Ordinal);
        var data=new StringBuilder();
        foreach(var item in rows){
            var p=item.Value;
            committed+=p.Private; resident+=p.Resident; handles+=p.Handles;
            if(timed){
                long delta=p.Cpu-idle.rows[item.Key].Cpu, prior;
                byKind.TryGetValue(p.Kind,out prior);
                byKind[p.Kind]=prior+delta;
                cpu+=delta;
            }
            if(data.Length!=0)data.Append(',');
            data.AppendFormat(inv,"{{\"pid\":{0},\"startUtcTicks\":\"{1}\",\"kind\":\"{2}\",\"privateBytes\":{3},\"workingSetBytes\":{4},\"cpu100ns\":{5},\"handles\":{6}}}",
                item.Key,p.Started,p.Kind,p.Private,p.Resident,p.Cpu,p.Handles);
        }
        var rates=new StringBuilder();
        foreach(var kind in byKind){
            if(rates.Length!=0)rates.Append(',');
            rates.AppendFormat(inv,"\"{0}\":{1:F8}",kind.Key,kind.Value*100.0/span/processors);
        }
        return String.Format(inv,
            "{{\"cycle\":{0},\"phase\":\"{1}\",\"targetMs\":{2},\"begin100ns\":{3},\"end100ns\":{4},\"utc\":\"{5:o}\","+
            "\"valid\":{6},\"reason\":{7},\"privateBytes\":{8},\"workingSetBytes\":{9},\"handles\":{10},"+
            "\"processors\":{11},\"interval100ns\":{12},\"machineCpuPercent\":{13},\"cpuByKindPercent\":{14},\"processes\":[{15}]}}",
            cycle,phase,targetMs,begin,end,utc,valid?"true":"false",valid?"null":"\""+reason+"\"",
            valid?committed.ToString(inv):"null",valid?resident.ToString(inv):"null",valid?handles.ToString(inv):"null",
            processors,timed?span.ToString(inv):"null",timed?(cpu*100.0/span/processors).ToString("F8",inv):"null",
            timed?"{"+rates+"}":"null",data);
    }
}

static class Profile {
    static async Task<ProfilePoint> Anchor(WebView2 view,Stopwatch timer,int cycle,long targetMs,
        ProfilePoint previous,ProfilePoint idle,string sidecar,double dpi) {
        while(timer.ElapsedMilliseconds<targetMs)
            await Task.Delay((int)Math.Max(1,targetMs-timer.ElapsedMilliseconds));
        var sample=new ProfilePoint(targetMs,timer.Elapsed.Ticks,DateTime.UtcNow);
        var env=view.CoreWebView2.Environment;
        var observed=new Dictionary<int,string>();
        foreach(var info in env.GetProcessInfos()){
            if(observed.ContainsKey(info.ProcessId))sample.Reject("duplicate-pid");
            else observed.Add(info.ProcessId,info.Kind.ToString());
        }
        using(var host=Process.GetCurrentProcess()){
            if(observed.ContainsKey(host.Id))sample.Reject("duplicate-host");
            observed[host.Id]="Host";
        }
        foreach(var item in observed){
            try {
                using(var p=Process.GetProcessById(item.Key)){
                    sample.Add(p.Id,p.StartTime.ToUniversalTime().Ticks,item.Value,p.PrivateMemorySize64,
                        p.WorkingSet64,p.TotalProcessorTime.Ticks,p.HandleCount);
                    if(p.HasExited)sample.Reject("exited");
                }
            } catch (ArgumentException) {sample.Reject("missing");}
              catch (InvalidOperationException) {sample.Reject("exited");}
              catch (System.ComponentModel.Win32Exception) {sample.Reject("unreadable");}
        }
        // A process may disappear, start or be replaced during enumeration.
        foreach(var info in env.GetProcessInfos()){
            string kind;
            if(!observed.TryGetValue(info.ProcessId,out kind)||kind!=info.Kind.ToString())sample.Reject("tree-changed");
            observed.Remove(info.ProcessId);
        }
        if(observed.Count!=1||!observed.ContainsValue("Host"))sample.Reject("tree-changed");
        long last=timer.Elapsed.Ticks;
        var home=await view.ExecuteScriptAsync("document.visibilityState==='visible'&&document.querySelectorAll('.wx-plot').length===1"+
            "&&!document.querySelector('canvas,.wx-explorer,.lab-meteogram')&&!document.getElementById('report').hidden"+
            "&&innerWidth===1280&&innerHeight===950&&devicePixelRatio==="+dpi.ToString("R",CultureInfo.InvariantCulture));
        sample.Finish(last,home=="true");
        File.AppendAllText(sidecar,sample.Line(cycle,previous,idle,Environment.ProcessorCount)+"\n");
        return sample;
    }
    static long Snapshot(WebView2 v,string path,string name,out string identity) {
        var ids=new List<string>();
        bool complete=true;
        var line=new StringBuilder(name);
        long total=0,cpu=0;
        using(var p=Process.GetCurrentProcess()) {
            total+=p.PrivateMemorySize64; cpu+=p.TotalProcessorTime.Ticks;
            line.Append(" Host="+total);
        }
        foreach(var i in v.CoreWebView2.Environment.GetProcessInfos()){
            try {
                using(var p=Process.GetProcessById(i.ProcessId)){
                    ids.Add(p.Id+"/"+p.StartTime.Ticks);
                    long mem=p.PrivateMemorySize64;
                    cpu+=p.TotalProcessorTime.Ticks; total+=mem;
                    line.Append(" "+i.Kind+"="+mem);
                }
            } catch (ArgumentException) {complete=false;line.Append(" missing");}
              catch (InvalidOperationException) {complete=false;line.Append(" exited");}
              catch (System.ComponentModel.Win32Exception) {complete=false;line.Append(" unreadable");}
        }
        File.AppendAllText(path,line+" Total="+total+"\n");
        ids.Sort();identity=complete?String.Join(",",ids):null;
        return cpu;
    }
    static async Task Wait(WebView2 v,string expr) {
        for(int i=0;i<120;i++){
            if(await v.ExecuteScriptAsync("Boolean("+expr+")")=="true")return;
            await Task.Delay(150);
        }
        throw new TimeoutException();
    }
    static async Task Sample(WebView2 view,string path,string id){
        await Task.Delay(4000);
        string before,after;
        long first=Snapshot(view,path,id+" start",out before);
        var sw=Stopwatch.StartNew();
        await Task.Delay(5200);
        long last=Snapshot(view,path,id+" end",out after);
        var web=view.CoreWebView2;
        var cpu=(last-first)*100.0/sw.Elapsed.Ticks/Environment.ProcessorCount;
        File.AppendAllText(path,"MachineCPU% "+(before!=null && before==after && cpu>=0?cpu.ToString("F4",CultureInfo.InvariantCulture):"INVALID_PID_CHURN")+" Heap "+await web.CallDevToolsProtocolMethodAsync("Runtime.getHeapUsage","{}")+" DOM "+await web.CallDevToolsProtocolMethodAsync("Memory.getDOMCounters","{}")+"\n");
    }
    public static async Task Run(Form form,WebView2 view,string folder,string mode) {
        var path=Path.Combine(folder,"profile.txt");
        var web=view.CoreWebView2;
        File.WriteAllText(path,mode+" "+web.Environment.BrowserVersionString+"\n");
        await Wait(view,mode=="--blank"?"document.readyState==='complete' && document.title==='Baseline'":"document.querySelectorAll('.cell').length===24 && document.querySelector('#airPeek .airNumber')");
        double dpi=Double.Parse(await view.ExecuteScriptAsync("devicePixelRatio"),CultureInfo.InvariantCulture);
        form.ClientSize=new Size((int)(1280*dpi),(int)(950*dpi));
        await Task.Delay(350);
        File.AppendAllText(path,await view.ExecuteScriptAsync("[innerWidth,innerHeight,devicePixelRatio,document.visibilityState]")+"\n");
        await Sample(view,path,"reference");
        if(mode=="--isolate"){
            await Wait(view,"document.dir==='rtl'&&document.visibilityState==='visible'&&innerWidth===1280&&innerHeight===950");
            foreach(string label in new[]{"L1","C1","W1","G1","G2","W2","C2","L2"}){
                bool lab=label[0]=='L';
                await view.ExecuteScriptAsync("document.querySelector('[data-page="+(lab?"lab":"map")+"]').click()");
                await Wait(view,lab?"document.querySelector('.lab-meteogram')":"document.querySelector('.ex-map')?.width>0");
                if(!lab){
                    string motion=label[0]=='W'?"true":"false";
                    await view.ExecuteScriptAsync("(()=>{let p=document.querySelector('.ex-particles');if(p.getAttribute('aria-pressed')!=='"+motion+"')p.click()})()");
                    await Wait(view,"document.querySelector('.ex-particles').getAttribute('aria-pressed')==='"+motion+"'");
                    if(label[0]=='G'){
                        await view.ExecuteScriptAsync("(()=>{let b=document.querySelector('.ex-backend');b.value='webgl2';b.dispatchEvent(new Event('change'))})()");
                        await Wait(view,"document.querySelector('.ex-actual').textContent.includes('WebGL2')");
                    }
                    File.AppendAllText(path,await view.ExecuteScriptAsync("[document.querySelector('.ex-actual').textContent,document.querySelector('.ex-layer').value,Array.from(document.querySelectorAll('canvas'),x=>[x.width,x.height])]")+"\n");
                }
                await Sample(view,path,label);
                await view.ExecuteScriptAsync("document.querySelector('[data-page=home]').click()");
                await Wait(view,"!document.querySelector('.wx-explorer,.ex-map,.lab-meteogram') && document.querySelectorAll('.wx-plot').length===1");
                await Sample(view,path,"back"+label);
            }
        }
        if(mode=="--quarter"||mode=="--soak"||mode=="--short"){
            await Wait(view,"document.dir==='rtl'&&document.documentElement.lang==='ar'&&document.visibilityState==='visible'&&innerWidth===1280&&innerHeight===950");
            int cycles=mode=="--short"?1:mode=="--quarter"?15:60;
            var sidecar=Path.Combine(folder,"terminal.jsonl");
            var timer=Stopwatch.StartNew();
            var previous=await Anchor(view,timer,0,0,null,null,sidecar,dpi);
            for(int n=1;n<=cycles;n++){
                var start=timer.ElapsedMilliseconds;
                await view.ExecuteScriptAsync("document.querySelector('[data-page=map]').click()");
                await Wait(view,"document.querySelector('.ex-map')?.width>0");
                await view.ExecuteScriptAsync("document.querySelector('.ex-play').click()");
                await Task.Delay(5000);
                // Never root the detached select (and all field buffers) through a window global.
                await view.ExecuteScriptAsync("(()=>{const field=document.querySelector('.ex-layer');field.value=['c','total','dust','msl','swe','pm25','wind']["+((n-1)%7)+"];field.dispatchEvent(new Event('change'))})()");
                await Wait(view,"document.querySelector('.ex-play').getAttribute('aria-pressed')==='true' && document.querySelector('.ex-time').valueAsNumber>0");
                await Sample(view,path,"map"+n);
                await view.ExecuteScriptAsync("document.querySelector('[data-page=lab]').click()");
                await Wait(view,"document.querySelector('.lab-meteogram')");
                if(n%3==0){
                    await view.ExecuteScriptAsync("document.querySelector('.lab-stations').click()");
                    await Wait(view,"document.querySelectorAll('.st-site').length===5");
                }
                await Task.Delay(1800);
                await view.ExecuteScriptAsync("document.querySelector('[data-page=home]').click()");
                await Wait(view,"!document.querySelector('.wx-explorer,.ex-map,.lab-meteogram') && document.querySelectorAll('.wx-plot').length===1");
                await Sample(view,path,"back"+n);
                if(n%10==0||cycles==1){
                    var counters=await view.ExecuteScriptAsync("[document.querySelectorAll('canvas').length,document.querySelectorAll('svg').length,document.fonts.size,Object.keys(localStorage).reduce((n,k)=>n+2*localStorage.getItem(k).length,0)]");
                    File.AppendAllText(path,"Home canvas/svg/fonts/cache bytes "+counters+"\n");
                    await Sample(view,Path.Combine(folder,"settle.txt"),"settled"+n);
                }
                var idle=await Anchor(view,timer,n,n*60000L-5200,previous,null,sidecar,dpi);
                previous=await Anchor(view,timer,n,n*60000L,previous,idle,sidecar,dpi);
                File.AppendAllText(path,"Cycle "+n+" start="+start+" end="+timer.ElapsedMilliseconds+"\n");
            }
            if(timer.ElapsedMilliseconds<cycles*60000)throw new InvalidOperationException();
        }
        if(mode=="--short"){
            var detail=Path.Combine(folder,"navigation.txt");
            const string metrics="[performance.timeOrigin,performance.getEntriesByType('paint').map(e=>[e.name,e.startTime]),performance.getEntriesByType('resource').length,performance.getEntriesByType('resource').reduce((n,e)=>n+e.transferSize,0)]";
            File.AppendAllText(detail,"cold "+await view.ExecuteScriptAsync(metrics)+"\n");
            string origin=await view.ExecuteScriptAsync("performance.timeOrigin");
            var warm=Stopwatch.StartNew();web.Reload();
            await Wait(view,"performance.timeOrigin>"+origin+"&&document.querySelectorAll('.cell').length===24 && document.querySelector('#airPeek .airNumber')");
            File.AppendAllText(detail,"warm_report_ms "+warm.ElapsedMilliseconds+"\n");
            await Task.Delay(1000);
            File.AppendAllText(detail,"warm "+await view.ExecuteScriptAsync(metrics)+"\n");
            form.WindowState=FormWindowState.Minimized;
            await Wait(view,"document.visibilityState==='hidden'");
            await Sample(view,Path.Combine(folder,"background.txt"),"hidden");
            form.WindowState=FormWindowState.Normal;
            await Wait(view,"document.visibilityState==='visible'&&document.querySelectorAll('.cell').length===24");
        }
        File.AppendAllText(path,"COMPLETE\n");
    }
}
