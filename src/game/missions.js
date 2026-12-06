import { findJob, nearContact } from "./contacts.js";
import { stageStatus,roadworthy } from "./missionStages.js";

export class Missions {
  constructor(game){
    this.game=game;this.target=null;this.text="";this.timeLeft=0;this.reward=0;this.streak=0;
    this.contacts=[];this.selected=null;this.offer=null;this.job=null;this.stageIndex=0;this.car=null;
    this.noticeLeft=0;
  }
  get active(){return !!this.job;}
  get stage(){return this.job?.stages[this.stageIndex]||null;}
  get navigationTarget(){return this.active?this.target:this.selected?.point||null;}
  get navigationY(){return this.active?this.stage?.y:this.selected?.y;}
  get nearby(){return this.active?null:nearContact(this.contacts,this.game.player);}
  get progress(){return this.active?(this.stageIndex+1)+"/"+this.job.stages.length:"";}
  select(c){if(this.active||!this.contacts.includes(c))return false;this.selected=c;return true;}
  brief(c=this.nearby){
    if(this.active||!c||c!==this.nearby)return null;
    this.selected=c;this.offer=findJob(this.game,c);return this.offer;
  }
  accept(){
    if(!this.offer||this.active||this.nearby!==this.offer.contact||!this.offer.stages?.length)return false;
    this.job=this.offer;this.offer=null;this.timeLeft=this.job.time;this.reward=this.job.reward;
    this.stageIndex=0;this.car=null;this.noticeLeft=0;
    this.game.events.emit("missionStart",this);
    this.enterStage();return true;
  }
  enterStage(){
    const s=this.stage;
    this.target=s.target;this.text=s.label+(s.place?" — "+s.place.name:"");
    this.game.effects.marker(this.target,s.y);
    if(s.kind==="escape"){
      const police=this.game.police;
      police.crime(Math.max(0,2-police.heat));
    }
    this.game.events.emit("missionStage",{index:this.stageIndex,total:this.job.stages.length,stage:s});
  }
  decline(){this.offer=null;}
  reset(){
    this.target=null;this.job=null;this.offer=null;this.timeLeft=0;this.car=null;this.stageIndex=0;
    this.game.effects.marker(null);
  }
  fail(text="Job failed"){
    this.reset();this.streak=0;this.text=text;this.noticeLeft=text?3:0;
  }
  finish(){
    this.streak++;
    const bonus=this.reward*Math.min(3,this.streak);
    this.game.addCash(bonus,"job ×"+Math.min(3,this.streak));
    this.game.events.emit("missionDone",{reward:bonus});
    this.reset();this.text="Nice work. £"+bonus;this.noticeLeft=3;
  }
  update(dt){
    if(!this.active){
      if(this.noticeLeft>0&&(this.noticeLeft-=dt)<=0)this.text="";
      return;
    }
    this.timeLeft-=dt;
    if(this.timeLeft<=0)return this.fail("Too slow — job failed");
    if(this.car&&(this.car.wrecked||this.car.sinking||!this.game.vehicles.includes(this.car)))return this.fail("Mission car lost");
    const s=this.stage,player=this.game.player;
    const status=stageStatus(s,player,this,this.game.police);
    if(status!=="done"){
      this.text=s.label+(s.place?" — "+s.place.name:"")+(status==="travel"?"":" · "+status);
      return;
    }
    if((s.kind==="inspect"||s.kind==="getaway")&&roadworthy(player.vehicle))this.car=player.vehicle;
    this.stageIndex++;
    if(this.stageIndex>=this.job.stages.length)return this.finish();
    this.enterStage();
  }
}
