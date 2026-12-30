// Local page and packaging checks. Real Android gestures and renderer exits require separate evidence.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8').replaceAll('\r','')
const android='android/app/src/main/'
const host=read(android+'java/local/weather/intelligence/MainActivity.java')
const section=(start,end)=>{
  const a=host.indexOf(start),b=host.indexOf(end,a+start.length)
  assert.ok(a>=0&&b>a,'Missing Android section '+start)
  return host.slice(a,b)
}
const back=Array.from(section('private static final String BACK_ACTION =','private Runnable unregisterBack').matchAll(/"(.*?)"/g),m=>JSON.parse(m[0])).join('')
test('R11 Android back closes only visible hourly revisions and restores their summary before detail',()=>{
  let shown=true,open=true
  const steps=[]
  const history={getClientRects:()=>shown?[{}]:[],set open(val){open=val;steps.push('collapse')},
    querySelector(sel){
      assert.equal(sel,'summary')
      return {focus(opts){assert.equal(opts.preventScroll,true);steps.push('restore')}}
    }}
  const nodes={
    '#hour-panel:not([hidden]) .hour-history[open]':history,
    '#hour-panel:not([hidden]) .square':{getClientRects:()=>[{}],click:()=>steps.push('close')},
    'dialog[open]':{close(){steps.push('dialog');delete nodes['dialog[open]']}}
  }
  const document={querySelector:k=>nodes[k],getElementById:()=>null}
  const press=()=>runInNewContext(back,{document})
  assert.equal(press(),true)
  assert.deepEqual(steps,['dialog'])
  assert.equal(open,true)
  assert.equal(press(),true)
  assert.deepEqual(steps,['dialog','collapse','restore'])
  assert.equal(open,false)
  shown=false
  assert.equal(press(),true)
  assert.deepEqual(steps,['dialog','collapse','restore','close'])
  delete nodes['#hour-panel:not([hidden]) .square']
  assert.equal(press(),false)
})
test('R11 Android back requires explicit unhandled result, no concurrent or late exit',()=>{
  const action=section('private void dashboardBack()','private void leaveDashboard()')
  const pending=action.indexOf('backPending = true')
  assert.ok(pending>0&&pending<action.indexOf('evaluateJavascript(BACK_ACTION'))
  assert.match(action,/if \(!foreground \|\| backPending \|\| isFinishing\(\) \|\| isDestroyed\(\)\) return/)
  assert.match(action,/if \(sequence != backSequence \|\| !foreground \|\| current != browser\) return;\s*backPending = false;/)
  assert.match(action,/if \("false"\.equals\(handled\)\) leaveDashboard\(\);/)
  for(const method of ['private void detach','protected void onPause']){
    assert.match(section(method,'\n    }'),/\+\+backSequence;\s*backPending = false;/)
  }
  assert.equal((host.match(/\.evaluateJavascript\(/g)||[]).length,1)
})
test('R11 local loading failures require a specific view and the exact home frame, with manual recovery only',()=>{
  const failure=section('private void resourceFailure','private void showRecovery')
  assert.match(failure,/if \(v != browser\) return;/)
  assert.match(failure,/request\.isForMainFrame\(\) && HOME\.equals\(request\.getUrl\(\)\.toString\(\)\)/)
  assert.match(failure,/container\.post\(\(\) -> showRecovery\(v\)\)/)
  assert.doesNotMatch(failure,/\.reload\(|openDashboard\(|\.loadUrl\(/)
  const recovery=section('private void showRecovery','private void detach')
  assert.match(recovery,/if \(failed != browser\) return;\s*detach\(failed\);/)
  assert.match(recovery,/if \(isFinishing\(\) \|\| isDestroyed\(\)\) return;/)
  assert.match(recovery,/setOnClickListener[\s\S]*!foreground[\s\S]*button\.getParent\(\) != container[\s\S]*button\.setEnabled\(false\)[\s\S]*openDashboard\(\)/)
  assert.equal((recovery.match(/openDashboard\(\)/g)||[]).length,1)
  assert.match(recovery,/retry\.requestFocus\(\)/)
  assert.match(host,/onReceivedError\([\s\S]+?resourceFailure\(v, request, false\)/)
  assert.match(host,/onReceivedHttpError\([\s\S]+?resourceFailure\(v, request, true\)/)
})
test('R11 health counters are QA only, aggregate values, never location, URLs or persistence',()=>{
  const report=section('@Override public void dump','private void attachTicks')
  assert.match(report,/if \(BuildConfig\.FEEDBACK_PROBE && args != null\s*&& args\.length == 1 && "weather-health"\.equals\(args\[0\]\)\)/)
  const numbers=['qaHttpErrors','qaTransportErrors','qaRendererExits','qaLocalErrors']
  const line=report.split('"weather-health transport="')[1].split(');')[0]
  for(const field of numbers)assert.ok(line.includes(field))
  assert.deepEqual([...line.matchAll(/\+\s*(\w+)/g)].map(m=>m[1]).sort(),numbers.sort())
  assert.doesNotMatch(report,/getUrl|Uri|\.write\(|SharedPreferences|SystemClock|formatTime|latitude|longitude|\bLog\./)
})
test('R11 Android 16 source contract retains API26, one public activity and a single inset owner',()=>{
  const manifest=read(android+'AndroidManifest.xml')
  const gradle=read('android/app/build.gradle')
  assert.match(gradle,/compileSdk 36\b/)
  assert.match(gradle,/targetSdk 36\b/)
  assert.match(gradle,/minSdk 26\b/)
  assert.match(gradle,/versionCode 16\b/)
  assert.match(read('android/preflight.ps1'),/platforms\/android-36\/android.jar/)
  assert.match(read('android/verify-apk.ps1'),/targetSdkVersion:'36'/)
  assert.equal(manifest.match(/<activity /g).length,1)
  assert.doesNotMatch(manifest,/screenOrientation|resizeableActivity|windowOptOutEdgeToEdgeEnforcement|PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY/)
  assert.match(host,/systemBars\(\) \| WindowInsets.Type.displayCutout\(\)\s*\| WindowInsets.Type.ime\(\)/)
  assert.match(host,/setPadding\(pad.left, pad.top, pad.right, pad.bottom\)/)
  assert.match(host,/setInsets\(types, android.graphics.Insets.NONE\)/)
})

test('R11 missing WebView recovery follows a real initialization failure and does not block a working OEM provider',()=>{
  const body=section('private boolean createDashboard','private void openDashboard')
  assert.match(body,/try \{\s*WebView\.setWebContentsDebuggingEnabled\(false\);\s*browser = new WebView\(this\);\s*return true;/)
  assert.match(body,/if \(WebView.getCurrentWebViewPackage\(\) != null\) throw missing;\s*showRetry\(R.string.webview_required\);\s*return false;/)
  assert.match(host,/private void openDashboard\(\) \{\s*if \(!createDashboard\(\)\) return;/)
  for(const locale of ['values','values-ar']){
    const strings=read(android+'res/'+locale+'/strings.xml')
    assert.match(strings,/name="webview_required">[^<]*Android System WebView[^<]*<\/string>/)
  }
})

test('R11a2 requires one QA signer, a bound revision and both native recovery messages in the compiled APK',()=>{
  const apk=read('android/verify-apk.ps1'), compiled=read('android/verify-resources.ps1')
  assert.ok(apk.includes('Expected exactly one QA signer'))
  assert.ok(apk.includes("versionCode='16'"))
  assert.ok(apk.includes('$count -ne 69 -or $count -ne $source.Count'))
  assert.ok(compiled.includes("meta='BUILD_REVISION'; value='R11a10'"))
  assert.ok(compiled.includes("meta='DEVELOPER_PROFILE'; value='https://github.com/MURAD135'"))
  assert.ok(compiled.includes('Incorrect metadata binding'))
  for(const locale of ['values','values-ar']){
    const strings=read(android+'res/'+locale+'/strings.xml')
    for(const key of ['retry_view','webview_required']){
      const words=[...strings.matchAll(new RegExp('<string name="'+key+'">([^<]+)</string>','g'))]
      assert.equal(words.length,1)
      assert.ok(compiled.includes("key='"+key+"'")&&compiled.includes("'"+words[0][1]+"'"))
    }
  }
})

test('R11a4 WebView lock dispatch never promotes a rejected, unavailable or competing lock to writer',async()=>{
  // Exercise the production lock request and boot prefix. The wider observer/UI
  // tests use the boot callback directly, bypassing this dispatch.
  const {workspace,preferences}=await import('../web/workspace.js')
  const ui=read('web/ui.js')
  const start=ui.indexOf('function boot(writable,coordinated=true){')
  const until=ui.indexOf('ticksAvailable=installWeatherTicks',start)
  const request=ui.lastIndexOf('async function startSession(){')
  assert.ok(start>0&&until>start&&request>until)
  const code=ui.slice(start,until)+'report(writable,locked,cache,s)}\n'+ui.slice(request)
  for(const mode of ['writer','competing','none','rejected','throws','denied','malformed']){
    for(const storage of ['available','denied','absent']){
      let release,entries=0,observed,lockRequest
      const context={workspace,preferences,cache:null,s:null,locked:false,navigator:{},
        addEventListener(name,handler,options){
          assert.equal(name,'pagehide')
          assert.equal(options.once,true)
          release=handler
        },
        report(writable,locked,cache,s){entries++;observed={writable,locked,cache,s}}
      }
      if(storage==='available')context.localStorage={getItem:key=>key==='wi:2:online'?'1':JSON.stringify({interval:30,networkPaused:false,connectionChosen:true})}
      if(storage==='denied')Object.defineProperty(context,'localStorage',{get(){throw Error('storage unavailable')}})
      if(mode!=='none')context.navigator.locks={request:async(name,options,callback)=>{
        lockRequest={name,ifAvailable:options.ifAvailable}
        if(mode==='rejected')throw Error('no lock access')
        return callback(mode==='writer'?{}:null)
      }}
      if(mode==='denied')Object.defineProperty(context.navigator,'locks',{get(){throw Error('access denied')}})
      if(mode==='malformed')context.navigator.locks={}
      if(mode==='throws')context.navigator.locks={request(name,options){
        lockRequest={name,ifAvailable:options.ifAvailable}
        throw Error('request failed')
      }}
      const result=runInNewContext(code,context,{timeout:500})
      if(mode==='writer'){
        assert.equal(typeof release,'function')
        release()
      }
      await result
      assert.deepEqual(lockRequest,['none','denied','malformed'].includes(mode)?undefined:{name:'wi2-writer',ifAvailable:true})
      assert.equal(entries,1)
      assert.equal(observed.writable,mode==='writer')
      assert.equal(observed.locked,mode!=='writer'||storage!=='available')
      assert.equal(observed.cache.reader,mode!=='writer')
      if(mode!=='writer')assert.equal(observed.cache.viewNotice,mode==='competing'?'reader':'noLock')
      assert.equal(observed.cache.settingsBlocked,storage!=='available')
      assert.equal(observed.s.networkPaused,mode!=='writer'||storage!=='available')
      if(mode!=='writer'){
        assert.equal(observed.s.interval,0)
        assert.equal(observed.cache.write('settings',{}),false)
      }
    }
  }
})

test('Android Back first folds the visible departure comparison and keeps the route before leaving its planner',()=>{
  const actions=[]
  let open=true,planner=true,visible=true
  const summary={focus(){actions.push('comparison focus')}}
  const comparison={getClientRects:()=>visible?[{}]:[],querySelector:name=>name==='summary'?summary:null,
    set open(value){assert.equal(value,false);open=false;actions.push('comparison')}}
  const journey={click(){planner=false;actions.push('close route')},focus(){actions.push('route focus')},
    getClientRects:()=>visible?[{}]:[],getAttribute:attr=>attr==='aria-expanded'?String(planner):null}
  const form={getClientRects:()=>visible?[{}]:[]}
  const home={click:()=>actions.push('home'),getAttribute:()=>null}
  const nodes={
    '.trip-comparison[open]':()=>open?comparison:null,
    '.trip-planner':()=>planner?form:null,'.lab-trip':()=>journey,
    '#menu [data-page=home]':()=>home
  }
  const doc={querySelector:q=>nodes[q]?.(),getElementById:()=>null}
  const hit=()=>runInNewContext(back,{document:doc})
  assert.equal(hit(),true)
  assert.deepEqual(actions,['comparison','comparison focus'])
  assert.equal(planner,true)
  assert.equal(hit(),true)
  assert.deepEqual(actions,['comparison','comparison focus','close route','route focus'])
  assert.equal(hit(),true)
  assert.equal(actions.at(-1),'home')
  actions.length=0
  open=planner=true;visible=false
  assert.equal(hit(),true)
  assert.deepEqual(actions,['home'])
  assert(open&&planner)
})
test('Android Back returns to the lab tool disclosure when the trip launch control is folded',()=>{
  let closed=false,focused=false
  const visible={getClientRects:()=>[{}]}
  const nodes={
    '.trip-planner':visible,
    '.lab-trip':{getClientRects:()=>[],getAttribute:()=>String(!closed),click(){closed=true},focus(){throw Error('invisible')}},
    '.lab-tools summary':{...visible,focus(){focused=true}}
  }
  const document={querySelector:q=>nodes[q],getElementById:()=>null}
  assert.equal(runInNewContext(back,{document}),true)
  assert.equal(closed,true)
  assert.equal(focused,true)
  assert.equal(runInNewContext(back,{document}),false)
})

test('R11 Android back closes the visible paired locations before leaving the map or expanded view',()=>{
  const steps=[]
  let open=true,visible=true,settings=false,runs=true,full=true,atHome=false
  const supplied=key=>({
    getClientRects:()=>visible?[{}]:[],
    querySelector:name=>name==='summary'?{focus(){steps.push(key+' focus')}}:null,
    set open(v){assert.equal(v,false);steps.push(key);if(key==='pair')open=false;else runs=false}
  })
  const nodes={
    '.ex-settings[open]':()=>settings?{getClientRects:()=>[{}],querySelector:()=>null,
      set open(value){assert.equal(value,false);settings=false;steps.push('settings')}}:null,
    '.ex-across[open]':()=>open?supplied('pair'):null,
    '.run-history[open]':()=>runs?supplied('runs'):null,
    '.ex-expanded .ex-full':()=>full?{click(){full=false;steps.push('exit')}}:null,
    '#menu [data-page=home]':()=>({getAttribute:()=>atHome?'page':null,click(){steps.push('home');atHome=true}})
  }
  const document={getElementById:()=>null,querySelector:key=>nodes[key]?.()}
  const hit=()=>runInNewContext(back,{document})
  settings=true
  assert.equal(hit(),true)
  assert.deepEqual(steps,['settings'])
  assert.equal(hit(),true)
  assert.deepEqual(steps,['settings','pair','pair focus'])
  assert(!open&&runs&&full&&!atHome)
  assert.equal(hit(),true)
  assert.deepEqual(steps.slice(-2),['runs','runs focus'])
  assert.equal(hit(),true)
  assert.equal(steps.at(-1),'exit')
  assert.equal(hit(),true)
  assert.equal(steps.at(-1),'home')
  assert.equal(hit(),false)
  open=runs=true;visible=false;atHome=false;steps.length=0
  assert.equal(hit(),true)
  assert.deepEqual(steps,['home'])
  assert(open&&runs)
})
test('R11 Android back respects a dialog over paired locations and a missing summary',()=>{
  const steps=[]
  const nodes={
    'dialog[open]':{close(){delete nodes['dialog[open]'];steps.push('dismiss')}},
    '.ex-across[open]':{getClientRects:()=>[{}],querySelector:()=>null,
      set open(v){assert.equal(v,false);steps.push('collapse');delete nodes['.ex-across[open]']}},
  }
  const document={getElementById:()=>null,querySelector:key=>nodes[key]}
  const hit=()=>runInNewContext(back,{document})
  assert.equal(hit(),true)
  assert.deepEqual(steps,['dismiss'])
  assert.equal(hit(),true)
  assert.deepEqual(steps,['dismiss','collapse'])
  assert.equal(hit(),false)
})

test('A8 Android Back restores the visible map settings summary after the search list, before comparison and full screen',()=>{
  const events=[]
  let open=true
  const results={hidden:false}
  const settings={
    getClientRects:()=>[{}],
    set open(value){assert.equal(value,false);open=false;events.push('collapse')},
    querySelector(selector){
      assert.equal(selector,'summary')
      return {focus(){assert.equal(open,false);events.push('restore')}}
    }
  }
  const nodes={
    '.ex-settings[open]':()=>open?settings:null,
    '.ex-across[open]':()=>({getClientRects:()=>[{}],querySelector:()=>null,
      set open(value){assert.equal(value,false);delete nodes['.ex-across[open]'];events.push('pair')}}),
    '.ex-expanded .ex-full':()=>({click(){events.push('full')}})
  }
  class KeyboardEvent{constructor(type,{key}){Object.assign(this,{type,key})}}
  const document={
    getElementById:k=>k==='results'?results:null,
    querySelector:k=>nodes[k]?.(),
    dispatchEvent(event){
      assert.equal(event.type,'keydown')
      assert.equal(event.key,'Escape')
      results.hidden=true
      events.push('search')
    }
  }
  const hit=()=>runInNewContext(back,{document,KeyboardEvent})
  assert.equal(hit(),true)
  assert.deepEqual(events,['search'])
  assert.equal(open,true)
  assert.equal(hit(),true)
  assert.deepEqual(events,['search','collapse','restore'])
  assert.equal(hit(),true)
  assert.deepEqual(events,['search','collapse','restore','pair'])
  assert.equal(hit(),true)
  assert.equal(events.at(-1),'full')
})

test('A8 Android Back ignores hidden settings without consuming another screen action',()=>{
  const hidden={getClientRects:()=>[],querySelector:()=>assert.fail('hidden summary'),
    set open(value){assert.fail('hidden settings changed')}}
  for(const lower of ['.ex-across[open]','.run-history[open]','.ex-expanded .ex-full',null]){
    const events=[]
    const target={getClientRects:()=>[{}],querySelector:()=>({focus(){events.push('focus')}}),
      set open(v){assert.equal(v,false);events.push('close')},click(){events.push('exit')}}
    const document={getElementById:()=>null,querySelector:k=>k==='.ex-settings[open]'?hidden:k===lower?target:null}
    assert.equal(runInNewContext(back,{document}),lower!==null)
    assert.deepEqual(events,lower===null?[]:lower==='.ex-expanded .ex-full'?['exit']:['close','focus'])
  }
})

test('A8 Android Back folds visible settings without a summary once and leaves the map expanded',()=>{
  let collapsed=0
  const settings={getClientRects:()=>[{}],querySelector:k=>{assert.equal(k,'summary');return null},
    set open(v){assert.equal(v,false);collapsed++}}
  const document={getElementById:()=>null,querySelector:k=>k==='.ex-settings[open]'?settings:
    k==='.ex-expanded .ex-full'?{click(){assert.fail('extra map exit')}}:null}
  assert.equal(runInNewContext(back,{document}),true)
  assert.equal(collapsed,1)
})

test('A8 Android Back gives trip and hour overlays priority over visible map settings',()=>{
  for(const top of ['.trip-comparison[open]','#hour-panel:not([hidden]) .hour-history[open]']){
    const events=[]
    const overlay={getClientRects:()=>[{}],querySelector:()=>({focus(){events.push('focus')}}),
      set open(v){assert.equal(v,false);events.push('close')}}
    const settings={getClientRects:()=>[{}],set open(v){assert.fail('lower settings dismissed')}}
    const document={getElementById:()=>null,querySelector:k=>k===top?overlay:k==='.ex-settings[open]'?settings:null}
    assert.equal(runInNewContext(back,{document}),true)
    assert.deepEqual(events,['close','focus'])
  }
})

test('QA provider count covers accepted upstream dispatch only and exports a single aggregate',()=>{
  const probe=section('@Override public void dump','private void attachTicks')
  const gradle=read('android/app/build.gradle')
  assert.match(gradle,/defaultConfig\s*\{[^}]*'FEEDBACK_PROBE', 'false'/)
  assert.match(gradle,/qa\s*\{[^}]*'FEEDBACK_PROBE', 'true'/)
  assert.equal((gradle.match(/'FEEDBACK_PROBE', 'true'/g)??[]).length,1)
  assert.match(probe,/if \(BuildConfig\.FEEDBACK_PROBE && args != null\s*&& args\.length == 1 && "weather-network"\.equals\(args\[0\]\)\) \{\s*writer\.println\("weather-network attempts=" \+ qaProviderAttempts\.get\(\)\);\s*return;\s*\}/)
  assert.match(host,/AtomicInteger qaProviderAttempts = BuildConfig\.FEEDBACK_PROBE \? new AtomicInteger\(\) : null;/)
  assert.match(host,/if \(endpoint\(uri\)\) \{\s*if \(BuildConfig\.FEEDBACK_PROBE\) qaProviderAttempts\.incrementAndGet\(\);\s*return null;/)
  assert.match(host,/if \(BuildConfig\.FEEDBACK_PROBE\) qaProviderAttempts\.incrementAndGet\(\);\s*byte\[\] data = Nomads\.fetch\(path\);/)
  assert.equal((host.match(/qaProviderAttempts\b/g)??[]).length,4)
})
