# Landmark accuracy — pass 01

Five individually identified buildings use original procedural geometry and pixel artwork, keyed by exact OpenStreetMap building ID. Existing cathedral parts are unchanged. Footprints, base levels and recorded main roof profiles are retained; decorative relief, columns, finials and other small details are approximations, not surveyed measurements.

| OSM ID | Landmark | Reference features |
| --- | --- | --- |
| way/287278414 | Guildhall | High Street projecting portico, four granite piers, three arches, mullioned windows and balustrade |
| way/191449778 | Royal Albert Memorial Museum | Red Heavitree stone, pale dressings, Venetian Gothic arched windows, pilasters and pinnacles |
| way/200071228 | Custom House | Brick, pale quoins, arched lower windows, blue entrance, central pediment and slate hip roof |
| way/106662226 | St Pancras | Red-brown rubble stone, pitched roof and single west-gable bellcote |
| way/1130957989 | Miles Clock Tower | Red stone and pale limestone dressings, four clock faces and corner columns |

Sources consulted:
- Historic England, Guildhall: https://historicengland.org.uk/listing/the-list/list-entry/1103905
- Guildhall photographic reference: https://commons.wikimedia.org/wiki/File:Exeter_-_High_Street,_Guildhall.jpg
- Historic England, RAMM: https://historicengland.org.uk/listing/the-list/list-entry/1267392
- RAMM visitor photograph: https://www.visitexeter.com/things-to-do/royal-albert-memorial-museum-and-art-gallery-ramm-p265663
- Historic England, Custom House: https://historicengland.org.uk/listing/the-list/list-entry/1223038
- Custom House photograph: https://commons.wikimedia.org/wiki/File:Old_Custom_House_Exeter-3_com.jpg
- Historic England, St Pancras: https://historicengland.org.uk/listing/the-list/list-entry/1222964
- Parish description: https://www.parishofcentralexeter.co.uk/history-and-architecture-st-pancras-church/
- Historic England, Jubilee Clock Tower: https://historicengland.org.uk/listing/the-list/list-entry/1267391
- Clock tower materials and faces: https://www.exetermemories.co.uk/em/_art/clocktower.php

No source photograph is bundled. The models are stylised interpretations, not exact reconstructions. The clock tower lacks a measured roof/top in the current elevation dataset; the existing level-based height estimate remains. The main roof geometry uses the existing map/height data; additions can extend above roof edges. Live visual inspection, particularly from the overhead camera, remains necessary. Next: railway stations, named churches and college buildings; separately import shop-level POIs and names.

## Pass 02

- St Davids station (way/28602973): pale sandstone, long parapet, windows, entrance canopy and station lettering. Reference: https://www.networkrailmediacentre.co.uk/resources/0boj4-b1qh1-qvlmq-nds9d-3tnzo
- Central station (way/28602910): red brick, Portland stone bands, arched doors and restored square cupola. Reference: https://historicengland.org.uk/listing/the-list/list-entry/1495589 and https://www.geograph.org.uk/photo/1363941
- St David's Church (way/1346430261): grey limestone and separate north-east tower, paired louvred openings and buttresses. Reference: https://historicengland.org.uk/listing/the-list/list-entry/1267226
- St Mary Steps (way/177964268): red stone, south-west tower, crenellation and Matthew the Miller clock motif. Reference: https://historicengland.org.uk/listing/the-list/list-entry/1224263 and https://exetercivicsociety.org.uk/about-us/exeter-history/the-matthew-the-miller-clock/
- Hele Building (way/202550311): teal metal cladding, white upper walls, window bands and sunshade detail. Reference: https://www.geograph.org.uk/photo/371960 and https://www.geograph.org.uk/photo/3701201

Tower placement and lower nave heights are reference-informed estimates within mapped footprints; survey maximum is retained for tower tops. Station canopy and cupola dimensions and frontage alignment are approximations, and the campus is not a full reconstruction. Older photographic references may not show recent alterations. Visual validation is outstanding.

## Pass 03 — named retail frontage

The bundled snapshot identifies Marks & Spencer, Tesco Express, Bang & Olufsen, Mol's Coffee House, Sainsbury's, Aldi, Waitrose, Poundland and numerous named pubs and cafés. Exact building IDs and contained mapped POIs receive individual text signage, category-aware pixel windows and street-facing sloping fascias. Multi-unit frontages are estimated; no shop is assigned using name/address proximity alone. The atlas is shared across chunks to avoid a draw call or texture per business.

Initial `retail.geojson` contains 42 existing mapped nightlife point records, not a newly downloaded shop census. `npm run map:retail` imports additional named retail nodes from `.cache/exeter-osm.json` (created by `npm run map:fetch`); upper-floor-only nodes are excluded. The raw OSM API was inaccessible during implementation, so unmapped High Street shops remain generic. Current tenancy and brand colours are not surveyed; artwork is approximate. Real frontage dimensions and sign visibility still require a live visual check.

## Pass 04 — Cathedral Quarter

