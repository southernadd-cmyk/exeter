# Exeter v0.1.1 reference notes

Positions and outlines come from the included OpenStreetMap snapshot. Photographs inform original, stylised details; no aerial tiles, Street View imagery or third-party game artwork are shipped. This pass does not make every building or tree photographically exact.

## College start and named buildings

The default start is on mapped footway `way/1141821339` outside the Hele Building (`way/202550311`) on Hele Road, at approximately **50.727866, −3.538461**. Its position is checked against collisions; it is separate from the road centreline. The pause menu returns here.

[Exeter College’s Hele Road site information](https://exe-coll.ac.uk/about/sites/hele-road/) identifies the Hele and Tower buildings. The [University of Exeter campus map](https://www.exeter.ac.uk/v8media/aboutus/visitus/streatham-campus-map.pdf) and [campus tour](https://www.exeter.ac.uk/our-campuses/streatham-campus/self-guided-tour/) inform classification of named university buildings. The 209 searchable locations retain OSM IDs and geometry. School/campus boundaries and individual buildings are separate entries where separately mapped; this is not a count of institutions or proof a business remains open.

## Cathedral

The detail layer includes 20 parts from building `relation/12567366`, plus 17 mapped building parts inside Cathedral outline `way/28230540`. Association is recorded for each component. Heights, minimum heights, roof shapes and recorded roof rises are retained. The renderer constructs roof planes from these tags; ridges, textures and small surface details remain visual interpretations.

The [Cathedral’s own history](https://www.exeter-cathedral.org.uk/interpretation/pulpitum-01/) confirms its two Norman transept towers and absence of a central tower. This pass retains that distinctive arrangement. The original ground footprint still defines collision.

## Parks, gates and statues

Grass, woodland, paths, riverbanks and individual trees retain their mapped positions. Woodland canopy texture represents a mapped wooded area, without claiming surveyed positions for extra individual trees. Mapped gates have open leaves and solid posts. Two Northernhay entrances have distinct profiles based on these photographs:

| Entrance                                | Reference photograph                                                                                                                                                      | Photographer / licence     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Northernhay Place, gate `node/34920980` | [Gates to Northernhay Gardens (9241)](<https://commons.wikimedia.org/wiki/File:Gates_to_Northernhay_Gardens_(9241).jpg>)                                                  | Nilfanion / CC BY-SA 4.0   |
| Queen Street, gate `node/34920973`      | [Lodge and gates off Queen Street](https://commons.wikimedia.org/wiki/File:Northernhay_Gardens,_lodge_and_gates_off_Queen_Street,_Exeter_-_geograph.org.uk_-_4113480.jpg) | Robin Stott / CC BY-SA 2.0 |

The former has an arched iron span and lamp; the latter has masonry piers without that span. Model dimensions and materials are approximate. Photographs are reference material, not distributed game assets.

Seven named statues/memorials have stylised plinths and figures at their mapped points: Exeter War Memorial, Redvers Buller, John Dinham, The Deerstalker, Stafford Northcote, Sir Thomas Dyke Acland and the 11th Earl of Devon. Their silhouettes differ, but pose, orientation and dimensions are not surveyed reconstructions. Other mapped artworks appear as named locations without speculative statue models.

[Historic England’s Northernhay listing](https://historicengland.org.uk/listing/the-list/list-entry/1001631), [entrance listing](https://historicengland.org.uk/listing/the-list/list-entry/1222755) and [War Memorial listing](https://historicengland.org.uk/listing/the-list/list-entry/1420669) provide further site references.

## Railway surface correction

The railway alignment was checked against the [National Rail local-area map](https://assets.nationalrail.co.uk/e8xgegruud3g/5DUppNIXwNTzbpWAmknhfd/a2e9f9df9127cefc1c318fbce3308cdf/Exeter_St_Davids__EXD_.pdf). All 131 imported railway geometries were also compared with the cached source ways: their rounded geographic coordinates match.

The fault was in drawing order. The original renderer painted every railway over every road, including bridges, and drew tunnel sections on the surface. The game, atlas and minimap now share a transport layer order. Queen Street and New North Road cross above the Central tracks; the railway remains above Bonhay Road and Cowick Street at their mapped bridges. Seven mapped tunnel/covered railway sections are omitted from the visible surface, including St David’s and Blackboy tunnels. Their coordinates remain in the source database.

[Railway checks](railway-checks.json) record the real source IDs, crossing coordinates, rendered ground samples, atlas checks and tunnel comparison. The scene still uses flat terrain: this corrects surface visibility and crossing order, without modelling the depth of cuttings or tunnel interiors.

## High Water · v0.2

The flooded city is the default game. Its water surface is 12 feet (3.6576 metres) above the existing flat game ground. This is a fictional uniform-depth flood: real Exeter terrain elevations and water-flow simulation are not included. All horizontal source geometry is retained.

The rowing boat uses a hull clearance shape along its full length, rather than the old character's point clearance. Open water, submerged fences and low objects are traversable. Building collision heights use the same calculation as the renderer, with a small keel allowance. Tree trunks, the War Memorial's tall central section and the protruding Northernhay arch remain obstacles. The atlas finds clear launch positions for the hull.

The rower, hull and oars are original low-polygon geometry. Water ripples and the wake are animated by the renderer. Tree crowns use estimated heights when source heights are absent. The walking sprite is replaced by a seated rower, and controls, menus and map colours follow the boat setting.

## Roof appearance in v0.3

Additional roof direction/orientation and building material/colour tags are taken from the existing cached OSM snapshot, joined by source ID in `building-tags.json`. The base geometry and snapshot are unchanged. Compass/numeric roof direction is the downhill slope, perpendicular to the gable ridge; across/along orientation is relative to the longer building edge. References: [OSM roof direction](https://wiki.openstreetmap.org/wiki/Key:roof:direction) and [roof orientation](https://wiki.openstreetmap.org/wiki/Key:roof:orientation). Unknown or unsupported forms use a stylised estimate. Window layouts, chimney/equipment placement and night illumination are original artwork, not surveyed details.

Clouds, weather, the sun/moon lighting and 24-minute clock are fictional game atmosphere. They do not use live weather or astronomical observations. The flood remains uniform over flat terrain.

## Player-built objects and salvage in v0.4

The college mooring, craftable boat/camp equipment, floating salvage and fish shoals are fictional gameplay objects, kept outside the source city geometry. Their generated locations are checked against the flood navigation geometry. The mooring has its own runtime collision boundary. Public atlas choices mark destinations; they no longer transport the boat between districts. The original mapped geography is unchanged.
