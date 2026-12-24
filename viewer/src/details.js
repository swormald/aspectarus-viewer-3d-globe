// Coasts, lakes, borders, roads and place names close up. They cover the coarser land and outlines of the whole globe.
import { BufferAttribute, BufferGeometry, DoubleSide, LineBasicMaterial, LineDashedMaterial, LineSegments, Mesh, MeshBasicMaterial } from 'three';
import DetailsWorker from './details-worker.js?worker&inline';

const maxLatitude = 85.051129;
const maximumAltitude = 0.25;

function mercatorY(latitude) {
  const radians = Math.max(-maxLatitude, Math.min(maxLatitude, latitude)) * Math.PI / 180;
  return (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2;
}

function tilesForView({ lat, lng, altitude }, camera) {
  if (altitude > maximumAltitude) return [];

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

const attributes = { positions: ['position', 3], distances: ['lineDistance', 1], colors: ['color', 4, true] };

export function createDetails(globe, colors, setVisible) {
  // The areas lie on each other in this order, so they don't need the depth of the globe.
  const area = color => new Mesh(new BufferGeometry(), new MeshBasicMaterial({
    color, side: DoubleSide, transparent: true, depthTest: false, depthWrite: false,
  }));
  const line = material => new LineSegments(new BufferGeometry(), Object.assign(material, { transparent: true, depthWrite: false }));
  const layers = {
    land: area(colors.land),
    water: area(colors.water),
    outlines: line(new LineBasicMaterial({ color: colors.line })),
    regions: line(new LineDashedMaterial({ color: colors.region })),
    roads: line(new LineBasicMaterial({ color: colors.road, vertexColors: true })),
  };
  Object.values(layers).forEach((layer, index) => {
    layer.renderOrder = index + 1;
    layer.visible = false;
    globe.scene().add(layer);
  });

  let worker;
  let viewKey = '';
  let timer;

  function render({ geometries = {}, places = [], zoom } = {}) {
    for (const [name, layer] of Object.entries(layers)) {
      const geometry = new BufferGeometry();
      for (const [key, array] of Object.entries(geometries[name] ?? {})) {
        const [attribute, size, normalized] = attributes[key];
        geometry.setAttribute(attribute, new BufferAttribute(array, size, normalized));
      }
      layer.geometry.dispose();
      layer.geometry = geometry;
      layer.visible = Boolean(geometries[name]?.positions.length);
    }
    // Dashes look equally long at every zoom.
    const dash = globe.getGlobeRadius() / 2 ** zoom;
    Object.assign(layers.regions.material, { dashSize: dash * 0.06, gapSize: dash * 0.035 });
    setVisible(layers.land.visible, places);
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
        worker = new DetailsWorker();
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
