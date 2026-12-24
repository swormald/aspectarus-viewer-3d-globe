import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineDashedMaterial, LineSegments } from 'three';
import BoundaryWorker from './boundary-worker.js?worker&inline';
import { buildBoundaryBatches } from './surface-geometry.js';

function geometryFor({ positions, distances }) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  if (distances.length) geometry.setAttribute('lineDistance', new BufferAttribute(distances, 1));
  return geometry;
}

export function createBoundaryLayers(globe, countryLines, colors, regionsUrl, showStatus) {
  const radius = globe.getGlobeRadius();
  const countries = new LineSegments(geometryFor(buildBoundaryBatches(countryLines, radius)[0]), new LineBasicMaterial({
    color: colors.country,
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
  globe.scene().add(countries, regions);
  let requested = false;
  let ready = false;
  let showing = false;

  return altitude => {
    showing = altitude < 0.9;
    regions.visible = showing && ready;
    if (!showing || requested) return;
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
      regions.visible = showing;
    };
    worker.postMessage({ url: regionsUrl, radius });
  };
}
