# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.2.6", "pillow==11.3.0"]
# ///
"""Sample Mapzen Terrarium heights on a grid following the Himalayan arc."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from PIL import Image

DEST = Path(__file__).resolve().parents[1] / "site/src/scene/terrain"
COLS, ROWS = 513, 209
ZOOM = 8
WEST, EAST = 79.7, 88.6
HALF_WIDTH = 1.48


def center_lat(lon):
    return 28.35 - 0.365 * (lon - 84.15) + 0.028 * (lon - 84.15) ** 2


def main():
    lon = np.linspace(WEST, EAST, COLS)
    lat = center_lat(lon) + np.linspace(HALF_WIDTH, -HALF_WIDTH, ROWS)[:, None]
    scale = 256 * 2**ZOOM
    x = (lon + 180) / 360 * scale - 0.5
    y = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * scale - 0.5
    left, top = int(x.min() // 256), int(y.min() // 256)
    right, bottom = int((x.max() + 1) // 256), int((y.max() + 1) // 256)
    raster = np.zeros(((bottom - top + 1) * 256, (right - left + 1) * 256), dtype=float)
    paths = [
        f"{ZOOM}/{i}/{j}.png"
        for i in range(left, right + 1)
        for j in range(top, bottom + 1)
    ]
    manifest_path = DEST / "tiles.json"
    expected = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}

    def fetch(path):
        url = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/" + path
        with urlopen(url, timeout=60) as response:
            raw = response.read()
        checksum = hashlib.sha256(raw).hexdigest()
        if expected and expected.get(path) != checksum:
            raise ValueError(f"Elevation tile changed: {path}")
        rgb = np.array(Image.open(io.BytesIO(raw)).convert("RGB"), dtype=float)
        return (
            path,
            checksum,
            rgb[:, :, 0] * 256 + rgb[:, :, 1] + rgb[:, :, 2] / 256 - 32768,
        )

    checksums = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for path, checksum, heights in pool.map(fetch, paths):
            _, col, row = Path(path).with_suffix("").parts
            i, j = (int(col) - left) * 256, (int(row) - top) * 256
            raster[j : j + 256, i : i + 256] = heights
            checksums[path] = checksum
    x, y = x - left * 256, y - top * 256
    i, j = x.astype(int), y.astype(int)
    u, v = x - i, y - j
    a = raster[j, i] * (1 - u) + raster[j, i + 1] * u
    b = raster[j + 1, i] * (1 - u) + raster[j + 1, i + 1] * u
    heights = np.rint(a * (1 - v) + b * v).astype("<i2")
    grid = dict(
        cols=COLS,
        rows=ROWS,
        west=WEST,
        east=EAST,
        halfWidth=HALF_WIDTH,
        centerPolynomial=[28.35, -0.365, 0.028],
        origin=84.15,
        meters=heights.ravel().tolist(),
    )
    DEST.mkdir(parents=True, exist_ok=True)
    (DEST / "relief.json").write_text(json.dumps(grid, separators=(",", ":")) + "\n")
    manifest_path.write_text(json.dumps(checksums, indent=2, sort_keys=True) + "\n")
    print(
        f"{heights.size} samples, {heights.min()} to {heights.max()} metres, {len(paths)} tiles"
    )


if __name__ == "__main__":
    main()
