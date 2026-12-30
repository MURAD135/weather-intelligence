using System;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

// Only the current disposable WebView. Never touches Windows DPI settings,
// another display, an external debugging port, the cursor or system input.
static partial class Probes {
    static readonly int[,] DisplayResolutions={
        {1280,720},{1366,768},{1920,1080},{2560,1440},{2560,1600},{3840,2160}
    };
    static void RequireDisplaySpace(long floor){
        if(new DriveInfo(Path.GetPathRoot(folder)).AvailableFreeSpace<floor)throw new IOException("Display guard");
    }
    static async Task ScreenshotEmulation(string name,int width,int height){
        // Browser output bitmap, not a photograph of the physical panel.
        var r=await v.CoreWebView2.CallDevToolsProtocolMethodAsync("Page.captureScreenshot","{\"format\":\"png\",\"fromSurface\":true}");
        const string prefix="{\"data\":\"";
        if(!r.StartsWith(prefix,StringComparison.Ordinal)||!r.EndsWith("\"}",StringComparison.Ordinal)||r.Length>16*1024*1024)
            throw new InvalidDataException("Unsupported capture response");
        var bytes=Convert.FromBase64String(r.Substring(prefix.Length,r.Length-prefix.Length-2));
        using(var stream=new MemoryStream(bytes))
        using(var image=Image.FromStream(stream,false,true)){
            var file=Path.Combine(folder,name+".png");
            using(var result=File.Open(file,FileMode.CreateNew,FileAccess.Write))result.Write(bytes,0,bytes.Length);
            File.AppendAllText(log,"bitmap "+name+" "+image.Width+" "+image.Height+"\n");
            if(Math.Abs(image.Width-width)>2||Math.Abs(image.Height-height)>2)
                throw new InvalidDataException("Unexpected emulated screenshot dimensions");
        }
    }
    static async Task NativeBounds(Form window,string title){
        await Task.Delay(520);
        File.AppendAllText(log,"window "+title+" "+window.WindowState+" "+window.Width+" "+window.Height+" "+
            window.ClientSize.Width+" "+window.ClientSize.Height+" "+window.MinimumSize.Width+" "+window.MinimumSize.Height+"\n");
        await Read(title,"screenBase16()");
        await Capture(title);
    }
    static async Task DisplayChecks(Form window,double dpi){
        RequireDisplaySpace(8704L*1024*1024);
        var web=v.CoreWebView2;
        var args=Environment.GetCommandLineArgs();
        var trace=Path.Combine(folder,"replay.txt");
        string before=File.ReadAllText(trace);
        if(args.Length!=3||args[1]!="--displays"||args[2]!="--offline-corpus"||
           !File.ReadAllText(Path.Combine(folder,"binding.txt")).Contains("EMPTY STORAGE")||
           !before.Contains("SHA256 e7500d4bac1805293e4ff6bb4e3d7070aa6745519850e1061a3f2940132e1fd2")||
           File.ReadAllLines(trace).Length!=6)throw new InvalidDataException();
        await ToolsR11();
        await Js(@"window.rows16=[]
          window.refs16={}
          window.screenBase16=()=>{
            const nodes=all11('#menu .nav-item')
            const box=n=>n.getBoundingClientRect()
            const xfit=n=>{const r=box(n);return r.left>=-1&&r.right<=innerWidth+1&&r.width>=24&&r.height>=24}
            const nav=nodes.filter(n=>n.getAttribute('aria-label')&&n.textContent.trim()&&xfit(n)).length
            const head=['#query','#go','#theme','#units','#refresh','#lang'].every(k=>q11(k)&&xfit(q11(k)))
            const current=all11('#menu [aria-current=page]')
            const page=current.length===1?current[0].dataset.page:'invalid'
            const home=all11('.cell').length===24&&page==='home'
            const overflow=document.documentElement.scrollWidth-innerWidth
            const value=q11('#degree').textContent.trim()
            const city=q11('#city').textContent.trim()
            const valid=q11('#degree').dataset.quality
            const visible=!document.hidden&&location.href==='https://weather.example/index.html'
            return {width:innerWidth,height:innerHeight,dpr:devicePixelRatio,lang:document.documentElement.lang,dir:document.dir,
              theme:document.documentElement.dataset.theme,nav,controls:nodes.length,head,page,home,overflow,value,city,valid,visible,
              ok:home&&visible&&overflow<=1&&head&&nav===8&&nodes.length===8&&!!value&&!!city&&!!valid}
          }
          window.inView16=n=>{
            const b=n.getBoundingClientRect(),end=innerWidth<=900?q11('aside').getBoundingClientRect().top:innerHeight
            return b.left>=-1&&b.right<=innerWidth+1&&b.top>=-1&&b.bottom<=end+1&&n===document.activeElement
          }
          window.hoverHour16=()=>{
            const cell=all11('.cell')[0]
            cell.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
            cell.focus({preventScroll:true})
            cell.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}))
          }
          window.reportHour16=()=>{
            const end=all11('.cell')[23],r=end.getBoundingClientRect()
            return {focused:inView16(end),expanded:end.getAttribute('aria-expanded')==='true',
              top:r.top,bottom:r.bottom,left:r.left,right:r.right,
              limit:innerWidth<=900?q11('aside').getBoundingClientRect().top:innerHeight}
          }
          window.measureUnits16=()=>{
            const units=all11('.setting select').find(n=>n.options[0].text.includes('km/h'))
            units.scrollIntoView({block:'center',behavior:'instant'});units.focus({preventScroll:true})
            const box=units.labels[0].getBoundingClientRect()
            const current=units.value
            units.dispatchEvent(new Event('change',{bubbles:true}))
            const u=all11('.setting select').find(n=>n.options[0].text.includes('km/h'))
            return {focused:inView16(u),linked:u.labels.length===1&&u.labels[0].control===u,
              height:box.height,width:box.width,dir:getComputedStyle(u).direction,
              same:u.value===current&&u.selectedOptions[0].text==='°C · km/h'}
          }
          window.toHome16=(lang,theme)=>{
            if(document.documentElement.lang!==lang)q11('#lang').click()
            if(q11('#theme').value!==theme)set11('#theme',theme)
            q11('[data-page=home]').click();window.scrollTo(0,0)
          }");
        await Js("toHome16('ar','dark')");
        window.Size=window.MinimumSize;
        await NativeBounds(window,"native-min");
        await Js("window.min16=screenBase16()");
        await Read("native-first-screen",@"(()=>{
          const r=q11('#degree').getBoundingClientRect(),s=q11('aside').getBoundingClientRect()
          const bound=innerWidth<=900?s.top:innerHeight
          window.hero16=['#city','#degree','#condition'].every(k=>{
            const t=q11(k).getBoundingClientRect()
            return t.left>=-1&&t.right<=innerWidth+1&&t.top>=-1&&t.bottom<=bound+1
          })
          return {whole:hero16,degreeBottom:r.bottom,navTop:bound,css:[innerWidth,innerHeight]}
        })()");
        window.WindowState=FormWindowState.Maximized;
        await NativeBounds(window,"native-max");
        await Js("window.max16=screenBase16();toHome16('en','light')");
        window.WindowState=FormWindowState.Normal;
        window.ClientSize=new Size((int)(1280*dpi),(int)(950*dpi));
        await Check("native restoration after maximize","innerWidth===1280&&innerHeight===950&&document.dir==='ltr'&&screenBase16().ok");
        await NativeBounds(window,"native-restored");
        File.AppendAllText(log,"SIMULATED browser metrics. Physical DPI and monitor transitions untested.\n");
        Exception failure=null;
        try{
            for(int i=0;i<DisplayResolutions.GetLength(0);i++)for(int j=0;j<5;j++){
                RequireDisplaySpace(8448L*1024*1024);
                int resolution=DisplayResolutions[i,0],vertical=DisplayResolutions[i,1],factor=100+25*j;
                int w=resolution*100/factor,h=vertical*100/factor;
                string d=(factor/100.0).ToString("0.00",CultureInfo.InvariantCulture);
                string id=resolution+"x"+vertical+"-"+factor;
                string metrics="{\"width\":"+w+",\"height\":"+h+",\"mobile\":false,\"deviceScaleFactor\":"+d+
                    ",\"screenWidth\":"+w+",\"screenHeight\":"+h+"}";
                await web.CallDevToolsProtocolMethodAsync("Emulation.setDeviceMetricsOverride",metrics);
                await Check("metrics "+id,"Math.abs(innerWidth-"+w+")<=1&&Math.abs(innerHeight-"+h+")<=1&&Math.abs(devicePixelRatio-"+d+")<.01",15);
                for(int turn=0;turn<=1;turn++){
                    string lang=turn==0?"ar":"en",theme=(i+j+turn)%2==0?"dark":"light";
                    await Js("toHome16('"+lang+"','"+theme+"')");
                    await Task.Delay(180);
                    await Js(@"window.start16=screenBase16()
                      refs16[start16.lang]??=[start16.value,start16.city,start16.valid]");
                    if(j==(i+4)%5){
                        await Task.Delay(450);
                        await ScreenshotEmulation("simulated-"+id+"-"+lang+"-"+theme,resolution,vertical);
                    }
                    await Js("hoverHour16()");
                    await Task.Delay(130);
                    await Js("window.hour16=reportHour16();q11('.cell').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));q11('[data-page=settings]').click()");
                    await Task.Delay(80);
                    await Js("window.select16=measureUnits16();q11('[data-page=home]').click()");
                    await Task.Delay(95);
                    await Read("case-"+id+"-"+lang,@"(()=>{
                        const a=start16,b=screenBase16(),h=hour16,u=select16,r=refs16[a.lang]
                        const same=a.value===r[0]&&b.value===r[0]&&a.city===r[1]&&b.city===r[1]&&a.valid===r[2]&&b.valid===r[2]
                        const ok=a.ok&&b.ok&&same&&h.focused&&h.expanded&&u.focused&&u.linked&&u.same&&u.dir==='ltr'&&u.height>=48&&u.width>=48
                        rows16.push(ok)
                        return {start:a,end:b,hour:h,units:u,same,ok}
                    })()");
                }
            }
        }catch(Exception e){failure=e;}
        await web.CallDevToolsProtocolMethodAsync("Emulation.clearDeviceMetricsOverride","{}");
        if(failure!=null)throw new InvalidDataException("Viewport experiment failed",failure);
        await Check("cleared local viewport override","innerWidth===1280&&innerHeight===950&&Math.abs(devicePixelRatio-"+dpi.ToString("0.00",CultureInfo.InvariantCulture)+")<.01");
        if(before!=File.ReadAllText(trace))throw new InvalidDataException();
        File.AppendAllText(log,"PASS display study preserved local requests\n");
        await Check("all sixty viewport states and native minimum","rows16.length===60&&rows16.every(Boolean)&&min16.width>=320&&min16.height>=400&&min16.ok&&max16.ok&&hero16",1);
    }
}
