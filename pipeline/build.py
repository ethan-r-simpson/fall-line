"""Fall Line: turn a heightmap + ski runs/lifts into a multicolour, AMS-ready 3D print.

Inputs  : H (metres, row0 = north, square cells of res_m), features in local metres
          (x east, y north from SW corner): runs [(difficulty, [(x,y),...])], lifts [[(x,y),...]].
Outputs : one watertight mesh per colour (snow, green, blue, black) + 3MF + STLs.
"""
import math, zipfile, io
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
import shapely
import shapely.ops, shapely.affinity
from shapely.geometry import LineString, Polygon, MultiPolygon, box, Point
from shapely.ops import unary_union
import triangle as tr
import manifold3d as m3d
import trimesh

COLOURS = {  # part name -> (AMS slot, display colour)
    "snow": (1, "#F2F1EC"), "green": (2, "#1E9E4A"), "blue": (3, "#1565C0"), "red": (4, "#D3302F"), "black": (5, "#161616"),
}
DIFF_TO_COLOUR = {"novice": "green", "easy": "green", "intermediate": "blue",
                  "advanced": "black", "expert": "black", "freeride": "black", "extreme": "black"}

class Params:
    width_mm = 160.0      # terrain width (left-right as viewed)
    exag = 1.3            # vertical exaggeration
    base_mm = 4.0         # solid below the lowest point
    plinth_mm = 13.0      # label strip depth at the front
    plinth_h = 6.0
    grid_mm = 0.4         # terrain mesh resolution
    smooth_m = 35.0       # DEM smoothing (hides source blockiness)
    run_w = 1.3; run_h = 0.6
    lift_w = 0.7; lift_h = 0.9; tower_every_mm = 6.0
    embed = 0.4           # colour parts sink this far into the snow body
    text_h = 0.6

def xy_transform(front, w_m, h_m):
    """Function mapping local metres (x east, y north) -> view metres (u right, v away)."""
    if front == "S": return lambda x, y: (x, y)
    if front == "W": return lambda x, y: (h_m - y, x)        # looking east: south on the right
    if front == "N": return lambda x, y: (w_m - x, h_m - y)
    if front == "E": return lambda x, y: (y, w_m - x)

class Terrain:
    def __init__(self, H, res_m, P, front="S"):
        self.P = P
        h_m, w_m = (H.shape[0] - 1) * res_m, (H.shape[1] - 1) * res_m
        self.tf = xy_transform(front, w_m, h_m)
        uw, vh = (w_m, h_m) if front in "NS" else (h_m, w_m)
        self.u_m, self.v_m = uw, vh
        self.s = P.width_mm / uw                       # mm per metre
        self.depth_mm = vh * self.s
        Hs = gaussian_filter(H, P.smooth_m / res_m)
        nx = int(round(P.width_mm / P.grid_mm)) + 1
        ny = int(round(self.depth_mm / P.grid_mm)) + 1
        U, V = np.meshgrid(np.linspace(0, uw, nx), np.linspace(0, vh, ny))  # V row0 = front
        X, Y = self._inv(U, V, front, w_m, h_m)
        rows = (h_m - Y) / res_m; cols = X / res_m
        self.Hg = map_coordinates(Hs, [rows, cols], order=1, mode="nearest")
        self.hmin, self.hmax = float(self.Hg.min()), float(self.Hg.max())
        self.Z = P.base_mm + (self.Hg - self.hmin) * self.s * P.exag
        self.nx, self.ny = nx, ny
        self.y0 = P.plinth_mm  # terrain starts behind the plinth

    @staticmethod
    def _inv(U, V, front, w_m, h_m):
        if front == "S": return U, V
        if front == "W": return V, h_m - U
        if front == "N": return w_m - U, h_m - V
        if front == "E": return w_m - V, U

    def to_mm(self, x, y):
        u, v = self.tf(x, y)
        return u * self.s, v * self.s + self.y0

    def z_at(self, X, Y):
        gx = np.asarray(X) / self.P.grid_mm
        gy = (np.asarray(Y) - self.y0) / self.P.grid_mm
        return map_coordinates(self.Z, [gy, gx], order=1, mode="nearest")

    def solid(self):
        """Watertight terrain block (grid top, vertical walls, flat bottom) + plinth."""
        nx, ny, g = self.nx, self.ny, self.P.grid_mm
        xs = np.arange(nx) * g; ys = np.arange(ny) * g + self.y0
        XX, YY = np.meshgrid(xs, ys)
        top = np.c_[XX.ravel(), YY.ravel(), self.Z.ravel()]
        idx = np.arange(nx * ny).reshape(ny, nx)
        a, b, c, d = idx[:-1, :-1].ravel(), idx[:-1, 1:].ravel(), idx[1:, 1:].ravel(), idx[1:, :-1].ravel()
        faces = [np.c_[a, b, c], np.c_[a, c, d]]
        # perimeter (counter-clockwise seen from above)
        per = np.r_[idx[0, :], idx[1:, -1], idx[-1, -2::-1], idx[-2:0:-1, 0]]
        n0 = len(top)
        bot = top[per].copy(); bot[:, 2] = 0
        verts = np.r_[top, bot]
        k = len(per); bi = n0 + np.arange(k); bj = n0 + (np.arange(k) + 1) % k
        ti = per; tj = per[(np.arange(k) + 1) % k]
        faces += [np.c_[ti, bi, bj], np.c_[ti, bj, tj]]
        centre = len(verts); verts = np.r_[verts, [[xs[-1] / 2, ys.mean(), 0]]]
        faces += [np.c_[np.full(k, centre), bj, bi]]
        mesh = trimesh.Trimesh(verts, np.vstack(faces), process=True)
        if mesh.volume < 0: mesh.invert()
        plinth = trimesh.creation.box(extents=[xs[-1], self.y0 + 1.0, self.P.plinth_h])
        plinth.apply_translation([xs[-1] / 2, (self.y0 + 1.0) / 2 - 0.0, self.P.plinth_h / 2])
        return to_manifold(mesh) + to_manifold(plinth)

