// Presentation-only interpolation. Authoritative simulation transforms
// are restored immediately after drawing, so collisions never use lerps.
export const lerp=(a,b,t)=>a+(b-a)*t;
export function lerpAngle(a,b,t){return a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;}
export class RenderInterpolation{
  constructor(){this.previous=new WeakMap();}
  reset(){this.previous=new WeakMap();}
  capture(meshes){
    const previous=new WeakMap();
    for(const m of meshes)if(m.visible)previous.set(m,{x:m.position.x,y:m.position.y,z:m.position.z,rx:m.rotation.x,ry:m.rotation.y,rz:m.rotation.z});
    this.previous=previous;
  }
  apply(meshes,alpha){
    const restore=[];
    for(const m of meshes){
      const a=this.previous.get(m);
      if(!a||!m.visible||Math.hypot(m.position.x-a.x,m.position.z-a.z)>6||Math.abs(m.position.y-a.y)>3)continue;
      const b={x:m.position.x,y:m.position.y,z:m.position.z,rx:m.rotation.x,ry:m.rotation.y,rz:m.rotation.z};
      restore.push([m,b]);
      m.position.set(lerp(a.x,b.x,alpha),lerp(a.y,b.y,alpha),lerp(a.z,b.z,alpha));
      m.rotation.set(lerpAngle(a.rx,b.rx,alpha),lerpAngle(a.ry,b.ry,alpha),lerpAngle(a.rz,b.rz,alpha));
    }
    return ()=>{for(const [m,b] of restore){m.position.set(b.x,b.y,b.z);m.rotation.set(b.rx,b.ry,b.rz);}};
  }
}
