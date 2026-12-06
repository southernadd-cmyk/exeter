import { findJob, nearContact } from "./contacts.js";

export class Missions {
  constructor(game) {
    this.game=game;this.target=null;this.text="";this.timeLeft=0;this.reward=0;this.streak=0;
    this.contacts=[];this.selected=null;this.offer=null;this.job=null;
  }
  get navigationTarget(){return this.target || this.selected?.point || null;}
  get navigationY(){return this.target?this.job?.y:this.selected?.y;}
  get nearby(){return this.target?null:nearContact(this.contacts,this.game.player);}
  select(c){if(this.target||!this.contacts.includes(c))return false;this.selected=c;return true;}
  brief(c=this.nearby){
    if(this.target||!c||c!==this.nearby)return null;
    this.selected=c;
    this.offer=findJob(this.game,c);
    return this.offer;
  }
  accept(){
    if(!this.offer||this.target||this.nearby!==this.offer.contact)return false;
    const job=this.job=this.offer;this.offer=null;
    this.target=job.target;this.timeLeft=job.time;this.reward=job.reward;
    this.text=job.contact.job+" — "+job.place.name;
    this.game.events.emit("missionStart",this);
    this.game.effects.marker(this.target,job.y);
    return true;
  }
  decline(){this.offer=null;}
  fail(text="Job failed"){
    this.target=null;this.job=null;this.offer=null;this.timeLeft=0;this.streak=0;
    this.text=text;this.game.effects.marker(null);
    if(text)setTimeout(()=>{if(this.text===text)this.text="";},3000);
  }
  update(dt){
    if(!this.target)return;
    this.timeLeft-=dt;
    if(this.timeLeft<=0)return this.fail("Too slow — job failed");
    const player=this.game.player,[x,y,z]=player.position;
    if(Math.hypot(x-this.target[0],z-this.target[1])>=12||Math.abs(y-this.job.y)>3)return;
    const v=player.vehicle;
    if(this.job.contact.vehicle && (!v||v.wrecked||v.type==="bus"||v.type==="decker")){
      this.text="Bring a roadworthy car to "+this.job.place.name;return;
    }
    if(v&&Math.abs(v.speed)>=6)return;
    this.streak++;
    const bonus=this.reward*Math.min(3,this.streak);
    this.game.addCash(bonus,`job ×${Math.min(3,this.streak)}`);
    this.game.events.emit("missionDone",{reward:bonus});
    this.target=null;this.job=null;this.timeLeft=0;
    this.text="Nice work. £"+bonus;
    this.game.effects.marker(null);
    const done=this.text;
    setTimeout(()=>{if(this.text===done)this.text="";},3000);
  }
}
