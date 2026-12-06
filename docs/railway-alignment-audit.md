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