Five additional exact mapped building IDs receive original landmark models: Mol's Coffee House (way/287694614), Devon and Exeter Institution (way/287694283), St Martin's (way/177964266), St Stephen's (way/50365318), and St Petrock's (way/1029023092). Mol's has black-and-white bay windows, gallery and stepped approximation of the curved gable. The Institution has three approximate domed roof lanterns. The churches have individual masonry palettes, window patterns, and estimated tower details. St Martin's has a plain parapet; St Stephen's and St Petrock's have battlements, with an octagonal detail on St Petrock's. Footprints are unchanged. Tower and lantern positions and dimensions are approximate; no photogrammetric measurements or new survey data are claimed. Existing street collisions are unchanged, including the covered passage at St Stephen's; it is not reconstructed in this pass. No photo textures are included.

References:
- Cathedral and surrounding roofscape: https://www.gettyimages.com/ (aerial photograph by Thomas Faull; visual context only)
- Mol's: https://historicengland.org.uk/listing/the-list/list-entry/1104060
- Mol's and St Martin's photograph: https://www.visitchurches.org.uk/visit/our-churches/exeter
- Institution roof lanterns: https://devonandexeterinstitution.org/light-on-the-green-appeal-launch/
- St Stephen's: https://historicengland.org.uk/listing/the-list/list-entry/1170488
- St Petrock's: https://historicengland.org.uk/listing/the-list/list-entry/1333409

Visual inspection from the live game camera is outstanding. This pass is not a full High Street roof-by-roof reconstruction; the Royal Clarence redevelopment is excluded pending current references.

## Pass 05 — Princesshay and Guildhall shopping quarter

Four separate mapped Princesshay blocks (way/41713684, way/167238710, way/167238730, way/177199546), two Guildhall retail blocks (way/7972912, way/286628688), and the existing Guildhall car park outline (way/522644781) receive separate colour palettes, glazing, parapets and roof surfaces. The civic Guildhall retains its historic model. Recorded roof profiles and heights take precedence; flat roofs are the fallback for these specific modern complexes. Representative skylights/service structures are kept within mapped roof footprints. Car park markings are illustrative and do not introduce parking or driving mechanics. Existing named retail signage remains enabled on the shopping blocks.

Visual sources (reference only; no photographs are bundled):
- Aerial roofscape: https://webbaviation.co.uk/aerial/picture.php?/3392/categories
- Princesshay architecture and rooftop homes: https://www.chapmantaylor.com/projects/princesshay
- White, brick and glazed facades: https://panterhudspith.com/project/princesshay/
- Curved terracotta and covered street: https://www.cbre.co.uk/insights/case-studies/princesshay-exeter
- Guildhall entrance and historic Higher Market context: https://www.socotecbuildingcontrol.co.uk/case-studies/exeter-guildhall-shopping-centre
- Centre layout: https://guildhallshoppingexeter.co.uk/centre-information/

The exact roof terrace, plant, and skylight positions are not surveyed; this is a stylised first pass, not photogrammetry. The glass canopy spanning the pedestrian street and detailed Higher Market portico are not yet modelled, pending alignment and live visual validation. Guildhall's High Street glass entrance is interpreted from historical photographs; current repairs and appearance are not verified. No new tenants are invented, and no streets, terrain or collision shapes are changed.

## Pass 06 — Fore Street and South Street

Six existing OSM footprints receive bespoke models: Tuckers Hall (way/283406587), St Nicholas Priory (way/281565583), St Mary Arches (way/177964269), St Olave's (way/177964270), Sacred Heart (way/50362877), and Exeter Corn Exchange (way/278216115). Tuckers Hall uses the photographed red sandstone four-bay Gothic frontage; the Priory uses sparse windows and an approximate polygonal turret. The churches use individual palettes, window motifs and tower parapets: St Mary Arches has plain parapet corner balls and a clock motif, St Olave's has battlements, and Sacred Heart has paired bell openings and a plain parapet (no spire was built). The Corn Exchange uses a modernist glazed concrete-and-brick facade and retains mapped retail signage. Existing height inputs and mapped footprint boundaries are retained; tower dimensions and positions are approximate, and nave profiles are stylised rather than measured. Current Corn Exchange repair appearance is not verified. No photos are bundled.

References:
- Fore Street aerial and South Street aerial: Thomas Faull, Getty Images, August 1 2023 and January 15 2024 (visual context only).
- Tuckers Hall: https://historicengland.org.uk/listing/the-list/list-entry/1103965 and https://www.geograph.org.uk/photo/213538
- Priory: https://historicengland.org.uk/listing/the-list/list-entry/1239752 and https://nicholaspriory.com/
- St Mary Arches: https://historicengland.org.uk/listing/the-list/list-entry/1239677
- St Olave's: https://historicengland.org.uk/listing/the-list/list-entry/1103969
- Sacred Heart: https://historicengland.org.uk/listing/the-list/list-entry/1223756 and https://taking-stock.org.uk/building/exeter-sacred-heart/
- Corn Exchange: https://www.gethinthomas.blog/post/exeter-photo-walk-5

