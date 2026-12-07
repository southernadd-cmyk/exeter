# RL02 — Railway alignment audit

## Scope
The bundled map contains 131 railway LineStrings. Sampling the centreline against mapped building footprints at approximately 1 m intervals found eight overlaps longer than 1 m. This is a map-wide plan-view audit, not a complete survey of vertical clearances or of near misses.

| Location | Railway IDs | Building IDs | Classification |
| --- | --- | --- | --- |
| Exeter Central | 33901831, 33903372 | 28602910 | Station structure above railway; retain footprint and open train clearance |
| St David's depot | 740757293, 740757294 | 375002061 | Explicit building passages |
| Train wash | 954613886 | 954613881 | Explicit covered railway |
| Blackboy Tunnel | 26707629, 160828555 | 165996323, 165996334 | Buried railway; retain buildings and do not paint track on hillside |

IDs are OSM way IDs. No alignments moved.

## Photographic references
- Queen Street / Exeter Central: https://www.chiark.greenend.org.uk/~owend/I/rail/stnpages/exetercentral.html — station alongside railway, road above cutting; track in ballast.
- Station footbridge: https://www.geograph.org.uk/photo/6256196 — enclosed footbridge above tracks and platforms, with supports.
- New North Road: https://www.geograph.org.uk/photo/4668347 — masonry arch spans and overhead footbridge; requires separate detailed bridge modelling.
- Station listing: https://historicengland.org.uk/listing/the-list/list-entry/1495589 — station with attached shops/offices and footbridge.
- St David's depot: https://www.geograph.org.uk/photo/8109934 and https://www.geograph.org.uk/photo/7335926 — depot context.
- Railway corridor and tunnel photographs: https://www.cornwallrailwaysociety.org.uk/exeter-to-exmouth-junction.html

## Changes
Classify centreline/building intersections at runtime; selectively subtract a 4.2 m wide, 4.8 m high illustrative train envelope from station and explicit facility meshes; preserve upper fabric and buried tunnel roofs. Suppress hillside track painting for buried tunnels and add ballast shoulders.

## Outstanding
Live visual verification at Queen Street, all four named tunnel mouths, St David's depot and the wash. Road/rail vertical clearance measurements, continuous retaining walls, real bridge arches at New North Road, near-miss structures and fences, and station-specific structural detail remain separate follow-ups. Photographs were used as references, not copied into the game. Clearances are game approximations, not engineering measurements.

## RL04 — New North Road and Central cutting masonry
The mapped road bridge is way/26626694; it crosses three mapped railway ways (1455021190, 1455021195 and 32485611). The new structure follows the existing curved road deck and track geometry rather than a fixed span pattern. Stone spandrels, brick soffits and arch ring courses replace generic piers at this bridge. Conservative cell-by-cell clearance checks omit masonry wherever the existing road elevation cannot accommodate it. Inferred retaining wall panels and coping are limited to steep banks along the mapped Central approach rails, avoiding platforms, roads, buildings and railway envelopes.

References: https://sremg.org.uk/structures/struct_14.html (stone piers and brick reinforcement); https://historicengland.org.uk/images-books/photos/item/EHC01/314/43/25 (segmental arches); https://sremg.org.uk/structures/struct_11.html (Central retaining wall). These are architectural references; arch widths, curvature, retaining panel locations and materials are approximate, not a measured reconstruction. Actual deck-height deficiencies are not corrected in this pass. Blind-arch detailing and live visual verification remain outstanding.

