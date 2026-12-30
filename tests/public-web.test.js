import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {once} from 'node:events'
import {request} from 'node:http'
import {assets,createPreview} from '../tools/serve.mjs'

const dir=new URL('../docs/',import.meta.url)
test('Only the reviewed project site is in the publish directory',async()=>{
  const files=(await readdir(dir,{recursive:true,withFileTypes:true})).filter(f=>!f.isDirectory())
  assert.equal(files.length,assets.size+1)
  for(const f of files){
    assert.ok(f.isFile())
    const s=f.parentPath.replaceAll('\\','/').endsWith('docs/data')?'data/'+f.name:f.name
    assert.ok(s==='.nojekyll'||assets.has(s),s)
  }
  for(const name of assets){
    if(!/\.(?:js|html|css|svg)$/.test(name))continue
    const code=await readFile(new URL(name,dir),'utf8')
    if(name.endsWith('.html')){
      assert.match(code,/name="referrer" content="no-referrer"/)
      assert.match(code,/default-src 'none'/)
      assert.match(code,/base-uri 'none'; form-action 'none'; object-src 'none'/)
      assert.doesNotMatch(code,/<(?:iframe|form|style|embed|object|base|video|audio)\b|\son\w+=|unsafe-(?:eval|inline)| (?:src|data-src)="(?:http|\/\/)/i)
      for(const tag of code.matchAll(/<(?:script|link|img)\b[^>]+(?:src|href)="([^"]+)"/g))assert.ok(assets.has(tag[1].slice(2)))
    }
    assert.doesNotMatch(code,/\b(?:localStorage|sessionStorage|indexedDB|XMLHttpRequest|WebSocket|EventSource|sendBeacon|serviceWorker|geolocation|innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|postMessage|eval|document\.cookie|document\.write|window\.name|window\.open)\b/)
    if(name.endsWith('.css'))assert.doesNotMatch(code,/@import|url\(['"]?(?:http:|https:|\/\/)/)
  }
})
test('Loopback preview rejects foreign hosts, methods and routes outside the static files',async()=>{
  const server=createPreview()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const port=server.address().port
  const ask=(path,method='GET',headers={})=>new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,method,path,headers,agent:false},response=>{
      response.resume()
      response.once('end',()=>resolve(response))
    })
    req.once('error',reject);req.end()
  })
  try{
    for(const file of assets){
      const r=await ask('/'+file,'HEAD')
      assert.equal(r.statusCode,200)
      assert.equal(r.headers['x-content-type-options'],'nosniff')
      assert.equal(r.headers['referrer-policy'],'no-referrer')
      assert.equal(r.headers['x-frame-options'],'DENY')
      assert.equal(r.headers['set-cookie'],undefined)
    }
    assert.equal((await ask('/')).statusCode,200)
    for(const s of ['/..%2fpackage.json','/../package.json','/.git/config','/docs/','/tools/serve.mjs','/local.properties','/index.html?lat=33','//example.org/','/data/../site.js','/site.js:foo']){
      assert.equal((await ask(s)).statusCode,404)
    }
    assert.equal((await ask('/','GET',{Host:'foreign.invalid'})).statusCode,403)
    assert.equal((await ask('/','POST')).statusCode,405)
  }finally{
    server.close()
    await once(server,'close')
  }
})

test('A missing module leaves a real reload link and never a visible model grid',async()=>{
  const html=await readFile(new URL('index.html',dir),'utf8')
  assert.match(html,/<script type="module" src="\.\/start\.js"><\/script>/)
  assert.match(html,/<a id="reload-atlas" href="\.\/"/)
  assert.match(html,/<section id="workspace" hidden>/)
  const {startAtlas}=await import('../docs/start.js')
  const nodes=Object.fromEntries(['workspace','loading','retry','progress','fallback'].map(k=>[k,{hidden:false}]))
  const spinner={hidden:false}
  const env={getElementById:id=>nodes[id],querySelector:sel=>sel==='.spinner'?spinner:null}
  let attempts=0
  await startAtlas(env,async()=>{attempts++;throw Error('Unavailable module')})
  assert.equal(attempts,1)
  assert.ok(nodes.workspace.hidden&&spinner.hidden&&nodes.retry.hidden&&nodes.progress.hidden)
  assert.equal(nodes.loading.hidden||nodes.fallback.hidden,false)
  const good={...nodes.fallback,hidden:false}
  await startAtlas({getElementById:k=>k==='fallback'?good:nodes[k]},async()=>({}))
  assert.equal(good.hidden,true)
})
