import { drawRoute } from "./hud.js";
export const MAP_COLOURS={player:"#ffffff",contact:"#ff71cf",mission:"#ffdf24",interest:"#68def6",equipment:"#72edb0"};
export function zoomAt(view,factor,x,y){
  const old=view.zoom,next=Math.max(1,Math.min(12,old*factor)),ratio=next/old;
  view.x=x-(x-view.x)*ratio;view.y=y-(y-view.y)*ratio;view.zoom=next;
}
export class CityMap {
  constructor(game,canvas,route,onSelect){
    this.game=game;this.canvas=canvas;this.route=route;this.onSelect=onSelect;
    this.view={zoom:1,x:0,y:0};this.markers=[];this.drag=null;this.pointers=new Map();
    canvas.addEventListener("wheel",e=>{e.preventDefault();const p=this.local(e);this.zoom(Math.exp(-e.deltaY*.002),...p);},{passive:false});
    canvas.addEventListener("pointerdown",e=>{
      if(e.button!==0)return;
      canvas.setPointerCapture(e.pointerId);const p=this.local(e);this.pointers.set(e.pointerId,p);
      this.drag={start:p,moved:false,pinch:false};
      if(this.pointers.size>1)this.drag.pinch=true;
    });
    canvas.addEventListener("pointermove",e=>{
      if(!this.pointers.has(e.pointerId))return;
      const prev=this.pointers.get(e.pointerId),p=this.local(e);
      const other=[...this.pointers].find(([id])=>id!==e.pointerId)?.[1];
      if(other){
        const before=Math.hypot(prev[0]-other[0],prev[1]-other[1]),after=Math.hypot(p[0]-other[0],p[1]-other[1]);
        if(before>1)this.zoom(after/before,(p[0]+other[0])/2,(p[1]+other[1])/2);
      }else{
        this.view.x+=p[0]-prev[0];this.view.y+=p[1]-prev[1];this.draw();
      }
      this.pointers.set(e.pointerId,p);
      if(this.drag&&Math.hypot(p[0]-this.drag.start[0],p[1]-this.drag.start[1])>5)this.drag.moved=true;
    });
    const end=e=>{
      const p=this.local(e),drag=this.drag;
      if(e.type==="pointerup"&&drag&&!drag.moved&&!drag.pinch){
        const hit=this.markers.filter(m=>m.contact&&Math.hypot(m.x-p[0],m.y-p[1])<18).sort((a,b)=>Math.hypot(a.x-p[0],a.y-p[1])-Math.hypot(b.x-p[0],b.y-p[1]))[0];
        if(hit)this.onSelect(hit.contact);
      }
      this.pointers.delete(e.pointerId);if(!this.pointers.size)this.drag=null;
    };
    canvas.addEventListener("pointerup",end);canvas.addEventListener("pointercancel",end);
  }
  local(e){const r=this.canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
  open(){this.view={zoom:1,x:0,y:0};this.draw();}
  zoom(factor,x=this.w/2,y=this.h/2){
    const m=this.game.map.canvas;
    zoomAt(this.view,factor,x-(this.w-m.width*this.fit)/2,y-(this.h-m.height*this.fit)/2);this.draw();
  }
  centerPlayer(){
    const m=this.game.map,[x,,z]=this.game.player.position;
    this.view.zoom=Math.max(4,this.view.zoom);
    const s=this.fit*this.view.zoom;
    this.view.x=this.w/2-(x-m.x0)*m.scale*s-(this.w-m.canvas.width*this.fit)/2;
    this.view.y=this.h/2-(z-m.z0)*m.scale*s-(this.h-m.canvas.height*this.fit)/2;
    this.draw();
  }
  draw(){
    const c=this.canvas,r=c.getBoundingClientRect(),w=this.w=r.width,h=this.h=r.height;
    if(w<1||h<1)return;
    const dpr=Math.min(2,window.devicePixelRatio||1),dw=Math.round(w*dpr),dh=Math.round(h*dpr);
    if(c.width!==dw||c.height!==dh){c.width=dw;c.height=dh;}
    const ctx=c.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);
    const m=this.game.map,src=m.canvas;
    this.fit=Math.min(w/src.width,h/src.height);const s=this.fit*this.view.zoom;
    const bx=(w-src.width*this.fit)/2,by=(h-src.height*this.fit)/2;
    this.view.x=Math.max(Math.min(0,w-src.width*s)-bx,Math.min(Math.max(0,(w-src.width*s)/2)-bx,this.view.x));
    this.view.y=Math.max(Math.min(0,h-src.height*s)-by,Math.min(Math.max(0,(h-src.height*s)/2)-by,this.view.y));
    if(src.width*s<w)this.view.x=(w-src.width*s)/2-bx;
    if(src.height*s<h)this.view.y=(h-src.height*s)/2-by;
    const ox=bx+this.view.x,oy=by+this.view.y;
    const screen=(x,z)=>[ox+(x-m.x0)*m.scale*s,oy+(z-m.z0)*m.scale*s];
    ctx.fillStyle="#171e21";ctx.fillRect(0,0,w,h);ctx.drawImage(src,ox,oy,src.width*s,src.height*s);
    drawRoute(ctx,this.route(),screen);
    this.markers=[];
    const label=(text,x,y,col)=>{ctx.font="bold 12px system-ui";ctx.lineWidth=3;ctx.strokeStyle="#111";ctx.strokeText(text,x+9,y-8);ctx.fillStyle=col;ctx.fillText(text,x+9,y-8);};
    const mark=(point,type,name,contact=null,heading=0)=>{
      const [x,y]=screen(...point);if(x<-20||y<-20||x>w+20||y>h+20)return;
      const col=MAP_COLOURS[type];ctx.save();ctx.translate(x,y);ctx.fillStyle=col;ctx.strokeStyle="#111";ctx.lineWidth=2;ctx.beginPath();
      if(type==="player"){ctx.rotate(heading);ctx.moveTo(0,-11);ctx.lineTo(7,7);ctx.lineTo(0,4);ctx.lineTo(-7,7);ctx.closePath();}
      else if(type==="contact"){ctx.moveTo(0,-9);ctx.lineTo(9,0);ctx.lineTo(0,9);ctx.lineTo(-9,0);ctx.closePath();}
      else if(type==="interest"){ctx.rect(-3,-3,6,6);}
      else if(type==="equipment"){ctx.rect(-5,-5,10,10);}
      else ctx.arc(0,0,8,0,Math.PI*2);
      ctx.fill();ctx.stroke();ctx.restore();
      if(name)label(name,x,y,col);
      this.markers.push({x,y,contact});
    };
    const g=this.game,mz=g.missions;
    const pois=this.view.zoom>=4?g.world.locations:g.world.places.map(p=>({name:p.name,point:p.position}));
    // Keep dense points legible when zoomed in.
    const seen=[];
    for(const p of pois){
      const [x,y]=screen(...p.point);
      if(x<0||y<0||x>w||y>h||seen.some(q=>Math.hypot(q[0]-x,q[1]-y)<40))continue;
      seen.push([x,y]);mark(p.point,"interest",p.name);
    }
    for(const c of mz.contacts)mark(c.point,"contact",c.name.split(" '")[0],c);
    for(const s of g.equipment?.markers||[])mark(s.point,"equipment",s.kind==="shop"?"Equipment":s.name);
    if(mz.target)mark(mz.target,"mission","Destination");
    const [x,,z]=g.player.position;
    mark([x,z],"player","You",null,g.player.vehicle?.heading??g.player.heading);
  }
}
