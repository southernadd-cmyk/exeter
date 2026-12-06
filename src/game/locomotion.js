// Arcade on-foot motion: responsive acceleration and braking without ice
// skating. Heading and desired movement remain separate for tank controls.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const approach=(v,w,max)=>v+clamp(w-v,-max,max);
export const WALK_SPEED=3.6,RUN_SPEED=6.8,BACK_SPEED=2.4;
export function locomotion(state,input,dt,{stunned=false,attacking=false}={}){
  let heading=state.heading,speed=state.moveSpeed||0,mx=0,mz=0,back=false,amount=0;
  if(input.turn!==undefined){
    heading=wrap(heading+(input.turn||0)*(stunned?3:input.run&&input.move>0?4.4:5.6)*dt);
    amount=clamp(Math.abs(input.move||0),0,1);back=input.move<0;
    if(amount){mx=Math.sin(heading)*(back?-1:1);mz=-Math.cos(heading)*(back?-1:1);}
  }else{
    const x=input.x||0,z=input.z||0,len=Math.hypot(x,z);
    amount=clamp((len-.12)/.88,0,1);
    if(amount){
      const goal=Math.atan2(x,-z),delta=wrap(goal-heading);
      heading=wrap(heading+clamp(delta,-12*dt,12*dt));
      // Rotate into a new direction before accelerating, without drifting.
      mx=Math.sin(heading);mz=-Math.cos(heading);
      amount*=clamp(1-Math.abs(wrap(goal-heading))/Math.PI,.15,1);
    }
  }
  const top=stunned?1.1:attacking?1.5:back?BACK_SPEED:input.run?RUN_SPEED:WALK_SPEED;
  const direction=back?-1:1;
  const desired=amount*top*direction;
  if(speed*desired<0)speed=0;
  if(!amount){mx=Math.sin(heading)*(speed<0?-1:1);mz=-Math.cos(heading)*(speed<0?-1:1);}
  speed=approach(speed,desired,dt*(Math.abs(desired)>Math.abs(speed)?32:52));
  return {heading,moveSpeed:speed,mx,mz,back:speed<0,turning:!!input.turn||(!amount?false:Math.abs(wrap(heading-state.heading))>.001)};
}
export function acceptedSpeed(requested,actual,dt){
  if(dt<=0)return 0;
  return Math.sign(requested)*Math.min(Math.abs(requested),actual/dt);
}
// Distance-driven continuous phase (cycles), not a jump to a different
// cycle when Shift is pressed. Stop at a neutral pose when movement ceases.
export function advanceGait(state,distance,dt,{back=false,turning=false}={}){
  const speed=dt>0?distance/dt:0;
  let gait=state.gait||"idle",phase=state.phase||0;
  if(speed<.12){gait=turning?"turn":"idle";if(turning)phase+=dt*2.6;else phase=0;}
  else{
    gait=speed>(gait==="run"?3.9:4.4)?"run":back?"back":"walk";
    phase+=(back?-1:1)*distance/(gait==="run"?2.15:gait==="back"?1.0:1.25);
  }
  return {gait,phase:((phase%1)+1)%1};
}
// Walk/run have 8 poses each; existing crowd and combat sprite indices
// remain unchanged. Turn-in-place uses a distinct alternating step.
export const PLAYER_WALK_START=22,PLAYER_RUN_START=30,PLAYER_TURN_START=38;
export function playerGaitFrame({gait,phase}){
  if(gait==="idle"||!gait)return 0;
  const i=Math.min(7,Math.floor(((phase%1+1)%1)*8));
  if(gait==="turn")return PLAYER_TURN_START+Math.floor(i/2);
  return (gait==="run"?PLAYER_RUN_START:PLAYER_WALK_START)+i;
}
