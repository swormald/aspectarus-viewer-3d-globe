import Globe from 'globe.gl';
import { feature, mesh } from 'topojson-client';
import bundledCountries from 'world-atlas/countries-110m.json';
import { createBoundaryLayers } from './boundaries.js';
import { addLandLayer } from './land.js';
import { createRoadOverlay } from './roads.js';
import { surfaceOverlayAltitude } from './surface-geometry.js';

const initialCamera = { lat: 27, lng: -77, altitude: 1.75 };
const minimumAltitude = 0.0008;
const closeZoomAltitude = 0.08;
const maximumWheelDelta = 240;
const siteFocusAltitude = 0.008;
const flightDuration = 650;
const autoRotationSpeed = -0.55;
const oceanColor = '#F6F5F0';
const landColor = '#3D523D';

const template = `
  <div class="stage">
    <div class="globe"></div>
    <div class="loader" role="status" aria-label="Loading globe"><span></span><span></span><span></span></div>
  </div>
  <button class="rotation-toggle" type="button" hidden></button>
  <p class="status" role="status" hidden></p>
  <footer class="credits" aria-label="Map data credits">
    <a href="https://www.naturalearthdata.com/">Natural Earth</a>
    <span class="road-credits" hidden>
      · <a href="https://openfreemap.org/">OpenFreeMap</a>
      · <a href="https://openmaptiles.org/">©&nbsp;OpenMapTiles</a>
      · Data from <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
    </span>
  </footer>`;

export async function mount(container, { data = [], selected, onSelect }) {
  const root = document.createElement('section');
  root.className = 'globe-viewer';
  root.setAttribute('aria-label', 'Interactive globe');
  root.innerHTML = template;
  // The viewer runs in a sandboxed frame, so links have to open outside it.
  for (const link of root.querySelectorAll('a')) Object.assign(link, { target: '_blank', rel: 'noopener noreferrer' });
  container.replaceChildren(root);
  try {
    const { countries, regionsUrl } = await loadMapLayers(data);
    return createGlobe(root, { data, selected, onSelect, countries, regionsUrl });
  } catch (error) {
    root.remove();
    throw error;
  }
}

async function loadMapLayers(data) {
  const layers = data.find(({ format }) => format === 'aspectarus.map-layers.v1');
  const fileUrl = kind => {
    const layer = layers?.records.find(record => record.kind === kind);
    return layer && new URL(layer.file, layers.url).href;
  };
  const regionsUrl = fileUrl('regions');
  const countriesUrl = fileUrl('countries');
  if (!countriesUrl) return { countries: bundledCountries, regionsUrl };
  const response = await fetch(countriesUrl);
  if (!response.ok) throw new Error(`The countries map returned ${response.status}.`);
  return { countries: await response.json(), regionsUrl };
}

