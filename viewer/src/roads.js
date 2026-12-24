import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';
import RoadWorker from './road-worker.js?worker&inline';

const maxLatitude = 85.051129;

function mercatorY(latitude) {
  const radians = Math.max(-maxLatitude, Math.min(maxLatitude, latitude)) * Math.PI / 180;
  return (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2;
}

function tilesForView({ lat, lng, altitude }, camera) {
  if (altitude > 0.075) return [];

  // Estimate the view on the globe's surface and pad it for curvature and camera tilt.
  const vertical = altitude * Math.tan(camera.getEffectiveFOV() * Math.PI / 360) * 180 / Math.PI * 1.3;
  if (Math.abs(lat) - vertical >= maxLatitude) return [];
  const horizontal = Math.min(180, vertical * camera.aspect / Math.cos(Math.min(Math.abs(lat) + vertical, maxLatitude) * Math.PI / 180));
  const west = (lng - horizontal + 180) / 360;
  const east = (lng + horizontal + 180) / 360;
  const north = mercatorY(lat + vertical);
  const south = mercatorY(lat - vertical);
  const zoom = Math.max(0, Math.min(14, Math.ceil(Math.log2(2 / Math.max(east - west, south - north)))));
  const size = 2 ** zoom;
  const tiles = [];

  for (let y = Math.max(0, Math.floor(north * size)); y <= Math.min(size - 1, Math.floor(south * size)); y++) {
    for (let x = Math.floor(west * size); x <= Math.floor(east * size); x++) {
      tiles.push({ x: (x % size + size) % size, y, zoom });
    }
  }
  return tiles;
}

export function createRoadOverlay(globe, color, setVisible) {
  const layer = new LineSegments(new BufferGeometry(), new LineBasicMaterial({
    color,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  }));
  layer.visible = false;
  globe.scene().add(layer);

  let worker;
  let viewKey = '';
  let timer;

  function render({ positions, colors, places = [] } = {}) {
    const geometry = new BufferGeometry();
    if (positions?.length) {
      geometry.setAttribute('position', new BufferAttribute(positions, 3));
      geometry.setAttribute('color', new BufferAttribute(colors, 4, true));
    }
    layer.geometry.dispose();
    layer.geometry = geometry;
    layer.visible = Boolean(positions?.length);
    setVisible(layer.visible || places.length > 0, places);
  }

  return (view, camera) => {
    const tiles = tilesForView(view, camera);
    const key = tiles.map(({ x, y, zoom }) => `${zoom}/${x}/${y}`).join(',');
    if (viewKey === key) return;
    viewKey = key;
    clearTimeout(timer);
    if (!tiles.length) {
      worker?.postMessage({ key });
      render();
      return;
    }

    timer = setTimeout(() => {
      if (!worker) {
        worker = new RoadWorker();
        worker.onmessage = ({ data }) => {
          if (viewKey === data.key) render(data);
        };
        worker.onerror = () => {
          worker.terminate();
          worker = undefined;
          render();
        };
      }
      worker.postMessage({ key, tiles, view, globeRadius: globe.getGlobeRadius() });
    }, 220);
  };
}
