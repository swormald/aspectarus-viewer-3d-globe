import { buildBoundaryBatches } from './surface-geometry.js';

self.onmessage = async ({ data: { url, radius } }) => {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Boundary request returned ${response.status}`);
    const batches = buildBoundaryBatches(await response.json(), radius, true);
    self.postMessage({ batches }, batches.flatMap(({ positions, distances }) => [positions.buffer, distances.buffer]));
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
