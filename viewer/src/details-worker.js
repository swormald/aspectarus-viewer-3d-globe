import { VectorTile } from '@mapbox/vector-tile';
import earcut, { flatten } from 'earcut';
import { PbfReader } from 'pbf';
import { appendSurfaceVertex, surfaceOverlayAltitude } from './surface-geometry.js';

const tileJsonUrl = 'https://tiles.openfreemap.org/planet/latest';
const roadClasses = new Set(['motorway', 'trunk', 'primary', 'secondary']);
const roadZoom = 6; // where roads and place names begin
const longestPiece = 0.3; // degrees

// Adds points to the long sides of a ring, so that it follows the globe's surface.
function splitRing(ring) {
  return ring.flatMap(([lng, lat], index) => {
    const [nextLng, nextLat] = ring[index + 1] ?? [lng, lat];
    const steps = Math.max(1, Math.ceil(Math.hypot(nextLng - lng, nextLat - lat) / longestPiece));
    return Array.from({ length: steps }, (_, step) => [lng + (nextLng - lng) * step / steps, lat + (nextLat - lat) * step / steps]);
  });
}

function tileBounds(x, y, zoom) {
  const lng = column => column / 2 ** zoom * 360 - 180;
  const lat = row => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / 2 ** zoom))) * 180 / Math.PI;
  return { west: lng(x), east: lng(x + 1), north: lat(y), south: lat(y + 1) };
}

// Water reaches past the edge of its tile, where its outline is only the cut.
function shoresOf(polygons, { west, east, north, south }) {
  const shores = [];
  for (const ring of polygons.flat()) {
    for (let i = 1; i < ring.length; i++) {
      const lng = (ring[i - 1][0] + ring[i][0]) / 2;
      const lat = (ring[i - 1][1] + ring[i][1]) / 2;
      if (lng >= west && lng <= east && lat >= south && lat <= north) shores.push([ring[i - 1], ring[i]]);
    }
  }
  return shores;
}

async function fetchTile(template, { x, y, zoom }) {
  const url = template.replace('{z}', zoom).replace('{x}', x).replace('{y}', y);
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Map tile returned ${response.status}`);
  const { water, boundary, transportation, place } = new VectorTile(new PbfReader(await response.arrayBuffer())).layers;

  const bounds = tileBounds(x, y, zoom);
  const { west, east, north, south } = bounds;
  const land = [[[[west, north], [east, north], [east, south], [west, south], [west, north]]]];
  const waters = [];
  for (let index = 0; index < (water?.length ?? 0); index++) {
    const feature = water.feature(index);
    if (feature.type !== 3 || feature.properties.class === 'swimming_pool' || feature.properties.brunnel === 'tunnel') continue;
    const { geometry } = feature.toGeoJSON(x, y, zoom);
    waters.push(...geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates);
  }
  const outlines = shoresOf(waters, bounds);
  const regions = [];
  for (let index = 0; index < (boundary?.length ?? 0); index++) {
    const feature = boundary.feature(index);
    const lines = { 2: outlines, 4: regions }[feature.properties.admin_level];
    if (!lines || feature.type !== 2 || feature.properties.maritime) continue;
    const { geometry } = feature.toGeoJSON(x, y, zoom);
    lines.push(...geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates);
  }
  const areas = { land, waters, outlines, regions, roads: [], places: [] };
  if (zoom < roadZoom) return areas;

  const opacity = Math.min(0.76, 0.22 + Math.max(0, zoom - 7) * 0.08);
  const { roads, places } = areas;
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
  return areas;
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

// Adds a line in pieces that are short enough to follow the globe's surface.
function addLine(coordinates, radius, positions, eachPiece) {
  for (let i = 1; i < coordinates.length; i++) {
    const [fromLng, fromLat] = coordinates[i - 1];
    const [lng, lat] = coordinates[i];
    const dx = lng - fromLng;
    const dy = lat - fromLat;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / longestPiece));
    for (let step = 0; step < steps; step++) {
      const start = step / steps;
      const end = (step + 1) / steps;
      appendSurfaceVertex(positions, fromLng + dx * start, fromLat + dy * start, radius);
      appendSurfaceVertex(positions, fromLng + dx * end, fromLat + dy * end, radius);
      eachPiece?.();
    }
  }
}

function packRoads(roads, radius) {
  const positions = [];
  const colors = [];
  for (const { coordinates, alpha } of roads) {
    const opacity = Math.round(alpha * 255);
    addLine(coordinates, radius, positions, () => colors.push(255, 255, 255, opacity, 255, 255, 255, opacity));
  }
  return { positions: new Float32Array(positions), colors: new Uint8Array(colors) };
}

function packLines(lines, radius) {
  const positions = [];
  for (const coordinates of lines) addLine(coordinates, radius, positions);
  return { positions: new Float32Array(positions) };
}

function packDashedLines(lines, radius) {
  const positions = [];
  const distances = [];
  for (const coordinates of lines) {
    let distance = 0;
    addLine(coordinates, radius, positions, () => {
      const [x1, y1, z1, x2, y2, z2] = positions.slice(-6);
      distances.push(distance, distance += Math.hypot(x2 - x1, y2 - y1, z2 - z1));
    });
  }
  return { positions: new Float32Array(positions), distances: new Float32Array(distances) };
}

function packAreas(polygons, radius) {
  const positions = [];
  for (const rings of polygons) {
    const { vertices, holes, dimensions } = flatten(rings.map(splitRing));
    for (const index of earcut(vertices, holes, dimensions)) {
      appendSurfaceVertex(positions, vertices[index * 2], vertices[index * 2 + 1], radius);
    }
  }
  return { positions: new Float32Array(positions) };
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
      if (!response.ok) throw new Error(`Map catalog returned ${response.status}`);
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
    const all = name => loaded.flatMap(tile => tile[name]);
    const radius = globeRadius * (1 + surfaceOverlayAltitude);
    const geometries = {
      land: packAreas(all('land'), radius),
      water: packAreas(all('waters'), radius),
      outlines: packLines(all('outlines'), radius),
      regions: packDashedLines(all('regions'), radius),
      roads: packRoads(all('roads'), radius),
    };
    const buffers = Object.values(geometries).flatMap(arrays => Object.values(arrays).map(({ buffer }) => buffer));
    self.postMessage({ key, zoom: tiles[0].zoom, geometries, places: selectPlaces(all('places'), view) }, buffers);
  } catch {
    if (latestKey === key) self.postMessage({ key });
  }
};
