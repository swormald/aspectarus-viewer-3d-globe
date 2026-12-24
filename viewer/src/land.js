import { DoubleSide, Mesh, MeshBasicMaterial } from 'three';
import ConicPolygonGeometry from 'three-conic-polygon-geometry';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function addLandLayer(globe, land, color) {
  const polygons = land.flatMap(({ geometry }) =>
    geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates]);
  const radius = globe.getGlobeRadius() * 1.0003;
  const geometries = polygons.map(coordinates =>
    new ConicPolygonGeometry(coordinates, 0, radius, false, true, false, 1));
  const geometry = mergeGeometries(geometries);
  for (const source of geometries) source.dispose();
  globe.scene().add(new Mesh(geometry, new MeshBasicMaterial({ color, side: DoubleSide })));
}
