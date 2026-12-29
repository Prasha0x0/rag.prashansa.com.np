# Relief of the Himalayan arc

The relief uses global SRTM terrain data courtesy of the U.S. Geological Survey, distributed in the Mapzen Terrain Tiles collection. USGS SRTM elevation data are in the public domain. The land tiles at zoom 8 in this region use SRTM. [Mapzen source guide](https://github.com/tilezen/joerd/blob/master/docs/data-sources.md) · [Terrain Tiles collection](https://registry.opendata.aws/terrain-tiles/) · [USGS SRTM](https://doi.org/10.5066/F7PR7TFT)

Run `uv run --script scripts/build_relief.py` from the repository. The script verifies the 56 source PNGs against `tiles.json`, decodes Terrarium RGB elevation, bilinearly samples pixel centres and rounds to whole metres. The acquisition date was 2026-12-29. The JSON contains signed integer elevations in metres in row order from north to south. The grid curves along the Himalayan arc, with longitude increasing eastward. Its edges fade without tracing a political boundary.

The film uses the complete footprint of the same verified tiles. Run
`uv run --script scripts/build_dusk_relief.py` to pack the integer heights
and west-northwest horizon slopes into `public/terrain/nepal.png`. The film stretches the
height 3.5 times. Warm pools use the audited place coordinates. Lamps in the
foreground register have no single place and are ordered by topic.

The wider horizon uses zoom-5 Mapzen Terrarium tiles from the same collection.
Their SHA-256 values are in `distance-tiles.json`. The packing command also
creates `public/terrain/horizon.png`. This wider grid sits behind the detailed Nepal relief.