def to_manifold(mesh):
    return m3d.Manifold(m3d.Mesh(vert_properties=np.asarray(mesh.vertices, np.float32),
                                 tri_verts=np.asarray(mesh.faces, np.uint32)))

def from_manifold(man):
    m = man.to_mesh()
    return trimesh.Trimesh(np.asarray(m.vert_properties)[:, :3], np.asarray(m.tri_verts), process=False)

def drape_prism(poly, terrain, height, embed, max_area=0.06):
    """Extrude a 2-D polygon (mm) so it follows the terrain surface."""
    parts = []
    for p in getattr(poly, "geoms", [poly]):
        if p.area < 0.05: continue
        p = p.segmentize(0.45)
        rings = [np.asarray(p.exterior.coords)[:-1]] + [np.asarray(r.coords)[:-1] for r in p.interiors]
        pts, segs, holes, off = [], [], [], 0
        for i, r in enumerate(rings):
            n = len(r); pts.append(r); segs.append(np.c_[np.arange(n), (np.arange(n) + 1) % n] + off); off += n
            if i: holes.append(Polygon(r).representative_point().coords[0])
        A = dict(vertices=np.vstack(pts), segments=np.vstack(segs))
        if holes: A["holes"] = np.array(holes)
        T = tr.triangulate(A, f"pq20a{max_area}")
        v2, f = T["vertices"], T["triangles"]
        z = terrain.z_at(v2[:, 0], v2[:, 1])
        n = len(v2)
        top = np.c_[v2, z + height]; bot = np.c_[v2, z - embed]
        e1 = v2[f[:, 1]] - v2[f[:, 0]]; e2 = v2[f[:, 2]] - v2[f[:, 0]]
        a2 = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]
        f = np.where((a2 < 0)[:, None], f[:, ::-1], f)
        de = np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
        key = de[:, 0] * (n + 1) + de[:, 1]; rkey = de[:, 1] * (n + 1) + de[:, 0]
        be = de[~np.isin(key, rkey)]
        a_, b_ = be[:, 0], be[:, 1]
        faces = [f, f[:, ::-1] + n, np.c_[b_, a_, a_ + n], np.c_[b_, a_ + n, b_ + n]]
        mesh = trimesh.Trimesh(np.r_[top, bot], np.vstack(faces), process=True)
        parts.append(to_manifold(mesh))
    return sum(parts[1:], parts[0]) if parts else None

def text_polys(text, x, y, size, font="DejaVu Sans", weight="bold", anchor="left"):
    from matplotlib.textpath import TextPath
    from matplotlib.font_manager import FontProperties
    tp = TextPath((0, 0), text, size=size, prop=FontProperties(family=font, weight=weight))
    geom = Polygon()
    for ring in tp.to_polygons():
        if len(ring) >= 3: geom = geom.symmetric_difference(Polygon(ring).buffer(0))
    minx, miny, maxx, maxy = geom.bounds
    dx = {"left": -minx, "centre": -(minx + maxx) / 2, "right": -maxx}[anchor]
    return shapely.affinity.translate(geom, x + dx, y - (miny + maxy) / 2)

def flat_prism(poly, z0, z1):
    out = []
    for p in getattr(poly, "geoms", [poly]):
        if p.area < 0.01: continue
        m = trimesh.creation.extrude_polygon(p, z1 - z0, engine="triangle")
        m.apply_translation([0, 0, z0]); out.append(to_manifold(m))
    return sum(out[1:], out[0]) if out else None

def symbol(kind, cx, cy, r):
    if kind == "circle": return Point(cx, cy).buffer(r, 48)
    if kind == "square": return box(cx - r * .85, cy - r * .85, cx + r * .85, cy + r * .85)
    d = Polygon([(cx, cy - r * 1.15), (cx + r * .85, cy), (cx, cy + r * 1.15), (cx - r * .85, cy)])
    if kind == "diamond": return d
    return unary_union([shapely.affinity.translate(d, -r * .9, 0), shapely.affinity.translate(d, r * .9, 0)])

