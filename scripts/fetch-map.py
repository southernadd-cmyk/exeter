"""Download a modest, cached Exeter snapshot from the OSM bounding-box API.

One request at a time; never called by the game, CI or deployment.
The output is OpenStreetMap data under ODbL 1.0.
"""
import hashlib
import json
import pathlib
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / '.cache'
CACHE.mkdir(exist_ok=True)
# A small margin keeps roads and polygons intact at the playable boundary.
WEST, SOUTH, EAST, NORTH = -3.563, 50.705, -3.507, 50.740
elements = {}
sources = []
for row in range(3):
    for col in range(3):
        bbox = [WEST + (EAST-WEST)*col/3, SOUTH + (NORTH-SOUTH)*row/3,
                WEST + (EAST-WEST)*(col+1)/3, SOUTH + (NORTH-SOUTH)*(row+1)/3]
        bbox_string = ','.join(f'{n:.7f}' for n in bbox)
        url = 'https://www.openstreetmap.org/api/0.6/map.json?bbox=' + bbox_string
        path = CACHE / f'osm-{row}-{col}.json'
        if not path.exists():
            print(f'Downloading tile {row*3+col+1}/9: {bbox_string}', flush=True)
            request = urllib.request.Request(url, headers={'User-Agent': 'Exeter-Walkable-Map/0.1 (https://github.com/southernadd-cmyk/exeter)'})
            for attempt in range(3):
                try:
                    with urllib.request.urlopen(request, timeout=90) as response:
                        payload = response.read()
                    data = json.loads(payload)
                    if not isinstance(data.get('elements'), list):
                        raise ValueError('Missing OSM elements; refusing to cache response')
                    path.write_bytes(payload)
                    break
                except (urllib.error.URLError, TimeoutError) as error:
                    if attempt == 2:
                        raise
                    print(f'Retrying tile: {error}', flush=True)
                    time.sleep(3 * (attempt + 1))
            time.sleep(1)
        payload = path.read_bytes()
        data = json.loads(payload)
        for element in data['elements']:
            key = f"{element['type']}/{element['id']}"
            if key not in elements or element.get('version', 0) > elements[key].get('version', 0):
                elements[key] = element
        sources.append({'url': url, 'sha256': hashlib.sha256(payload).hexdigest(), 'bytes': len(payload), 'retrievedAt': datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat()})
        print(f"Tile {row*3+col+1}/9: {len(data['elements']):,} elements", flush=True)

def rendered_relation(tags):
    return (tags.get('building') or tags.get('natural') in ['water', 'wood', 'grassland']
            or tags.get('landuse') in ['grass', 'meadow', 'recreation_ground', 'village_green', 'allotments', 'cemetery', 'forest', 'reservoir']
            or tags.get('leisure') in ['park', 'garden', 'pitch', 'playground']
            or tags.get('amenity') == 'parking' or tags.get('highway') == 'pedestrian')

# Bounding-box responses include references to outlying members without those
# members' geometry. Retrieve complete source relations instead of closing a
# partial river or building polygon across an invented line.
relations = [e for e in elements.values() if e['type'] == 'relation'
             and e.get('tags', {}).get('type') == 'multipolygon'
             and rendered_relation(e.get('tags', {}))
             and any(f"{m['type']}/{m['ref']}" not in elements for m in e.get('members', []))]
for relation in relations:
    relation_id = relation['id']
    url = f'https://www.openstreetmap.org/api/0.6/relation/{relation_id}/full.json'
    path = CACHE / f'relation-{relation_id}.json'
    if not path.exists():
        print(f'Completing source relation {relation_id}', flush=True)
        request = urllib.request.Request(url, headers={'User-Agent': 'Exeter-Walkable-Map/0.1 (https://github.com/southernadd-cmyk/exeter)'})
        with urllib.request.urlopen(request, timeout=90) as response:
            path.write_bytes(response.read())
        time.sleep(1)
    payload = path.read_bytes()
    for element in json.loads(payload)['elements']:
        elements[f"{element['type']}/{element['id']}"] = element
    sources.append({'url': url, 'sha256': hashlib.sha256(payload).hexdigest(), 'bytes': len(payload), 'retrievedAt': datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat()})

result = {'version': 0.6, 'generator': 'Exeter snapshot collector', 'elements': list(elements.values())}
(CACHE / 'exeter-osm.json').write_text(json.dumps(result, separators=(',', ':')), encoding='utf-8')
(CACHE / 'sources.json').write_text(json.dumps({'retrievedAt': max(s['retrievedAt'] for s in sources), 'sources': sources}, indent=2), encoding='utf-8')
print(f'Saved {len(elements):,} unique OSM elements.', flush=True)
