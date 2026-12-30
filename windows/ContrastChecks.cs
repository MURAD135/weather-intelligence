using System;
using System.IO;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;

static partial class Probes {
    // A specific sealed regional packet is the only input to this private
    // host comparison. The normal application never loads a local packet.
    const string ContrastSeal="dc39a2612a888ad1c3b477519290d5efad4426675639841534d94e089f5a9e3e";
    const int ContrastLength=2207700;
    static byte[] ContrastBytes(){
        string[] args=Environment.GetCommandLineArgs();
        var cwd=Directory.GetCurrentDirectory();
        var file=Path.Combine(cwd,"contrast.pack");
        Guid id;
        if(args.Length!=3||args[1]!="--contrast"||args[2]!="--offline-corpus"||
            !Guid.TryParseExact(Path.GetFileName(folder),"N",out id)||
            Path.GetFullPath(folder)!=Path.GetFullPath(Path.Combine(cwd,"verification",id.ToString("N")))||
            !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("MATCH "+id.ToString("N")+" --contrast\nEMPTY STORAGE"))
            throw new InvalidDataException();
        foreach(var item in new[]{cwd,file,Path.Combine(cwd,"verification"),folder})
            if((File.GetAttributes(item)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
        using(var source=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read)){
            if(source.Length!=ContrastLength)throw new InvalidDataException();
            byte[] data=new BinaryReader(source).ReadBytes(ContrastLength);
            using(var sha=SHA256.Create()){
                string hash=BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").ToLowerInvariant();
                if(hash!=ContrastSeal)throw new InvalidDataException();
            }
            return data;
        }
    }

    static async Task ContrastChecks(){
        var trace=Path.Combine(folder,"replay.txt");
        if(File.ReadAllLines(trace).Length!=2||
            !File.ReadAllText(trace).StartsWith("ARCHIVED NOAA REGIONAL / no transport / no clock override\n"))
            throw new InvalidDataException();
        await ToolsR11();
        string encoded=Convert.ToBase64String(ContrastBytes());
        await Js("window.packet7=''");
        for(int j=0;j<encoded.Length;j+=131072){
            if(v.CoreWebView2.Source!="https://weather.example/index.html")throw new InvalidDataException();
            await Js("void(window.packet7+='"+encoded.Substring(j,Math.Min(131072,encoded.Length-j))+"')");
        }
        await Js(@"(()=>{
          const data=JSON.parse(atob(window.packet7))
          delete window.packet7
          if(data.length!==5||!data.every(({lead,profile,run},i)=>
            profile==='R'&&lead===6+i*3&&run===Date.UTC(2026,11,29)))throw Error()
          const grid=data.map(({data,...s})=>({...s,bytes:Uint8Array.fromBase64(data)}))
          const req=indexedDB.open('weather-public-grids-v4',1)
          req.onupgradeneeded=()=>req.result.createObjectStore('cache')
          req.onsuccess=()=>{
            const db=req.result,t=db.transaction('cache','readwrite')
            t.objectStore('cache').add(grid,'active:R')
            t.oncomplete=()=>{db.close();window.prepared7=true}
          }
        })()");
        await Check("original single cached run","window.prepared7===true&&pref11().networkPaused");
        File.AppendAllText(trace,"SHA256 "+ContrastSeal+"\n");
        string before=File.ReadAllText(trace);
        await OpenRunAtlas();
        await Check("fixed contrast run","q11('.ex-meta bdi').textContent==='2026-12-29 00:00 UTC'&&q11('.ex-jump').options[1]?.text==='ORBI'&&!q11('.ex-query')");
        await Set("ex-jump","0");
        await Js(@"q11('.ex-pin').click()
          q11('.ex-across summary').click()
          window.row7=i=>all11('.pair-table tbody tr')[i]
          window.visible7=n=>{
            const b=n.getBoundingClientRect()
            return n.checkVisibility()&&document.visibilityState==='visible'&&b.width>0&&b.height>0&&b.left>=0&&b.right<=innerWidth&&
              b.top>=0&&b.bottom<=innerHeight&&n.contains(document.elementFromPoint((b.right+b.left)/2,(b.top+b.bottom)/2))
          }
          window.readRow7=(station,field,i)=>{
            const row=row7(i),button=row.querySelector('button')
            const measure=n=>({text:n.innerText,flags:n.dataset.quality,visible:visible7(n),dir:n.dir})
            window.current7={
              station,field,i,time:+row.dataset.utc,now:new Date().toISOString(),heading:q11('.pair-table caption').innerText,
              units:all11('.pair-table thead bdi').map(n=>n.innerText),label:button.getAttribute('aria-label'),
              data:Array.from(row.querySelectorAll('td'),measure),shown:visible7(button),
              paused:pref11().networkPaused,lang:document.documentElement.lang,imperial:!!pref11().imperial
            }
            button.click()
          }
          window.describe7=()=>{
            const n=s=>q11(s),t=s=>n(s)?.innerText??null
            const pair=['anchor','cursor','delta'].map(role=>{
              const el=n('.pair-'+role)
              return {text:el.innerText,flags:el.dataset.quality,visible:visible7(el),dir:el.dir}
            })
            const record=window.current7
            record.display={
              pair,sites:all11('.pair-site').map(n=>n.innerText),stamp:t('.pair-time'),valid:t('.ex-valid'),run:t('.ex-meta bdi'),
              source:t('.ex-source bdi'),field:n('.ex-layer').value,step:n('.ex-time').valueAsNumber,clock:Date.now(),
              focus:n('.ex-time')===document.activeElement,sliderVisible:visible7(n('.ex-time')),reading:t('.ex-value'),
              visible:visible7(n('.ex-value')),position:t('.ex-coords'),bearing:t('.ex-direction bdi'),
              selected:all11('.ex-time-choice[aria-current=time]').map(b=>+b.closest('tr').dataset.utc),
              foreground:document.visibilityState==='visible',extraRequest:!!n('.ex-query'),
              status:n('.ex-pair').dataset.quality,unobstructed:document.documentElement.scrollWidth<=innerWidth+1
            }
            return record
          }");
        await Check("exact five native times","q11('.ex-across')?.open&&all11('.pair-table tbody tr').length===5&&q11('.pair-site').innerText==='33.263°, 44.235°'");
        string output=Path.Combine(folder,"contrasts.jsonl");
        string[] names={"ORBI","ORER","ORMM","OMDB","OJAI"};
        for(int j=1;j<names.Length;j++){
            string station=names[j];
            await Check("contrast destination "+station,"q11('.ex-jump').options["+(j+1)+"].text==='"+station+"'");
            await Set("ex-jump",j.ToString());
            foreach(string field in new[]{"c","wind"}){
                await Set("ex-layer",field);
                for(int i=0;i<5;i++){
                    await Js("row7("+i+").scrollIntoView({block:'center',behavior:'instant'})");
                    await Task.Delay(50);
                    await Js("readRow7('"+station+"','"+field+"',"+i+")");
                    await Task.Delay(100);
                    string row=await Js("describe7()");
                    if(row==null||!row.StartsWith("{")||row.Length>18000)throw new InvalidDataException();
                    File.AppendAllText(output,row+"\n");
                    await Check("paired "+station+" "+field+" "+i,@"(()=>{
                      const r=current7,d=r.display
                      return r.shown&&r.paused&&r.data.length===3&&r.data.every(n=>n.visible&&n.dir==='ltr')&&
                        d.pair.every(n=>n.visible&&n.dir==='ltr')&&d.focus&&d.visible&&d.sliderVisible&&
                        d.unobstructed&&!d.extraRequest&&d.foreground&&d.stamp===d.valid&&d.field===r.field&&
                        d.selected.length===1&&d.selected[0]===r.time&&d.step===r.i*3&&d.sites[1]===d.position&&
                        d.sites[0]==='33.263°, 44.235°'&&d.pair[1].text===d.reading
                    })()",1);
                    if(i==0)await Capture(station+"-"+field);
                }
            }
        }
        if(before!=File.ReadAllText(trace))throw new InvalidDataException("transport changed");
        await Visit("home");
        await Check("pair grid released","!q11('.wx-explorer')&&pref11().networkPaused");
        if(before!=File.ReadAllText(trace))throw new InvalidDataException("transport changed");
    }
}