def build(H, res_m, runs, lifts, P=Params(), front="S", title="", subtitle=""):
    T = Terrain(H, res_m, P, front)
    W = P.width_mm
    area = box(0.8, T.y0 + 0.8, W - 0.8, T.y0 + T.depth_mm - 0.8)
    # 2-D footprints per colour, higher priority carves lower
    def dashed(line, dash=2.2, gap=1.1):
        L, segs, d = line.length, [], 0.0
        while d < L:
            segs.append(shapely.ops.substring(line, d, min(d + dash, L))); d += dash + gap
        return segs
    lift_parts = []
    for l in lifts:
        ln = LineString([T.to_mm(*p) for p in l])
        lift_parts += [s_.buffer(P.lift_w / 2, cap_style="flat") for s_ in dashed(ln)]
        lift_parts += [Point(ln.coords[0]).buffer(P.lift_w * 1.4, 24), Point(ln.coords[-1]).buffer(P.lift_w * 1.4, 24)]
    lift_geo = unary_union(lift_parts).intersection(area) if lift_parts else Polygon()
    by = {"green": [], "blue": [], "black": []}
    for diff, pts in runs:
        by[DIFF_TO_COLOUR.get(diff, "blue")].append(LineString([T.to_mm(*p) for p in pts]).buffer(P.run_w / 2, 16))
    geo = {}
    taken = lift_geo
    for c in ("black", "blue", "green"):
        g = unary_union(by[c]).intersection(area).difference(taken.buffer(0.15))
        geo[c] = g; taken = unary_union([taken, g])
    parts = {c: drape_prism(geo[c], T, P.run_h, P.embed) for c in ("green", "blue", "black")}
    parts["red"] = drape_prism(lift_geo, T, P.lift_h, P.embed)
    # plinth text + legend (flat, raised)
    ph = P.plinth_h; yc = T.y0 / 2
    t1 = text_polys(title, 6, yc + 2.0, 5.2)
    t2 = text_polys(subtitle, 6, yc - 3.6, 2.6, weight="normal")
    leg = {"green": symbol("circle", W - 46, yc, 2.2), "blue": symbol("square", W - 35, yc, 2.2),
           "black": unary_union([symbol("diamond", W - 24, yc, 2.2), symbol("double", W - 10, yc, 2.2)]),
           "red": unary_union([box(W - 63 + k * 3, yc - 0.5, W - 61 + k * 3, yc + 0.5) for k in range(3)])}
    text_m = flat_prism(unary_union([t1, t2]), ph - P.embed, ph + P.text_h)
    for c, g in leg.items():
        pm = flat_prism(g, ph - P.embed, ph + P.text_h)
        parts[c] = pm if parts[c] is None else parts[c] + pm
    black_all = [x for x in (parts["black"], text_m) if x is not None]
    parts["black"] = sum(black_all[1:], black_all[0])
    snow = T.solid()
    for c in ("green", "blue", "red", "black"):
        if parts[c] is not None: snow = snow - parts[c]
    parts["snow"] = snow
    meshes = {c: from_manifold(parts[c]) for c in ("snow", "green", "blue", "red", "black") if parts[c] is not None}
    info = dict(size_mm=(round(W, 1), round(T.y0 + T.depth_mm, 1), round(float(T.Z.max()), 1)),
                hmin=T.hmin, hmax=T.hmax, scale=f"1:{round(1000 / T.s):,}")
    return meshes, info

def write_3mf(meshes, path, name="Fall Line model"):
    """3MF with one object made of colour parts; Bambu Studio/Orca read the per-part filament slot."""
    objs, comps, settings = [], [], []
    for i, (c, m) in enumerate(meshes.items(), start=1):
        v = "".join(f'<vertex x="{a:.3f}" y="{b:.3f}" z="{d:.3f}"/>' for a, b, d in m.vertices)
        t = "".join(f'<triangle v1="{a}" v2="{b}" v3="{d}"/>' for a, b, d in m.faces)
        objs.append(f'<object id="{i}" type="model" name="{c}"><mesh><vertices>{v}</vertices><triangles>{t}</triangles></mesh></object>')
        comps.append(f'<component objectid="{i}"/>')
        slot = i
        settings.append(f'<part id="{i}" subtype="normal_part"><metadata key="name" value="{c}"/><metadata key="extruder" value="{slot}"/></part>')
    pid = len(meshes) + 1
    model = ('<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" '
             'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">' + name +
             '</metadata><resources>' + "".join(objs) + f'<object id="{pid}" type="model" name="{name}"><components>' +
             "".join(comps) + f'</components></object></resources><build><item objectid="{pid}"/></build></model>')
    cfg = (f'<?xml version="1.0" encoding="UTF-8"?><config><object id="{pid}"><metadata key="name" value="{name}"/>'
           '<metadata key="extruder" value="1"/>' + "".join(settings) + '</object></config>')
    ct = ('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
          '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
          '<Default Extension="config" ContentType="text/xml"/></Types>')
    rels = ('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct); z.writestr("_rels/.rels", rels)
        z.writestr("3D/3dmodel.model", model); z.writestr("Metadata/model_settings.config", cfg)
