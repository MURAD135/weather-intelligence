import {readGrid} from './grid-data.js'
readGrid().then(grid=>{
  postMessage(grid,Object.values(grid.fields).flatMap(list=>list.map(v=>v.buffer)))
}).catch(()=>postMessage(null))