## RL05 — Road and footbridge vertical clearance
A plan-view intersection scan of the bundled map identified 25 centreline crossings on nine mapped road/footbridges. Preliminary raw DTM/DSM interpolation (before runtime grading and full-width checks) indicated about 1.18 m underside clearance on footbridge way/32485833, 4.11–4.34 m on Longbrook Street and 4.72 m on one Howell Road crossing. These are estimates, not surveyed structural clearances.
The runtime audit checks the full mitered deck width against the actual railway envelope, with 4.8 m nominal headroom and 0.15 m margin, including slab thickness and rail slope. Only explicitly mapped road bridges crossing exposed non-bridge tracks are eligible for correction. Lift deficient deck vertices, smooth the added height along the bridge and reconcile shared road approach nodes using the existing grade solver. Rail heights and plan alignments remain unchanged. The audit records before/after clearance and maximum uplift by bridge. Buried tunnels, level crossings and ambiguous rail-over-road/bridge-on-bridge cases are excluded. Actual walkability, stair/footbridge landing geometry, overhead wires and visual fidelity remain subject to live checks. Corrected road heights are inferred game elevations, not survey data.

## RL06 — Railway corridor boundaries and vegetation
A preliminary plan-view scan of the mapped exposed rail LineStrings and mapped trees, fences, tree rows, furniture and lamps found no point obstacles within 2.6 m of a track centreline; one fence (way/318348343 beside way/61396127) approached approximately 2.3 m. Five mapped fences were within 5 m. This is not a field survey or a complete audit of all rendered object bounds.
Railway-adjacent mapped fences now use narrow terrain-following 3D sections, preserving their original alignment, mapped gate gaps and vertical separation. Sections whose bounding volume conflicts with the existing railway envelope are omitted from both rendering and gameplay collision. Other fences are untouched. Tree crowns are narrowed horizontally only where their estimated volume intersects a track envelope; trunk positions and vertical crown scale remain unchanged. No trees or mapped features are deleted. Fence height, wire appearance and crown bounds are approximations; live visual and movement verification remain outstanding.

## RL07 — Station platforms and mapped passenger stairways
The map has platform refs 1–6 at St Davids and 1–3 at Central. Central footbridges 32485831/32485833 and St Davids footbridge 215482627 have mapped stair connections. Six explicit passenger stair ways are eligible for grading to the corrected footbridge node and the platform or terrain landing; disconnected, restricted, implausible or non-rising ways are skipped. Tread elevations are shared between player movement and drawing; no rail alignment or bridge deck elevation is changed. Platform collision height now uses the same triangulated mesh as the top, and coping uses polygon winding rather than a centroid test on concave outlines. Existing photo references above informed the station context, not exact dimensions. Treads, width and landings are inferred game geometry; covered entrance 215482630, restricted staff steps, canopy structural detail, handrails, NPC stair routing and end-to-end browser walking remain outstanding.

## RL08 — Integrated railway geometry and browser movement checks
The existing approach grader could propagate a road-style ramp down a mapped station staircase; exclude the six explicit stair IDs from that pass so the RL07 treads are the intended geometry. Split connected bridge parapets only where the stair is near its actual deck level; retain other railings and grade-separated crossings. The existing CI now checks actual map platform triangle centroids and stair tread elevations, and the existing production Chrome smoke run reports a short uphill player movement attempt for every generated station flight (at least one must make uphill progress), portal and platform counts, and runtime errors. This is a partial automated gameplay check, not proof that each flight, covered entrance or station route can be traversed end to end. The browser test does not compare screenshots to photographs. Manual visual inspection, full-route access and unresolved architectural details remain outstanding. No new workflow or dependencies.

## RL09 — Station architecture and bidirectional movement
Upgrade the three explicitly mapped St Davids roof footprints when a usable platform supports at least two clearance-safe columns. A shallow pitched sheet, light fascia and cast-iron-style columns replace the generic roof-only geometry; the columns participate in height-aware collision. Roofs are above the conservative railway envelope. The shared station-stair parapet list now contains narrow rails following the tread levels where the rail envelope permits them. The existing production browser test requires short uphill and downhill progress on all six previously verified mapped passenger flights (not a full landing-to-landing journey). Roof pitch, column spacing and materials are procedural approximations, not measured reconstruction. The covered switchback entrance way/215482630 and detailed station footbridge architecture still require separate verification and geometry; full station routes and manual visual checks remain outstanding.

