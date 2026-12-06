// Short original synthesized game effects, no external audio assets.
export class CombatAudio{
  constructor(){this.ctx=null;this.muted=false;}
  unlock(){try{const C=globalThis.AudioContext||globalThis.webkitAudioContext;if(!C)return;if(!this.ctx)this.ctx=new C();if(this.ctx.state==="suspended")this.ctx.resume().catch(()=>{});}catch{}}
  play(kind,hit=false){
    const c=this.ctx;if(this.muted||!c||c.state!=="running")return;
    const time=c.currentTime,duration=kind==="pickup"?.14:hit?.12:.09;
    const gain=c.createGain();gain.connect(c.destination);gain.gain.setValueAtTime(.045,time);gain.gain.exponentialRampToValueAtTime(.001,time+duration);
    const osc=c.createOscillator();osc.type=kind==="crowbar"?"triangle":kind==="pickup"?"sine":"triangle";
    const pitch=kind==="pickup"?650:kind==="bat"?115:kind==="crowbar"?260:85;
    osc.frequency.setValueAtTime(hit?pitch:pitch*2,time);osc.frequency.exponentialRampToValueAtTime(kind==="pickup"?880:pitch*.55,time+duration);
    osc.connect(gain);osc.start(time);osc.stop(time+duration);osc.onended=()=>{osc.disconnect();gain.disconnect();};
  }
}
