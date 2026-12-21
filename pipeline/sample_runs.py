"""Placeholder runs and lifts drawn on real terrain, used only until real OpenStreetMap data is in."""
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates

def trace(Hs, res, start, base, rng, stop_h, max_steps=2500, step=12.0):
    gy, gx = np.gradient(Hs, res)
    pts = [np.array(start, float)]; d = None
    ny, nx = Hs.shape
    for _ in range(max_steps):
        x, y = pts[-1]
        r, c = (ny - 1) - y / res, x / res
        if not (2 < r < ny - 3 and 2 < c < nx - 3): break
        h = map_coordinates(Hs, [[r], [c]], order=1)[0]
        if h < stop_h: break
        g = np.array([map_coordinates(gx, [[r], [c]], order=1)[0], -map_coordinates(gy, [[r], [c]], order=1)[0]])
        down = -g / (np.linalg.norm(g) + 1e-9)
        tob = (np.array(base) - pts[-1]); tob /= np.linalg.norm(tob) + 1e-9
        want = 0.55 * down + 0.45 * tob
        want /= np.linalg.norm(want) + 1e-9
        d = want if d is None else 0.8 * d + 0.2 * want
        d /= np.linalg.norm(d)
        pts.append(pts[-1] + d * step + rng.normal(0, 1.2, 2))
        if np.linalg.norm(pts[-1] - base) < 80: break
    return np.array(pts)

def slope_deg(Hs, res, pts):
    ny = Hs.shape[0]
    h = map_coordinates(Hs, [(ny - 1) - pts[:, 1] / res, pts[:, 0] / res], order=1)
    dist = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    return np.degrees(np.arctan(np.abs(np.diff(h)) / np.maximum(dist, 1e-6)))

def make(H, res, base, peak, seed=7, n=34):
    rng = np.random.default_rng(seed)
    Hs = gaussian_filter(H, 3)
    ny, nx = Hs.shape
    hi = np.argwhere(Hs > 1650)
    hi = hi[(hi[:, 1] * res > base[0] + 1800)]
    runs = []
    for k in range(n):
        r, c = hi[rng.integers(len(hi))]
        start = (c * res, (ny - 1 - r) * res)
        p = trace(Hs, res, start, base, rng, stop_h=rng.uniform(560, 1300))
        if len(p) < 25: continue
        sl = slope_deg(Hs, res, p)
        m = np.percentile(sl, 75)
        diff = "easy" if m < 17 else "intermediate" if m < 25 else "advanced" if m < 33 else "expert"
        runs.append((diff, [tuple(q) for q in p[::3]]))
    # lifts: base -> mid -> summit ridge, plus a side chair
    def at_height(a, b, h):
        for t in np.linspace(0, 1, 400):
            q = np.array(a) + t * (np.array(b) - np.array(a))
            if map_coordinates(Hs, [[(ny - 1) - q[1] / res], [q[0] / res]], order=1)[0] >= h: return tuple(q)
        return tuple(b)
    mid = at_height(base, peak, 1480)
    top = at_height(mid, (peak[0] - 250, peak[1] - 450), 2200)
    side_a = (mid[0] + 900, mid[1] - 1300); side_b = at_height(side_a, (side_a[0] + 2600, side_a[1] - 200), 1950)
    lifts = [[base, mid], [mid, top], [side_a, side_b]]
    return runs, lifts
