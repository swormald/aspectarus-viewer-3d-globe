import earcut, { flatten } from 'earcut';
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial } from 'three';
import { appendSurfaceVertex } from './surface-geometry.js';

const longestSide = 1; // degrees; the middle of a longer triangle would sink below the grid

// Lets longitudes run past 180 degrees, so that a ring across the date line stays in one piece.
function unwrap(ring) {
  const points = [ring[0]];
  for (const [lng, lat] of ring.slice(1)) {
    const [previous] = points.at(-1);
    points.push([previous + ((lng - previous + 540) % 360 + 360) % 360 - 180, lat]);
  }
  const [first] = points;
  const last = points.at(-1);
  // Antarctica goes all the way around, so it is closed along the pole.
  if (Math.abs(last[0] - first[0]) > 180) points.push([last[0], -90], [first[0], -90], first);
  return points;
}

function addTriangle(a, b, c, radius, positions) {
  const sides = [[a, b, c], [b, c, a], [c, a, b]].map(([from, to, opposite]) =>
    ({ from, to, opposite, length: Math.hypot(to[0] - from[0], to[1] - from[1]) }));
  const { from, to, opposite, length } = sides.reduce((longest, side) => side.length > longest.length ? side : longest);
  if (length <= longestSide) {
    for (const [lng, lat] of [a, b, c]) appendSurfaceVertex(positions, lng, lat, radius);
    return;
  }
  const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  addTriangle(from, middle, opposite, radius, positions);
  addTriangle(middle, to, opposite, radius, positions);
}

export function addLandLayer(globe, land, color) {
  const radius = globe.getGlobeRadius() * 1.0003;
  const positions = [];
  for (const { geometry } of land) {
    for (const rings of geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates]) {
      const { vertices, holes, dimensions } = flatten(rings.map(unwrap));
      const corners = earcut(vertices, holes, dimensions).map(index => [vertices[index * 2], vertices[index * 2 + 1]]);
      for (let i = 0; i < corners.length; i += 3) addTriangle(...corners.slice(i, i + 3), radius, positions);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  globe.scene().add(new Mesh(geometry, new MeshBasicMaterial({ color, side: DoubleSide })));
}
