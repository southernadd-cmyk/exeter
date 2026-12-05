# Exeter map data

The files `public/data/exeter.geojson`, `public/data/exeter.geojson.gz`, `public/data/landmarks.geojson`, `public/data/places.geojson`, `public/data/building-tags.json`, `public/data/road-tags.json`, `public/data/junctions.json`, `public/data/restrictions.json`, `public/data/walls.geojson` and `public/data/platforms.geojson` contain a derived extraction of OpenStreetMap data and are distributed under the **Open Data Commons Open Database License (ODbL) 1.0**.

Map data © OpenStreetMap contributors.

- Source and attribution: https://www.openstreetmap.org/copyright
- Licence: https://opendatacommons.org/licenses/odbl/1-0/
- Licence text: https://opendatacommons.org/licenses/odbl/1-0/index.html

The base map and its gzip file represent the same database. The landmark, place and building appearance layers are additional extractions from the same snapshot. The appearance layer retains recorded material, colour and roof-direction tags by existing building ID; its parent hash links it to the unmodified base map. Their metadata records the original OSM element IDs, source request URLs, source response hashes and retrieval times. The import filters features and rounds geographic coordinates to seven decimal places. It does not reposition streets or buildings. Visual interpretations of missing dimensions and materials are made in the renderer, rather than written back as surveyed map measurements.

# Elevation data

`public/data/terrain.bin.gz` and `public/data/elevation.json` are derived from the Environment Agency **LIDAR Composite DTM 1m** and **LIDAR Composite Last Return DSM 1m** (2022), used under the **Open Government Licence v3.0**.

Contains Environment Agency information © Environment Agency and/or database right 2022. All rights reserved.

- Licence: https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/

The terrain grid is the bare-earth model resampled to 4 m. Building values are the ground level around each OSM footprint and the roof level measured inside it (surface model minus terrain). `scripts/fetch-elevation.mjs` rebuilds both files.

This data licence applies to the map database; it does not assert an ODbL licence over the game source code, user interface or original artwork. Third-party code retains its own licence.
