// Mission routing on the existing directed street graph. Search states are
// incoming edges, rather than junctions, so turn restrictions remain valid.
function snap(net, x, z, y, bus) {
  let best = null, score = Infinity;
  for (const e of net.near(x, z, 100)) {
    if (e.busOnly && !bus) continue;
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1], b = e.points[i];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz || 1)));
      const d = Math.hypot(x-a[0]-t*dx, z-a[1]-t*dz);
      if (d > 100) continue;
      const h = e.heights[i-1] + (e.heights[i]-e.heights[i-1])*t;
      const cost = d + (y == null ? 0 : Math.abs(h-y)*4);
      if (cost < score) {
        score = cost;
        best = { edge:e, s:e.cum[i-1]+(e.cum[i]-e.cum[i-1])*t };
      }
    }
  }
  if (!best) return [];
  return best.edge.twin ? [best, { edge:best.edge.twin, s:best.edge.length-best.s }] : [best];
}
function append(points, net, e, a, b) {
  const add = (p) => {
    const last = points.at(-1);
    if (!last || Math.hypot(last[0]-p[0], last[1]-p[1]) > 0.001) points.push(p);
  };
  const start = net.at(e,a), end = net.at(e,b);
  add([start.x,start.z]);
  for (let i=1;i<e.cum.length-1;i++) if (e.cum[i]>a && e.cum[i]<b) add(e.points[i]);
  add([end.x,end.z]);
}
class Queue {
  constructor(){ this.a=[]; }
  push(v){
    const a=this.a; a.push(v);
    for(let i=a.length-1;i>0;){
      const p=(i-1)>>1;
      if(a[p].f<=a[i].f) break;
      [a[p],a[i]]=[a[i],a[p]]; i=p;
    }
  }
  pop(){
    const a=this.a, top=a[0], last=a.pop();
    if(a.length){
      a[0]=last;
      for(let i=0;;){
        let m=i,l=i*2+1,r=l+1;
        if(l<a.length && a[l].f<a[m].f) m=l;
        if(r<a.length && a[r].f<a[m].f) m=r;
        if(m===i) break;
        [a[m],a[i]]=[a[i],a[m]];i=m;
      }
    }
    return top;
  }
}
// Returns a world-coordinate polyline, including partial first/last edges.
// Never draw a straight line through buildings or rivers if no route exists.
export function missionRoute(net, position, target, {bus=false, targetY=null}={}) {
  if (!target) return [];
  const [x,y,z]=position;
  const starts=snap(net,x,z,y,bus), goals=snap(net,target[0],target[1],targetY,bus);
  if(!starts.length || !goals.length) return [];
  const destinations=new Map(goals.map(g=>[g.edge,g.s]));
  const end=net.at(goals[0].edge,goals[0].s);
  const heuristic=e=>Math.hypot(e.to.p[0]-end.x,e.to.p[1]-end.z);
  const queue=new Queue(), best=new Map();
  let result=null, distance=Infinity;
  const offer=(e,a,cost,prev)=>{
    const g=destinations.get(e);
    if(g!==undefined && g>=a && cost+g-a<distance){
      distance=cost+g-a;result={e,a,b:g,prev};
    }
    const d=cost+e.length-a;
    if(d>=(best.get(e)??Infinity)) return;
    best.set(e,d);
    queue.push({e,a,b:e.length,prev,d,f:d+heuristic(e)});
  };
  for(const s of starts) offer(s.edge,s.s,0,null);
  while(queue.a.length){
    const state=queue.pop();
    if(state.f>=distance) break;
    if(state.d!==best.get(state.e)) continue;
    for(const e of state.e.to.out)
      if(net.allowed(state.e,e,bus)) offer(e,0,state.d,state);
  }
  if(!result) return [];
  const legs=[];
  for(let s=result;s;s=s.prev) legs.push(s);
  const points=[[x,z]];
  for(const s of legs.reverse()) append(points,net,s.e,s.a,s.b);
  if(Math.hypot(points.at(-1)[0]-target[0],points.at(-1)[1]-target[1])>0.001) points.push([...target]);
  return points;
}

// Tighter GTA-style framing; still eases out slightly at speed.
export function cameraHeight(driving, speed=0) {
  return driving ? Math.min(112, 60+Math.abs(speed)*1.35) : 48;
}
