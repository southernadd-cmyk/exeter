# Third-party acknowledgements

| Component | Use | Licence / source |
| --- | --- | --- |
| OpenStreetMap contributors | Geographic data | ODbL 1.0 — https://www.openstreetmap.org/copyright |
| Three.js | WebGL rendering | MIT — https://github.com/mrdoob/three.js/blob/dev/LICENSE |
| Vite | Development and production build | MIT — https://github.com/vitejs/vite/blob/main/LICENSE |
| osmtogeojson | OSM data conversion during preparation | MIT — https://github.com/tyrasd/osmtogeojson/blob/gh-pages/LICENSE |

The production build includes the full Three.js licence and map attribution in `third-party-licences.txt`, copied from `public/third-party-licences.txt`. The ground, roof, tree and player textures, interface pixel sprites and High Water Pixel display alphabet are original artwork from this project. The bundled font can be rebuilt with `python scripts/build-ui-font.py` using fontTools; rebuilding the font is not required to run or build the game.
