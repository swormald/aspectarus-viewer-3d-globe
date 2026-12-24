# Globe viewer

Shows sites as markers on a rotating, zoomable 3D globe. Clicking a marker selects the site and flies to it. Close up,
the globe adds region outlines, main roads and place names.

It is an [Aspectarus](https://github.com/swormald/aspectarus) viewer and accepts either or both of:

- `aspectarus.geo-sites.v1`: the sites to mark. Later updates replace the markers.
- `aspectarus.map-layers.v1`: country and region outlines, read once when the viewer opens. Without them the globe draws
  its built-in 1:110m countries and no regions.

## Files

- `viewer/src/`: source
- `viewer/viewer.js`: the built module, committed; don't edit it by hand
- `viewer/style.css`, `viewer/icon.svg`
- `viewer/index.html`: demo with a few sample sites

## Develop

With Node 24, run `npm ci` and `npm run build`, then serve the repo (for example `python3 -m http.server`) and open
`/viewer/`. Commit `viewer/viewer.js` together with the source: CI rebuilds it and fails if it differs.

## Third-party data

- Built-in countries: [Natural Earth](https://www.naturalearthdata.com/) (public domain), packaged by
  [world-atlas](https://github.com/topojson/world-atlas) (ISC).
- Roads and place names, fetched when zoomed in: [OpenFreeMap](https://openfreemap.org/),
  © [OpenMapTiles](https://openmaptiles.org/), data from
  [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).

## License

[GPL-3.0](LICENSE). A repo that copies this code must use the same license. Third-party material keeps its own license, as listed above.