function createGlobe(root, { data, selected, onSelect, countries, regionsUrl }) {
  const stage = root.querySelector('.stage');
  const container = root.querySelector('.globe');
  const loader = root.querySelector('.loader');
  const rotationToggle = root.querySelector('.rotation-toggle');
  const status = root.querySelector('.status');
  const roadCredits = root.querySelector('.road-credits');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const markers = new Map();

  let sites = readSites(data);
  let places = [];
  let selectedId = selected;
  let flightEnd = 0;

  function readSites(data) {
    const records = data.find(({ format }) => format === 'aspectarus.geo-sites.v1')?.records ?? [];
    // Fresh objects make the globe build fresh markers.
    return records.map(({ id, name, lat, lng }) => ({ id, name, lat, lng }));
  }

  function showStatus(message) {
    status.textContent = message;
    status.hidden = false;
  }

  function setRotation(rotating) {
    const controls = globe.controls();
    controls.autoRotate = rotating;
    controls.enableDamping = !rotating;
    rotationToggle.setAttribute('aria-label', rotating ? 'Pause rotation' : 'Play rotation');
    rotationToggle.toggleAttribute('data-playing', rotating);
  }

  function pauseRotation() {
    if (globe.controls().autoRotate) setRotation(false);
  }

  function clearOrbitMomentum() {
    const controls = globe.controls();
    const position = globe.camera().position.clone();
    controls.enableDamping = false;
    controls.update();
    globe.camera().position.copy(position);
    controls.enableDamping = true;
    controls.update();
  }

  function selectSite(id) {
    const sameSite = selectedId === id;
    // A host echoes the user's pick back through update(); don't restart that flight.
    if (sameSite && performance.now() < flightEnd) return;
    selectedId = id;
    for (const [siteId, marker] of markers) marker.setAttribute('aria-pressed', String(siteId === id));

    const site = sites.find(site => site.id === id);
    if (!site) return;
    pauseRotation();
    clearOrbitMomentum();
    const altitude = sameSite ? Math.min(globe.pointOfView().altitude, siteFocusAltitude) : siteFocusAltitude;
    const duration = reducedMotion.matches ? 0 : flightDuration;
    flightEnd = performance.now() + duration;
    globe.pointOfView({ lat: site.lat, lng: site.lng, altitude }, duration);
  }

  function createSiteMarker(site) {
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'site-marker';
    marker.tabIndex = -1;
    marker.title = site.name;
    marker.setAttribute('aria-label', site.name);
    marker.setAttribute('aria-pressed', String(site.id === selectedId));
    marker.addEventListener('click', () => {
      selectSite(site.id);
      onSelect?.(site.id);
    });
    marker.addEventListener('wheel', event => {
      event.preventDefault();
      // Marker buttons sit above the canvas, which owns the orbit controls.
      globe.renderer().domElement.dispatchEvent(new WheelEvent('wheel', event));
    }, { passive: false });
    markers.set(site.id, marker);
    return marker;
  }

  function showMarkers() {
    globe.htmlElementsData([...sites, ...places]);
  }

  function updateGlobeDiameter() {
    const camera = globe.camera();
    const radius = globe.getGlobeRadius();

    // The sphere's outline is the cone of rays tangent to its surface.
    const distanceToRim = Math.sqrt(camera.position.lengthSq() - radius ** 2);
    // Cull geometry beyond the horizon rather than submitting the back of the globe.
    const far = distanceToRim + radius * 0.05;
    if (Math.abs(camera.far - far) > 0.25) {
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    const diameter = globe.height() * radius / (distanceToRim * Math.tan(camera.getEffectiveFOV() * Math.PI / 360));
    stage.style.setProperty('--globe-diameter', `${diameter.toFixed(2)}px`);
  }

  rotationToggle.addEventListener('click', () => {
    setRotation(!globe.controls().autoRotate);
  });
  reducedMotion.addEventListener('change', event => {
    if (event.matches) pauseRotation();
  });

  const land = feature(countries, countries.objects.land).features;
  const countryLines = mesh(countries, countries.objects.countries, (left, right) => left !== right).coordinates;

  const globe = new Globe(container, {
    animateIn: false,
    rendererConfig: { logarithmicDepthBuffer: true },
  })
    .backgroundColor('rgba(0,0,0,0)')
    .showAtmosphere(false)
    .enablePointerInteraction(false)
    .htmlElementsData(sites)
    // Use the same globe radius as the road lines so zoom does not shift their alignment.
    .htmlAltitude(surfaceOverlayAltitude)
    .htmlElement(datum => {
      if (!datum.placeName) return createSiteMarker(datum);
      const label = document.createElement('span');
      label.className = 'place-label';
      label.textContent = datum.placeName;
      label.toggleAttribute('data-city', datum.isCity);
      label.setAttribute('aria-hidden', 'true');
      return label;
    })
    .htmlTransitionDuration(0)
    .onZoom(view => {
      // OrbitControls scales the distance to the center, so compensate for the surface radius.
      const clearance = Math.max(0, view.altitude - surfaceOverlayAltitude);
      controls.zoomSpeed = Math.min(1.7, 2.4 * clearance / (1 + view.altitude));
      controls.zoomToCursor = view.altitude >= closeZoomAltitude;
      controls.autoRotateSpeed = autoRotationSpeed * Math.min(1, view.altitude / 0.2);
      root.toggleAttribute('data-close', view.altitude < 0.2);
      updateBoundaries(view.altitude);
      updateGlobeDiameter();
      updateRoads(view, globe.camera());
    });

  addLandLayer(globe, land, landColor);
  const updateBoundaries = createBoundaryLayers(globe, countryLines, regionsUrl, showStatus);
  const updateRoads = createRoadOverlay(globe, (visible, visiblePlaces) => {
    roadCredits.hidden = !visible;
    places = visiblePlaces;
    showMarkers();
  });
  const ocean = globe.globeMaterial();
  ocean.color.setScalar(0);
  ocean.specular.setScalar(0);
  ocean.emissive.set(oceanColor);
  // Keep the ocean mesh below the triangulated land, including at globe scale.
  globe.scene().traverse(object => {
    if (object.material === ocean) object.scale.setScalar(0.9985);
  });
  const controls = globe.controls();
  controls.minDistance = globe.getGlobeRadius() * (1 + minimumAltitude);
  controls.autoRotateSpeed = autoRotationSpeed;
  controls.addEventListener('start', pauseRotation);
  controls.domElement.addEventListener('wheel', event => {
    const { altitude } = globe.pointOfView();
    if (!controls.enabled || !controls.enableZoom) return;

    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? container.clientHeight : 1;
    const delta = event.deltaY * unit;
    // Route large inputs through the bounded zoom before they can overshoot the close range.
    if (altitude >= closeZoomAltitude && Math.abs(delta) <= maximumWheelDelta && !event.ctrlKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();

    const boundedDelta = Math.max(-maximumWheelDelta, Math.min(maximumWheelDelta, delta));
    const clearance = altitude - surfaceOverlayAltitude;
    const desiredAltitude = surfaceOverlayAltitude + clearance * Math.exp(boundedDelta * 0.0013);
    const maximumAltitude = controls.maxDistance / globe.getGlobeRadius() - 1;
    const nextAltitude = Math.max(minimumAltitude, Math.min(maximumAltitude, desiredAltitude));
    pauseRotation();
    if (Math.abs(altitude - nextAltitude) < 1e-10) return;
    clearOrbitMomentum();
    globe.pointOfView({ altitude: nextAltitude });
  }, { capture: true, passive: false });
  const renderer = globe.renderer();
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio));
  const camera = globe.camera();
  camera.near = 0.025;
  const defaultHalfFov = camera.fov * Math.PI / 360;
  const resize = () => {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.fov = Math.atan(Math.tan(defaultHalfFov) * Math.max(1, height / width)) * 360 / Math.PI;
    camera.updateProjectionMatrix();
    globe.width(width).height(height);
    requestAnimationFrame(updateGlobeDiameter);
    updateRoads(globe.pointOfView(), camera);
  };
  globe.pointOfView(initialCamera);
  new ResizeObserver(resize).observe(container);
  setRotation(!reducedMotion.matches);
  // Let the renderer paint the land and ocean before revealing the globe and halo.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    stage.dataset.ready = '';
    loader.hidden = true;
    rotationToggle.hidden = false;
  }));

  return {
    update({ data, selected }) {
      if (data) {
        sites = readSites(data);
        markers.clear();
        showMarkers();
      }
      if (selected !== undefined) selectSite(selected);
    },
  };
}
