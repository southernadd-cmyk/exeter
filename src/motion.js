export const STEP = 1 / 60;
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
