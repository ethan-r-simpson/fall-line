"""Fetch Terrarium elevation tiles and build a local heightmap (metres) for a lat/lon box."""
import math, os, io, urllib.request
import numpy as np
from PIL import Image

URL = "https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png"

def lonlat_to_px(lon, lat, z):
    n = 2 ** z * 256
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y

def fetch_tile(z, x, y, cache):
    p = os.path.join(cache, f"{z}_{x}_{y}.png")
    if not os.path.exists(p):
        with urllib.request.urlopen(URL.format(z=z, x=x, y=y), timeout=30) as r:
            open(p, "wb").write(r.read())
    a = np.asarray(Image.open(p).convert("RGB")).astype(np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768

def heightmap(south, west, north, east, z=13, res_m=10.0, cache="cache"):
    """Return (H, width_m, height_m). H[row0]=north. Sampled on a local metric grid."""
    os.makedirs(cache, exist_ok=True)
    x0, y0 = lonlat_to_px(west, north, z); x1, y1 = lonlat_to_px(east, south, z)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            mosaic[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = fetch_tile(z, tx, ty, cache)
    lat0 = (south + north) / 2
    w_m = (east - west) * 111320 * math.cos(math.radians(lat0)); h_m = (north - south) * 110540
    nx, ny = int(w_m / res_m) + 1, int(h_m / res_m) + 1
    lons = np.linspace(west, east, nx); lats = np.linspace(north, south, ny)
    px = np.array([lonlat_to_px(l, lat0, z)[0] for l in lons]) - tx0 * 256
    py = np.array([lonlat_to_px(west, l, z)[1] for l in lats]) - ty0 * 256
    from scipy.ndimage import map_coordinates
    PY, PX = np.meshgrid(py, px, indexing="ij")
    H = map_coordinates(mosaic, [PY - 0.5, PX - 0.5], order=1, mode="nearest")
    return H, w_m, h_m

def to_local(lon, lat, bbox):
    """lon/lat -> metres from SW corner (x east, y north)."""
    south, west, north, east = bbox
    lat0 = (south + north) / 2
    return (lon - west) * 111320 * math.cos(math.radians(lat0)), (lat - south) * 110540