RL09 CI initially passed map/build tests but failed the downhill check on Central stair 49401194. Its mapped line crosses the station footprint 28602910 around 70% of the route. Add a narrow, sloped pedestrian opening to that building's rendered clearance geometry and a matching level-aware collision exemption. All six bidirectional movement assertions remain mandatory. The opening is inferred from the mapped connection, not a surveyed doorway.

## RL10 — Final railway visual evidence and reference review

### Confirmed from source and photographic references (not yet screenshot verified)
| Location | Real photographic evidence | Current implementation / outstanding |
| --- | --- | --- |
| St Davids station | [Station photographs](https://www.chiark.greenend.org.uk/~owend/I/R/stnpages/exeterstdavids.html), [heritage details](https://stationheritageartefacts.org.uk/artefacts-record-exeter-st-davids/), [footbridge and lift tower](https://showmethejourney.com/train-travel-info/countries/great-britain/cities/exeter/rail-stations/exeter-st-davids/) | Mapped six platform refs and upgraded canopies; generic footbridge decks lack the characteristic lattice girders, roof and masonry lift towers. Covered entrance 215482630 unresolved. |
| Central station | [Station photographs](https://www.chiark.greenend.org.uk/~owend/I/R/stnpages/exetercentral.html), [enclosed footbridge](https://www.geograph.org.uk/photo/6256196), [platforms](https://www.geograph.org.uk/photo/8111748) | Three mapped refs, walkway opening, retaining wall approximation. Enclosed panelled footbridge and platform canopies are not modelled as distinct station architecture. |
| New North Road | [Bridge photograph](https://www.geograph.org.uk/photo/4668347), [railway history photographs](https://sremg.org.uk/location/excent.shtml) | Curved masonry bridge and headroom correction are implemented; photograph also shows the separate blue steel panelled footbridge. Arch proportions and structure layering still require side-by-side inspection. |
| St Davids and Blackboy tunnels | [Corridor history and photographs](https://www.cornwallrailwaysociety.org.uk/exeter-to-exmouth-junction.html), [Central railway approaches](https://sremg.org.uk/location/excent.shtml) | Four grouped, recessed mouths and terrain throats. Generic masonry arch and dark bore are procedural; verify mouth orientation, opening, wing walls and buried track visibility. |
| Depot and wash | [Depot photos](https://www.geograph.org.uk/photo/8109934), [second view](https://www.geograph.org.uk/photo/7335926) | Three classified facility overlaps and mesh clearance cuts; verify that roof and entrance remain present and trains appear inside the intended facilities rather than intersecting solid walls. |

### Repeatable production captures
The existing Chrome smoke run now optionally captures nine 960 × 540 PNGs: top-down station, bridge, depot and wash views plus an oblique view from the exposed approach at each of the four tunnel mouths. The existing CI enables the option and uploads the PNGs and exact fixture coordinates as the railway-visual-audit artifact (7-day retention). Locally run the normal production build and set RAIL_VISUAL_DIR before running scripts/browser-smoke.mjs. No new dependencies or workflow. Capture rendering uses a test-only camera; portal angles are deliberately oblique rather than normal gameplay. CI checks that valid PNG files are produced and that no new browser exceptions appear; PNG validity is not a visual fidelity assertion.

### Acceptance still open
No screenshot was available for manual inspection when this PR was created. Compare each capture against the references; mark each site pass, defect or obscured, and do not claim a final visual pass until the images have been inspected. Prior RL09 CI confirms short uphill and downhill movement on six flights, not continuous station access. Prioritize confirmed footbridge architectural gaps and the covered entrance before declaring the railway finished.

## RL11 — Station footbridge superstructures
- Central west (32485831): concrete-panelled sides, regular panel joints and flat roof, following Historic England's Grade II description: https://historicengland.org.uk/listing/the-list/list-entry/1495589.
- Central east (32485833): distinct open steel-panelled crossing near New North Road; retain existing access tags and corrected deck geometry. Reference: https://www.chiark.greenend.org.uk/~owend/I/R/stnpages/exetercentral.html.
- St Davids north and south (215482624, 215482627): repeated lattice cross-bracing, glazing and covered roof form, based on https://kentrail.uk/exeter_st_davids_4.htm and https://www.chiark.greenend.org.uk/~owend/I/R/stnpages/exeterstdavids.html.

New side meshes are generated only along the existing physical parapet segments, including RL08's stair openings. Roofs follow the original mitered deck outline at pedestrian headroom above the deck and use the existing camera cutaway. No new support foundations or changes to railway/bridge heights, path widths or access tags. Existing RL05 clearance and RL09 movement checks remain. Architecture proportions, colours and roof pitches are inferred, not surveyed. Lift tower footprints are not independently mapped in the bundled data; do not invent their placement across narrow platforms. Tower placement, covered entrance 215482630, canopy-to-bridge junctions and actual visual comparison remain outstanding.

## RL12 — Covered station access and canopy junctions
St Davids mapped covered steps 215482630 connect the south bridge 215482627 to platform access footway 421631844 through station footprint 28602973. Preserve both mapped bends, with two rising flights and a level turning landing. Three individual sloped/horizontal clearance prisms open the building mesh and provide level-aware pedestrian collision exemptions; the old generic unrestricted tunnel exemption is disabled for this particular way. The existing browser test now requires short bidirectional progress for seven routes, sampling the straight outer flights of the switchback. This does not establish an end-to-end traversal around its corners. Trim intersecting canopy sheet/fascia triangles against the pedestrian/bridge clearance prisms, and exclude conflicting support columns. No train or bridge alignment/elevation changes. The switchback elevations and width are inferred from existing mapped endpoints, not measured. Lift towers are not independently mapped in the supplied footprint data; no guessed towers have been placed. Actual tower positioning and full station route and screenshot verification remain outstanding.

RL12 initial CI exposed a rejected covered stair. The south footbridge DSM samples are 18.32, 17.87 and 23.64 m AOD; the last coincides with the adjacent station's approximately 23.8 m roof. Correct only that anomalous return, extrapolating the adjacent measured deck slope with a 3% bound, then rerun the existing full-width train headroom and approach grade solvers. This is an inferred deck elevation correction, not a new measured survey. All seven movement checks remain required.

## RL13 — Continuous station route verification
The RL09–RL12 browser checks proved only brief movement on portions of each flight. Add a continuous production-player traversal from the mapped lower landing through every tread midpoint and both switchback turns, over the shared upper junction to a point 1.5 m along the connected bridge (or 75% of the adjacent segment if shorter), then perform an independent reverse journey. The player is positioned only at the starting point of each direction; every other position and elevation must be reached with normal tank-control locomotion, collision and surface sampling. Record the first blocked waypoint, actual and target position/elevation, distance, completed waypoints and movement ticks. All fourteen directions must pass. This verifies mapped staircase routes, not arbitrary entrances, every platform approach, NPC routing, or the entirety of the footbridge network. No production geometry change is included in the first diagnostic PR; failures are intended to identify actual remaining obstructions, not be silently waived. Screenshot inspection remains separate.

RL13 first run: all short movement probes pass; fourteen continuous attempts stop, predominantly where transverse stair handrails intrude onto the bridge walking lane. Trim stair handrail segments at connected deck elevations and adjoining switchback legs. Keep all fourteen full-route assertions, and include nearby physical parapets and solid features in any subsequent failure report. Other obstructions may remain.


## RL14 — Visual evidence review and station close-ups
Reviewed all nine PNGs from the successful RL13 run 47717552948 (artifact 16015973423, commit 24662da). All fourteen continuous stair journeys passed in that run. Visual inspection is separate from movement testing.

| Capture | Finding | Disposition |
| --- | --- | --- |
| Central station | Overhead view shows station and road arrangement; roof and framing obscure the stair-to-deck connections. | Close-up required |
| St Davids station | Platform and two bridge outlines visible, but stair junctions and covered entrance are too small to judge. | Close-up required |
| New North Road | Road and separate pedestrian crossing visible in plan; masonry arches and clearance cannot be assessed from above. | Oblique review required |
| St Davids tunnel 1 | Green terrain-like surface appears inside the dark opening; approach ballast looks stepped. | Defect candidate |
| St Davids tunnel 2 | Dark opening visible; approach track/ballast shows an abrupt transition. | Defect candidate |
| Blackboy tunnel 3 | Green terrain-like surface appears across the lower opening. | Defect candidate |
| Blackboy tunnel 4 | Similar green surface across the opening and stepped approach. | Defect candidate |
| Depot | Roof footprints and track approaches visible; roof obscures interior clearance. | Obscured |
| Wash | Roof/structure visible from above; train-through clearance not visually demonstrated. | Obscured |

These are observations of the rendered game captures, not a completed side-by-side photo comparison. Investigate tunnel terrain masking and rail continuity next; do not change mapped alignment or remove buildings simply to improve screenshots. Lift tower positions remain unverified.

Add fourteen oblique station close-ups at the actual lower and upper endpoints of all seven generated stair routes, with camera heights relative to the route elevation. Preserve the original nine captures and all movement assertions. These 23 images use the existing browser and artifact workflow. Close-ups may still be obscured by roofs/buildings; review the actual PNGs before claiming a visual pass. No production geometry changes in this evidence pass.


## RL15 — Graded tunnel throats and approach continuity
RL14 images show apparent terrain intrusion at three mouths and abrupt ballast transitions. Replace the mean-height excavation floor with a conservative per-track graded floor and one terrain-cell interpolation margin. Match outward grades from connected exposed rail ends when available. Draw exposed approach ballast from the existing mapped track segments, suppress overlapping ground paint there, and draw the short buried strip only inside the mouth. Avoid treating these cutting approaches as raised viaducts with redundant parapets and stepped support walls. Preserve the original rail alignment, rail heights and bridge geometry. Add targeted grade and matching tests and retain all fourteen station journeys and the existing visual capture workflow. Actual post-change screenshots need inspection; this is an inferred correction, not a surveyed tunnel reconstruction. Approach matching beyond the immediate portal corridor and the hill surface around the excavation remain subject to visual review.


## RL16 — Post-RL15 visual verification
Inspected all 23 screenshots from run 47718578141, artifact 16016492102 (RL15 head ea6a6e2). Compared the four portal images directly to RL13 run 47717552948 with the same camera positions.

| Fixture | Observed result | Outstanding |
| --- | --- | --- |
| Blackboy 3 and 4 | Green blockage gone; approach ballast and both tracks visually continuous in the captured view. | Portal material and geometry still approximate. |
| St David's 1 | Green blockage gone; both tracks reach the mouth. | Newly visible steep terrain cuts around buildings behind the portal; track floor steps visible inside. |
| St David's 2 | Much improved ballast continuity; no green blockage in either capture. | Right track has a conspicuous vertical transition near the mouth; investigate shared rail endpoints and render geometry without altering surveyed plan alignment. |
| Central stairs 49401194/49401195 | Lower views show the stair flights; upper views are obscured by nearby facade. | Route-level junction view needed. |
| St Davids stairs 215482621/215482632/546542388/546542389 | Lower flights and upper bridge junctions visible; canopy columns overlap some stairs in the camera projection. | Check actual column clearance and approach paths; overlap in a projection does not prove a collision. |
| Covered stair 215482630 | Lower flight visible; upper view blocked by canopy roof. | Route-level junction view needed. |
| New North Road, depot, wash | Overviews show mapped geometry but not underside or interior clearances. | Oblique views and subsequent inspection required. |

All fourteen continuous station routes passed RL15 CI. No evidence here establishes lift tower locations or full photographic fidelity. Add seven pedestrian-height junction captures from mapped tread centres and three oblique structure views while retaining the prior 23 captures, all assertions and the existing workflow. No production geometry changes in RL16. Prioritize remaining tunnel track elevation transitions and building-side terrain cuts in RL17; verify new station/structure views before further architectural changes.
