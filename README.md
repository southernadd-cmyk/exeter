# GRAND THEFT EXETER

A top-down driving game in the style of the late-90s originals, set on the real streets of Exeter: real roads, real hills and buildings at their measured heights.

Steal a car, meet criminal contacts for multi-stage jobs, dodge the police, and watch the trains run through St David's.

## Play

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5173/`.

| Key            | On foot                | In a car             |
| -------------- | ---------------------- | -------------------- |
| WASD / arrows  | Walk: left/right turn, up forward, down back | Accelerate, brake, steer |
| Shift          | Run                    | —                    |
| Space          | Melee attack           | Handbrake (slides)   |
| Z / X          | Previous / next weapon | —                    |
| E              | Talk / equipment       | —                    |
| H              | —                      | Horn                 |
| F / Enter      | Get in or steal a car  | Get out (when slow)  |
| M              | City map               | City map             |
| Esc / P        | Pause                  | Pause                |

Touch screens get a stick and buttons.

- **Traffic** follows the mapped road graph, keeps left, obeys one-way streets and roundabout direction, slows for corners and brakes for anything in front.
- **Junctions** use the mapped controls: 127 sets of traffic lights phased per junction, signalled and zebra crossings (traffic stops for people on them), give-way and stop signs, mini-roundabouts, and level crossings that close while a train is near. Unmarked junctions give way when joining a bigger road or a roundabout. Run a red in front of the police and they'll come after you.
- **Vehicles** are today's Exeter: superminis, hatchbacks, SUVs, estates, vans, taxis, bin lorries and ambulances, all original unbranded designs, mixed roughly like UK roads, in the paint colours most common now. Taxis are mostly private hire (ordinary, mostly white cars with door signs), plus a few hackney cabs with roof lights. Single- and double-decker buses run the 47 mapped bus route directions (OpenStreetMap route relations), follow them in their direction of travel and know their route number and destination; long-distance coaches are left out. Liveries are original, not any operator's.
- **Pedestrians** walk the footways and pavements and run from fast cars.
- **Trains** run on the mapped track, stop at St David's, Central, St James Park and St Thomas, pass under the hill through St David's and Blackboy tunnels, and reverse at the edge of the map. They don't stop for you.
- **Contact jobs** have distinct stages, vehicle and on-foot objectives, timed deliveries and escape conditions. Consecutive completed jobs multiply the pay.
- **Wanted level**: running people over, wrecking cars and stealing police cars draws the police. They route along the road network. Stop next to them and you're **BUSTED**.
- Drive into the Exe and the car sinks. Cars climb and coast on Exeter's real slopes.

## Accuracy

The map is 3.5 × 3.4 km around the city centre (`50.707–50.738° N`, `3.560–3.510° W`).

| Layer | Source |
| ----- | ------ |
| Roads, paths, rail, rivers, parks, building footprints | OpenStreetMap snapshot (16,388 buildings, 6,257 ways) |
| One-way streets, roundabouts, speed limits, bus routes, rail service tags | OpenStreetMap tags and bus route relations (`road-tags.json`) |
| Traffic lights, crossings, give-way/stop signs, level crossings | OpenStreetMap nodes (`junctions.json`) |
| Turn restrictions (no right turn, left turn only, ...) | OpenStreetMap restriction relations (`restrictions.json`) |
| Railway platforms and where trains stop | OpenStreetMap `railway=platform` and station nodes (`platforms.geojson`); level 915 mm above the rail |
| Walls, the city wall and retaining walls, built in 3D | OpenStreetMap `barrier=wall/city_wall/retaining_wall` (`walls.geojson` adds the retaining walls); crest levels every 2 m from the LIDAR surface model (`elevation.json` `walls`) |
| Lanes per direction, lane and centre lines | OpenStreetMap `lanes`, `lanes:forward`, `lanes:backward` (`road-tags.json`) |
| Lane arrows and which lane traffic uses for each turn | OpenStreetMap `turn:lanes`, `turn:lanes:forward`, `turn:lanes:backward` (`road-tags.json`) |
| Ground elevation, 1–114 m above sea level | Environment Agency LIDAR DTM, 1 m, resampled to 4 m |
| Building heights | LIDAR surface model minus terrain, measured inside each footprint (16,160 buildings) |
| Tree heights | LIDAR, for 824 mapped trees |

Building heights come from the survey, not from guesses: the roof level is the 95th percentile of the surface model inside each footprint; the eaves (12th percentile) set the pitch of mapped pitched roofs. Walls start at the lowest ground around the footprint so nothing floats on a slope. Buildings missing from the survey (newer than it, or too small to measure) fall back to their `building:levels` tag. The measurements also catch map errors: Exeter College's Tower Building is tagged ten storeys in OSM but measures 7.8 m.

The bare-earth model removes bridge decks and runs over the top of tunnels. Bridge deck levels are measured from the surface model instead (a low percentile along the deck, so trains and vehicles on it don't count); tunnel track is graded between its portals. Railway bridges are built with walls down to the ground, open where a street, path or water passes underneath, and tracks side by side share one level deck. Within 40 m of a railway bridge, track never climbs faster than 3% (decks 1%): where the ground model dips under it, the track is lifted and drawn raised with walls. At tunnel mouths the bare-earth model reads the hillside above the portal, so a portal takes the level of the track 15 m outside it; track below the 4 m ground grid gets its cutting carved in, and tunnel mouths have stone portals. Streets closed to general traffic but open to buses (High Street, Sidwell Street, Queen Street, Fore Street) carry buses only.

[docs/map-audit.json](docs/map-audit.json) records the snapshot, counts and landmark levels (the Cathedral stands at 36 m, the Guildhall at 41 m, St David's at 11 m, the Custom House at 8 m).

Signal timings are not public, so cycle lengths are typical values, not Exeter's real timings. Stop lines and crossings are drawn where the controls are mapped; other road markings beyond the centre line are not drawn, since OSM doesn't record them.

Not modelled: facades and window layouts, roof detail beyond mapped shape, bus lanes, parked-car positions, platform buildings and canopies beyond the mapped building outlines.

## Rebuilding the data

All data is included. Rebuild only on purpose:

```sh
npm run map:fetch      # OSM base map (Python 3)
npm run map:import
npm run map:landmarks
npm run map:details
npm run map:building-tags
npm run map:roads      # one-way/speed tags via Overpass
npm run map:junctions  # signals, crossings, give-way via Overpass
npm run map:elevation  # EA LIDAR via the Defra WCS, ~200 MB cached in .cache/lidar
npm run map:audit -- --write
```

None of these run during play or CI.

## Checks

```sh
npm test
npm run map:audit
npm run build
```

## Credits

Map data © OpenStreetMap contributors, ODbL 1.0. Elevation contains Environment Agency information © Environment Agency and/or database right 2022, Open Government Licence v3.0. See [DATA-LICENCE.md](DATA-LICENCE.md). Rendering uses [Three.js](https://threejs.org/); vehicles, people, trains and textures are original project code.

## Engine integration

See [the ENG14 engine audit](docs/engine-audit.md) for the implemented systems and outstanding manual acceptance checks. The existing checks run a production-build Chrome smoke test; run `npm run build` then `node scripts/browser-smoke.mjs` locally with Chrome installed (set `CHROME_BIN` if needed).

## Building architecture

Mapped building types and existing named-place records select distinct church, retail, pub, education, office, industrial, hospital, station, garage, civic, hotel and sports architecture. Recorded roof shape, building footprints and surveyed heights remain authoritative. Ground-floor shopfronts, awnings, window patterns and roof fittings are stylised estimates, not photographs or surveyed architectural details. Unknown building uses remain generic. Individual shops recorded only as standalone POIs may not be present in the current snapshot; further POI import and landmark-by-landmark reference modelling are separate accuracy work.
