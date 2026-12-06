import { personSprite, setPedFrame, gaitFrame, gaitState, PLAYER_LOOK } from "./pedSprites.js";
import { pushOut, inWater, pushOutVehicles } from "./collide.js";
import { surfaceHeight } from "../elevation.js";
import { wrap } from "./vehicles.js";

// On foot: turning rate (rad/s) and walking-backwards speed (m/s).
const TURN = 3.6,
  BACK = 2;

export class Player {
  constructor(game, x, z) {
    this.game = game;
    this.x = x;
    this.z = z;
    this.y = game.world.terrain.heightAt(x, z);
    this.heading = 0;
    this.vehicle = null;
    this.health = 100;
    this.mesh = personSprite(PLAYER_LOOK);
    this.mesh.castShadow = true;
    game.view.scene.add(this.mesh);
    this.phase = 0;
    this.dead = 0;
  }
  get position() {
    return this.vehicle ? [this.vehicle.x, this.vehicle.y, this.vehicle.z] : [this.x, this.y, this.z];
  }
  enterNearest() {
    let best = null,
      bestD = 3.5;
    for (const v of this.game.vehicles) {
      if (v.wrecked || v.sinking || Math.abs(v.y - this.y) > 1.8) continue;
      const d = Math.hypot(v.x - this.x, v.z - this.z) - v.spec.length / 2;
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    if (!best) return false;
    if (best.driver === "ai" && best.ai) {
      // Carjacking: the driver gets out and runs.
      const ped = this.game.peds.spawnFree(best.x - Math.cos(best.heading) * 2, best.z - Math.sin(best.heading) * 2);
      if (ped) ped.panic = 4;
      this.game.events.emit("carjack", { vehicle: best });
    }
    best.driver = "player";
    best.ai = null;
    this.vehicle = best;
    this.mesh.visible = false;
    return true;
  }
  exit() {
    const v = this.vehicle;
    if (!v) return;
    if (Math.abs(v.speed) > 8) return;
    const [fx, fz] = v.forward;
    // Get out on the driver's side (right-hand drive).
    let x = v.x - fz * (v.spec.width / 2 + 0.7),
      z = v.z + fx * (v.spec.width / 2 + 0.7);
    const r = pushOut(this.game.world, x, z, 0.35, { water: true, y: v.y });
    this.y = v.y;
    this.x = r.x;
    this.z = r.z;
    this.heading = v.heading;
    v.driver = null;
    v.vx *= 0.3;
    v.vz *= 0.3;
    this.vehicle = null;
    this.mesh.visible = true;
    setPedFrame(this.mesh,0);
  }
  update(input, dt) {
    const world = this.game.world;
    if (this.vehicle) {
      const v = this.vehicle;
      v.drive(input, dt);
      if (v.sinking > 2.5 || (v.wrecked && v.sinking)) {
        this.exit();
        this.x = v.x;
        this.z = v.z;
      }
      if (v.wrecked && !v.sinking) {
        this.vehicle = null;
        this.mesh.visible = true;
        this.x = v.x + 2.5;
        this.z = v.z;
        this.hurt(60);
      }
      return;
    }
    // On foot. Keys: left and right turn on the spot, up walks the way you
    // face, down steps backwards; Shift runs. The touch stick moves
    // screen-relative.
    let mx = 0,
      mz = 0,
      back = false;
    if (input.turn !== undefined) {
      this.heading = wrap(this.heading + input.turn * TURN * dt);
      if (input.move) {
        back = input.move < 0;
        mx = Math.sin(this.heading) * Math.sign(input.move);
        mz = -Math.cos(this.heading) * Math.sign(input.move);
      }
    } else {
      mx = input.x;
      mz = input.z;
    }
    const oldX=this.x,oldZ=this.z;
    const l = Math.hypot(mx, mz);
    if (l > 0) {
      mx /= l;
      mz /= l;
      const speed = back ? BACK : input.run ? 7 : 3.2;
      const slope = world.terrain.slope(this.x, this.z, mx, mz);
      const s = speed * (1 - Math.max(0, slope) * 1.5);
      const r = pushOut(world, this.x + mx * s * dt, this.z + mz * s * dt, 0.35, { water: true, y: this.y });
      const body = pushOutVehicles(this.game.vehicles, r.x, r.z, this.y, 0.35);
      const safe = pushOut(world, body.x, body.z, 0.35, { water: true, y: this.y });
      this.x = safe.x;
      this.z = safe.z;
      if (input.turn === undefined) {
        const target = Math.atan2(mx, -mz);
        this.heading = wrap(this.heading + wrap(target - this.heading) * Math.min(1, dt * 14));
      }
    }
    this.y = surfaceHeight(world, this.x, this.z, this.y);
    if (inWater(world, this.x, this.z) && this.y < world.terrain.heightAt(this.x, this.z) + 0.5) this.hurt(dt * 20);
    const moved=Math.hypot(this.x-oldX,this.z-oldZ);
    this.phase+=back?-moved:moved;
    setPedFrame(this.mesh,gaitFrame(this.phase,gaitState(moved,dt)));
    this.mesh.position.set(this.x,this.y,this.z);
    this.mesh.rotation.set(0, -this.heading, 0);
  }
  resolveCars() {
    if (this.vehicle) return;
    const r = pushOutVehicles(this.game.vehicles, this.x, this.z, this.y, 0.35);
    if (r.x === this.x && r.z === this.z) return;
    const safe = pushOut(this.game.world, r.x, r.z, 0.35, { water: true, y: this.y });
    this.x = safe.x; this.z = safe.z;
    this.y = surfaceHeight(this.game.world, this.x, this.z, this.y);
    this.mesh.position.set(this.x, this.y, this.z);
  }
  hurt(n) {
    this.health = Math.max(0, this.health - n);
  }
}
