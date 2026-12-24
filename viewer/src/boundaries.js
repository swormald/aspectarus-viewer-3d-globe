import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineDashedMaterial, LineSegments } from 'three';
import BoundaryWorker from './boundary-worker.js?worker&inline';
import { buildBoundaryBatches } from './surface-geometry.js';

const steps = (from, to, step) => Array.from({ length: (to - from) / step + 1 }, (_, index) => from + index * step);
// A line every 10 degrees.
const gridLines = [
  ...steps(-180, 170, 10).map(lng => steps(-80, 80, 40).map(lat => [lng, lat])),
  ...steps(-80, 80, 10).map(lat => steps(-180, 180, 90).map(lng => [lng, lat])),
];

function geometryFor({ positions, distances }) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  if (distances.length) geometry.setAttribute('lineDistance', new BufferAttribute(distances, 1));
  return geometry;
}

export function createBoundaryLayers(globe, outlines, colors, regionsUrl, showStatus) {
  const radius = globe.getGlobeRadius();
  // The grid lies between the sea and the land.
  const grid = new LineSegments(geometryFor(buildBoundaryBatches(gridLines, radius * 0.9998)[0]), new LineBasicMaterial({ color: colors.grid }));
  const countries = new LineSegments(geometryFor(buildBoundaryBatches(outlines, radius)[0]), new LineBasicMaterial({
    color: colors.line,
    opacity: 0.96,
    transparent: true,
    depthWrite: false,
  }));
  const regions = new Group();
  const regionMaterial = new LineDashedMaterial({
    color: colors.region,
    dashSize: 0.08,
    gapSize: 0.035,
    opacity: 0.9,
    transparent: true,
    depthWrite: false,
  });
  regions.visible = false;
  globe.scene().add(grid, countries, regions);
  let requested = false;
  let ready = false;
  let near = false;
  let wanted = true;
  const show = () => { regions.visible = near && ready && wanted; };

  function update(altitude) {
    near = altitude < 0.9;
    show();
    if (!near || requested) return;
    requested = true;

    const worker = new BoundaryWorker();
    const onError = () => {
      worker.terminate();
      showStatus('State and province outlines are unavailable.');
    };
    worker.onerror = onError;
    worker.onmessage = ({ data }) => {
      if (data.error) return onError();
      worker.terminate();
      for (const batch of data.batches) regions.add(new LineSegments(geometryFor(batch), regionMaterial));
      ready = true;
      show();
    };
    worker.postMessage({ url: regionsUrl, radius });
  }

  return {
    update,
    // The detailed tiles bring their own region lines.
    showRegions(value) {
      wanted = value;
      show();
    },
  };
}
