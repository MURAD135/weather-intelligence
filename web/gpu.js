// A dedicated, bounded WebGL2 surface. Geography, labels, isolines and flow retain the
// same Canvas compositor in both modes. No host flags, external shaders or device IDs.
const vertex=`#version 300 es
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(p*2.0-1.0,0.0,1.0);
}`
const fragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D field;
uniform highp sampler2D ramp;
uniform ivec2 lastPixel;
uniform bool vector;
uniform float cuts[6];
out vec4 colour;
void main(){
  // Integer quotient/remainder preserves exact grid nodes even at masked edges.
  ivec2 pixel=ivec2(gl_FragCoord.xy);
  pixel.y=lastPixel.y-pixel.y;
  ivec2 lastNode=textureSize(field,0)-ivec2(1);
  ivec2 scaled=pixel*lastNode;
  ivec2 nw=min(scaled/lastPixel,lastNode-ivec2(1));
  ivec2 d=scaled-nw*lastPixel;
  vec2 f=vec2(d)/vec2(lastPixel);
  vec4 a=texelFetch(field,nw,0);
  vec4 b=texelFetch(field,nw+ivec2(1,0),0);
  vec4 c=texelFetch(field,nw+ivec2(0,1),0);
  vec4 e=texelFetch(field,nw+ivec2(1,1),0);
  if((a.b==0.0 && d.x<lastPixel.x && d.y<lastPixel.y) ||
     (b.b==0.0 && d.x>0 && d.y<lastPixel.y) ||
     (c.b==0.0 && d.x<lastPixel.x && d.y>0) ||
     (e.b==0.0 && d.x>0 && d.y>0)) {
    colour=vec4(0.0);return;
  }
  // Interpolate relative to the first legend cut to reduce cancellation around
  // large offsets such as a sea-level pressure near 1000 hPa.
  float origin=vector?0.0:cuts[0];
  vec2 off=vec2(origin,0.0);
  vec2 pair=mix(mix(a.rg-off,b.rg-off,f.x),mix(c.rg-off,e.rg-off,f.x),f.y);
  float val=vector?length(pair):pair.x;
  float slot=5.0;
  // Fixed uniform indices. The dynamic loop with a per-fragment break
  // produced false extreme colours on the Android 35 software renderer.
  // Descending order gives the lowest matching interval precedence.
  if(val<=cuts[5]-origin)slot=4.0+clamp((val-(cuts[4]-origin))/(cuts[5]-cuts[4]),0.0,1.0);
  if(val<=cuts[4]-origin)slot=3.0+clamp((val-(cuts[3]-origin))/(cuts[4]-cuts[3]),0.0,1.0);
  if(val<=cuts[3]-origin)slot=2.0+clamp((val-(cuts[2]-origin))/(cuts[3]-cuts[2]),0.0,1.0);
  if(val<=cuts[2]-origin)slot=1.0+clamp((val-(cuts[1]-origin))/(cuts[2]-cuts[1]),0.0,1.0);
  if(val<=cuts[1]-origin)slot=0.0+clamp((val-(cuts[0]-origin))/(cuts[1]-cuts[0]),0.0,1.0);
  colour=texelFetch(ramp,ivec2(int(floor(102.0*slot+0.5001)),0),0);
}`

// Some drivers canonicalise non-finite float texture values. Use a separate validity
// component, never a magic weather value. Both wind components must be present.
export function packField(out,frame,key) {
  const vector=key==='wind'
  const a=vector?frame.u:frame[key],b=vector?frame.v:null
  if(!(out instanceof Float32Array)||!(a instanceof Float32Array)||out.length!==a.length*4||
    (vector&&(!(b instanceof Float32Array)||b.length!==a.length))) throw Error('Field shape')
  for(let i=0,j=0;i<a.length;i++,j+=4){
    const x=a[i],y=vector?b[i]:0
    const valid=Number.isFinite(x)&&Number.isFinite(y)
    out[j]=valid?x:0;out[j+1]=valid?y:0;out[j+2]=valid?1:0;out[j+3]=1
  }
}

function compile(gl,nx,ny,width,height) {
  const shaders=[],textures=[]
  let program
  function release(){
    if(!gl.isContextLost()){
      gl.useProgram(null)
      for(const texture of textures)gl.deleteTexture(texture)
      if(program)gl.deleteProgram(program)
      for(const shader of shaders)gl.deleteShader(shader)
    }
    textures.length=0;shaders.length=0;program=null
  }
  function shader(type,src) {
    const sh=gl.createShader(type)
    if(!sh)throw Error('Shader allocation')
    shaders.push(sh)
    gl.shaderSource(sh,src);gl.compileShader(sh)
    gl.attachShader(program,sh)
  }
  function uniform(name){
    const addr=gl.getUniformLocation(program,name)
    if(addr===null)throw Error('Uniform')
    return addr
  }
  function store(unit,name,format,w,h) {
    const texture=gl.createTexture()
    if(!texture)throw Error('Texture allocation')
    textures.push(texture)
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
    gl.texStorage2D(gl.TEXTURE_2D,1,format,w,h)
    gl.uniform1i(uniform(name),unit)
  }
  try{
    program=gl.createProgram()
    if(!program)throw Error('Program allocation')
    shader(gl.VERTEX_SHADER,vertex);shader(gl.FRAGMENT_SHADER,fragment)
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Program link')
    for(const sh of shaders){gl.detachShader(program,sh);gl.deleteShader(sh)}
    shaders.length=0
    gl.useProgram(program)
    gl.disable(gl.DITHER)
    gl.viewport(0,0,width,height)
    gl.uniform2i(uniform('lastPixel'),width-1,height-1)
    const cuts=uniform('cuts[0]'),vector=uniform('vector')
    store(0,'field',gl.RGBA32F,nx,ny)
    store(1,'ramp',gl.RGB8,511,1)
    if(gl.getError()!==gl.NO_ERROR)throw Error('Setup')
    let layer=null
    return {release,paint(data,key,thresholds,colours){
      if(layer!==key){
        gl.activeTexture(gl.TEXTURE1)
        if(colours.length!==511*3)throw Error('Palette shape')
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
        gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,511,1,gl.RGB,gl.UNSIGNED_BYTE,colours)
        gl.uniform1fv(cuts,thresholds)
        gl.uniform1i(vector,key==='wind'?1:0)
        layer=key
      }
      gl.activeTexture(gl.TEXTURE0)
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,nx,ny,gl.RGBA,gl.FLOAT,data)
      gl.drawArrays(gl.TRIANGLES,0,3)
      if(gl.getError()!==gl.NO_ERROR)throw Error('Raster')
    }}
  }catch(error){
    release()
    throw error
  }
}

// Recovery never replays a cached frame. changed() invalidates the outer renderer,
// which reads its owner's latest time and layer on the next visible frame.
export function fieldGPU(nx,ny,width,height,changed,make=()=>document.createElement('canvas')) {
  let canvas=null,gl=null,resources=null,packed=null,requested='canvas',reason='selected'
  let losses=0,restores=0,consecutive=0,disposed=false,lost=false
  const status=()=>({requested,active:resources?'webgl2':'canvas',reason,losses,restores,
    textures:resources?2:0,programs:resources?1:0,buffers:0,framebuffers:0,
    stagingBytes:packed?.byteLength||0,disposed})
  function release(){
    canvas?.removeEventListener('webglcontextlost',lose)
    canvas?.removeEventListener('webglcontextrestored',restore)
    resources?.release()
    resources=null;packed=null
    if(gl&&!gl.isContextLost())gl.getExtension('WEBGL_lose_context')?.loseContext()
    if(canvas)canvas.width=canvas.height=0
    gl=null;canvas=null;lost=false
  }
  function fail(cause){
    release()
    reason=cause
    changed()
  }
  function lose(event) {
    if(disposed||event.target!==canvas)return
    event.preventDefault()
    if(lost)return
    lost=true;losses++;consecutive++
    // Lost resources are invalid and cannot be explicitly deleted in the lost context.
    resources=null;packed=null;reason='lost'
    if(consecutive>=2)return fail('unstable')
    changed()
  }
  function restore(event) {
    if(disposed||event.target!==canvas||!lost||requested!=='webgl2')return
    try{
      resources=compile(gl,nx,ny,width,height)
      lost=false;restores++;reason='restored'
    }catch{return fail('restore-failed')}
    changed()
  }
  function select(backend) {
    if(disposed)return
    const next=backend==='webgl2'?'webgl2':'canvas'
    if(requested===next)return
    release()
    requested=next;consecutive=0
    if(next==='canvas'){reason='selected';changed();return}
    if(![nx,ny,width,height].every(x=>Number.isInteger(x)&&x>=2&&x<=4096)||
       nx*ny>1048576||width*height>512*384)return fail('budget')
    try{
      canvas=make()
      canvas.width=width;canvas.height=height
      canvas.addEventListener('webglcontextlost',lose)
      canvas.addEventListener('webglcontextrestored',restore)
      gl=canvas.getContext('webgl2',{alpha:true,depth:false,stencil:false,antialias:false,
        premultipliedAlpha:true,preserveDrawingBuffer:true})
      if(!gl)return fail('unsupported')
      resources=compile(gl,nx,ny,width,height)
      reason='ready'
    }catch{return fail('init-failed')}
    changed()
  }
  function surface() {
    if(resources&&gl.isContextLost())return null
    return resources?canvas:null
  }
  function paint(frame,key,thresholds,colours) {
    if(!surface())return null
    try{
      if(!packed)packed=new Float32Array(nx*ny*4)
      packField(packed,frame,key)
      resources.paint(packed,key,thresholds,new Uint8Array(colours.buffer,colours.byteOffset,colours.byteLength))
      return surface()
    }catch{
      if(!gl?.isContextLost())fail('draw-failed')
      return null
    }
  }
  return {status,paint,select,surface,contextCanvas:()=>canvas,
    dispose(){if(disposed)return;disposed=true;release();reason='disposed'}}
}
