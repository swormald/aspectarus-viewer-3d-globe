import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { appendSurfaceVertex, surfaceOverlayAltitude } from './surface-geometry.js';

const tileJsonUrl = 'https://tiles.openfreemap.org/planet/latest';
const roadClasses = new Set(['motorway', 'trunk', 'primary', 'secondary']);

async function fetchTile(template, { x, y, zoom }) {
  const url = template.replace('{z}', zoom).replace('{x}', x).replace('{y}', y);
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Road tile returned ${response.status}`);
  const { transportation, place } = new VectorTile(new PbfReader(await response.arrayBuffer())).layers;

  const opacity = Math.min(0.76, 0.22 + Math.max(0, zoom - 7) * 0.08);
  const roads = [];
  for (let index = 0; index < (transportation?.length ?? 0); index++) {
    const feature = transportation.feature(index);
    const roadClass = feature.properties.class;
    if (feature.type !== 2 || !roadClasses.has(roadClass)) continue;
    if (roadClass === 'primary' && zoom < 9) continue;
    if (roadClass === 'secondary' && zoom < 11) continue;
    const { geometry } = feature.toGeoJSON(x, y, zoom);
    const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
    const alpha = roadClass === 'secondary' ? opacity * 0.58 : opacity;
    for (const coordinates of lines) {
      if (coordinates.length > 1) roads.push({ coordinates, alpha });
    }
  }
  const places = [];
  for (let index = 0; index < (place?.length ?? 0); index++) {
    const feature = place.feature(index);
    const placeClass = feature.properties.class;
    const isCity = placeClass === 'city';
    const isTown = placeClass === 'town';
    const isLocal = placeClass === 'village' || placeClass === 'suburb';
    const placeName = feature.properties['name:en'] || feature.properties.name;
    if (feature.type !== 1 || !placeName || !(isCity || (zoom >= 9 && isTown) || (zoom >= 12 && isLocal))) continue;
    const { geometry } = feature.toGeoJSON(x, y, zoom);
    if (geometry.type !== 'Point') continue;
    const [lng, lat] = geometry.coordinates;
    places.push({ placeName, lat, lng, isCity, rank: isCity ? 0 : isTown ? 1 : 2 });
  }
  return { roads, places };
}

function selectPlaces(places, view) {
  const longitudeScale = Math.cos(view.lat * Math.PI / 180);
  const offset = (a, b) => Math.hypot(a.lat - b.lat, (((a.lng - b.lng + 540) % 360) - 180) * longitudeScale);
  places.sort((a, b) => a.rank - b.rank || offset(a, view) - offset(b, view));

  const selected = [];
  for (const place of places) {
    if (selected.some(existing => offset(existing, place) < view.altitude * 9)) continue;
    selected.push(place);
    if (selected.length === 24) break;
  }
  return selected;
}

function packRoadGeometry(roads, radius) {
  const positions = [];
  const colors = [];
  for (const { coordinates, alpha } of roads) {
    const opacity = Math.round(alpha * 255);
    for (let i = 1; i < coordinates.length; i++) {
      const [fromLng, fromLat] = coordinates[i - 1];
      const [lng, lat] = coordinates[i];
      const dx = lng - fromLng;
      const dy = lat - fromLat;
      // Subdivide long segments so their chords follow the globe's surface.
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.3));
      for (let step = 0; step < steps; step++) {
        const start = step / steps;
        const end = (step + 1) / steps;
        appendSurfaceVertex(positions, fromLng + dx * start, fromLat + dy * start, radius);
        appendSurfaceVertex(positions, fromLng + dx * end, fromLat + dy * end, radius);
        colors.push(255, 255, 255, opacity, 255, 255, 255, opacity);
      }
    }
  }
  return { positions: new Float32Array(positions), colors: new Uint8Array(colors) };
}

const cache = new Map();
let template;
let latestKey = '';

self.onmessage = async ({ data: { key, tiles, view, globeRadius } }) => {
  latestKey = key;
  if (!tiles) return;
  try {
    if (!template) {
      const response = await fetch(tileJsonUrl, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`Road catalog returned ${response.status}`);
      template = (await response.json()).tiles[0];
    }
    if (latestKey !== key) return;

    const results = await Promise.allSettled(tiles.map(tile => {
      const tileKey = `${tile.zoom}/${tile.x}/${tile.y}`;
      if (!cache.has(tileKey)) {
        if (cache.size >= 64) cache.delete(cache.keys().next().value);
        const request = fetchTile(template, tile);
        cache.set(tileKey, request);
        request.catch(() => {
          if (cache.get(tileKey) === request) cache.delete(tileKey);
        });
      }
      return cache.get(tileKey);
    }));
    if (latestKey !== key) return;
    const loaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
    const { positions, colors } = packRoadGeometry(
      loaded.flatMap(tile => tile.roads), globeRadius * (1 + surfaceOverlayAltitude));
    const places = selectPlaces(loaded.flatMap(tile => tile.places), view);
    self.postMessage({ key, positions, colors, places }, [positions.buffer, colors.buffer]);
  } catch {
    if (latestKey === key) self.postMessage({ key });
  }
};
