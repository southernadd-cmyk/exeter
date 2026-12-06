import {CombatAudio} from "./combatAudio.js";
// Synthesized arcade audio, no recordings, no external downloads.
// Continuous voices are pooled: a maximum of four engines, one tyre
// channel, two sirens, one ambient bed and one railway channel.
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
export function audioDistance(source,listener,range=85){
  const d=Math.hypot(source.x-listener.x,source.z-listener.z),height=Math.abs(source.y-listener.y);
  return Math.pow(clamp(1-d/range),2)*Math.exp(-height*.12);
}
export function motorSound(v){
  const heavy=v.spec.mass>=3,sport=v.type==="sports",van=v.spec.mass>=1.8;
  const speed=Math.hypot(v.vx||0,v.vz||0),load=clamp(Math.abs(v.audioThrottle||0)),top=heavy?24:sport?45:35;
  const ratio=clamp(speed/top);
  const gears=heavy?4:5,scaled=ratio*gears,gear=Math.min(gears-1,Math.floor(scaled));
  const rev=clamp((scaled-gear)*.68+ratio*.23+load*.22);
  return {pitch:(heavy?32:sport?76:van?43:54)+(heavy?64:sport?190:120)*rev,
    filter:(heavy?250:sport?700:400)+rev*(heavy?600:1800),
    volume:.038+load*.045+ratio*.025,gear,rev};
}
export function tyreLevel(v){
  if(!v||v.wrecked||v.sinking)return 0;
  const speed=Math.hypot(v.vx||0,v.vz||0);
  return clamp((speed-2)/12)*clamp(Math.max(v.slip||0,v.drifting?4:0,v.audioHandbrake?3:0)/6);
}
export function sirenPitch(t,fast=false){
  const phase=(t*(fast?2.1:.6))%1;
  return 620+620*(1-Math.abs(phase*2-1));
}
export function audibleVehicles(vehicles,listener,player,limit=4){
  return vehicles.filter(v=>v.driver&&!v.wrecked&&!v.sinking&&!v.interaction)
    .map(v=>({v,weight:v===player?1:audioDistance(v,listener,75)}))
    .filter(q=>q.weight>.012)
    .sort((a,b)=>b.weight-a.weight).slice(0,limit);
}
export class CityAudio extends CombatAudio{
  constructor(){super();this.ready=false;this.active=false;this.timer=0;this.time=0;this.events=0;this.noise=null;}
  unlock(){
    super.unlock();
    if(!this.ctx||this.ready)return;
    try{
      const c=this.ctx;this.master=c.createGain();this.master.gain.value=0;
      const comp=c.createDynamicsCompressor();comp.threshold.value=-20;comp.ratio.value=4;comp.attack.value=.006;comp.release.value=.14;
      this.master.connect(comp);comp.connect(c.destination);
      // Combat effects also go through the common master.
      this.output=this.master;
      const len=c.sampleRate*2;this.noise=c.createBuffer(1,len,c.sampleRate);
      const samples=this.noise.getChannelData(0);let prev=0;
      for(let i=0;i<len;i++){prev=prev*.26+(Math.random()*2-1)*.74;samples[i]=prev;}
      this.engines=Array.from({length:4},()=>this.voice("triangle",true));
      this.sirens=Array.from({length:2},()=>this.voice("sine"));
      this.tyres=this.noiseVoice("bandpass",1300);
      this.ambient=this.noiseVoice("lowpass",220);
      this.rail=this.noiseVoice("bandpass",170);
      this.ready=true;
    }catch{this.ready=false;}
  }
  voice(type,second=false){
    const c=this.ctx,o=c.createOscillator(),filter=c.createBiquadFilter(),gain=c.createGain();
    o.type=type;o.frequency.value=60;filter.type="lowpass";filter.frequency.value=600;gain.gain.value=0;
    const pan=c.createStereoPanner?.();
    o.connect(filter);filter.connect(gain);
    if(pan){gain.connect(pan);pan.connect(this.master);}else gain.connect(this.master);
    let harmonic=null;
    if(second){harmonic=c.createOscillator();harmonic.type="sawtooth";harmonic.frequency.value=120;const h=c.createGain();h.gain.value=.23;harmonic.connect(h);h.connect(filter);harmonic.start();}
    o.start();return {osc:o,harmonic,filter,gain,pan};
  }
  noiseVoice(type,freq){
    const c=this.ctx,o=c.createBufferSource(),filter=c.createBiquadFilter(),gain=c.createGain();
    o.buffer=this.noise;o.loop=true;filter.type=type;filter.frequency.value=freq;filter.Q.value=.7;gain.gain.value=0;
    o.connect(filter);filter.connect(gain);gain.connect(this.master);o.start();return {osc:o,filter,gain};
  }
  param(param,value,tau=.07){if(param&&Number.isFinite(value))param.setTargetAtTime(value,this.ctx.currentTime,tau);}
  enable(active){
    const next=!!active&&!this.muted;
    if(this.active!==next&&this.ready)this.param(this.master.gain,next?.65:0,.025);
    this.active=next;
  }
  pan(source,listener){return clamp((source.x-listener.x)/35,-1,1);}
  tick(dt,game,active){
    this.enable(active);
    if(!this.ready||!this.active||this.ctx.state!=="running")return;
    this.time+=dt;this.timer-=dt;
    if(this.timer>0)return;this.timer=.05;
    const [x,y,z]=game.player.position,listener={x,y,z},player=game.player.vehicle;
    const voices=audibleVehicles(game.vehicles,listener,player);
    this.engines.forEach((voice,i)=>{
      const q=voices[i];if(!q){this.param(voice.gain.gain,0);return;}
      const model=motorSound(q.v),weight=q.v===player?1:q.weight*.55;
      this.param(voice.osc.frequency,model.pitch,.055);this.param(voice.harmonic.frequency,model.pitch*2.01,.055);
      this.param(voice.filter.frequency,model.filter);this.param(voice.gain.gain,model.volume*weight);
      this.param(voice.pan?.pan,this.pan(q.v,listener));
    });
    const cops=game.police.cars.filter(v=>v.driver==="police"&&!v.wrecked&&!v.sinking&&!v.roadblock)
      .map(v=>({v,weight:audioDistance(v,listener,150)})).sort((a,b)=>b.weight-a.weight).slice(0,2);
    this.sirens.forEach((voice,i)=>{
      const q=cops[i];this.param(voice.gain.gain,q?q.weight*.105:0);
      if(q){this.param(voice.osc.frequency,sirenPitch(this.time+i*.31,game.police.stars>=3),.035);this.param(voice.pan?.pan,this.pan(q.v,listener));this.param(voice.filter.frequency,2400);}
    });
    const skid=tyreLevel(player);
    this.param(this.tyres.gain.gain,skid*.13);this.param(this.tyres.filter.frequency,900+skid*1500);
    const traffic=voices.filter(q=>q.v!==player).reduce((sum,q)=>sum+q.weight,0);
    this.param(this.ambient.gain.gain,.012+Math.min(.025,traffic*.014));
    const rail=Math.max(0,...(game.railway?.trains||[]).map(t=>{
      const p=t.meshes[0]?.position;return p?audioDistance(p,listener,110)*clamp(t.speed/18):0;
    }));
    this.param(this.rail.gain.gain,rail*.09);this.param(this.rail.filter.frequency,100+rail*210);
  }
  effect(kind,source,listener,strength=1){
    const c=this.ctx;if(!this.ready||!this.active||this.muted||c.state!=="running"||this.events>=16)return;
    const weight=audioDistance(source,listener,kind==="explosion"?140:85)*clamp(strength,0,1);
    if(weight<.012)return;
    this.events++;
    const now=c.currentTime,profile={
      horn:[.25,330,470,"square",.085],crash:[.22,95,38,"triangle",.16],
      explosion:[.65,68,25,"triangle",.22],splash:[.32,180,60,"sine",.12],
      door:[.09,140,70,"triangle",.06],train:[.45,220,180,"triangle",.09]
    }[kind]||[.12,120,55,"triangle",.07];
    const [duration,from,to,type,volume]=profile,osc=c.createOscillator(),gain=c.createGain(),filter=c.createBiquadFilter(),pan=c.createStereoPanner?.();
    osc.type=type;osc.frequency.setValueAtTime(from,now);osc.frequency.exponentialRampToValueAtTime(to,now+duration);
    filter.type="lowpass";filter.frequency.value=kind==="horn"?1400:kind==="splash"?1800:600;
    gain.gain.setValueAtTime(.001,now);gain.gain.linearRampToValueAtTime(Math.max(.002,weight*volume),now+.012);gain.gain.exponentialRampToValueAtTime(.001,now+duration);
    osc.connect(filter);filter.connect(gain);
    if(pan){pan.pan.value=this.pan(source,listener);gain.connect(pan);pan.connect(this.master);}else gain.connect(this.master);
    let noise=null;
    if(["crash","explosion","splash","door"].includes(kind)){
      noise=c.createBufferSource();noise.buffer=this.noise;noise.connect(filter);noise.start(now);noise.stop(now+duration);
    }
    osc.start(now);osc.stop(now+duration);
    osc.onended=()=>{this.events=Math.max(0,this.events-1);osc.disconnect();noise?.disconnect();filter.disconnect();gain.disconnect();pan?.disconnect();};
  }
}
