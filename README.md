# EXETER · ON FOOT

**[Play Exeter v0.1.1](https://southernadd-cmyk.github.io/exeter/)**

A retro overhead city walk built with Three.js and the real geography of Exeter. **Version 0.1.1 is an exploration prototype:** one character, streets, buildings, gardens and the river.

## Walk the city

Choose **Walk the city**, then use **WASD** or the **arrow keys** to walk. Hold **Shift** to run. Scroll, or use **+ / −**, to zoom. **M** opens the atlas; **Escape** pauses. On a touchscreen, drag the left pad to walk and hold **RUN** with another finger to run.

You start on the mapped pavement outside Exeter College’s Hele Building on **Hele Road**. The atlas offers nine clear starting points: Exeter College, Cathedral Close, High Street, Northernhay Gardens, St David’s, St Sidwell’s, the Quayside, St Thomas and St Leonard’s. You can walk between districts without changing maps. Buildings, water, tree trunks and mapped barriers have collisions; mapped bridges and gate openings remain traversable.

![The playable overhead view outside Exeter College on Hele Road](docs/exeter-desktop.png)

<img src="docs/exeter-mobile.png" width="260" alt="The same city map with touchscreen movement controls at a phone viewport" />

## First refinements · v0.1.1

Walking is faster by default (6 metres per second; Shift runs at 10.5). Fixed movement steps and interpolated drawing keep travel consistent across refresh rates. The original character now has **16 facing views and 12 walking poses per view**, with eased turning and a gait driven by distance travelled.

Exeter Cathedral uses **37 mapped building components**, including its two Norman towers, pinnacles and pitched roofs, in place of a single generic roof. The atlas can search **209 named places**: 92 education sites/buildings, 65 pubs/bars/clubs, 23 parks/gardens and 29 landmarks/artworks. Names reflect the included map snapshot, rather than a live business directory. Choosing a place starts on a nearby clear walking route.

Seven mapped statues/memorials have stylised models. Northernhay’s Queen Street and Northernhay Place entrances have distinct gate treatments checked against reference photographs. Woodland texture follows the existing mapped woodland areas. See [reference notes](docs/reference-notes.md) for sources and the limits of this pass.

![Exeter Cathedral with its mapped roof sections and twin towers](docs/exeter-cathedral.png)

## Real geography

The playable area is **3,520 × 3,447 metres**, bounded by `50.707–50.738° N` and `3.560–3.510° W`. It includes the city centre and immediate surroundings on both sides of the Exe.

The checked-in OpenStreetMap snapshot contains:

| Feature                                  | Source features |
| ---------------------------------------- | --------------: |
| Building footprints                      |          16,388 |
| Roads and paths                          |           6,257 |
| Individually mapped trees                |           1,883 |
| Fences, walls and other linear barriers  |             383 |
| Mapped gate, entrance and bollard points |             352 |

Coordinates, street curves, intersections, building outlines and polygon holes are preserved. The game converts geographic coordinates to local metres and uses those same shapes for drawing and collisions. Large relations crossing the download boundary are fetched in full before conversion. Source IDs, download URLs, retrieval times and hashes are included in the GeoJSON; [the map audit](docs/map-audit.json) records the extent, landmark IDs and starting locations.

**Visual estimates:** generic roofs, unrecorded building heights and road widths, pavement widths, markings, surface details, statue proportions and tree crown sizes. Cathedral component heights and roof shapes use mapped tags; their materials and surface artwork are interpreted. Vegetation follows mapped points, areas and tree rows; OSM does not record every tree or fence. The art is original and the terrain is flat in v0.1. The map has not been certified against a ground survey.

There are no NPCs, traffic, missions, combat or building interiors in this version.

![Overview of the actual playable Exeter map](docs/exeter-atlas.png)

## Run locally

Use Node.js 24 and npm:

```sh
npm ci
npm run dev
```

Open the local address printed by Vite, normally `http://127.0.0.1:5173/`. The game includes its map and artwork; no map API key or live mapping service is required.

For the production build:

```sh
npm run build
npm run preview
```

Vite uses relative asset URLs so the build can be hosted under `/exeter/` on GitHub Pages. The browser normally downloads a **1.23 MB compressed map**. Browsers without `DecompressionStream` use the equivalent plain GeoJSON. Both formats contain the same data.

## Map pipeline

The snapshot is already included. Only run these commands when intentionally rebuilding the data:

```sh
npm run map:fetch
npm run map:import
npm run map:landmarks
npm run map:details
npm run map:audit -- --write
```

Fetching also needs Python 3, using only its standard library. The collector makes nine sequential, cached bounding-box requests to the OSM API, plus complete-relation requests where a boundary cuts through a rendered polygon. Requests are made during data preparation, never by the game or CI. Cached source responses live in `.cache`; remove those cached OSM response files to request a fresh snapshot.

`public/data/exeter.geojson` retains the geographic coordinates and provenance. `public/data/exeter.geojson.gz` is the smaller, byte-equivalent delivery format. The two additional importers retain source IDs for Cathedral parts and named places. The audit checks geometry, source IDs, named Exeter landmarks, counts, compression integrity and safe starting locations.

## Checks and publishing

```sh
npm test
npm run map:audit
npm run build
```

One short PR job runs these checks for code or map changes. Documentation-only changes skip it. The Pages workflow builds and deploys after changes are merged into `main`; it does not rerun a large regression suite. Before the first deployment, set the repository’s **Settings → Pages → Source** to **GitHub Actions**.

[Browser checks](docs/browser-checks.json) cover keyboard movement, key release, pausing, zooming, atlas navigation, all nine starting points, touch input, place search/category filters, portrait and landscape layouts, compressed and plain loading, and load failure/retry. These checks used software-rendered Chromium with device emulation; they do not establish performance on a physical phone.

## Data and credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The included derived map data is distributed under that licence. See [DATA-LICENCE.md](DATA-LICENCE.md).

Rendering uses [Three.js](https://threejs.org/). Original roof, ground, tree and character artwork is generated by the project’s rendering code. Dependency acknowledgements are in [THIRD-PARTY.md](THIRD-PARTY.md).
