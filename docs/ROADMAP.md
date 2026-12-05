# Roadmap

**Direction (agreed December 2026):** a driving-and-chases game, no weapons. The map stays the current city-centre box (`50.707–50.738° N`, `3.560–3.510° W`) and the aim is to make that box as accurate as possible. Accuracy comes before new gameplay.

Every item that changes the map should say where its data comes from and how it was checked, and add to `npm run map:audit` or the tests where it can.

## Phase 0 – Land the current build

- [x] Commit `feat/gta-exeter`, open the PR, deploy to GitHub Pages.
- [ ] Playtest by hand: car handling, camera height, traffic density, police aggression.
- [ ] Browser playtest in CI: load, drive, collide, steal a car, get busted.

## Phase 1 – Accuracy (main focus)

### Roads and junctions
- [x] Traffic signals, pedestrian crossings, give-way and stop lines from OSM nodes (new tags fetch). Traffic obeys them. Level crossings close for trains.
- [x] Turn restrictions (70 OSM `restriction` relations via a junction node; 4 via a way not modelled) and bus-only streets (High Street, Sidwell Street, Queen Street, Fore Street...) used by buses only.
- [ ] Bus lanes: only Exe Bridges is tagged (`lanes:bus=1`) without its position; needs mapping or a survey.
- [x] Per-lane traffic on multi-lane roads from OSM `lanes` and `lanes:forward/backward` (Western Way, Exe Bridges, Topsham Road...): roads widened to fit their lanes, lane lines and centre lines painted, stop lines across a direction's own lanes, traffic gets in lane for turns and changes lane when the lane beside is clear.
- [x] Standoffs (cars waiting on each other in a ring, e.g. at a narrow junction mouth on Haven Road): one side goes first: the car on the bigger road, then the one that has waited longer.
- [x] Lane arrows from OSM `turn:lanes` (63 ways: Exe Bridges, Alphington Road, Pinhoe Road, Blackboy Road...), painted on streets and bridge decks; traffic picks a lane marked for its turn, choosing its exit early where the arrows sit on a short piece just before the junction.
- [ ] Box junctions: none are mapped in OSM here (no `marking`/`box` tags); needs mapping or a survey.

### Terrain and structures
- [x] Bridge deck levels measured from the LIDAR surface model (all 216 bridge vertices); railway bridges with walls, shared decks for parallel tracks, 3% gradient limit near railway bridges.
- [x] Tunnel mouths: the ground model read the hillside above Blackboy Tunnel's east portal (6 m high); portals now take the approach-track level, cuttings are carved into the terrain where track runs below it, and tunnel mouths get stone portals.
- [ ] Arches on masonry viaducts (St Thomas) from photo references.
- [x] Walls in 3D: 168 mapped walls, the 18 city wall pieces and 5 mapped retaining walls, crests measured from LIDAR every 2 m (city wall: median 3.1 m above the ground beside it). Readings on mapped roofs, under tree canopy (surface high on both sides), isolated readings and sudden blocks are rejected and filled from neighbours; unmeasured garden walls use their mapped or a typical height.
- [ ] Only 5 retaining walls are mapped in OSM here; Northernhay, the Quay and the steep streets need mapping (or detection from the LIDAR terrain steps). The 4 m terrain grid softens steps at walls into slopes.
- [ ] Steps and level changes on the steep streets down to the Quay checked against LIDAR.
- [x] Platform levels at St David's, Central, St James' Park and St Thomas: 915 mm above the rail (Network Rail standard), edges 1.45 m from the track centre.
- [ ] Railway embankments and cuttings outside the tunnel approaches checked against LIDAR.

### Buildings
- [ ] List the ~230 buildings LIDAR could not measure (newer than the survey or too small); review each and fix heights, or fix OSM upstream.
- [ ] Flag large disagreements between OSM `building:levels` and LIDAR height (e.g. Tower Building: 10 storeys tagged, 7.8 m measured) for review.
- [ ] Roof shapes derived from the LIDAR surface (ridge direction, flat vs pitched) where OSM has no `roof:shape`.
- [ ] Hand-built landmarks from photo references: Guildhall, RAMM, Clock Tower, Custom House, Iron Bridge, St David's and Central station buildings, city wall.
- [ ] Facades driven by real materials: red sandstone, brick, render; shopfronts on retail streets.

### Rail
- [x] Platforms from OSM (13: St David's 1–6, Central 1–3, St James' Park 1–2, St Thomas 1–2), with coping and yellow line; island platforms mapped as two edge lines run across to meet. Level crossings were already done.
- [x] Trains stop with their middle at the middle of each station's platforms (all four stations; St James' Park's old stop point was 44 m off the line), reverse where the line leaves the map, and run through every junction (a bus-only flag had made them turn back at the end of each mapped way, and pedestrians at the end of each path).
- [ ] Railway signals from OSM.
- [ ] Trains running real service patterns (main line, Exmouth branch, Waterloo line) with the right stopping stations.

### Verification
- [ ] Accuracy report in `docs/map-audit.json`: per-layer coverage, measured vs estimated, known gaps.
- [ ] Spot-check list of known heights and levels (landmarks, bridges, street gradients) asserted in tests.

## Phase 2 – Gameplay (after accuracy)

- [ ] Phone-box mission chains per district; a points target to "finish" the city.
- [x] Today's traffic: 17 original vehicle types in a UK-like mix; buses follow the mapped bus route relations in their direction of travel, with route number and destination; private hire taxis.
- [ ] Ambulances driving to the hospital; buses stopping at mapped stops.
- [ ] Police roadblocks at higher wanted levels; respray garages to clear the wanted level.
- [ ] Save cash, progress and collected cars.

## Phase 3 – Look and feel

- [ ] Day/night and weather (reuse the old atmosphere code from git history).
- [ ] Sound: engines, horns, trains, in-car radio.
- [ ] Visible damage, smoke and fire, skid marks, camera lean in corners.

## Phase 4 – Performance and reach

- [ ] Build map chunks in a web worker to remove stutter at speed.
- [ ] Phone tuning (shadow quality, texture size) and a real-device test.

## Out of scope

- Weapons.
- Expanding the map beyond the current box.
