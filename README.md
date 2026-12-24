# Globe viewer

Shows sites as markers on a rotating, zoomable 3D globe. Clicking a marker selects the site and flies to it. Close up,
the globe adds detailed coasts and lakes, region outlines, main roads and place names. It has two viewers, `light` and `dark`, that share a module
and differ in their colors. `references.json` links them, so Aspectarus can swap between them.

It is an [Aspectarus](https://github.com/swormald/aspectarus) viewer and accepts `aspectarus.geo-sites.v1`, the sites to
mark. Later updates replace the markers. It reports its view as `{ zoom, lat, lng, rotating }`.

## Files

- `viewer/src/`: source
- `viewer/viewer.js`: the built module, committed; don't edit it by hand
- `viewer/regions.json`: state and province boundary lines, as arrays of `[lng, lat]` points. Loaded when zoomed in, until
  the map tiles bring their own
- `viewer/light.css`, `viewer/dark.css`: the colors of each viewer. The layout is in `viewer/src/style.css`
- `viewer/light.jpg`, `viewer/dark.jpg`: their previews
- `viewer/icon.svg`
- `viewer/index.html`: demo with a few sample sites

## Develop

With Node 24, run `npm ci` and `npm run build`, then serve the repo (for example `python3 -m http.server`) and open
`/viewer/`. Commit `viewer/viewer.js` together with the source: CI rebuilds it and fails if it differs.

## Third-party data

- Countries, and state and province lines: [Natural Earth](https://www.naturalearthdata.com/) (public domain). The state
  and province lines are simplified from its 1:10 million data.
- Coasts, lakes, borders, roads and place names, fetched when zoomed in close: [OpenFreeMap](https://openfreemap.org/),
  © [OpenMapTiles](https://openmaptiles.org/), data from
  [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).

The countries come packaged in [world-atlas](https://github.com/topojson/world-atlas), under the ISC license:

> Copyright 2013-2019 Michael Bostock
>
> Permission to use, copy, modify, and/or distribute this software for any purpose
> with or without fee is hereby granted, provided that the above copyright notice
> and this permission notice appear in all copies.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
> REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
> FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
> INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
> OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
> TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
> THIS SOFTWARE.

## License

[GPL-3.0](LICENSE). A repo that copies this code must use the same license. Third-party material keeps its own license, as listed above.
