using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;
[assembly: AssemblyTitle("Weather Intelligence · Local QA setup")]
[assembly: AssemblyProduct("Weather Intelligence")]
[assembly: AssemblyDescription("R11a10 · إنشاء وتطوير مراد عدنان خيون")]
[assembly: AssemblyCompany("Murad Adnan Khayoon")]
[assembly: AssemblyCopyright("© 2026 Murad Adnan Khayoon")]
[assembly: AssemblyFileVersion("0.4.0.18")]
[assembly: AssemblyInformationalVersion("0.4.0-alpha.1")]

static class WeatherPayload {
    internal static string Digest(Stream stream) {
        using (var sha=SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","");
    }
    internal static void Check(bool valid) {
        if (!valid) throw new InvalidDataException();
    }
    internal static void CopyExact(Stream input,Stream output,long bytes) {
        var buffer=new byte[65536];
        while (bytes>0) {
            int n=input.Read(buffer,0,(int)Math.Min(bytes,buffer.Length));
            Check(n>0);
            output.Write(buffer,0,n);
            bytes-=n;
        }
        Check(input.ReadByte()==-1);
    }

    // Verify the entire ZIP against an independent list before creating a directory.
    // Reject extra entries even if the file count is preserved.
    internal static void VerifyArchive(ZipArchive zip,Dictionary<string,string> expected) {
        Check(expected.Count==75 && zip.Entries.Count==expected.Count);
        long total=0;
        var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in zip.Entries) {
            Check(item.FullName.StartsWith("win-x64/",StringComparison.Ordinal));
            var key=item.FullName.Substring(8);
            Check(System.Text.RegularExpressions.Regex.IsMatch(key,@"\A(web/)?[A-Za-z0-9][A-Za-z0-9._-]*\z"));
            Check(!key.EndsWith(".") && expected.ContainsKey(key) && seen.Add(key));
            int type=(item.ExternalAttributes>>16)&0xf000;
            Check((type==0 || type==0x8000) && (item.ExternalAttributes&0x410)==0);
            Check(item.Length>0 && item.Length<16000000 && (total+=item.Length)<33554432);
            using (var input=item.Open())
            using (var buf=new MemoryStream((int)item.Length)) {
                CopyExact(input,buf,item.Length);
                buf.Position=0;
                Check(Digest(buf)==expected[key]);
            }
        }
    }
}

static class LocalSetup {
    const string Folder="WeatherIntelligence-0.4.0-alpha.1-r11a10";
    const string Exe="WeatherIntelligence.exe";

    static void CheckDirectory(string path) {
        var ancestors=new Stack<DirectoryInfo>();
        for(var dir=new DirectoryInfo(path);dir!=null;dir=dir.Parent) ancestors.Push(dir);
        foreach (var dir in ancestors)
            WeatherPayload.Check(dir.Exists && (dir.Attributes&FileAttributes.ReparsePoint)==0);
    }
    static void VerifyTree(string stage,Dictionary<string,string> expected) {
        int seen=0;
        foreach (string dir in new[]{stage,Path.Combine(stage,"web")}) {
            CheckDirectory(dir);
            foreach (var item in new DirectoryInfo(dir).EnumerateFileSystemInfos()) {
                WeatherPayload.Check((item.Attributes&FileAttributes.ReparsePoint)==0);
                if ((item.Attributes&FileAttributes.Directory)!=0) {
                    WeatherPayload.Check(dir==stage && item.Name=="web");
                    continue;
                }
                string key=(dir==stage?"":"web/")+item.Name;
                WeatherPayload.Check(expected.ContainsKey(key));
                using (var file=File.OpenRead(item.FullName)) {
                    WeatherPayload.Check(file.Length>0 && file.Length<16000000);
                    WeatherPayload.Check(WeatherPayload.Digest(file)==expected[key]);
                }
                seen++;
            }
        }
        WeatherPayload.Check(seen==expected.Count);
        var meta=System.Diagnostics.FileVersionInfo.GetVersionInfo(Path.Combine(stage,Exe));
        WeatherPayload.Check(meta.FileVersion=="0.4.0.18" && meta.ProductVersion=="0.4.0-alpha.1" &&
            meta.ProductName=="Weather Intelligence" && meta.Comments!=null &&
            meta.Comments.StartsWith("Weather Intelligence · R11a10 · ",StringComparison.Ordinal));
    }
    static void Install(string parent,string path) {
        WeatherPayload.Check(Path.IsPathRooted(parent) && parent.Length>=3 &&
                             parent[1]==':' && (parent[2]=='\\' || parent[2]=='/'));
        WeatherPayload.Check(new DriveInfo(new DirectoryInfo(parent).Root.Name).DriveType==DriveType.Fixed);
        CheckDirectory(parent);
        if (Directory.Exists(path) || File.Exists(path)) throw new IOException();
        string stage=Path.Combine(parent,".wi-"+Guid.NewGuid().ToString("N"));
        using (var payload=Assembly.GetExecutingAssembly().GetManifestResourceStream("Weather.zip")) {
            WeatherPayload.Check(payload!=null && WeatherPayload.Digest(payload)==Payload.Hash);
            payload.Position=0;
            using (var zip=new ZipArchive(payload,ZipArchiveMode.Read)) {
                WeatherPayload.VerifyArchive(zip,Payload.Files);
                if (Directory.Exists(stage) || File.Exists(stage)) throw new IOException();
                Directory.CreateDirectory(stage);
                CheckDirectory(stage);
                Directory.CreateDirectory(Path.Combine(stage,"web"));
                CheckDirectory(Path.Combine(stage,"web"));
                foreach (var item in zip.Entries) {
                    string target=Path.Combine(stage,item.FullName.Substring(8).Replace('/',Path.DirectorySeparatorChar));
                    CheckDirectory(Path.GetDirectoryName(target));
                    using (var input=item.Open())
                    using (var output=new FileStream(target,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                        WeatherPayload.CopyExact(input,output,item.Length);
                }
            }
        }
        VerifyTree(stage,Payload.Files);
        Directory.Move(stage,path);
    }
    [STAThread] static int Main(string[] args) {
        bool check=args.Length==1 && args[0]=="--stage";
        if (!check && args.Length!=0) return 2;
        try {
            var parent=Directory.GetCurrentDirectory();
            if (!check) {
                Application.EnableVisualStyles();
                using(var pick=new FolderBrowserDialog()){
                    pick.Description="اختر مجلدًا محليًا لتثبيت نسخة الاختبار في مجلد مستقل. يتطلب WebView2.\nSelect a local folder for a separate R11a10 QA copy. Requires WebView2.";
                    if (pick.ShowDialog()!=DialogResult.OK) return 1;
                    parent=pick.SelectedPath;
                }
            }
            var path=Path.Combine(parent,Folder);
            Install(parent,path);
            if (!check) MessageBox.Show("تم التثبيت. افتح الملف التالي للتشغيل.\nInstalled. Open this file to run.\n\n"+Path.Combine(path,Exe),"Weather Intelligence · R11a10");
            return 0;
        } catch (Exception e) {
            if (!check) MessageBox.Show("تعذّر التثبيت. تحقق من سلامة الحزمة واختر مجلدًا جديدًا على قرص محلي.\nSetup failed. Verify the package and choose a new local folder.","Weather Intelligence",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return e is InvalidDataException ? 4 : 3;
        }
    }
}
