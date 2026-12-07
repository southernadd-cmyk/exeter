// Production-build browser smoke test; no new npm dependency.
import {spawn} from "node:child_process";
import {mkdtemp,readFile,rm,mkdir,writeFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import assert from "node:assert/strict";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const chrome=process.env.CHROME_BIN||["/usr/bin/google-chrome","/usr/bin/google-chrome-stable","/usr/bin/chromium"].find(p=>existsSync(p));
assert.ok(chrome,"Chrome not installed; set CHROME_BIN");
const dir=await mkdtemp(join(tmpdir(),"exeter-smoke-"));
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","preview","--host","127.0.0.1","--port","4173","--strictPort"],{stdio:"inherit"});
const browser=spawn(chrome,["--headless=new","--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--remote-debugging-port=0","--user-data-dir="+dir,"--no-first-run","--no-default-browser-check","--disable-background-networking","--disable-component-update","about:blank"],{stdio:["ignore","ignore","pipe"]});
let chromeLog="",chromeExit=null,chromeError=null;
browser.stderr.setEncoding("utf8");
browser.stderr.on("data",chunk=>{chromeLog=(chromeLog+chunk).slice(-12000);});
browser.on("exit",(code,signal)=>{chromeExit=`code=${code}, signal=${signal}`;});
browser.on("error",error=>{chromeError=error;});
async function chromePort(){
  const deadline=Date.now()+30000;
  while(Date.now()<deadline){
    if(chromeError||chromeExit)throw Error(`Chrome exited during startup: ${chromeError||chromeExit}\n${chromeLog}`);
    const file=await readFile(join(dir,"DevToolsActivePort"),"utf8").catch(()=>"");
    const port=file.split("\n")[0].trim()||chromeLog.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1];
    if(port&&/^\d+$/.test(port))return port;
    await sleep(250);
  }
  throw Error(`Chrome startup timed out after 30s (${chrome})\n${chromeLog||"No Chrome stderr output"}`);
}
let ws,serial=0;
const errors=[],pending=new Map();
async function until(fn,label,timeout=45000){
  const end=Date.now()+timeout;
  while(Date.now()<end){try{const r=await fn();if(r)return r;}catch{}await sleep(250);}
  throw Error(label+" timed out");
}
function cdp(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error(method+" timed out"));},30000);
    pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));
  });
}
async function evaluate(expression){
  const r=await cdp("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
  return r.result.value;
}
const run=fn=>evaluate("("+fn.toString()+")()");
try{
  await until(async()=> (await fetch("http://127.0.0.1:4173/")).ok,"preview server",10000);
  const port=await chromePort();
  const target=await until(async()=> (await (await fetch("http://127.0.0.1:"+port+"/json/list")).json()).find(t=>t.type==="page"),"Chrome page",10000);
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  ws.onmessage=e=>{
    const q=JSON.parse(e.data);
    if(q.id){const p=pending.get(q.id);if(!p)return;clearTimeout(p.timer);pending.delete(q.id);if(q.error)p.reject(Error(JSON.stringify(q.error)));else p.resolve(q.result);return;}
    if(q.method==="Runtime.exceptionThrown")errors.push(q.params.exceptionDetails.exception?.description||q.params.exceptionDetails.text);
    if(q.method==="Runtime.consoleAPICalled"&&q.params.type==="error")errors.push(q.params.args.map(a=>a.description||a.value).join(" "));
  };
  await cdp("Runtime.enable");await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await cdp("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:2});
  await cdp("Page.addScriptToEvaluateOnNewDocument",{source:"let __seed=1234567; Math.random=()=>((__seed=Math.imul(__seed,1664525)+1013904223>>>0)/4294967296);"});
  await cdp("Page.navigate",{url:"http://127.0.0.1:4173/"});
  await until(()=>evaluate("!!document.querySelector('#startButton') && !document.querySelector('#startButton').disabled"),"game load",55000);
  assert.deepEqual(errors,[],"initialisation errors");
  const started=await run(()=>{
    document.querySelector("#startButton").click();
    const g=window.exeterGame;g.frame(100);g.frame(100);
    return {heading:g.player.heading,meshHeading:g.player.mesh.rotation.y,paused:g.paused,ticks:g.engine.ticks,touch:document.documentElement.classList.contains("touch"),canvas:document.querySelector("#city").width};
  });
  assert.ok(Math.abs(started.heading-Math.PI/2)<1e-6,"new game faces screen right");assert.ok(Math.abs(started.meshHeading+Math.PI/2)<1e-6,"sprite faces screen right");assert.equal(started.paused,false);assert.ok(started.ticks>=6);assert.ok(started.canvas>0);
  console.log("PASS production load and simulation",started);
  const map=await run(()=>{
    const g=window.exeterGame;dispatchEvent(new KeyboardEvent("keydown",{code:"KeyM",bubbles:true}));dispatchEvent(new KeyboardEvent("keyup",{code:"KeyM",bubbles:true}));
    g.frame(17);const opened=!document.querySelector("#mapOverlay").hidden;
    document.querySelector("#mapPlus").click();const zoom=g.cityMap.view.zoom;
    document.querySelector("#closeMap").click();return {opened,zoom,paused:g.paused};
  });
  assert.equal(map.opened,true);assert.ok(map.zoom>1);assert.equal(map.paused,false);
  console.log("PASS map open, zoom and resume");
  const graphics=await run(()=>{
    const g=window.exeterGame, pause=document.querySelector("#pause"), q=document.querySelector("#graphicsQuality");
    dispatchEvent(new KeyboardEvent("keydown",{code:"Escape",bubbles:true}));dispatchEvent(new KeyboardEvent("keyup",{code:"Escape",bubbles:true}));
    g.frame(17);
    const opened=g.paused&&!pause.hidden;
    q.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,pointerType:"touch"}));
    g.frame(17);
    const stillPaused=g.paused&&!pause.hidden;
    q.value="low";q.dispatchEvent(new Event("change",{bubbles:true}));g.frame(17);
    const low={name:g.view.quality.name,shadows:g.view.renderer.shadowMap.enabled,width:document.querySelector("#city").width,stored:localStorage.getItem("exeter-quality"),paused:g.paused};
    q.value="high";q.dispatchEvent(new Event("change",{bubbles:true}));g.frame(17);
    const high={name:g.view.quality.name,shadows:g.view.renderer.shadowMap.enabled,width:document.querySelector("#city").width,stored:localStorage.getItem("exeter-quality"),paused:g.paused};
    q.value="auto";q.dispatchEvent(new Event("change",{bubbles:true}));
    document.querySelector("#resumeButton").click();
    return {opened,stillPaused,low,high,resumed:!g.paused&&pause.hidden};
  });
  assert.equal(graphics.opened,true);assert.equal(graphics.stillPaused,true);
  assert.equal(graphics.low.name,"Low");assert.equal(graphics.low.shadows,false);assert.equal(graphics.low.stored,"low");assert.equal(graphics.low.paused,true);
  assert.equal(graphics.high.name,"High");assert.equal(graphics.high.shadows,true);assert.equal(graphics.high.stored,"high");assert.equal(graphics.high.paused,true);
  assert.ok(graphics.high.width>graphics.low.width);assert.equal(graphics.resumed,true);
  console.log("PASS pause graphics selector and resume",graphics);
  const access=await run(()=>{
    const g=window.exeterGame,p=g.player,car=g.vehicles.find(v=>!v.driver&&!v.wrecked);
    if(!car)return {error:"No starting car"};
    let found=false;
    for(const e of g.drive.near(p.x,p.z,150)){
      if(e.length<22||e.width<5)continue;
      const q=g.drive.at(e,e.length/2);car.place(q.x,q.z,Math.atan2(q.dx,-q.dz));
      const x=car.x+Math.cos(car.heading)*(car.spec.width/2+.8),z=car.z+Math.sin(car.heading)*(car.spec.width/2+.8);
      if(!p.clearAt(car,x,z))continue;
      p.x=x;p.z=z;p.y=car.y;p.heading=car.heading-Math.PI/2;p.mesh.position.set(x,p.y,z);
      if(p.nearestAccess()?.v===car){found=true;break;}
    }
    if(!found)return {error:"No clear access fixture"};
    g.view.snap(p.position);
    const key=(type,code)=>dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
    const tap=code=>{key("keydown",code);key("keyup",code);};
    tap("KeyF");for(let i=0;i<18&&!p.vehicle;i++)g.frame(100);
    if(p.vehicle!==car)return {error:"Entry did not complete",stage:p.access?.stage};
    key("keydown","KeyW");g.frame(100);g.frame(100);key("keyup","KeyW");
    const speed=Math.hypot(car.vx,car.vz);
    car.vx=car.vz=car.speed=car.yaw=0;
    tap("KeyF");for(let i=0;i<16&&p.vehicle;i++)g.frame(100);
    return {entered:true,speed,exited:!p.vehicle,visible:p.mesh.visible,door:car.mesh.userData.accessDoor.pivot.visible};
  });
  assert.equal(access.error,undefined,JSON.stringify(access));assert.ok(access.speed>.1,JSON.stringify(access));assert.equal(access.exited,true);assert.equal(access.visible,true);assert.equal(access.door,false);
  console.log("PASS entry, driving and exit",access);
  // Exercise the production player update on actual mapped station stairs.
  // Report each flight rather than silently treating a mesh as walkable.
  const rail=await run(()=>{
    const g=window.exeterGame,p=g.player,w=g.world;
    const before={x:p.x,z:p.z,y:p.y,heading:p.heading};
    const reports=[];
    for(const s of w.stationStairs||[]){
      const upLeg=s.treads.filter(t=>t.leg===0),downLeg=s.treads.filter(t=>t.leg===2);
      const t=upLeg.length?upLeg[Math.floor(upLeg.length*.35)]:s.treads[Math.floor(s.treads.length*.25)];
      const dx=t.b[0]-t.a[0],dz=t.b[1]-t.a[1],len=Math.hypot(dx,dz);
      p.x=(t.a[0]+t.b[0])/2;p.z=(t.a[1]+t.b[1])/2;p.y=t.y;
      p.heading=Math.atan2(dx,-dz);p.resetMotion();
      const x=p.x,z=p.z,y=p.y;
      for(let i=0;i<24;i++)p.update({turn:0,move:1},1/60);
      const progress=((p.x-x)*dx+(p.z-z)*dz)/len,rise=p.y-y;
      const down=downLeg.length?downLeg[Math.floor(downLeg.length*.65)]:s.treads[Math.floor(s.treads.length*.65)];
      const ddx=down.b[0]-down.a[0],ddz=down.b[1]-down.a[1],dl=Math.hypot(ddx,ddz);
      p.x=(down.a[0]+down.b[0])/2;p.z=(down.a[1]+down.b[1])/2;p.y=down.y;
      p.heading=Math.atan2(-ddx,ddz);p.resetMotion();
      const x2=p.x,z2=p.z,y2=p.y;
      for(let i=0;i<24;i++)p.update({turn:0,move:1},1/60);
      reports.push({id:s.id,progress,rise,downProgress:-((p.x-x2)*ddx+(p.z-z2)*ddz)/dl,drop:y2-p.y,finite:[p.x,p.y,p.z].every(Number.isFinite)});
    }
    const valid=reports.find(r=>r.progress>.25&&r.rise>.025&&r.finite);
    if(valid)g.view.snap(p.position);
    g.frame(17);
    Object.assign(p,before);p.resetMotion();p.mesh.position.set(p.x,p.y,p.z);
    g.view.snap(p.position);
    return {portals:w.railPortals?.length||0,platforms:w.platforms?.length||0,reports};
  });
  console.log("RL08 production railway checks",JSON.stringify(rail));
  assert.ok(rail.portals>=4&&rail.platforms>=12,JSON.stringify(rail));
  assert.ok(rail.reports.length>0&&rail.reports.every(r=>r.finite),JSON.stringify(rail));
  assert.ok(rail.reports.length===7&&rail.reports.every(r=>r.progress>.25&&r.rise>.025&&r.downProgress>.25&&r.drop>.025),"Each mapped flight must show uphill and downhill progress: "+JSON.stringify(rail));
  // RL13: continuously walk each mapped passenger staircase, including the
  // switchback corners and a point on the connected footbridge. Teleport
  // only to the initial endpoint of each independent direction.
  const routes=await run(()=>{
    const g=window.exeterGame,p=g.player,w=g.world;
    const before={x:p.x,z:p.z,y:p.y,heading:p.heading,health:p.health};
    const reports=[];
    const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
    const trace=(s,targets,direction)=>{
      const start=targets[0];
      p.x=start.x;p.z=start.z;p.y=start.y;p.resetMotion();
      p.heading=Math.atan2(targets[1].x-p.x,-(targets[1].z-p.z));
      let ticks=0,travel=0,maxHeightError=0;
      for(let j=1;j<targets.length;j++){
        const q=targets[j];
        const startDistance=Math.hypot(q.x-p.x,q.z-p.z);
        const limit=Math.ceil((startDistance/.65+4)*60);
        let reached=false;
        for(let k=0;k<limit;k++){
          const dx=q.x-p.x,dz=q.z-p.z,d=Math.hypot(dx,dz);
          if(d<.10&&Math.abs(q.y-p.y)<.29){reached=true;break;}
          // Use the actual tank-control path, including turning at corners.
          // Ease off when close to a target to avoid overshooting it.
          const turn=wrap(Math.atan2(dx,-dz)-p.heading);
          const turnInput=Math.max(-1,Math.min(1,turn/(5.6/60)));
          const move=d<.08||Math.abs(turn)>.22?0:Math.min(1,Math.max(.25,d/.35));
          const ox=p.x,oz=p.z,oy=p.y;
          p.update({turn:turnInput,move},1/60);ticks++;
          travel+=Math.hypot(p.x-ox,p.z-oz);
          maxHeightError=Math.max(maxHeightError,Math.abs(p.y-oy));
          if(![p.x,p.y,p.z].every(Number.isFinite))break;
        }
        if(!reached){
          const near=w.parapetsNear?.(p.x,p.z,2)||[];
          const distanceTo=(a,b)=>{
            const dx=b[0]-a[0],dz=b[1]-a[1],l2=dx*dx+dz*dz;
            const t=l2?Math.max(0,Math.min(1,((p.x-a[0])*dx+(p.z-a[1])*dz)/l2)):0;
            return {distance:Math.hypot(p.x-a[0]-dx*t,p.z-a[1]-dz*t),t};
          };
          const rails=near.map(f=>{const d=distanceTo(f.a,f.b);return {id:f.roadId,style:f.style,d:d.distance,dy:p.y-f.ha-(f.hb-f.ha)*d.t};}).filter(f=>f.d<1&&Math.abs(f.dy)<1.5);
          const solids=w.solid.query([p.x-.5,p.z-.5,p.x+.5,p.z+.5]).map(f=>({id:f.osmId||f.id,kind:f.kind,base:f.base,top:f.top})).slice(0,15);
          return {id:s.id,direction,ok:false,stage:q.label,ticks,travel,maxHeightError,rails,solids,
          at:[p.x,p.y,p.z],target:[q.x,q.y,q.z],distance:Math.hypot(q.x-p.x,q.z-p.z),
          heightError:p.y-q.y,completed:j-1,total:targets.length-1};}
      }
      return {id:s.id,direction,ok:true,ticks,travel,maxHeightError,completed:targets.length-1,total:targets.length-1};
    };
    for(const s of w.stationStairs||[]){
      const first=s.treads[0],last=s.treads.at(-1);
      const bridge=w.bridges.find(f=>f.osmId===s.bridgeId);
      if(!bridge){reports.push({id:s.id,ok:false,stage:"missing bridge"});continue;}
      const j=bridge.points.findIndex(q=>dist(q,last.b)<.05);
      if(j<0){reports.push({id:s.id,ok:false,stage:"unmatched bridge junction"});continue;}
      // Follow the actual deck centerline at least 1 m away from the
      // junction rather than extrapolating the stair through the bridge.
      const neighbours=[j-1,j+1].filter(k=>k>=0&&k<bridge.points.length);
      neighbours.sort((a,b)=>dist(bridge.points[b],bridge.points[j])-dist(bridge.points[a],bridge.points[j]));
      const n=neighbours[0],length=dist(bridge.points[n],bridge.points[j]);
      const u=Math.min(.75,1.5/length);
      const end=bridge.points[j].map((v,k)=>v+(bridge.points[n][k]-v)*u);
      const bridgeY=bridge.heights[j]+(bridge.heights[n]-bridge.heights[j])*u;
      const targets=[{x:first.a[0],z:first.a[1],y:s.landing,label:"lower landing"}];
      // Require the midpoint of every tread, so the test cannot shortcut
      // a switchback or merely touch both endpoints via a different level.
      for(let i=0;i<s.treads.length;i++){
        const t=s.treads[i];
        targets.push({x:(t.a[0]+t.b[0])/2,z:(t.a[1]+t.b[1])/2,y:t.y,label:"tread "+i+" leg "+(t.leg??0)});
        if(i<s.treads.length-1&&t.leg!==s.treads[i+1].leg)
          targets.push({x:t.b[0],z:t.b[1],y:t.y,label:"switchback turn "+t.leg});
      }
      targets.push({x:last.b[0],z:last.b[1],y:s.deck,label:"bridge junction"});
      targets.push({x:end[0],z:end[1],y:bridgeY,label:"footbridge deck"});
      reports.push(trace(s,targets,"up"),trace(s,[...targets].reverse(),"down"));
    }
    Object.assign(p,before);p.resetMotion();p.mesh.position.set(p.x,p.y,p.z);g.view.snap(p.position);
    return reports;
  });
  console.log("RL13 continuous station routes",JSON.stringify(routes));
  assert.equal(routes.length,14,"Seven mapped staircases in both directions");
  assert.ok(routes.every(r=>r.ok),"Incomplete station routes: "+JSON.stringify(routes.filter(r=>!r.ok)));
  await cdp("Emulation.setDeviceMetricsOverride",{width:844,height:390,deviceScaleFactor:1,mobile:true});
  await sleep(250);
  const layout=await run(()=>{
    const rect=id=>{const r=document.querySelector(id).getBoundingClientRect();return {x:r.left,y:r.top,r:r.right,b:r.bottom};};
    return {touch:document.documentElement.classList.contains("touch"),stick:rect("#stick"),attack:rect("#attackTouch"),w:innerWidth,h:innerHeight};
  });
  assert.equal(layout.touch,true);
  for(const b of [layout.stick,layout.attack])assert.ok(b.x>=0&&b.y>=0&&b.r<=layout.w+1&&b.b<=layout.h+1&&b.r>b.x,JSON.stringify(layout));
  assert.deepEqual(errors,[],"runtime errors");
  console.log("PASS mobile landscape bounds and no uncaught browser errors");
  // Opt-in visual evidence, using the same production scene and renderer.
  // No player-facing debug feature and no second browser launch.
  if(process.env.RAIL_VISUAL_DIR){
    const output=process.env.RAIL_VISUAL_DIR;
    await mkdir(output,{recursive:true});
    const sites=await run(()=>{
      const g=window.exeterGame,w=g.world;
      g.paused=true;
      const site=(id,feature,height=100)=>{
        const f=w.features.find(f=>f.osmId===feature);
        if(!f)throw Error("Missing visual fixture "+feature);
        const x=(f.bounds[0]+f.bounds[2])/2,z=(f.bounds[1]+f.bounds[3])/2;
        return {id,feature,x,z,y:w.terrain.heightAt(x,z),height};
      };
      return [
        site("central-station","way/28602910",130),
        site("st-davids-station","way/28602973",160),
        site("new-north-road","way/26626694",100),
        site("st-davids-depot","way/375002061",100),
        site("train-wash","way/954613881",90),
        ...[site("new-north-road","way/26626694",60),site("st-davids-depot","way/375002061",60),site("train-wash","way/954613881",50)].map(s=>({...s,id:s.id+"-oblique",oblique:true})),
        ...w.railPortals.map((p,i)=>({id:p.name.toLowerCase().replace(/[^a-z]+/g,"-")+"-"+(i+1),x:p.x,y:p.y,z:p.z,dx:p.dx,dz:p.dz,height:80,portal:true})),
        // Close-ups use the actual mapped stair endpoints and deck heights.
        // Two angles per route expose the lower approach and upper junction.
        ...(w.stationStairs||[]).flatMap(s=>{
          const first=s.treads[0],last=s.treads.at(-1);
          const approach=(id,t,reverse)=>{
            const dx=t.b[0]-t.a[0],dz=t.b[1]-t.a[1],l=Math.hypot(dx,dz)||1;
            const q=reverse?t.b:t.a;
            return {id:"steps-"+s.id.split("/").at(-1)+"-"+id,x:q[0],z:q[1],y:reverse?s.deck:s.landing,
              dx:(reverse?1:-1)*dx/l,dz:(reverse?1:-1)*dz/l,height:24,detail:true};
          };
          const views=[approach("lower",first,false),approach("upper",last,true)];
          // The previous upper camera could be inside a facade or above a
          // covered bridge. Add a route-level view from a real stair tread.
          const t=s.treads[Math.max(0,s.treads.length-8)];
          const x=(t.a[0]+t.b[0])/2,z=(t.a[1]+t.b[1])/2;
          views.push({id:"steps-"+s.id.split("/").at(-1)+"-junction-walk",x,z,y:t.y,
            target:[last.b[0],s.deck+1.1,last.b[1]],height:24,walk:true});
          return views;
        })
      ];
    });
    assert.equal(sites.length,33,"Original 23 views plus seven route-level junctions and three oblique structures");
    for(const site of sites){
      const data=await evaluate("("+((s)=>{
        const g=window.exeterGame,v=g.view;
        v.renderer.setSize(960,540,false);
        v.camera.aspect=960/540;v.camera.updateProjectionMatrix();
        v.setTime(12,null);
        v.snap([s.x,s.y,s.z]);v.viewHeight=s.height;
        v.updateChunks(s.x,s.z,true);
        v.occlusionUniforms.exeterRadius.value=0;
        v.sun.position.set(s.x+v.sunOffset.x,s.y+v.sunOffset.y,s.z+v.sunOffset.z);
        v.sun.target.position.set(s.x,s.y,s.z);
        const capture=(oblique)=>{
          if(s.walk){
            v.camera.up.set(0,1,0);
            v.camera.position.set(s.x,s.y+1.65,s.z);
            v.camera.lookAt(...s.target);
          }else if(oblique){
            const dx=s.portal||s.detail?s.dx:.65,dz=s.portal||s.detail?s.dz:.75;
            const d=s.portal?24:s.detail?9:Math.min(95,s.height*.55);
            v.camera.up.set(0,1,0);
            v.camera.position.set(s.x+dx*d,s.y+(s.portal?8:s.detail?5:s.height*.55),s.z+dz*d);
            v.camera.lookAt(s.x,s.y+(s.portal?2:1),s.z);
          }else{
            v.camera.up.set(0,0,-1);
            v.camera.position.set(s.x,s.y+s.height,s.z+.01);
            v.camera.lookAt(s.x,s.y,s.z);
          }
          v.renderer.shadowMap.needsUpdate=v.quality.shadows;
          v.renderer.render(v.scene,v.camera);
          return v.renderer.domElement.toDataURL("image/png").split(",")[1];
        };
        const png=capture(s.portal||s.detail||s.oblique||s.walk);
        v.camera.up.set(0,0,-1);
        return png;
      }).toString()+")("+JSON.stringify(site)+")");
      const png=Buffer.from(data,"base64");
      assert.ok(png.length>1000&&png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),"Invalid screenshot "+site.id);
      await writeFile(join(output,site.id+".png"),png);
      console.log("RL16 visual capture",site.id,png.length);
    }
    await writeFile(join(output,"sites.json"),JSON.stringify(sites,null,2));
    assert.deepEqual(errors,[],"railway capture runtime errors");
  }
}finally{
  ws?.close();browser.kill();server.kill();await sleep(150);await rm(dir,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
}
