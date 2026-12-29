"""Read a south-to-north elevation transect from the film's sampled terrain."""
import json
from itertools import combinations
from math import asin, cos, radians, sin, sqrt


def profile(path):
    grid = json.loads(path.read_text(encoding="utf-8"))
    heights = grid["meters"]
    cols = grid["cols"]
    row, col = divmod(max(range(len(heights)), key=heights.__getitem__), cols)
    lon = grid["west"] + (grid["east"] - grid["west"]) * col / (cols - 1)
    offset = lon - grid["origin"]
    a, b, c = grid["centerPolynomial"]
    middle = a + b * offset + c * offset**2
    samples = []
    for j in range(grid["rows"] - 1, row - 1, -1):
        lat = middle + grid["halfWidth"] * (1 - 2 * j / (grid["rows"] - 1))
        samples.append({"lat": lat, "meters": heights[j * cols + col]})
    return {"longitude": lon, "samples": samples, "height_exaggeration": 3.5,
            "source": "https://doi.org/10.5066/F7PR7TFT"}



def place_distances(facts):
    """Great-circle separation between the sourced coordinates of indexed passages."""
    located = sorted((f for f in facts if f.get("place") and f["status"] != "dropped"),
                     key=lambda f: f["id"])
    km = {}
    for first, second in combinations(located, 2):
        a, b = first["place"], second["place"]
        lat1, lat2 = radians(a["lat"]), radians(b["lat"])
        dlon = radians(b["lon"] - a["lon"])
        arc = sin((lat2 - lat1) / 2)**2 + cos(lat1)*cos(lat2)*sin(dlon / 2)**2
        km[f"{first['id']}-{second['id']}"] = round(2 * 6371 * asin(sqrt(min(1, arc))))
    return {"method": "Great-circle distance between sourced coordinates, rounded to kilometres.", "km": km}
