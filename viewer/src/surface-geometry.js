export const surfaceOverlayAltitude = 0.00043;

const radians = Math.PI / 180;

export function appendSurfaceVertex(positions, lng, lat, radius) {
  const latitude = lat * radians;
  const longitude = lng * radians;
  const width = radius * Math.cos(latitude);
  positions.push(width * Math.sin(longitude), radius * Math.sin(latitude), width * Math.cos(longitude));
}

export function buildBoundaryBatches(lines, globeRadius, dashed = false) {
  const radius = globeRadius * (1 + surfaceOverlayAltitude);
  const batches = new Map();

  for (const coordinates of lines) {
    const segments = [];
    let length = 0;
    for (let i = 1; i < coordinates.length; i++) {
      const [lng, lat] = coordinates[i - 1];
      const [nextLng, nextLat] = coordinates[i];
      const dx = ((nextLng - lng + 540) % 360) - 180;
      const dy = nextLat - lat;
      const span = Math.hypot(dx * Math.cos((lat + dy / 2) * radians), dy);
      if (!span) continue;
      segments.push({ lng, lat, dx, dy, span });
      length += span;
    }

    let distance = 0;
    for (const { lng, lat, dx, dy, span } of segments) {
      // Subdivide long chords where they could pass through the globe.
      const steps = Math.max(1, Math.ceil(span / 0.4));
      for (let step = 0; step < steps; step++) {
        const start = step / steps;
        const end = (step + 1) / steps;
        const middle = (start + end) / 2;
        // Small geographic batches let Three.js cull distant boundaries at close zoom.
        const longitudeBand = Math.floor(((lng + dx * middle + 540) % 360) / 10);
        const latitudeBand = Math.min(17, Math.floor((lat + dy * middle + 90) / 10));
        const key = dashed ? longitudeBand + 36 * latitudeBand : 0;
        if (!batches.has(key)) batches.set(key, { positions: [], distances: [] });
        const { positions, distances } = batches.get(key);
        appendSurfaceVertex(positions, lng + dx * start, lat + dy * start, radius);
        appendSurfaceVertex(positions, lng + dx * end, lat + dy * end, radius);
        if (dashed) distances.push((distance + span * start) / length, (distance + span * end) / length);
      }
      distance += span;
    }
  }

  return Array.from(batches.values(), ({ positions, distances }) => ({
    positions: new Float32Array(positions),
    distances: new Float32Array(distances),
  }));
}
