using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;

// --cart only. This is a closed public GRIB2 corpus, not an extension or script interface.
// Timestamps are from the archive, including original local save times for R/A/850.
static class Cart {
    static readonly string[] Pins={
        "R-2026121406-006.grib2 479d5ee5a2d6b5f1a91a65274ec1cbb02007e44fba25f808e805e00f48d8b495 324477 1797262623220",
        "R-2026121406-009.grib2 37297b4095ee598104137155fd59e968a3852764d37758bebf8bfe05c66932e7 319785 1797262635239",
        "R-2026121406-012.grib2 e08f5f770e3e5b9f554eb8fbd81a4746481603ab73a37c7357867f4e157c1583 319786 1797262647072",
        "R-2026121406-015.grib2 37ad5e24ba85ba043677a8b96e0e63d52c17d1515f4d5e5df65ce55dcb8ea9e4 330735 1797262659140",
        "R-2026121406-018.grib2 937e376238c952ad9b85ed395b4dd6fa03cdf7e9849e28c4d9feac51c1c14d9a 330735 1797262611278",
        "A-2026121412-006.grib2 45390e616574afce132517a26ffc1494dc5a33d7dfd2a8da8aadd0c765fc0bd4 105813 1797269783351",
        "A-2026121412-009.grib2 f5cefe2b86ac9be91cae756e4e3e6840b2dfc13f282d675e499e02887092d4d5 112069 1797269794893",
        "A-2026121412-012.grib2 2bde2dd81227cada413782f1577fb19e4d60f705521a2ca7b02eda89c77080b5 112069 1797269806485",
        "A-2026121412-015.grib2 9e5d7324238df1551e6c71c9fa0491c5ec1c50e933f3e4fcfc5e4cce81f1b786 112069 1797269818064",
        "A-2026121412-018.grib2 bb615c98cc01a30e880e28ebf29a3b8fc8b6b4ede8bd157dfa1d992c75e5bc7d 112069 1797269771403",
        "850-2026121412-006.grib2 da6e4a9fd289e7777033f13bf5b8d96f9cfc120a34d90805d9c145ada03d1fe5 832222 1797262681462",
        "850-2026121412-009.grib2 8cc323fbabb765d64889373d2d841b24370bdcfee043b53ddcbe5d57d29cad9f 824077 1797262692949",
        "850-2026121412-012.grib2 f882b0f6fd6f8825609655cab3b75cabc85604cd71ce8d8da390127da7e17aa8 832222 1797262704438",
        "850-2026121412-015.grib2 de5edac13f1e680faea92d273489146d9e73d3c0a77484a1151c58ba56fab3e9 832222 1797262715975",
        "850-2026121412-018.grib2 eb0bef3f9ecdc218ef83749d7424f7fc52000428514c4d809c2405a39b83722b 881092 1797262669978",
        "1000-2026121406-006.grib2 dfc6cf5139352ed9a1cbf833ce0d190b393e1ce652c9b554f8372f09a709b41c 889237 1797249675074",
        "1000-2026121406-009.grib2 f8c77a9d88c1c136d566bdf6da04f461d3a0872ecb841efbf13de372f4ecaeab 889237 1797271451871",
        "1000-2026121406-012.grib2 d52b9bee2bbc02fa90574052c23215db3c2dc6e479b4d13761dd82b319d67f05 889237 1797271466503",
        "1000-2026121406-015.grib2 e13aab31852c87e29fa35bb3d672f9164c7c815398d857f08a42ba5651e5c877 881092 1797271480927",
        "1000-2026121406-018.grib2 99690c478581e6f3a2246fca5635040fb1171796a4c99500ff8ce387c9552839 889237 1797271495673",
        "925-2026121406-006.grib2 fc9ab0979dc6b4316ef9fa0d27983b86aa27aff35dc58b4bade8b323ee65450d 840367 1797249688181",
        "925-2026121406-009.grib2 3c0e10ac32d76cf012f536352bb03d6333ef25b8292aa522536c6eb6e5861cb4 840367 1797271451871",
        "925-2026121406-012.grib2 bda38a8518b1c961131407eb85112f73df3e59b95ae939ea1936df6736e5e65d 840367 1797271466503",
        "925-2026121406-015.grib2 1457353f761a28ecdb1e4d2efac80f4fab7a9938f7b06ef35cdd8e919622bdac 832222 1797271480927",
        "925-2026121406-018.grib2 bdaca51389b688af959955099b3bb40cd61eb2d5bb5c8fc8f690f0779fb50e37 905527 1797271495673",
        "700-2026121406-006.grib2 9db5c834f3c9af18f53f0e314ede0fd0b899176f08647a094092163aee01794e 832222 1797249701323",
        "700-2026121406-009.grib2 fb7e2ed9dee644bead012453cc8328f452f24430550bf26fc46f35112a1478b2 832222 1797271451871",
        "700-2026121406-012.grib2 9cc326285f673a13adfd62f7be47804e8f226a880540246f12ec336b127b585e 832222 1797271466503",
        "700-2026121406-015.grib2 dcc0cad460f273759807862b10eea394a3922e56c6aa88b15aaf8164d019da1d 824077 1797271480927",
        "700-2026121406-018.grib2 56765426cf2800c839357e07dccff71a0b8d689fa01b74f8245a76a4d69c41fb 832222 1797271495673",
        "500-2026121406-006.grib2 302c1fb3c72abbd1ed72f23483abef05af5746e5637d6bad97785fcf7cae0419 897382 1797249714568",
        "500-2026121406-009.grib2 243b96473de9e92f8cb6330c1bf6a467c5879255deba280edff2940b88a0eb6f 897382 1797271451871",
        "500-2026121406-012.grib2 87c22eeebb74a9cdcae3d266339b99acafa5d49ea8635fc641ad247f7b47f017 832222 1797271466503",
        "500-2026121406-015.grib2 887cbf3ae9ffe1e6ce066db8bc0d41517728719237e19e8a2d7f15f2c511b234 832222 1797271480927",
        "500-2026121406-018.grib2 2d3b395ab0938e86a6168b6593ed5b7cfcd6c84bd06f8135b2f093c4b49681e3 840367 1797271495673",
        "300-2026121406-006.grib2 50d0897ae16733b5f8ccd613489ec4054e8854b3257fcb04b7d372f2a1a36ed1 848512 1797249727712",
        "300-2026121406-009.grib2 1bb99268313dc5592407d455ede2dadc27bc09cc58c1fc8a1b78a12b94625430 848512 1797271451871",
        "300-2026121406-012.grib2 9eba715e1514d217ed832946e13e36719385d744a421b31b4a76e2c7969f6ea4 848512 1797271466503",
        "300-2026121406-015.grib2 a0a4aeb93df99e9e2f014c70e7f65aeae09feb4727c34f9c926c08478dcc5f11 840367 1797271480927",
        "300-2026121406-018.grib2 5f1b679609278e11a2d7b7eed855be52621de07ac9bf680b896b8acb4e11de98 848512 1797271495673",
        "250-2026121406-006.grib2 88b2e39ad54911e27428791e1ca83836cf3a35d0019be7b46c4e442471240e24 840367 1797249740821",
        "250-2026121406-009.grib2 a2ad96de565907ec1571c0ab5c8ce40b3f19ec2c519905f0ddea66f1a1d906c8 840367 1797271451871",
        "250-2026121406-012.grib2 2b1ecd69ea5646b1b32bcbe04157b6f0eda009a2c36c48a2604a178fbd926af5 840367 1797271466503",
        "250-2026121406-015.grib2 242d5b06630c027287868d0c28e8e0d837bfd805446909434bebe2fa509582c4 832222 1797271480927",
        "250-2026121406-018.grib2 1900395ea0a0cbe2a85ef06d504bd7ab716b5db8fa6c3aefe6a2716847ecb503 840367 1797271495673",
        "200-2026121406-006.grib2 af0274169b046ca3576a15775f4fc71631ba049d8fb848c0f943a5325cb490eb 840367 1797249753943",
        "200-2026121406-009.grib2 5ee73a38a9949268237f57412bc7589cc608262296889fd7808294bbb714afbf 840367 1797271451871",
        "200-2026121406-012.grib2 1364062149805757a764191ec26f47dada6ff9f82ab122a3d4f3a29186540ab7 840367 1797271466503",
        "200-2026121406-015.grib2 00bad1079a6b92ecfce523f5ac0789e78b3071ff0fdf1fe161d1c0e90adfcefd 832222 1797271480927",
        "200-2026121406-018.grib2 9da2403527ed8a94eb673ee19a196649c69d10258f539ff90048fec32fcc6819 840367 1797271495673",
    };
    static void Must(bool condition){if(!condition)throw new InvalidDataException("cart audit");}
    static void Plain(string p){Must((File.GetAttributes(p)&FileAttributes.ReparsePoint)==0);}
    static string Hash(byte[] bytes){
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
    }
    static byte[][] Inputs(string cwd){
        string input=Path.Combine(cwd,"cart-input");
        Plain(cwd);Plain(input);
        Must(Directory.GetFileSystemEntries(input).Length==Pins.Length);
        byte[][] buffers=new byte[Pins.Length][];
        for(int i=0;i<Pins.Length;i++){
            string[] pin=Pins[i].Split(' ');
            string path=Path.Combine(input,pin[0]);
            Plain(path);
            int count=Int32.Parse(pin[2],CultureInfo.InvariantCulture);
            Must(count>0&&count<=1048576);
            using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
                Must(file.Length==count);
                buffers[i]=new byte[count];
                for(int n=0;n<count;){
                    int got=file.Read(buffers[i],n,count-n);
                    Must(got>0);n+=got;
                }
            }
            Must(Hash(buffers[i])==pin[1]);
        }
        return buffers;
    }
    static Task<string> Js(WebView2 view,string code){
        Must(view.CoreWebView2.Source=="https://weather.example/index.html");
        return view.ExecuteScriptAsync(code);
    }
    static async Task Upload(WebView2 view,byte[][] buffers){
        await Js(view,"window.cartFrames=Object.create(null)");
        for(int i=0;i<Pins.Length;i++){
            string[] pin=Pins[i].Split(' '),parts=pin[0].Split('-');
            string profile=parts[0],lead=parts[2].Substring(0,3).TrimStart('0'),hour=parts[1].Substring(8).TrimStart('0');
            string encoded=Convert.ToBase64String(buffers[i]);
            buffers[i]=null;
            await Js(view,"window.cartData=''");
            for(int j=0;j<encoded.Length;j+=131072)
                await Js(view,"void(window.cartData+='"+encoded.Substring(j,Math.Min(131072,encoded.Length-j))+"')");
            string message="(()=>{const bytes=Uint8Array.fromBase64(window.cartData);delete window.cartData;"+
                "(window.cartFrames['"+profile+"']??=[]).push({profile:'"+profile+"',lead:"+lead+
                ",run:Date.UTC(2026,11,14,"+hour+"),bytes,at:"+pin[3]+",hash:'"+pin[1]+"'});return bytes.length})()";
            Must(await Js(view,message)==pin[2]);
        }
    }
    public static async Task Run(WebView2 view,string output){
        string cwd=Directory.GetCurrentDirectory();
        string[] args=Environment.GetCommandLineArgs();
        Must((args.Length==2||args.Length==3&&args[2]=="--offline-corpus")&&args[1]=="--cart");
        Plain(output);
        Guid id;
        Must(Guid.TryParseExact(Path.GetFileName(output),"N",out id)&&
            String.Equals(Path.GetFullPath(Path.Combine(cwd,"verification",id.ToString("N"))),Path.GetFullPath(output),StringComparison.OrdinalIgnoreCase));
        Must(File.ReadAllText(Path.Combine(output,"binding.txt")).Contains("EMPTY STORAGE"));
        string log=Path.Combine(output,"cart.txt");
        var allowed=new HashSet<string>();
        foreach(string mode in new[]{"ar-metric","en-metric","en-imperial","ar-imperial"})
            foreach(string profile in new[]{"snapshot","R","W","A","1000","925","850","700","500","300","250","200"})
                allowed.Add(mode+"-"+profile);
        File.WriteAllText(log,"EXE "+Hash(File.ReadAllBytes(ApplicationPath()))+"\n");
        byte[][] buffers=Inputs(cwd);
        File.AppendAllText(log,"VERIFIED ALL 50 GRIB2\n");
        await Upload(view,buffers);
        File.AppendAllText(log,"LOADED ALL 50 GRIB2\n");
        await Js(view,Observe);
        var watch=Stopwatch.StartNew();
        while(watch.Elapsed.TotalSeconds<180){
            if(await Js(view,"!!window.cartFailed")=="true")break;
            if(await Js(view,"!!window.cartDone")=="true"){
                Must(allowed.Count==0);
                File.AppendAllText(log,"PASS 48 profile-mode groups\n");
                return;
            }
            string token=await Js(view,"window.cartPending||null");
            if(token!="null"){
                string name=token.Trim('"');
                Must(allowed.Remove(name));
                var body=await Js(view,"window.cartRows");
                Must(body.StartsWith("[{")&&body.EndsWith("}]")&&body.Length<524288);
                using(var writer=new StreamWriter(new FileStream(Path.Combine(output,name+".json"),FileMode.CreateNew)))
                    writer.Write(body);
                if((name.StartsWith("ar-metric-")||name.StartsWith("en-imperial-"))&&
                    !(name.EndsWith("-925")||name.EndsWith("-700")||name.EndsWith("-500")||name.EndsWith("-300")||name.EndsWith("-250"))){
                    using(var stream=new FileStream(Path.Combine(output,name+".png"),FileMode.CreateNew))
                        await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,stream);
                }
                File.AppendAllText(log,"READ "+name+"\n");
                await Js(view,"window.cartPending=null");
            }
            await Task.Delay(60);
        }
        File.AppendAllText(log,"FAIL "+await Js(view,"[window.cartState,window.cartError]")+"\n");
        throw new InvalidDataException();
    }
    static string ApplicationPath(){return System.Windows.Forms.Application.ExecutablePath;}
    const string Observe=@"(async()=>{
