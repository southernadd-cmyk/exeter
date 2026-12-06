// Render-only adaptation. Fixed 60 Hz simulation and gameplay population
// are never altered by graphics quality. Slow and fast windows have hysteresis.
export const QUALITY=[
  {name:"High",scale:1,shadows:true,shadowEvery:1,mapHz:20,chunkLimit:64},
  {name:"Balanced",scale:.85,shadows:true,shadowEvery:3,mapHz:15,chunkLimit:40},
  {name:"Low",scale:.68,shadows:false,shadowEvery:0,mapHz:10,chunkLimit:28}
];
export class AdaptiveQuality{
  constructor(mobile=false,mode="auto"){
    this.mobile=mobile;this.mode=mode;this.level=mobile?1:0;this.reset();
    this.setMode(mode);
  }
  reset(){this.samples=0;this.total=0;this.slow=0;this.fast=0;this.fps=0;}
  setMode(mode){
    this.mode=["auto","high","balanced","low"].includes(mode)?mode:"auto";
    this.level=this.mode==="auto"?(this.mobile?1:0):["high","balanced","low"].indexOf(this.mode);
    this.reset();return QUALITY[this.level];
  }
  sample(dt){
    if(!Number.isFinite(dt)||dt<=0||dt>.25)return false;
    this.samples++;this.total+=dt;
    if(this.total<1.2)return false;
    this.fps=this.samples/this.total;
    this.total=0;this.samples=0;
    if(this.mode!=="auto")return false;
    this.slow=this.fps<37?this.slow+1:0;
    this.fast=this.fps>55?this.fast+1:0;
    const old=this.level;
    if(this.slow>=2&&this.level<2){this.level++;this.slow=this.fast=0;}
    else if(this.fast>=6&&this.level>(this.mobile?1:0)){this.level--;this.slow=this.fast=0;}
    return old!==this.level;
  }
  get settings(){return QUALITY[this.level];}
}
export function stickVector(x,y,radius){
  const r=Math.max(1,radius),len=Math.hypot(x,y),scale=Math.min(1,r/(len||1));
  return {x:x*scale/r,z:y*scale/r,dx:x*scale,dy:y*scale};
}
export function renderBounds(x,z,height,aspect){
  const h=height*.384+24,w=h*Math.max(.25,aspect)+12;
  return [x-w,z-h,x+w,z+h];
}
export function inRenderBounds(p,b){
  return !b||p.x>=b[0]&&p.x<=b[2]&&p.z>=b[1]&&p.z<=b[3];
}
