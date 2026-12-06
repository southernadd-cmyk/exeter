// Simulation clock: 24 game hours in twelve minutes of active play.
export const DAY_SECONDS = 720;
export function advanceClock(hour, dt) {
  return (hour + Math.max(0, dt) * 24 / DAY_SECONDS) % 24;
}
const smooth = (a,b,x) => {
  const t = Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
};
export function daylight(hour) {
  const h = ((hour % 24) + 24) % 24;
  const day = smooth(5,8,h) * (1-smooth(17,21,h));
  const twilight = Math.max(0,1-Math.abs(h-6.5)/2,1-Math.abs(h-19)/2);
  const angle = (h-6)*Math.PI/12;
  return { day, night:1-day, twilight, sunX:-Math.cos(angle)*190, sunY:110+Math.max(0,Math.sin(angle))*220 };
}
export function clockLabel(hour) {
  const minutes = Math.floor(((hour % 24 + 24) % 24)*60 + 1e-6) % 1440;
  return String(Math.floor(minutes/60)).padStart(2,"0")+":"+String(minutes%60).padStart(2,"0");
}
export const headingTowards = (x,z,targetX,targetZ) => Math.atan2(targetX-x, z-targetZ);

 // Readable night palette: retain ambient light and add local warm pools
 // from the mapped streetlights. Shared with tests, independent of WebGL.
export function cityLighting(t){
  return {hemi:.65+t.day*.68,sun:.12+t.day*1.58,windows:t.night*1.1,lamps:t.night*1.6,street:t.night*36};
}
