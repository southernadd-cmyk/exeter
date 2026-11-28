# EXETER · HIGH WATER

**[Play Exeter](https://southernadd-cmyk.github.io/exeter/)**

Exeter is covered by **12 feet of water**. You are in a small rowing boat outside Exeter College on Hele Road. Take the oars and explore the familiar streets, parks and landmarks of the flooded city.

**Version 0.3 adds a changing sky and a more detailed city.** Shaped roofs, textured facades, fuller tree crowns, soft shadows and reflective water retain the overhead pixel look. The boat now has wood grain, oarlocks and a bow lantern. Moving clouds cast shadows, rain makes surface ripples, and dawn, daylight, golden hour and moonlight change the scene.

The flooded city is the game. It uses the actual mapped streets and building footprints, with a fictional, uniform flood over the existing flat terrain. This first build establishes the boat and flooded world; it has no missions or NPCs.

## Take the oars

Choose **Launch boat**. Use **WASD** or the **arrow keys** to row towards a direction. Hold **Shift** for stronger strokes. Release the keys to coast; hold **Space** to back water and brake. A direction behind the boat rows astern, making it possible to back away from a building.

On a touchscreen, drag the left pad to row, hold **ROW** for stronger strokes, and hold **STOP** to brake. **M** opens the atlas; **Escape** pauses. Scroll or use **+ / −** to zoom.

![A rowing boat outside Exeter College in the flooded city](docs/exeter-desktop.png)

<img src="docs/exeter-mobile.png" width="260" alt="Flooded Exeter with a touch rowing pad, stronger-stroke button and brake at a phone viewport" />

A full day/night cycle lasts **24 minutes** of active play, starting at 13:00. Automatic weather moves between clear, cloudy, rain and storm with gradual transitions. Open **Pause → Time & weather** to hold a particular time or weather. The clock and atmosphere pause with the game or atlas. Reduced-motion preferences keep ambient clouds, rain and water still.

![Moonlit Exeter with warm windows and the boat lantern](docs/exeter-night.png)

![Wind-driven rain over the flooded college](docs/exeter-weather.png)

The boat has acceleration, turning, coasting, a wake, animated oars and a seated rower. The water surface sits **3.6576 metres** above the original ground. Building walls disappear beneath it, while roofs and taller trees remain visible. You can row over submerged fences, small objects and sufficiently low roofs. The full hull has collisions with buildings, tree trunks and other obstacles that reach the water surface. Pausing or opening the atlas stops movement.

The atlas includes nine launch districts and **209 searchable places**: education buildings/sites, parks, landmarks and nightlife locations. Selecting a place finds nearby water with room for the hull. The pause menu returns you to the college. Place names reflect the map snapshot, rather than a live business directory.

![Exeter Cathedral rising above the flood](docs/exeter-cathedral.png)

## The city beneath the water

The playable area is **3,520 × 3,447 metres**, bounded by `50.707–50.738° N` and `3.560–3.510° W`. It includes the city centre and immediate surroundings on both sides of the Exe.

| Source feature                    |  Count |
| --------------------------------- | -----: |
| Building footprints               | 16,388 |
| Roads and paths                   |  6,257 |
| Individually mapped trees         |  1,883 |
| Linear barriers                   |    383 |
| Gate, entrance and bollard points |    352 |

The OpenStreetMap coordinates, street curves, intersections, building outlines and polygon holes are retained. Source IDs, download URLs, retrieval times and hashes are included in the GeoJSON. Large relations crossing the download boundary are fetched in full before conversion. The [map audit](docs/map-audit.json) records the extent, source landmarks, flood depth and clear boat launches.

Exeter Cathedral has **37 mapped building components**, including its two Norman towers, pinnacles and pitched roofs. Seven statues/memorials have original stylised models; most are now submerged. Northernhay’s two main entrances have distinct gate treatments. [Reference notes](docs/reference-notes.md) record the sources and limits of these details.

The flood depth is uniform across the flat game map. The scene does not reproduce Exeter’s real hill elevations, water flows, changing flood levels or tunnel interiors. Recorded roof shape, height, slope direction and material tags guide the new roofs; a separate appearance layer recovers additional tags for 470 existing buildings from the same source snapshot. Roof geometry keeps concave outlines and courtyard holes. Unrecorded roof forms and heights, facade/window layouts, lit windows, chimneys, rooftop equipment, tree heights, surface details and statue dimensions remain visual estimates. This is a fictional flooded Exeter, with accurate mapped horizontal geography.

![Atlas of flooded Exeter](docs/exeter-atlas.png)

## Run locally

Use Node.js 24 and npm:

```sh
npm ci
npm run dev
```

Open the local address printed by Vite, normally `http://127.0.0.1:5173/`. The map and artwork are included; no live mapping service or API key is required.

```sh
npm run build
npm run preview
```

Vite uses relative asset URLs so the game can be hosted under `/exeter/`. The browser normally downloads a **1.23 MB compressed base map**; browsers without `DecompressionStream` use the equivalent plain GeoJSON. Landmark, named-place and building appearance layers are separate, included files.

## Map pipeline

The snapshot is already included. Run these only when intentionally rebuilding it:

```sh
npm run map:fetch
npm run map:import
npm run map:landmarks
npm run map:details
npm run map:building-tags
npm run map:audit -- --write
```

Fetching requires Python 3, using its standard library. It makes nine sequential, cached bounding-box requests to the OSM API and complete-relation requests where needed. These requests happen during data preparation, never during gameplay or CI. Cached source responses live in `.cache`.

## Checks and publishing

```sh
npm test
npm run map:audit
npm run build
```

One short PR job checks code and map changes; documentation-only changes skip it. The existing Pages workflow builds and deploys after changes merge into `main`.

[Browser checks](docs/browser-checks.json) cover the flooded scene, rowing, coasting, braking, pausing, district launches, place search, touch controls, small-screen layouts, reduced motion, map loading, time/weather controls, night lighting, reflections and rain. They use software WebGL and device emulation, and do not establish performance on a physical phone.

## Data and credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [DATA-LICENCE.md](DATA-LICENCE.md).

Rendering uses [Three.js](https://threejs.org/). The boat, rower, weather shaders, tree forms and surface artwork are original project code. Water reflections use Three.js’s Reflector. Dependency acknowledgements are in [THIRD-PARTY.md](THIRD-PARTY.md).