const one=s=>document.querySelector(s)
const sleep=n=>new Promise(resolve=>setTimeout(resolve,n))
const paint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
const require=(value,label)=>{if(!value)throw Error(label)}
async function until(fn,label){
  for(let n=0;n<160;n++){if(fn())return;await sleep(50)}
  throw Error(label)
}
const selected=(s,key)=>{
  const q=one(s)
  q.value=key
  require(q.value===key,'invalid choice')
  q.dispatchEvent(new Event('change',{bubbles:true}))
}
const visible=e=>{
  const b=e.getBoundingClientRect()
  return e.isConnected&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&b.width>0&&b.height>0&&
    b.left>=0&&b.top>=0&&b.right<=innerWidth&&b.bottom<=innerHeight&&document.visibilityState==='visible'
}
const front=e=>{
  const b=e.getBoundingClientRect()
  return e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))
}
const samples=canvas=>{
  const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d')
  return {w,h,samples:[.12,.45,.88].flatMap(u=>[.21,.56,.73].map(v=>{
    const x=Math.floor(u*w),y=Math.floor(v*h)
    return [x,y,...ctx.getImageData(x,y,1,1).data]
  }))}
}
const {assemble}=await import('./cycles.js')
const modes=['ar-metric','en-metric','en-imperial','ar-imperial']
const profiles=['snapshot','W','1000','925','850','700','500','300','250','200','R','A']
const counts={snapshot:17,W:5,R:15,A:3}
const sets=window.cartFrames
delete window.cartFrames
for(const p of profiles.slice(2)){
  window.cartState='validate '+p
  require((await assemble(sets[p],p)).profile===p,'invalid group')
}
const db=await new Promise((resolve,reject)=>{
  const q=indexedDB.open('weather-public-grids-v4',1)
  q.onupgradeneeded=()=>q.result.createObjectStore('cache')
  q.onerror=q.onblocked=()=>reject(Error('unavailable test database'))
  q.onsuccess=()=>resolve(q.result)
})
try{
  await new Promise((resolve,reject)=>{
    const t=db.transaction('cache','readwrite'),s=t.objectStore('cache')
    t.oncomplete=resolve;t.onerror=t.onabort=()=>reject(Error('test cache not empty'))
    for(const p of profiles.slice(2))s.add(sets[p],'active:'+p)
  })
}finally{db.close()}
for(const p of Object.keys(sets))delete sets[p]
const draw=CanvasRenderingContext2D.prototype.drawImage
let latest=null,draws=0
CanvasRenderingContext2D.prototype.drawImage=function(canvas,...args){
  const result=draw.call(this,canvas,...args)
  if(this.canvas.classList.contains('ex-map')&&canvas instanceof HTMLCanvasElement&&args.length===4){
    latest={...samples(canvas),area:args,opacity:this.globalAlpha,draws:++draws}
  }
  return result
}
try{
  for(const mode of modes){
    window.cartState=mode
    one('[data-page=home]').click()
    const ar=mode.startsWith('ar'),us=mode.endsWith('imperial')
    if((document.documentElement.lang==='ar')!==ar)one('#lang').click()
    if(one('#units').innerText.includes('F')!==us)one('#units').click()
    await paint()
    require(document.documentElement.lang===(ar?'ar':'en')&&one('#units').innerText.includes(us?'F':'C'),'mode')
    one('[data-page=map]').click()
    if(one('.atlas-mode')?.getAttribute('aria-pressed')==='true')one('.grid-mode').click()
    for(const profile of profiles){
      window.cartState=mode+' '+profile
      const snapshot=profile==='snapshot',upper=/^\d+$/.test(profile)
      if(profile==='W')one('.atlas-mode').click()
      else if(upper)selected('.atlas-level',profile)
      else if(!snapshot)selected('.atlas-region',profile)
      await until(()=>one('.ex-map')?.width>0&&one('.ex-layer')?.options.length===(counts[profile]??4)&&
        (!upper||one('.ex-layer').textContent.includes(profile+' hPa')),'layer choices')
      const app=one('.wx-explorer')
      app.scrollIntoView({block:'center',behavior:'instant'})
      await paint()
      const layer=one('.ex-layer'),control=one('.ex-time'),opacity=one('.ex-opacity')
      if(one('.ex-particles')?.getAttribute('aria-pressed')==='true')one('.ex-particles').click()
      opacity.value=100;opacity.dispatchEvent(new Event('input'));opacity.dispatchEvent(new Event('change'))
      one('.ex-home').click()
      control.value=upper&&profile!=='850'?0:3
      control.dispatchEvent(new Event('input'))
      await paint()
      const rows=[]
      for(const peak of [false,true])for(const {value:key} of Array.from(layer.options)){
        window.cartState=[mode,profile,key,peak]
        latest=null
        selected('.ex-layer',key)
        if(peak)one('.ex-max').click()
        app.scrollIntoView({block:'center',behavior:'instant'})
        await paint()
        const checks=['.ex-layer','.ex-value','.ex-coords','.ex-valid','.ex-map','.ex-scale strong','.ex-ramp canvas',
          '.ex-meta bdi','.ex-source bdi','.ex-source span','.ex-max','.ex-type']
        const missed=[]
        for(const k of checks){
          const e=one(k)
          if(!visible(e)){
            e.scrollIntoView({block:'center',behavior:'instant'})
            await paint()
            if(!visible(e))missed.push(k)
          }
        }
        if(!visible(one('.ex-value'))||!front(one('.ex-value'))){
          one('.ex-value').scrollIntoView({block:'center',behavior:'instant'})
          await paint()
        }
        const at=e=>one(e).innerText,ramp=one('.ex-ramp canvas'),field=one('.ex-map')
        require(layer===one('.ex-layer')&&latest&&app.isConnected,'draw')
        require(!missed.length&&front(one('.ex-value')),'visibility')
        const page=one('#menu [aria-current=page]')?.dataset.page
        require(page==='map'&&one(snapshot?'.grid-mode':'.atlas-mode').getAttribute('aria-pressed')==='true','route')
        rows.push({mode,profile,key,peak,page,lang:document.documentElement.lang,dir:app.dir,dirPage:document.dir,
          region:one('.atlas-region')?.value??null,level:one('.atlas-level')?.value??null,
          keyConfirmed:layer.value,label:layer.selectedOptions[0].textContent,when:Date.now(),active:document.visibilityState,
          hidden:missed,text:at('.ex-value'),coords:at('.ex-coords'),topmost:front(one('.ex-value')),
          valid:at('.ex-valid'),stamp:at('.ex-source span'),source:at('.ex-source bdi'),run:at('.ex-meta bdi'),
          direction:at('.ex-direction'),unit:at('.ex-scale strong'),kind:at('.ex-type'),flags:one('.ex-value').dataset.quality,
          labels:[...document.querySelectorAll('.ex-ramp bdi')].map(e=>e.innerText),
          bar:Array.from(ramp.getContext('2d').getImageData(0,2,256,1).data),
          field:latest,display:samples(field),step:control.step,stage:[field.clientWidth,field.clientHeight],
          dpr:devicePixelRatio,backend:one('.ex-backend').value,whenIndex:control.valueAsNumber,
          ticks:control.max,notice:one('.atlas-notice')?.innerText??null})
      }
      window.cartRows=rows
      window.cartPending=mode+'-'+profile
      await until(()=>!window.cartPending,'write')
      delete window.cartRows
    }
  }
}finally{
  CanvasRenderingContext2D.prototype.drawImage=draw
}
one('[data-page=home]').click()
window.cartDone=true
})().catch(e=>{window.cartFailed=true;window.cartError=e.name+' '+(e.stack||'').split('\n').slice(0,2).join(' ').slice(0,120)})";
}
