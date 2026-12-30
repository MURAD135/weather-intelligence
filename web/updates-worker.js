import {recover,refresh,candidates,previousRegional} from './updates.js'
function send(grid){
  postMessage({grid},Object.values(grid.fields).flat().map(a=>a.buffer))
}
onmessage=async({data:{profile,mode,readOnly,previous}})=>{
  try{
    if(mode==='previous'){
      if(profile!=='R'||readOnly!==true)throw Error('invalid comparison')
      const stored=await previousRegional(previous)
      if(stored)send(stored)
      else postMessage({missing:true})
      return
    }
    if(mode==='open'){
      const grid=await recover(profile)
      if(grid){previous=grid.run;send(grid)}
    }
    if(!readOnly&&candidates(Date.now(),previous).length){
      const grid=await refresh(profile,previous,(run,count)=>postMessage({run,count}))
      send(grid)
    }
    postMessage({done:true})
  }catch{postMessage({failed:true})}
}
