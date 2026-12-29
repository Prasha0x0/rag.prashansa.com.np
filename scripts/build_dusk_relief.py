# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.2.6", "pillow==11.3.0"]
# ///
"""Pack the complete, checksum-verified SRTM tile footprint for grazing light."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "site/src/scene/terrain/tiles.json"
OUTPUT = ROOT / "site/public/terrain/nepal.png"


def tile(item):
    path, digest = item
    with urlopen("https://s3.amazonaws.com/elevation-tiles-prod/terrarium/" + path, timeout=60) as response:
        raw = response.read()
    if sha256(raw).hexdigest() != digest:
        raise ValueError(f"Elevation tile changed: {path}")
    rgb = np.asarray(Image.open(BytesIO(raw)), dtype=np.int32)
    return path, rgb[:, :, 0] * 256 + rgb[:, :, 1] - 32768


def pack(manifest_path, output, pixel_metres):
    manifest = json.loads(manifest_path.read_text())
    tiles = [tuple(map(int, Path(k).with_suffix("").parts)) for k in manifest]
    xs, ys = [t[1] for t in tiles], [t[2] for t in tiles]
    h = np.zeros(((max(ys)-min(ys)+1)*256, (max(xs)-min(xs)+1)*256), dtype=np.int32)
    with ThreadPoolExecutor(max_workers=4) as pool:
        for path, heights in pool.map(tile, manifest.items()):
            _, x, y = Path(path).with_suffix("").parts
            i, j = (int(x) - min(xs)) * 256, (int(y) - min(ys)) * 256
            h[j:j+256, i:i+256] = heights
    # Trace the horizon to the WNW. Preserve occlusion from neighbouring ridges
    # even when the geometry is sampled more sparsely on small screens.
    horizon = np.zeros_like(h, dtype=np.float32)
    for dx in (1, 2, 4, 7, 12, 20, 32, 50, 75):
        dy = max(1, round(dx * .42))
        slope = (h[:-dy, :-dx] - h[dy:, dx:]) / (dx * pixel_metres)
        np.maximum(horizon[dy:, dx:], slope, out=horizon[dy:, dx:])
    packed = np.uint16(h + 32768)
    channels = np.stack((packed >> 8, packed & 255, np.clip(horizon * 450, 0, 255)), axis=-1)
    Image.fromarray(channels.astype(np.uint8)).save(output, optimize=True)


if __name__ == "__main__":
    pack(MANIFEST, OUTPUT, 545)
    pack(MANIFEST.with_name("distance-tiles.json"), OUTPUT.with_name("horizon.png"), 4360)
