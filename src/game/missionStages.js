// Distinct fictional jobs built from reachable mapped destinations.
export const MISSION_SCRIPTS={
  mick:{title:"One careful owner",line:"Take a decent motor to {first} for inspection. Then deliver that same car to {last}. Keep it in good condition.",stages:[["inspect","Roadworthy car inspection",1],["deliverCar","Deliver the inspected car",2]]},
  vera:{title:"Special delivery",line:"Collect an envelope at {first}, on foot. Get it to {last}. Any transport for the delivery, but hand it over on foot.",stages:[["pickup","Collect the envelope",1],["handover","Hand over the envelope",2]]},
  len:{title:"The getaway",line:"Bring a decent car to {first}. Expect trouble. Lose the police and take that same car to {last}.",stages:[["getaway","Collect the getaway package in a car",1],["escape","Lose the police",0],["deliverCar","Deliver the getaway car",2]]},
  dot:{title:"Return to sender",line:"Collect my parcel from {first} on foot, then bring it back to me at {last}.",stages:[["pickup","Collect Dot's parcel",1],["handover","Return the parcel to Dot",2]]},
  ron:{title:"Three stops",line:"Bring a car to {first}, make the second drop at {middle}, then finish at {last}. Same car all the way.",stages:[["inspect","Collect the load",1],["deliverCar","Make the intermediate drop",2],["deliverCar","Finish the cross-town delivery",3]]}
};
export const roadworthy=v=>!!v&&!v.wrecked&&!v.sinking&&v.type!=="bus"&&v.type!=="decker"&&v.health>=v.maxHealth*.35;
export function stageStatus(stage,player,mission,police){
  if(stage.kind==="escape")return police.stars===0?"done":"Lose the police before proceeding";
  const [x,y,z]=player.position,v=player.vehicle;
  if(Math.hypot(x-stage.target[0],z-stage.target[1])>=stage.radius||Math.abs(y-stage.y)>2.5)return "travel";
  if(player.access)return "Finish getting in or out";
  if(stage.kind==="pickup"||stage.kind==="handover")return v?"Get out to complete the handover":"done";
  if(!roadworthy(v))return "Bring a roadworthy car (at least 35% condition)";
  if(mission.car&&v!==mission.car)return "Bring back the original mission car";
  if(Math.hypot(v.vx,v.vz)>=2)return "Stop the car at the marker";
  return "done";
}
export function stagesFor(script,legs){
  return script.stages.map(([kind,label,n])=>n?{...legs[n-1],kind,label,radius:kind==="pickup"||kind==="handover"?8:12}:{kind,label,target:null,y:null});
}
