// North-up overhead camera with a close pedestrian view, immediate tracking
// and speed-dependent zoom. Distances are metres, not display pixels.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const smooth=(a,b,t)=>a+(b-a)*t;
export function cameraHeight(driving,speed=0,aspect=1){
  const s=clamp(Math.abs(speed)/32,0,1);
  const h=driving?44+48*s*s*(3-2*s):34;
  return h/Math.min(1,Math.sqrt(Math.max(.4,aspect)));
}
export function cameraLead(vx=0,vz=0){
  const magnitude=Math.hypot(vx,vz),factor=magnitude?Math.min(.34,10/magnitude):0;
  return [vx*factor,vz*factor];
}
export function cameraStep(state,target,dt,{driving=false,speed=0,aspect=1,vx=0,vz=0}={}){
  const height=cameraHeight(driving,speed,aspect),lead=driving?cameraLead(vx,vz):[0,0];
  if(!state||Math.hypot(target[0]-state.x,target[2]-state.z)>80||Math.abs(target[1]-state.y)>15)
    return {x:target[0],y:target[1],z:target[2],height,leadX:0,leadZ:0};
  const zoom=1-Math.exp(-dt*(height>state.height?5:3.4));
  const tracking=1-Math.exp(-dt*(driving?12:18));
  const look=1-Math.exp(-dt*7);
  const h=smooth(state.height,height,zoom);
  const leadX=smooth(state.leadX,lead[0],look),leadZ=smooth(state.leadZ,lead[1],look);
  let x=smooth(state.x,target[0]+leadX,tracking),z=smooth(state.z,target[2]+leadZ,tracking);
  // Preserve the subject within a predictable portion of the narrow screen
  // dimension, including portrait mobile layouts and emergency turns.
  const maxOffset=h*.384*Math.min(1,Math.max(.4,aspect))*.48;
  const dx=x-target[0],dz=z-target[2],d=Math.hypot(dx,dz);
  if(d>maxOffset){x=target[0]+dx/d*maxOffset;z=target[2]+dz/d*maxOffset;}
  return {x,y:smooth(state.y,target[1],1-Math.exp(-dt*15)),z,height:h,leadX,leadZ};
}
// Pure geometric counterpart of the shader's tapered view corridor.
export function occlusionRadius(fragmentY,targetY,cameraY,radius){
  if(fragmentY<=targetY||fragmentY>=cameraY||cameraY<=targetY)return 0;
  return radius*(1-(fragmentY-targetY)/(cameraY-targetY));
}
export function occlusionDistance(point,target,camera){
  const t=(point[1]-target[1])/(camera[1]-target[1]||1);
  if(t<=0||t>=1)return Infinity;
  return Math.hypot(point[0]-smooth(target[0],camera[0],t),point[2]-smooth(target[2],camera[2],t));
}
export function applyOcclusionMaterial(material,uniforms){
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader="varying vec3 vExeterWorld;\n"+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace("#include <project_vertex>",`vec4 exeterWorld=vec4(transformed,1.0);
      #ifdef USE_INSTANCING
        exeterWorld=instanceMatrix*exeterWorld;
      #endif
      vExeterWorld=(modelMatrix*exeterWorld).xyz;
      #include <project_vertex>`);
    shader.fragmentShader=`varying vec3 vExeterWorld;
      uniform vec3 exeterSubject;
      uniform vec3 exeterCamera;
      uniform float exeterRadius;
      `+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace("#include <clipping_planes_fragment>",`#include <clipping_planes_fragment>
      float exeterT=(vExeterWorld.y-exeterSubject.y)/max(0.1,exeterCamera.y-exeterSubject.y);
      if(exeterT>0.0 && exeterT<1.0){
        vec2 exeterCentre=mix(exeterSubject.xz,exeterCamera.xz,exeterT);
        float exeterR=exeterRadius*(1.0-exeterT);
        float exeterDist=distance(vExeterWorld.xz,exeterCentre);
        float exeterFade=smoothstep(exeterR*0.62,exeterR,exeterDist);
        float exeterDither=fract(dot(floor(gl_FragCoord.xy),vec2(0.75487766,0.56984029)));
        if(exeterFade<exeterDither || exeterDist<exeterR*0.62)discard;
      }`);
  };
  material.customProgramCacheKey=()=>"exeter-camera-occlusion-v1";
  material.needsUpdate=true;
}
