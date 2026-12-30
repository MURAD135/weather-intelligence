// Only archived public QA places. Build all original URI forms from production request builders, offline.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {baghdad} from '../web/application.js'
import {openMeteo} from '../web/open-meteo.js'
import {airProvider} from '../web/air.js'
import {labURL} from '../web/models.js'
import {extraURL,gulf} from '../web/lab-extra.js'
import {tripURL} from '../web/trip.js'

const read=f=>readFileSync(new URL('../windows/'+f,import.meta.url),'utf8').replaceAll('\r','')
const source=read('Survey.cs'),observe=read('Probes.cs')
const places=[baghdad,{name:'London',lat:51.5074,lon:-.1278,zone:'Europe/London'},
  {name:'North',lat:78.2232,lon:15.6469,zone:'Arctic/Longyearbyen'},
  {name:'South',lat:-78,lon:15.6469,zone:'Antarctica/Troll'}]
async function requests(){
  const result=[]
  for(const city of places){
    const build=url=>{result.push(url)}
    await openMeteo(build).forecast(city)
    await airProvider(build).forecast(city)
  }
  result.push(labURL(baghdad,'models'),labURL(baghdad,'profile'),extraURL(baghdad,'ensemble'),extraURL(gulf,'marine'),
    tripURL([[33.32,44.37],[32.51,45.82],[31.05,46.26],[30.51,47.81]].map(([lat,lon])=>({lat,lon}))))
  assert.equal(new Set(result).size,13)
  return result
}
const spec={
  '--survey':[1,1,1,1,0,0,0,0,8,4,4,4,4],
  '--features':[1,1,1,1],
  '--polar':[1,1,0,0,1,1,1,1],
  '--controls':[1,1],
  '--oracle':[1,1],
  '--pairs':[0,0,0,0,0,0,0,0,4]
}
const type='internal sealed class DiagnosticCapture'
test('The Windows diagnostic allowlist matches all 13 fixed public request forms exactly',async()=>{
  const allowed=source.slice(source.indexOf(type),source.indexOf('static partial class Probes'))
  const hashes=(await requests()).map(x=>createHash('sha256').update(x).digest('hex'))
  const pins=[...allowed.matchAll(/"([0-9a-f]{64})"/g)].map(m=>m[1])
  assert.deepEqual(pins.sort(),hashes.sort())
  assert.doesNotMatch(allowed,/UnescapeDataString|UriBuilder|Substring|ToLower\(\)/)
})
test('Only reviewed GET requests can enter either Windows response recorder before any read or write',()=>{
  for(const [sourceText,entry] of [[source,'public static void Listen'],[observe,'public static void Observe']]){
    const start=sourceText.indexOf(entry)
    const body=sourceText.slice(start,sourceText.indexOf('\n    }',start))
    assert(start>0)
    for(const marker of ['new DiagnosticCapture(mode)','gate.Reserve(e.Request.Method,address,','if(id==0)return;',
      'GetContentAsync','Quote(address)','FileMode.CreateNew'])assert.ok(body.includes(marker),marker)
    const stop=body.indexOf('if(id==0)return;')
    assert(stop<body.indexOf('GetContentAsync')&&stop<body.indexOf('File.'))
    assert.doesNotMatch(body,/Uri\.Unescape|\.AbsoluteUri|\.Query|\.Headers|err\.Message|\.StackTrace/)
  }
  const host=read('Host.cs')
  assert.ok(host.includes('Probes.Listen(web,profile,mode)'))
  assert.ok(host.includes('Probes.Observe(web,profile,mode)'))
  assert(!host.split('\n').some(l=>l.includes('--ux')&&l.includes('Probes.Listen(')))
})
if(process.platform==='win32')test('Compiled diagnostic policy ignores wrong modes, extra fields, ordering and excess reservations',async()=>{
  const start=source.indexOf(type),end=source.indexOf('static partial class Probes')
  assert.ok(start>0&&end>start)
  const runner=`
public static class FixtureReview {
  public static int Run(string[] urls,string[] modes,int[][] budget) {
    if(urls.Length!=13 || modes.Length!=6) throw new Exception("Invalid test");
    int check=0;
    for(int i=0;i<modes.Length;i++){
      var flag=modes[i];
      var gate=new DiagnosticCapture(flag);
      int accepted=0;
      for(int j=0;j<urls.Length;j++){
        string u=urls[j];
        foreach(string invalid in new string[]{
          null,"",u+"#test",u+"&extra=1",u+"&latitude=0",u+"&language=en",
          u.Replace("https:","http:"),u.Replace("https://","https://unit@"),u.Replace(".com/",".com:443/"),
          u.Replace(".com/",".com.invalid/"),u.Replace("/v1/","/v1/./"),u.Replace("latitude=","latitude=0"),
          u.Replace("longitude=","longitude=0"),u.Replace("%2C","%2c"),u.Replace("%2C",","),
          u.Replace("timezone=","timezone=GMT&zone="),u.Replace("latitude","Latitude"),u+" ",u+"\\n",
          u.Replace("?latitude=","?empty=&latitude="),u.Replace("timeformat=unixtime","timeformat=iso8601")
        }){
          if(invalid==u)continue;
          if(gate.Reserve("GET",invalid,200)!=0)throw new Exception("Unexpected route");
        }
        if(gate.Reserve("get",u,200)!=0||gate.Reserve("POST",u,200)!=0||
           gate.Reserve("GET",u,206)!=0||gate.Reserve("GET",u,302)!=0||
           new DiagnosticCapture("--unrelated").Reserve("GET",u,200)!=0)
          throw new Exception("Unexpected method or status");
        int limit=j<budget[i].Length?budget[i][j]:0;
        for(int k=0;k<limit;k++){
          if(gate.Reserve("GET",u,200)!=++accepted)throw new Exception("Missing slot");
          check++;
        }
        if(gate.Reserve("GET",u,200)!=0)throw new Exception("Excess slot");
      }
    }
    return check;
  }
}`
  const payload={urls:await requests(),modes:Object.keys(spec),budget:Object.values(spec),
    code:'using System;\n'+source.slice(start,end)+runner}
  const invoke=`
$ErrorActionPreference='Stop'
$d=[Console]::In.ReadToEnd()|ConvertFrom-Json
Add-Type -TypeDefinition $d.code
[FixtureReview]::Run([string[]]$d.urls,[string[]]$d.modes,[int[][]]$d.budget)
`
  const r=spawnSync('pwsh.exe',['-NoProfile','-NonInteractive','-Command',invoke],
    {input:JSON.stringify(payload),windowsHide:true,encoding:'utf8',timeout:12000,maxBuffer:16384})
  assert.ifError(r.error)
  assert.equal(r.status,0,r.stderr.slice(0,240))
  assert.equal(r.stdout.trim(),'46')
})
