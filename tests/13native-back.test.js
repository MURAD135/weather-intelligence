import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
const activity=read('android/app/src/main/java/local/weather/intelligence/MainActivity.java')
const action=activity.split('private static final String BACK_ACTION =')[1].split('private Runnable unregisterBack')[0]
const js=Array.from(action.matchAll(/"(.*?)"/g),m=>JSON.parse(m[0])).join('')
test('Android local third-party notices are an exact read-only text resource',()=>{
  assert.equal(activity.split('openRawResource(').length,2)
  const route=activity.indexOf('if ("/assets/wi_notices.txt".equals(path))')
  assert.ok(route>activity.indexOf('!ASSET_HOST.equals(uri.getEncodedAuthority())'))
  const handler=activity.slice(route,activity.indexOf('if (path.startsWith("/assets/noaa/"))'))
  for(const token of ['request.isForMainFrame()', 'uri.getEncodedQuery() != null',
    'uri.getEncodedFragment() != null','"text/plain", "UTF-8"', 'nosniff',
    'openRawResource(R.raw.wi_notices)'])assert.ok(handler.includes(token),token)
  assert.match(read('android/app/src/main/res/raw/wi_notices.txt'),/Apache License/)
})
function fixture() {
  const steps=[]
  const nodes={
    'dialog[open]':{close(){steps.push('close');delete nodes['dialog[open]']}},
    '#menu [data-page=home]':{
      current:false,
      getAttribute(name){assert.equal(name,'aria-current');return this.current?'page':'false'},
      click(){steps.push('home');this.current=true}
    },
    '.ex-settings[open]':{getClientRects:()=>[{}],querySelector:()=>null,
      set open(value){assert.equal(value,false);steps.push('collapse');delete nodes['.ex-settings[open]']}},
    '.ex-expanded .ex-full':{click(){steps.push('exit');delete nodes['.ex-expanded .ex-full']}}
  }
  const results={hidden:false}
  const doc={
    getElementById(id){assert.equal(id,'results');return results},
    querySelector(k){return nodes[k]},
    dispatchEvent(event){
      assert.equal(event.type,'keydown');assert.equal(event.key,'Escape')
      results.hidden=true;steps.push('dismiss')
    }
  }
  class KeyboardEvent{constructor(type,{key}){Object.assign(this,{type,key})}}
  return {steps,nodes,results,back:()=>runInNewContext(js,{document:doc,KeyboardEvent})}
}
test('Android back resolves one layer at a time and only leaves the app from home',()=>{
  const {back,steps}=fixture()
  for(let i=0;i<5;i++){assert.equal(back(),true);assert.equal(steps.length,i+1)}
  assert.deepEqual(steps,['close','dismiss','collapse','exit','home'])
  assert.equal(back(),false)
  assert.equal(steps.length,5)
})
test('Android back never confirms an erase dialog or changes section on dismissal',()=>{
  const {nodes,back,steps,results}=fixture()
  results.hidden=true
  delete nodes['.ex-expanded .ex-full']
  delete nodes['.ex-settings[open]']
  nodes['dialog[open]'].click=()=>assert.fail('dialog accepted')
  assert.equal(back(),true)
  assert.deepEqual(steps,['close'])
  assert.equal(back(),true)
  assert.deepEqual(steps,['close','home'])
  delete nodes['#menu [data-page=home]']
  assert.equal(back(),false)
})
test('Android rejects late callbacks and exposes feedback counters to QA only',()=>{
  assert.match(activity,/Build\.VERSION\.SDK_INT >= 33\) registerSystemBack/)
  assert.match(activity,/unregisterOnBackInvokedCallback\(callback\)/)
  assert.match(activity,/if \(current == null \|\| !HOME\.equals\(current\.getUrl\(\)\)\)/)
  assert.match(activity,/sequence != backSequence \|\| !foreground \|\| current != browser/)
  assert.match(activity,/onPause\(\) \{\s*foreground = false;\s*\+\+backSequence/)
  assert.match(activity,/v != browser \|\| !foreground \|\| !HOME\.equals\(v\.getUrl\(\)\)/)
  assert.match(activity,/BuildConfig\.FEEDBACK_PROBE && args != null/)
  assert.match(activity,/args\.length == 1 && "weather-feedback"\.equals\(args\[0\]\)/)
  assert.match(activity,/if \(BuildConfig\.FEEDBACK_PROBE\) \{\s*qaRequests\+\+;/)
  const gradle=read('android/app/build.gradle')
  assert.match(gradle,/defaultConfig\s*\{[^}]*'FEEDBACK_PROBE', 'false'/)
  assert.match(gradle,/qa\s*\{[^}]*'FEEDBACK_PROBE', 'true'/)
  assert.ok(!/addJavascriptInterface|goBack\(|evaluateJavascript\([^B]/.test(activity))
  assert.ok(read('android/app/src/main/AndroidManifest.xml').includes('android:enableOnBackInvokedCallback="true"'))
})
