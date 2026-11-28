# EXETER · HIGH WATER

**[Play Exeter](https://southernadd-cmyk.github.io/exeter/)**

Twelve feet of water cover Exeter. Your home is a small mooring outside Exeter College on Hele Road. Take a rowing boat into the flooded streets, fish up food and salvage, then bring the haul home to build something that lasts.

**Version 0.4.1 rebuilds the interface around the game:** a compact HUD, six-slot tool and supply hotbar, item-slot inventories, a focused recipe book and new title, map and pause screens. Pixel item sprites and the bundled display alphabet are original project artwork.

Each expedition has a fresh drift of salvage. Cargo aboard is at risk; materials banked at the college and crafted equipment carry over to the next trip. Construction currently builds permanent boat equipment and the college mooring, using 13 recipes.

![Compact game HUD and tool hotbar outside Exeter College](docs/ui-game.png)

## Take the oars

Choose **Launch expedition**, or **Continue expedition** for a saved trip. Use **WASD / arrow keys** to row, **Shift** for stronger strokes, and **Space** to brake. On a touchscreen, use the rowing pad, **ROW** and **STOP**.

Equip the **hook (1)** beside a floating crate, or the **rod (2)** over open water. Press **F** or the cast button. Wait for a tug, then press again and **hold to reel**. Release when tension gets high, then pull again. Reeling constantly snaps the line; missing a tug loses the catch. Rowing stows the line. Each marked patch supports three catches per expedition; open-water fishing remains available.

![Fishing with a compact haul and line-tension display](docs/ui-fishing.png)

Watch **food, drinking water and hull condition**. Cooked fish restores food, filtered water restores thirst, and planks with fabric patch the hull. Strong rowing uses supplies faster. Collisions and drifting debris damage the boat. The mooring is a safe place to prepare. Running out of food, drinking water or hull condition ends the expedition in a rescue: unbanked cargo is lost, and your boat returns to the college.

**I** or **Tab** from the game view opens inventory; **C** opens crafting directly. Choose an item slot to inspect or use it. **3** eats a cooked fish, **4** drinks water, and **5** patches the hull when supplies are available. Select a recipe in the craft tab to see its ingredients and build action. At the college, press **E** or **Dock & bank cargo** to end the expedition and move everything aboard into the permanent stash. Build a **workbench** first: six planks and three scrap metal. Starter drifts along Hele Road provide timber, fabric and metal; further afield, the type of nearby mapped place influences salvage. Education buildings favour metal and machine parts, parks favour timber and rope, and shopfront drifts can contain supplies.

| Build              | What it gives you                          |
| ------------------ | ------------------------------------------ |
| Reinforced rod     | Longer bite window; lower line tension     |
| Cargo rack         | 16 additional cargo spaces                 |
| Landing net        | An extra fish per catch                    |
| Water filter       | Craft drinking water while afloat          |
| Small stove        | Cook fish into two filling meals           |
| Hull reinforcement | Half the damage from collisions and debris |
| Salvage magnet     | Recover machine parts from debris          |
| Mooring shelter    | Finish a sheltered college camp            |

![Recipe book showing one build and its ingredient counts](docs/ui-crafting.png)

![Boat cargo and permanent mooring stash shown as item slots](docs/ui-inventory.png)

New expeditions pack up to two meals and two bottles from your stash automatically. Cargo space is limited; spend materials on useful equipment, carry supplies for a longer trip, or return early to keep a smaller haul safe. Your banked supplies and built equipment survive a rescue.

**M** opens the atlas, and **Escape** pauses. Search 209 real mapped places and mark a destination, then row there. The atlas also shows salvage and fish markers when zoomed in, plus a gold college-mooring marker. **E** away from home marks the mooring. Map markers guide exploration; choosing a location keeps your boat where it is.

Progress saves automatically **in this browser**, including the active expedition, cargo, depleted patches, banked materials and equipment. A partly reeled catch is stowed on reload without awarding its contents. Menus and background tabs pause survival, fishing and the day/night clock.

<img src="docs/ui-mobile.png" width="260" alt="Phone layout with fishing, cargo, survival gauges and touch rowing controls" />

## A changing sky

A complete day/night cycle lasts **24 minutes**. Moving clouds cast shadows; clear, cloudy, rain and storm conditions affect the light, rain and water surface. Moonlight, warm windows and the bow lantern illuminate the city at night. Choose a fixed time or weather in **Pause → Time & weather**. Reduced-motion preferences keep ambient clouds, rain and water still. Expedition drift determines salvage and debris wear independently of the visual weather setting.

The city retains the original overhead pixel style, shaped roofs, textured facades, fuller tree crowns, soft shadows and reflective water. The boat has acceleration, turning, coasting, animated oars, a seated rower and collisions around its full hull. Crafted equipment appears aboard and at the college mooring.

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

![Exeter chart with searchable places and resource markers](docs/ui-map.png)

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

[UI checks](docs/ui-checks.json) cover local font loading, keyboard and touch controls, inventory transfers, quick supplies and repairs, focused crafting, save continuity, and small phone/landscape layouts. Populated menu screenshots use controlled stock fixtures; title, HUD and fishing screenshots show fresh play.

[Survival checks](docs/survival-checks.json) cover a played opening expedition, earned crafting, banked and active-save persistence, survival failure, food/water/repair crafting, capacity upgrades, charted destinations and touch controls. A seeded economy simulation checks first-workbench and shelter progression across 100 seeds. Browser checks use software WebGL and device emulation; the simulation assumes successful reeling and estimated travel time. These checks do not establish human difficulty or physical-phone performance. Earlier graphics checks are recorded in [browser-checks.json](docs/browser-checks.json).

## Data and credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [DATA-LICENCE.md](DATA-LICENCE.md).

Rendering uses [Three.js](https://threejs.org/). The boat, rower, salvage, mooring, weather shaders, tree forms and surface artwork are original project code. Water reflections use Three.js’s Reflector. Dependency acknowledgements are in [THIRD-PARTY.md](THIRD-PARTY.md).
