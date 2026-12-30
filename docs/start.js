// Keep a normal HTML link usable even when a required module cannot load.
// Recovery is always a visitor choice. Never retry weather requests in a loop.
export async function startAtlas(doc,load){
  const fallback=doc.getElementById('fallback')
  try{
    await load()
    fallback.hidden=true
  }catch{
    doc.getElementById('workspace').hidden=true
    doc.getElementById('loading').hidden=false
    doc.querySelector('.spinner').hidden=true
    doc.getElementById('retry').hidden=true
    for(const id of ['transfer','resume']){
      const element=doc.getElementById(id)
      if(element)element.hidden=true
    }
    doc.getElementById('progress').hidden=true
    fallback.hidden=false
    const message=doc.getElementById('module-failure')
    if(message)message.hidden=false
  }
}
if(typeof document!=='undefined')startAtlas(document,()=>import('./site.js'))