Live visual checks and the detailed street-by-street roof and tenant survey remain outstanding. No navigation, terrain, collision or gameplay changes.

## Pass 07 — Sidwell Street

Four mapped outlines receive individual models: John Lewis (way/1024956472, retail outline at Paris Street/Sidwell Street corner), St Sidwell’s Point (way/923930861), Sidwell Street Methodist Church (way/83891471, church outline), and the adjacent retail block (way/39537875). John Lewis uses pale cladding, glazing and vertical mullions along its existing curved perimeter; St Sidwell’s Point uses broad dark-blue glazing bands and pale panels. The Methodist chapel uses an approximate arched frontage. The adjacent retail block retains mapped shop signs and uses illustrative upper windows; no new tenant names are assigned.

References (not bundled):
- https://www.howells.uk/projects/john-lewis-exeter
- https://www.geograph.org.uk/photo/3840142
- https://www.swegon.com/uk/references-and-insights/references/other-properties/st-sidwells-point-leisure-centre/
- https://historicengland.org.uk/listing/the-list/list-entry/1224385
- https://sidwellstreetmethodist.org.uk/about-us/tour-of-the-church/

The shop outline is not a surveyed multipart model; separate tower and lower entrance heights remain to be resolved. Signage and repeated glazing are stylised. St Sidwell’s former parish church/community centre is distinct from the Methodist chapel and is not reconstructed here because its exact outline has not been established. Full shop-by-shop survey and live visual checks remain outstanding. Existing footprint, surveyed height inputs, terrain and collisions are unchanged.

## Pass 07B — corrected identities and stepped roof

Supersedes the identity assignments in Pass 07: the John Lewis complex is way/39537875 (39.93 m footprint-wide LIDAR maximum above reference ground); way/1024956472 is adjacent retail and no longer displays John Lewis lettering. The four-storey entrance podium uses an approximate 48% of the full height, with an inset upper tower capped at the recorded maximum; its dimensions and orientation are estimates. The tower rectangle is fitted inside the mapped footprint. St Sidwell’s Community Centre (way/83891471) replaces the incorrectly named Methodist model, with buff masonry, narrow arched windows and copper roof material. The separate open-frame bell structure is not modelled pending location verification; no solid bell tower is invented. The actual Methodist chapel is left unmodified pending exact outline confirmation. References: https://www.howells.uk/projects/john-lewis-exeter ; https://www.soultsretailview.co.uk/2011/09/13/as-stratford-city-opens-i-check-out-john-lewiss-answers-to-the-lack-of-other-new-schemes/ ; https://stsidwells.org.uk/who-we-are ; https://www.geograph.org.uk/photo/1366112 ; https://www.geograph.org.uk/photo/8288103 . No collision or map data changes. Live validation remains necessary.

## Pass 07C — belfry and tower details

The freestanding St Sidwell’s bell frame uses the subject geotag from A J Paxton’s photograph taken 10 August 2024 (https://www.geograph.org.uk/photo/8288103, SX 92446 93046). Four tapered steel legs, horizontal braces, raised timber slats and a lathed bell reproduce its silhouette. Dimensions are estimated and the base follows terrain; no collision change is made. John Lewis gains upper tower vertical mullions based on the architect’s reference (https://www.howells.uk/projects/john-lewis-exeter). Existing tower height and footprint fit remain unchanged. No photographs are bundled. Live camera inspection has not been performed.

## Pass 08 — Quayside and Haven Banks

Four existing mapped footprints receive bespoke geometry and original pixel artwork: The Prospect Inn (way/200071239), Exeter Quay Antiques (way/131430159), Quay Climbing Centre/former electricity works (way/193688745), and the adjacent historic warehouse range (way/200071256). The Prospect uses cream render and gold lettering; the antiques centre uses red brick, dark-blue loading doors and a slate roof; the former electricity works uses brick with pale stone dressings, arched windows and a raised entrance motif; the warehouse range uses masonry, repeated arched windows and pale trim. Existing measured height inputs, mapped roof shapes where supported, footprint boundaries and retail signs remain in place. The detailed multi-roof layout of the electricity works (OSM roof:shape=many), individual warehouse subdivisions and exact frontage bay counts are not surveyed; geometry is a stylised approximation. No new roads, collision shapes or photographs are added.

References (visual and historical):
- https://www.exetermemories.co.uk/em/_pubs/prospect.php
- https://www.exeterquayantiques.co.uk/riverside-cafe
- https://www.exeterquayantiques.co.uk/about
- https://www.quaykineticsphysio.co.uk/physio-quay-climbing-centre-exeter
- https://www.exeterquay.org/businesses/quay-climbing-centre
- https://exetercustomhouse.org.uk/about/
- https://www.brittany-ferries.fr/destinations/angleterre/exeter

Live camera validation, open-sided transit shed, Cricklepit Mill and the modern outdoor education centre remain separate work. Existing CI workflow unchanged.
