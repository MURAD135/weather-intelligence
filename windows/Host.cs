using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Diagnostics;
using System.Reflection;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly: AssemblyTitle("Weather Intelligence")]
[assembly: AssemblyProduct("Weather Intelligence")]
[assembly: AssemblyCompany("Murad Adnan Khayoon")]
[assembly: AssemblyCopyright("© 2026 Murad Adnan Khayoon")]
[assembly: AssemblyDescription("Weather Intelligence · R11a11 · إنشاء وتطوير مراد عدنان خيون")]
[assembly: AssemblyVersion("0.4.0.1")]
[assembly: AssemblyFileVersion("0.4.0.19")]
[assembly: AssemblyInformationalVersion("0.4.0-alpha.1")]

sealed class Host : Form
{
    const string Origin = "https://weather.example/index.html";
    readonly WebView2 view = new WebView2();
    readonly string profile;
    readonly bool verify;
    readonly Stopwatch watch = Stopwatch.StartNew();
    static readonly string[] Sources = {
        "https://github.com/MURAD135", "https://open-meteo.com/", "https://www.geonames.org/",
        "https://creativecommons.org/licenses/by/4.0/",
        "https://atmosphere.copernicus.eu/", "https://open-meteo.com/en/docs/air-quality-api"
    };

    readonly string mode;
    // The runtime can resolve a different user data folder under policy. In
    // particular, --verify must never write to an existing application profile.
    static void BindFolder(string expected, string actual)
    {
        if (String.IsNullOrWhiteSpace(actual) || !Path.IsPathRooted(actual) ||
            !String.Equals(Path.GetFullPath(expected).TrimEnd('\\','/'),
                           Path.GetFullPath(actual).TrimEnd('\\','/'), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Unexpected user data folder");
    }
    static void RejectLink(string dir)
    {
        if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0)
            throw new InvalidOperationException("Unexpected profile link");
    }
    async System.Threading.Tasks.Task CheckEmptyStorage()
    {
        var web = view.CoreWebView2;
        var done = new System.Threading.Tasks.TaskCompletionSource<bool>();
        EventHandler<CoreWebView2NavigationCompletedEventArgs> handler =
            (s,e) => done.TrySetResult(e.IsSuccess);
        web.NavigationCompleted += handler;
        try {
            web.Navigate("https://weather.example/blank.html");
            if (await System.Threading.Tasks.Task.WhenAny(done.Task,System.Threading.Tasks.Task.Delay(10000)) != done.Task ||
                !await done.Task || web.Source!="https://weather.example/blank.html" ||
                await view.ExecuteScriptAsync("document.title==='Baseline' && localStorage.length===0")!="true")
                throw new InvalidOperationException("Expected clean test storage");
            await view.ExecuteScriptAsync("indexedDB.databases().then(list=>window.freshDatabases=list.length===0)");
            for(int i=0;i<50;i++){
                if(await view.ExecuteScriptAsync("window.freshDatabases===true")=="true")return;
                await System.Threading.Tasks.Task.Delay(100);
            }
            throw new InvalidOperationException("Expected empty IndexedDB");
        } finally { web.NavigationCompleted -= handler; }
    }
    readonly bool replay;
    Host(string test,bool localReplay)
    {
        mode=test;
        replay=localReplay;
        verify = test!=null;
        profile = verify ? Path.Combine(Directory.GetCurrentDirectory(), "verification", Guid.NewGuid().ToString("N"))
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WeatherIntelligence", "Alpha4-R11a11");
        Text = "Weather Intelligence   /   0.4.0-alpha.1 · R11a11";
        if(replay)Text="OFFLINE QA / archived + synthetic fixtures / "+Text;
        StartPosition = FormStartPosition.CenterScreen;
        using (Graphics g = CreateGraphics()) {
            double scale = g.DpiX / 96.0;
            var area = Screen.FromControl(this).WorkingArea;
            ClientSize = new Size(Math.Min(area.Width - 64,(int)(1380*scale)), Math.Min(area.Height - 110,(int)(945*scale)));
            // Form.MinimumSize includes the non-client frame. Reserve the
            // supported CSS viewport inside it, bounded by the work area.
            var content = new Size((int)Math.Ceiling(320*scale), (int)Math.Ceiling(480*scale));
            var frame = SizeFromClientSize(content);
            MinimumSize = new Size(Math.Min(frame.Width,area.Width), Math.Min(frame.Height,area.Height));
        }
        view.Dock = DockStyle.Fill;
        view.AllowExternalDrop = false;
        Controls.Add(view);
        Shown += Start;
    }

    async void Start(object sender, EventArgs args)
    {
        try {
            var expected=Path.Combine(profile,"browser");
            if(verify) {
                if(Directory.Exists(profile) || File.Exists(profile))throw new InvalidOperationException();
                Directory.CreateDirectory(Path.GetDirectoryName(profile));
                RejectLink(Path.GetDirectoryName(profile));
                Directory.CreateDirectory(profile);
                RejectLink(profile);
                if(Directory.Exists(expected))throw new InvalidOperationException();
                Directory.CreateDirectory(expected);
                RejectLink(expected);
            }
            var env = await CoreWebView2Environment.CreateAsync(null, expected);
            BindFolder(expected,env.UserDataFolder);
            await view.EnsureCoreWebView2Async(env);
            var web = view.CoreWebView2;
            BindFolder(expected,web.Environment.UserDataFolder);
            if(verify) {
                RejectLink(expected);
                File.WriteAllText(Path.Combine(profile,"binding.txt"),"MATCH "+Path.GetFileName(profile)+" "+mode+"\n");
            }
            var corpus=replay?new OfflineReplay(profile,mode=="--survey",mode=="--runs"||mode=="--selection"||mode=="--locations"||mode=="--contrast"):null;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.IsWebMessageEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.IsPasswordAutosaveEnabled = false;
            web.Settings.IsGeneralAutofillEnabled = false;
            web.SetVirtualHostNameToFolderMapping("weather.example",
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.Deny);
            web.PermissionRequested += async (s,e) => {
                e.SavesInProfile = false;
                e.State = CoreWebView2PermissionState.Deny;
                if (verify || e.PermissionKind != CoreWebView2PermissionKind.Geolocation ||
                    !e.IsUserInitiated || new Uri(e.Uri).GetLeftPart(UriPartial.Authority) != "https://weather.example") return;
                using (e.GetDeferral()) {
                    await System.Threading.Tasks.Task.Yield();
                    if (!IsDisposed && !Disposing && web.Source == Origin && MessageBox.Show(this,
                    "هل تسمح بتحديد موقعك مرة واحدة وإرسال إحداثيات تقريبية إلى Open-Meteo وحفظها محلياً؟\nAllow one location request? Rounded coordinates go to Open-Meteo and local storage.",
                    "Weather Intelligence", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
                        if (!IsDisposed && !Disposing && web.Source == Origin) e.State = CoreWebView2PermissionState.Allow;
                }
            };
            Resize += (s,e) => {
                if(view.CoreWebView2!=null)
                    web.MemoryUsageTargetLevel=WindowState==FormWindowState.Minimized?
                        CoreWebView2MemoryUsageTargetLevel.Low:CoreWebView2MemoryUsageTargetLevel.Normal;
            };
            // Deny unexpected network requests from documents and workers as well as navigations.
            web.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All,CoreWebView2WebResourceRequestSourceKinds.All);
            web.WebResourceRequested += async (s,e) => {
                if(corpus!=null){corpus.Serve(env,e);return;}
                if(mode=="--regional"){
                    if(e.Request.Method=="GET"&&e.Request.Uri.StartsWith("https://weather.example/",StringComparison.Ordinal))return;
                    if(e.Request.Method=="GET"&&e.Request.Uri.StartsWith("https://forecast.invalid/noaa/R/",StringComparison.Ordinal)){
                        await Noaa.Serve(env,e,Path.Combine(profile,"regional.txt"));return;
                    }
                    e.Response=env.CreateWebResourceResponse(null,503,"Excluded","Content-Type: text/plain");
                    return;
                }
                if(e.Request.Uri.StartsWith("https://forecast.invalid/noaa/",StringComparison.Ordinal)){
                    if(mode=="--cart"){e.Response=env.CreateWebResourceResponse(null,403,"Offline","Content-Type: text/plain");return;}
                    await Noaa.Serve(env,e,mode=="--chem" || mode=="--atlas"?Path.Combine(profile,"nomads.txt"):null);return;
                }
                Uri url;
                if(e.Request.Method=="GET" && Uri.TryCreate(e.Request.Uri,UriKind.Absolute,out url) &&
                    url.Scheme=="https" && url.IsDefaultPort && url.UserInfo.Length==0 && (
                    url.Host=="weather.example" ||
                    (url.Host=="ensemble-api.open-meteo.com" && url.AbsolutePath=="/v1/ensemble") ||
                    (url.Host=="marine-api.open-meteo.com" && url.AbsolutePath=="/v1/marine") ||
                    (url.Host=="api.open-meteo.com" && url.AbsolutePath=="/v1/forecast") ||
                    (url.Host=="air-quality-api.open-meteo.com" && url.AbsolutePath=="/v1/air-quality") ||
                    (url.Host=="geocoding-api.open-meteo.com" && url.AbsolutePath=="/v1/search")))return;
                e.Response=env.CreateWebResourceResponse(null,403,"Forbidden","Content-Type: text/plain");
            };
            web.NewWindowRequested += (s,e) => e.Handled = true;
            web.DownloadStarting += (s,e) => e.Cancel = true;
            web.NavigationStarting += (s,e) => {
                if (e.Uri == Origin || (verify && e.Uri=="https://weather.example/blank.html")) return;
                e.Cancel = true;
                if (!verify && e.IsUserInitiated && Array.IndexOf(Sources,e.Uri) >= 0) {
                    try { Process.Start(new ProcessStartInfo(e.Uri) {UseShellExecute = true}); }
                    catch { BeginInvoke(new Action(()=>MessageBox.Show("تعذر فتح الرابط / Cannot open link"))); }
                }
            };
            if(mode=="--choice" || mode=="--names" || mode=="--resume" || mode=="--displays" || mode=="--settings" || mode=="--amounts" || mode=="--runs" || mode=="--selection" || mode=="--locations" || mode=="--contrast" || mode=="--cursor" || mode=="--itinerary" || mode=="--rollover" || mode=="--privacy" || mode=="--personal" || mode=="--regional" || mode=="--features" || mode=="--controls" || mode=="--identity" || mode=="--polar" || mode=="--ux" || mode=="--survey" || mode=="--cart" || mode=="--pairs" || mode=="--oracle" || mode=="--isolate" || mode=="--verify" || mode=="--science" || mode=="--qualify" || mode=="--quarter" || mode=="--soak" || mode=="--short" || mode=="--chem" || mode=="--atlas" || mode=="--bench") {
                await CheckEmptyStorage();
                File.AppendAllText(Path.Combine(profile,"binding.txt"),"EMPTY STORAGE\n");
            }
            if(corpus!=null)await corpus.Bind(web);
            if(mode=="--regional"||mode=="--runs"||mode=="--selection"||mode=="--locations"||mode=="--contrast"){
                // Predefined public station coordinates reside only in an empty QA profile.
                await view.ExecuteScriptAsync(@"localStorage.setItem('wi:2:settings',JSON.stringify({favorites:[
                  {name:'ORBI',lat:33.263,lon:44.235,zone:'Asia/Baghdad'},
                  {name:'ORER',lat:36.232,lon:43.951,zone:'Asia/Baghdad'},
                  {name:'ORMM',lat:30.549,lon:47.662,zone:'Asia/Baghdad'},
                  {name:'OMDB',lat:25.254,lon:55.366,zone:'Asia/Dubai'},
                  {name:'OJAI',lat:31.723,lon:35.993,zone:'Asia/Amman'}]}))");
                if(mode=="--locations"){
                    if(corpus==null||!corpus.Disconnected)throw new InvalidDataException();
                    await view.ExecuteScriptAsync(@"localStorage.setItem('wi:2:settings',JSON.stringify({favorites:[
                      {name:'BG',lat:33.32,lon:44.37,zone:'Asia/Baghdad'},
                      {name:'NODE',lat:33.25,lon:44.5,zone:'Asia/Baghdad'},
                      {name:'ZERO',lat:20,lon:37,zone:'Africa/Khartoum'},
                      {name:'MASK',lat:20,lon:37.25,zone:'Africa/Khartoum'},
                      {name:'GRID',lat:42,lon:42,zone:'Europe/Istanbul'},
                      {name:'OMDB',lat:25.254,lon:55.366,zone:'Asia/Dubai'}
                    ]}))");
                }
                if(mode=="--runs"||mode=="--selection"||mode=="--locations"||mode=="--contrast"){
                    if(corpus==null||!corpus.Disconnected)throw new InvalidDataException();
                    var ready=await view.ExecuteScriptAsync(@"(()=>{
                      const k='wi:2:settings',settings=JSON.parse(localStorage.getItem(k))
                      settings.networkPaused=true;settings.reduced=true;settings.interval=0
                      localStorage.setItem(k,JSON.stringify(settings))
                      return JSON.parse(localStorage.getItem(k)).networkPaused===true
                    })()");
                    if(ready!="true")throw new InvalidDataException();
                }
            }
            if(mode=="--features"||mode=="--polar"||mode=="--survey")Probes.Listen(web,profile,mode);
            if(mode=="--polar"){
                await view.ExecuteScriptAsync("localStorage.setItem('wi:2:settings',JSON.stringify({favorites:[{name:'Longyearbyen',country:'NO',lat:78.2232,lon:15.6469,zone:'Arctic/Longyearbyen'},{name:'Antarctic',country:'AQ',lat:-78,lon:15.6469,zone:'Antarctica/Troll'}]}))");
            }
            if(mode=="--features" || mode=="--ux" || mode=="--survey"){
                await view.ExecuteScriptAsync("localStorage.setItem('wi:2:settings',JSON.stringify({favorites:[{name:'London',country:'UK',lat:51.5074,lon:-0.1278,zone:'Europe/London'}]}))");
            }
            if(mode=="--controls"||mode=="--oracle"||mode=="--pairs")Probes.Observe(web,profile,mode);
            // Keyboard input must reach the embedded page on first use.
            // Only select our child when the form already owns focus. Do not
            // reactivate an inactive window or refocus on subsequent reloads.
            EventHandler<CoreWebView2NavigationCompletedEventArgs> firstPage=null;
            firstPage=(webSender,nav)=>{
                web.NavigationCompleted-=firstPage;
                if(nav.IsSuccess && ContainsFocus && !view.ContainsFocus && !view.IsDisposed)
                    ActiveControl=view;
            };
            web.NavigationCompleted+=firstPage;
            web.Navigate(mode=="--blank"?"https://weather.example/blank.html":Origin);
            if (verify) {
                if(corpus!=null&&mode!="--choice")await corpus.ChooseInReplay(web);
                if(mode=="--verify") await Verification.Run(this, view, profile, watch, corpus);
                else if(mode=="--choice" || mode=="--names" || mode=="--resume" || mode=="--displays" || mode=="--settings" || mode=="--amounts" || mode=="--runs" || mode=="--selection" || mode=="--locations" || mode=="--contrast" || mode=="--cursor" || mode=="--itinerary" || mode=="--rollover" || mode=="--privacy" || mode=="--personal" || mode=="--regional" || mode=="--features" || mode=="--controls" || mode=="--identity" || mode=="--polar" || mode=="--ux" || mode=="--survey" || mode=="--cart" || mode=="--pairs" || mode=="--oracle" || mode=="--science" || mode=="--qualify" || mode=="--chem" || mode=="--atlas" || mode=="--bench") await Probes.Run(this,view,profile,mode,watch);
                else await Profile.Run(this,view,profile,mode);
                if(corpus!=null)await corpus.Finish(web);
                Close();
            }
        } catch (Exception ex) {
            Environment.ExitCode = 1;
            if (verify) {
                try {
                    RejectLink(Path.GetDirectoryName(profile));
                    RejectLink(profile);
                    File.AppendAllText(Path.Combine(profile,"check.txt"), "FAIL " + ex.GetType().Name + " " + ex.HResult);
                } catch { /* Never redirect failed verification into an untrusted location. */ }
            } else MessageBox.Show("تعذر بدء التطبيق. تحقق من توفر WebView2 وملفات النسخة.\nCheck WebView2 and application files.");
            Close();
        }
    }

    [STAThread]
    static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        if(args.Length==0){Application.Run(new Host(null,false));return;}
        bool replay=args.Length==2&&args[1]=="--offline-corpus";
        if(replay&&Array.IndexOf(new[]{"--choice","--names","--resume","--displays","--settings","--amounts","--runs","--selection","--locations","--contrast","--cursor","--itinerary","--rollover","--privacy","--personal","--features","--verify","--controls","--identity","--oracle","--pairs","--survey","--polar","--cart","--short","--quarter","--soak","--profile","--bench","--isolate","--qualify","--science"},args[0])>=0)
            Application.Run(new Host(args[0],true));
        else if(args.Length==1&&Array.IndexOf(new[]{"--regional","--controls","--identity","--ux","--polar","--survey","--cart","--pairs","--oracle","--isolate","--verify","--blank","--profile","--soak","--quarter","--qualify","--atlas","--chem","--bench","--short","--science"},args[0])>=0) Application.Run(new Host(args[0],false));
        else Environment.ExitCode=2;
    }
}
