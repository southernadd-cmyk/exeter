// Fixed 60 Hz simulation; cap catch-up work rather than replaying seconds
// of stale input after a stalled or backgrounded tab.
export const FIXED_DT=1/60;
export class FrameClock{
  constructor(step=FIXED_DT,maxSteps=6){
    this.step=step;this.maxSteps=maxSteps;this.accumulator=0;this.ticks=0;this.dropped=0;
  }
  reset(){this.accumulator=0;}
  advance(elapsed,simulate){
    const dt=Number.isFinite(elapsed)?Math.max(0,elapsed):0;
    const limit=this.step*this.maxSteps;
    this.dropped+=Math.max(0,dt-limit);
    this.accumulator+=Math.min(dt,limit);
    let steps=0;
    while(this.accumulator+1e-10>=this.step&&steps<this.maxSteps){
      this.accumulator=Math.max(0,this.accumulator-this.step);
      steps++;this.ticks++;
      if(simulate(this.step)===false){this.reset();break;}
    }
    if(this.accumulator>=this.step){
      const retained=this.accumulator%this.step;
      this.dropped+=this.accumulator-retained;this.accumulator=retained;
    }
    return {steps,alpha:Math.min(1,this.accumulator/this.step)};
  }
}
// Key edges are retained across render-only frames and consumed once by
// the next simulation tick; holding a key is independent of key repeat.
export class InputBuffer{
  constructor(){this.held=new Set();this.pressed=new Set();}
  press(code){if(!this.held.has(code))this.pressed.add(code);this.held.add(code);}
  release(code){this.held.delete(code);}
  consume(...codes){let found=false;for(const code of codes)if(this.pressed.delete(code))found=true;return found;}
  clear(){this.held.clear();this.pressed.clear();}
}
