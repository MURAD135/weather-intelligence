using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

// Fixed local QA mode, never enabled for normal launches. No test files shipped.
// Only a byte-exact, bounded corpus is accepted. Files cannot supply script or markup.
sealed class OfflineReplay {
    const string Seal="e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2";
    const string SequenceSeal="4cc6a459b48ab14c67dda78c9556c399648362003bea349a1ccb3e0d0a6889ba";
    readonly bool successive,gridTest;
    readonly Dictionary<string,Queue<string[]>> batch=new Dictionary<string,Queue<string[]>>();
    const string DemoTime="1797384080256";
    const string Headers="Access-Control-Allow-Origin: https://weather.example\r\nContent-Type: application/json\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store";
    readonly Dictionary<string,string[]> records=new Dictionary<string,string[]>();
    readonly string log;
    internal bool Disconnected;
    static string Digest(byte[] bytes){
        using(var hash=SHA256.Create())return BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
    }
    internal OfflineReplay(string profile,bool sequential,bool runs=false) {
        gridTest=runs;
        successive=sequential;
        log=Path.Combine(profile,"replay.txt");
        if(gridTest){
            if(successive)throw new InvalidDataException();
            Disconnected=true;
            File.WriteAllText(log,"ARCHIVED NOAA REGIONAL / no transport / no clock override\nUTC start "+DateTime.UtcNow.ToString("o")+"\n");
            return;
        }
        if(successive){
            File.WriteAllText(log,"R11a10 OFFLINE / chronological R10a1 survey captures / no live evidence\nUTC start "+DateTime.UtcNow.ToString("o")+
              "\nDocument clock "+DemoTime+" + elapsed performance ms\nSHA256 "+SequenceSeal+"\n");
            var pack=Path.Combine(Directory.GetCurrentDirectory(),"sequence.pack");
            if((File.GetAttributes(pack)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
            using(var s=File.Open(pack,FileMode.Open,FileAccess.Read,FileShare.Read)){
                if(s.Length!=343579)throw new InvalidDataException();
                var b=new BinaryReader(s).ReadBytes(343579);
                if(Digest(b)!=SequenceSeal)throw new InvalidDataException();
                foreach(var line in Encoding.ASCII.GetString(b).Split(new[]{'\n'},StringSplitOptions.RemoveEmptyEntries)){
                    var parts=line.Split(' ');
                    if(!batch.ContainsKey(parts[0]))batch.Add(parts[0],new Queue<string[]>());
                    batch[parts[0]].Enqueue(parts);
                }
            }
            return;
        }
        File.WriteAllText(log,"OFFLINE R10a1 CAPTURES / synthetic switch cases and coordinate aliases / no live evidence\n"
            +"UTC start "+DateTime.UtcNow.ToString("o")+"\nDocument clock "+DemoTime+"\n");
        var path=Path.Combine(Directory.GetCurrentDirectory(),"weather-replay.pack");
        if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
        byte[] data;
        using(var stream=File.Open(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
            if(stream.Length!=225470)throw new InvalidDataException();
            using(var reader=new BinaryReader(stream))data=reader.ReadBytes(225470);
        }
        if(Digest(data)!=Seal)throw new InvalidDataException();
        foreach(var line in Encoding.ASCII.GetString(data).Split(new[]{'\n'},StringSplitOptions.RemoveEmptyEntries)){
            var row=line.Split(' ');
            records.Add(row[0],row);
        }
        File.AppendAllText(log,"SHA256 "+Seal+"\n");
    }
    internal async Task Bind(CoreWebView2 web) {
        if(gridTest)return;
        if(!successive){
            await web.AddScriptToExecuteOnDocumentCreatedAsync("Date.now=()=>"+DemoTime);return;
        }
        // This survey compares consecutive, distinct retrievals. The recorded
        // payload timestamps stay unchanged and the local elapsed clock advances.
        await web.AddScriptToExecuteOnDocumentCreatedAsync(@"(()=>{
          const origin=performance.now(),nativeNow=Date.now,base=1797384080256
          Date.now=()=>base+Math.floor(performance.now()-origin)
          const now=()=>[nativeNow(),Date.now()]
          const audit=window.sequence16={base,start:now(),received:[]}
          const next=window.fetch.bind(window)
          window.fetch=async(...args)=>{
            const unit={start:now(),index:audit.received.length}
            audit.received.push(unit)
            try{return await next(...args)}finally{unit.finish=now()}
          }
        })()");
    }
    // Existing offline QA cases exercise a connected user after a deliberate press.
    // No normal launch or live request path calls this helper.
    internal async Task ChooseInReplay(CoreWebView2 web) {
        if(gridTest || Disconnected)return;
        string[] args=Environment.GetCommandLineArgs();
        string marker=Path.Combine(Path.GetDirectoryName(log),"binding.txt");
        if(args.Length!=3||args[2]!="--offline-corpus"||args[1]=="--choice"||
            !File.ReadAllText(marker).Contains("EMPTY STORAGE"))throw new InvalidDataException();
        for(int i=0;i<300;i++){
            if(web.Source=="https://weather.example/index.html" &&
               await web.ExecuteScriptAsync("!!document.querySelector('#welcome .connection-online')")=="true"){
                if(File.ReadAllLines(log).Length!=4)throw new InvalidDataException("Request before choice");
                var code=@"(()=>{
                  const b=document.querySelector('#welcome .connection-online')
                  if(!b||b.disabled||!b.getClientRects().length)return false
                  b.click()
                  const saved=JSON.parse(localStorage.getItem('wi:2:settings'))
                  return saved?.connectionChosen===true&&saved.networkPaused===false&&localStorage.getItem('wi:2:online')==='1'&&!b.isConnected
                })()";
                if(await web.ExecuteScriptAsync(code)!="true")throw new InvalidDataException("No connected QA choice");
                File.WriteAllText(Path.Combine(Path.GetDirectoryName(log),"choice.txt"),
                  "OFFLINE QA ONLY\nZERO REQUESTS BEFORE SIMULATED PRESS\nONLINE CHOICE IN REPLAY\n");
                return;
            }
            await Task.Delay(35);
        }
        throw new InvalidDataException("Missing offline QA choice");
    }
    internal async Task Finish(CoreWebView2 web){
        if(!successive)return;
        var times=await web.ExecuteScriptAsync("window.sequence16");
        File.WriteAllText(Path.Combine(Path.GetDirectoryName(log),"clock.json"),times);
        if(await web.ExecuteScriptAsync("window.sequence16?.received.length===28&&window.sequence16.received.every(r=>r.finish)")!="true")
            throw new InvalidDataException();
        foreach(var queue in batch.Values)if(queue.Count>0)throw new InvalidDataException();
    }
    internal void Serve(CoreWebView2Environment env,CoreWebView2WebResourceRequestedEventArgs e) {
        var request=e.Request;
        if(request.Method=="GET"&&request.Uri.StartsWith("https://weather.example/",StringComparison.Ordinal))return;
        string key=Digest(Encoding.UTF8.GetBytes(request.Uri));
        string[] packet;
        // Default rejection also applies on unexpected methods and unmatched endpoints.
        e.Response=env.CreateWebResourceResponse(null,503,"Unavailable","Content-Type: text/plain");
        if(successive){
            Queue<string[]> queue;
            if(Disconnected||request.Method!="GET"||!batch.TryGetValue(key,out queue)||queue.Count==0){
                File.AppendAllText(log,"unmatched "+key+"\n");return;
            }
            var entry=queue.Dequeue();
            var bytes=Convert.FromBase64String(entry[3]);
            e.Response=env.CreateWebResourceResponse(new MemoryStream(bytes,false),200,"OK",Headers);
            File.AppendAllText(log,"record "+entry[1]+" "+key+" "+entry[2]+" "+DateTime.UtcNow.ToString("o")+" "+Digest(bytes)+"\n");
            return;
        }
        if(Disconnected||request.Method!="GET"||!records.TryGetValue(key,out packet)){
            File.AppendAllText(log,(Disconnected?"offline ":"unmatched ")+key+"\n");
            return;
        }
        var body=new MemoryStream(Convert.FromBase64String(packet[2]),false);
        e.Response=env.CreateWebResourceResponse(body,200,"OK",Headers);
        File.AppendAllText(log,packet[1]+" "+key+"\n");
    }
}
