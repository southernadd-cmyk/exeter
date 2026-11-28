export const DAY_SECONDS = 24 * 60;
export const WEATHER = Object.freeze({
  clear: { name: "Clear", cloud: 0.14, rain: 0, wind: 0.24, mist: 0.08 },
  cloudy: { name: "Cloudy", cloud: 0.64, rain: 0, wind: 0.42, mist: 0.24 },
  rain: { name: "Rain", cloud: 0.83, rain: 0.55, wind: 0.64, mist: 0.5 },
  storm: { name: "Storm", cloud: 0.97, rain: 1, wind: 1, mist: 0.83 },
});
const TIMES = { dawn: 6.5, day: 13, sunset: 17.5, night: 23 };
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Fictional game time: one real second is one game minute.
export class Climate {
  constructor() {
    this.seconds = 0;
    this.minutes = 13 * 60;
    this.timeMode = "cycle";
    this.weatherMode = "auto";
    this.current = { ...WEATHER.cloudy };
    this.weatherKey = "cloudy";
  }
  setTimeMode(mode) {
    if (mode !== "cycle" && !(mode in TIMES))
      throw Error("Unknown time of day");
    this.timeMode = mode;
    if (mode !== "cycle") this.minutes = TIMES[mode] * 60;
  }
  setWeatherMode(mode) {
    if (mode !== "auto" && !(mode in WEATHER)) throw Error("Unknown weather");
    this.weatherMode = mode;
    this.weatherKey = mode === "auto" ? this.automaticWeather() : mode;
    this.current = { ...WEATHER[this.weatherKey] };
  }
  automaticWeather() {
    const sequence = [
      "cloudy",
      "rain",
      "cloudy",
      "clear",
      "cloudy",
      "storm",
      "rain",
      "cloudy",
    ];
    return sequence[Math.floor(this.seconds / 150) % sequence.length];
  }
  update(dt) {
    const elapsed = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    this.seconds += elapsed;
    if (this.timeMode === "cycle")
      this.minutes = (this.minutes + (elapsed * 1440) / DAY_SECONDS) % 1440;
    this.weatherKey =
      this.weatherMode === "auto" ? this.automaticWeather() : this.weatherMode;
    const target = WEATHER[this.weatherKey],
      blend = 1 - Math.exp(-elapsed / 8);
    for (const key of ["cloud", "rain", "wind", "mist"])
      this.current[key] += (target[key] - this.current[key]) * blend;
    return this.state;
  }
  get state() {
    const hour = this.minutes / 60,
      solar = Math.sin(((hour - 6) / 24) * Math.PI * 2),
      daylight = smooth(-0.15, 0.2, solar);
    const golden = Math.exp(-(((solar - 0.1) / 0.22) ** 2)) * daylight;
    const azimuth = ((hour - 12) / 24) * Math.PI * 2;
    return {
      ...this.current,
      hour,
      daylight,
      golden,
      night: 1 - daylight,
      label: WEATHER[this.weatherKey].name,
      time: `${String(Math.floor(hour) % 24).padStart(2, "0")}:${String(Math.floor(this.minutes) % 60).padStart(2, "0")}`,
      sunDirection: [
        -Math.sin(azimuth),
        Math.max(0.18, Math.abs(solar)),
        Math.cos(azimuth) * 0.65,
      ],
    };
  }
}
