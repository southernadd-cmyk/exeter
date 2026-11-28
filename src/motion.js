export const WALK_SPEED = 6;
export const RUN_SPEED = 10.5;
export const STEP = 1 / 60;
export const PLAYER = Object.freeze({
  directions: 16,
  frames: 12,
  columns: 13,
  width: 32,
  height: 40,
});
const TAU = Math.PI * 2;
export const angleDifference = (a, b) =>
  Math.atan2(Math.sin(a - b), Math.cos(a - b));

// Fixed movement steps and interpolation keep travel independent of refresh rate.
export class MovementClock {
  accumulator = 0;
  reset() {
    this.accumulator = 0;
  }
  advance(elapsed, step) {
    this.accumulator += Math.max(0, Math.min(0.1, elapsed));
    while (this.accumulator + 1e-9 >= STEP) {
      step(STEP);
      this.accumulator = Math.max(0, this.accumulator - STEP);
    }
    return this.accumulator / STEP;
  }
}

export class PlayerAnimation {
  facing = 0;
  direction = 0;
  phase = 0;
  frame = 0;
  idleTime = 0;
  reset() {
    this.phase = 0;
    this.frame = 0;
    this.idleTime = 0;
  }
  update(heading, distance, dt, running = false) {
    this.facing +=
      angleDifference(heading, this.facing) *
      (1 - Math.exp(-Math.max(0, dt) * 22));
    const sector = TAU / PLAYER.directions;
    // A small dead band prevents analog input flickering between adjacent views.
    if (
      Math.abs(angleDifference(this.facing, this.direction * sector)) >
      sector * 0.58
    ) {
      this.direction =
        ((Math.round(this.facing / sector) % PLAYER.directions) +
          PLAYER.directions) %
        PLAYER.directions;
    }
    if (distance > 0.0001) {
      this.phase = (this.phase + distance / (running ? 4.2 : 3.6)) % 1;
      // Stabilise exact pose boundaries against accumulated floating-point error.
      this.frame =
        1 + (Math.floor(this.phase * PLAYER.frames + 1e-9) % PLAYER.frames);
      this.idleTime = 0;
    } else {
      this.idleTime += Math.max(0, dt);
      if (this.idleTime >= 0.1) this.frame = 0;
    }
    return { direction: this.direction, frame: this.frame };
  }
}
