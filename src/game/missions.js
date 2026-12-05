// Pager jobs: drive a vehicle to a real named place before the clock runs out.
const JOBS = [
  (p) => `Get a car to ${p} — fast`,
  (p) => `Deliver the package to ${p}`,
  (p) => `Pick up a contact at ${p}`,
  (p) => `Drop the motor at ${p}, no questions`,
];

export class Missions {
  constructor(game) {
    this.game = game;
    this.target = null;
    this.text = "";
    this.timeLeft = 0;
    this.cooldown = 6;
    this.reward = 0;
    this.streak = 0;
  }
  pick() {
    const [px, , pz] = this.game.player.position;
    const candidates = this.game.world.locations.filter((l) => {
      const d = Math.hypot(l.point[0] - px, l.point[1] - pz);
      return d > 350 && d < 1500 && this.game.drive.closest(l.point[0], l.point[1], 45, (e) => !e.busOnly);
    });
    if (!candidates.length) return null;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }
  start() {
    const place = this.pick();
    if (!place) return;
    const road = this.game.drive.closest(place.point[0], place.point[1], 45, (e) => !e.busOnly);
    const p = this.game.drive.at(road.edge, road.s);
    this.target = [p.x, p.z];
    this.place = place;
    const [px, , pz] = this.game.player.position;
    const d = Math.hypot(p.x - px, p.z - pz);
    this.timeLeft = Math.round(d / 7 + 25);
    this.reward = Math.round((d / 2 + 100) / 10) * 10;
    this.text = JOBS[Math.floor(Math.random() * JOBS.length)](place.name);
    this.game.events.emit("missionStart", this);
    this.showMarker(true);
  }
  showMarker(on) {
    this.game.effects.marker(on ? this.target : null);
  }
  fail(text = "Job failed") {
    this.target = null;
    this.text = text;
    this.timeLeft = 0;
    this.cooldown = 8;
    this.streak = 0;
    this.showMarker(false);
    if (text) setTimeout(() => this.text === text && (this.text = ""), 3000);
  }
  update(dt) {
    if (!this.target) {
      this.cooldown -= dt;
      if (this.cooldown <= 0) {
        this.text = "";
        this.start();
        this.cooldown = 8;
      }
      return;
    }
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) return this.fail("Too slow — job failed");
    const player = this.game.player,
      [x, , z] = player.position;
    if (Math.hypot(x - this.target[0], z - this.target[1]) < 12 && player.vehicle && Math.abs(player.vehicle.speed) < 6) {
      this.streak++;
      const bonus = this.reward * Math.min(3, this.streak);
      this.game.addCash(bonus, `job ×${Math.min(3, this.streak)}`);
      this.game.events.emit("missionDone", { reward: bonus });
      this.target = null;
      this.text = `Nice work. $${bonus}`;
      this.cooldown = 5;
      this.showMarker(false);
    } else if (Math.hypot(x - this.target[0], z - this.target[1]) < 12 && !player.vehicle) {
      this.text = "You need to arrive in a vehicle";
    }
  }
}
