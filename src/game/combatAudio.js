// Short original synthesized game effects, no external audio assets.
export class CombatAudio{
  constructor(){this.ctx=null;this.muted=false;}
  unlock(){try{const C=globalThis.AudioContext||globalThis.webkitAudioContext;if(!C)return;if(!this.ctx)this.ctx=new C();if(this.ctx.state==="suspended")this.ctx.resume().catch(()=>{});}catch{}}
  play(kind,hit=false){
    const c=this.ctx;if(this.muted||!c||c.state!=="running")return;
    const time=c.currentTime,duration=kind==="pickup"?.14:hit?.12:.09;
    const gain=c.createGain();gain.connect(this.output||c.destination);gain.gain.setValueAtTime(.045,time);gain.gain.exponentialRampToValueAtTime(.001,time+duration);
    const osc=c.createOscillator();osc.type=kind==="crowbar"?"triangle":kind==="pickup"?"sine":"triangle";
    const pitch=kind==="pickup"?650:kind==="bat"?115:kind==="crowbar"?260:85;
    osc.frequency.setValueAtTime(hit?pitch:pitch*2,time);osc.frequency.exponentialRampToValueAtTime(kind==="pickup"?880:pitch*.55,time+duration);
    osc.connect(gain);osc.start(time);osc.stop(time+duration);osc.onended=()=>{osc.disconnect();gain.disconnect();};
    if(hit&&kind!=="pickup"){
      const len=Math.ceil(c.sampleRate*.07),buf=c.createBuffer(1,len,c.sampleRate),data=buf.getChannelData(0);
      for(let i=0;i<len;i++)data[i]=(Math.random()*2-1)*(1-i/len)**3;
      const noise=c.createBufferSource(),filter=c.createBiquadFilter(),level=c.createGain();noise.buffer=buf;
      filter.type="lowpass";filter.frequency.value=kind==="fists"?420:kind==="bat"?900:2200;
      level.gain.value=kind==="fists"?.11:.16;noise.connect(filter);filter.connect(level);level.connect(this.output||c.destination);noise.start(time);
      noise.onended=()=>{noise.disconnect();filter.disconnect();level.disconnect();};
    }
  }
}
