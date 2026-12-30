// Development server for the static atlas. Loopback only. No proxy or write operations.
import {createServer} from 'node:http'
import {lstat,readFile,realpath} from 'node:fs/promises'
import {extname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../docs',import.meta.url))
export const assets=new Set([
  'index.html','start.js','transfer.js','site.css','site.js','icons.js','words.js','mark.svg',
  'atlas.js','flow.js','map.js','grib.js','places.js','region.js',
  'data/archive.js','data/archive.bin','Vazirmatn.ttf','Vazirmatn-OFL.txt',
  'privacy.html','privacy.css'
])
const type={
  '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.svg':'image/svg+xml','.ttf':'font/ttf','.bin':'application/octet-stream','.txt':'text/plain; charset=utf-8'
}
export function createPreview(){
  const server=createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:5000},async(req,res)=>{
    const end=status=>{res.writeHead(status);res.end()}
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Permissions-Policy','geolocation=(), microphone=(), camera=()')
    if(req.headers.host!=='127.0.0.1:'+server.address().port)return end(403)
    if(req.method!=='GET'&&req.method!=='HEAD')return end(405)
    const file=req.url==='/'?'index.html':req.url.slice(1)
    if(!req.url.startsWith('/')||!assets.has(file))return end(404)
    const path=join(root,file)
    try{
      const stat=await lstat(path)
      if(!stat.isFile()||stat.size>8*1024*1024||await realpath(path)!==path)return end(404)
      const bytes=await readFile(path)
      if(file==='data/archive.bin'){
        res.setHeader('Accept-Ranges','bytes')
        const range=req.headers.range
        if(range!==undefined&&req.method==='GET'){
          const start=/^bytes=([1-9]\d{0,6})-$/.exec(range)
          const offset=start?Number(start[1]):bytes.length
          if(offset>=bytes.length){
            res.setHeader('Content-Range','bytes */'+bytes.length)
            return end(416)
          }
          res.writeHead(206,{'Content-Type':type['.bin'],'Content-Length':bytes.length-offset,
            'Content-Range':'bytes '+offset+'-'+(bytes.length-1)+'/'+bytes.length})
          res.end(bytes.subarray(offset))
          return
        }
      }
      res.writeHead(200,{'Content-Type':type[extname(path)],'Content-Length':bytes.byteLength})
      res.end(req.method==='HEAD'?undefined:bytes)
    }catch{end(404)}
  })
  server.maxConnections=32
  return server
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.argv[2]||4173)
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Use a local port from 1024 to 65535')
  createPreview().listen(port,'127.0.0.1',()=>console.log('Weather Intelligence · http://127.0.0.1:'+port+'/'))
}
