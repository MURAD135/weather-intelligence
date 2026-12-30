using System;
using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;

// Fixed NOAA subset requests only. No caller-chosen host, coordinates, headers or credentials.
static class Noaa {
    static Noaa(){System.Net.ServicePointManager.SecurityProtocol=System.Net.SecurityProtocolType.Tls12;}
    static readonly HttpClient client=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false});
    static readonly Stopwatch clock=Stopwatch.StartNew();
    static long next;
    public static async Task Serve(CoreWebView2Environment env,CoreWebView2WebResourceRequestedEventArgs e,string log){
        using(var deferral=e.GetDeferral()){
            try{
                Match m=Regex.Match(e.Request.Uri,@"\Ahttps://forecast\.invalid/noaa/(W|R|A|1000|925|850|700|500|300|250|200)/([0-9]{8})(00|06|12|18)/(006|009|012|015|018)\z");
                if(!m.Success||e.Request.Method!="GET")throw new InvalidDataException();
                string profile=m.Groups[1].Value,date=m.Groups[2].Value,hh=m.Groups[3].Value,lead=m.Groups[4].Value;
                var run=DateTime.ParseExact(date+hh,"yyyyMMddHH",CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal);
                double age=(DateTime.UtcNow-run).TotalHours;
                if(log!=null)File.AppendAllText(log,"request "+profile+" "+date+hh+" "+lead+"\n");
                if(age<0||age>48||clock.ElapsedMilliseconds<next)throw new InvalidDataException();
                next=clock.ElapsedMilliseconds+11000;
                string res=profile=="R"?"0p25":"1p00";
                string levels=profile=="R"||profile=="W"?"&lev_10_m_above_ground=on&lev_2_m_above_ground=on":"&lev_"+profile+"_mb=on&var_HGT=on";
                if(profile=="R")levels+="&lev_mean_sea_level=on&lev_entire_atmosphere=on&var_PRMSL=on&var_VIS=on&var_DPT=on&var_GUST=on&var_CAPE=on&var_TCDC=on&var_CIN=on&var_PRATE=on&var_WEASD=on&var_APCP=on";
                string box=profile=="R"?"&subregion=&leftlon=30&rightlon=62&toplat=44&bottomlat=20":"&subregion=&leftlon=0&rightlon=359&toplat=90&bottomlat=-90";
                string url="https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_"+res+".pl?dir=%2Fgfs."+date+"%2F"+hh+"%2Fatmos&file=gfs.t"+hh+"z.pgrb2."+res+".f"+lead+levels+"&lev_surface=on&var_UGRD=on&var_VGRD=on&var_TMP=on&var_PRES=on&var_RH=on"+box;
                if(profile=="A")url="https://nomads.ncep.noaa.gov/cgi-bin/filter_gefs_chem_0p25.pl?dir=%2Fgefs."+date+"%2F"+hh+"%2Fchem%2Fpgrb2ap25&file=gefs.chem.t"+hh+"z.a2d_0p25.f"+lead+".grib2&lev_surface=on&var_PMTF=on&var_PMTC=on&subregion=&leftlon=30&rightlon=62&toplat=44&bottomlat=20";
                bool measure=log!=null&&Path.GetFileName(log)=="regional.txt";
                if(measure)File.AppendAllText(log,"GET "+DateTime.UtcNow.ToString("o")+" "+url+"\n");
                using(var timer=new CancellationTokenSource(12000))
                using(var r=await client.GetAsync(url,HttpCompletionOption.ResponseHeadersRead,timer.Token)){
                    if(log!=null)File.AppendAllText(log,"response "+(int)r.StatusCode+" "+r.Content.Headers.ContentType+"\n");
                    if((int)r.StatusCode!=200||r.Content.Headers.ContentLength>1048576||r.Content.Headers.ContentType==null||r.Content.Headers.ContentType.MediaType!="application/octet-stream")throw new InvalidDataException();
                    using(Stream input=await r.Content.ReadAsStreamAsync())
                    using(timer.Token.Register(input.Dispose)){
                        var stream=new MemoryStream();var part=new byte[16384];
                        int n;
                        while((n=await input.ReadAsync(part,0,part.Length,timer.Token))!=0){
                            if(stream.Length+n>1048576)throw new InvalidDataException();
                            stream.Write(part,0,n);
                        }
                        stream.Position=0;
                        if(stream.Length<179||stream.ReadByte()!=71||stream.ReadByte()!=82||stream.ReadByte()!=73||stream.ReadByte()!=66)throw new InvalidDataException();
                        stream.Position=0;
                        if(measure)File.AppendAllText(log,"BODY "+DateTime.UtcNow.ToString("o")+" "+lead+" "+stream.Length+" "+(r.Headers.Date.HasValue?r.Headers.Date.Value.UtcDateTime.ToString("o"):"no-date")+"\n");
                        if(log!=null)File.WriteAllBytes(Path.Combine(Path.GetDirectoryName(log),profile+"-"+date+hh+"-"+lead+".grib2"),stream.ToArray());
                        e.Response=env.CreateWebResourceResponse(stream,200,"OK","Access-Control-Allow-Origin: https://weather.example\r\nContent-Type: application/octet-stream\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
                    }
                }
            }catch(Exception ex){
                if(log!=null)File.AppendAllText(log,"rejected "+ex.GetType().Name+" "+(ex.InnerException==null?"":ex.InnerException.GetType().Name+(ex.InnerException is System.Net.WebException?" "+((System.Net.WebException)ex.InnerException).Status:""))+"\n");
                try{e.Response=env.CreateWebResourceResponse(null,503,"Unavailable","Cache-Control: no-store");}
                catch(InvalidOperationException){}
            }
        }
    }
}
