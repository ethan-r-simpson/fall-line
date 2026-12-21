import sys, time, json, numpy as np, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dem, build
from build import Params
bb = (50.936, -118.170, 50.994, -118.064)
H, _, _ = dem.heightmap(*bb, z=13, res_m=10.0, cache="data/tiles"); res = 10.0
f = json.load(open("data/rmr_features.json"))
runs = [(r["diff"], [dem.to_local(lon, lat, bb) for lon, lat in r["pts"]]) for r in f["runs"] if not r.get("area")]
lifts = [[dem.to_local(lon, lat, bb) for lon, lat in l] for l in f["lifts"]]
P = Params(); P.run_w = 1.0; P.lift_w = 0.6; P.width_mm = 140.0
meshes, info = build.build(H, res, runs, lifts, P, front="W", title="REVELSTOKE",
                           subtitle="50.95°N 118.15°W, © OpenStreetMap contributors")
print(info, {k: (len(m.faces), m.is_watertight, round(m.volume)) for k, m in meshes.items()})
os.makedirs("out/real", exist_ok=True)
for k, m in meshes.items(): m.export(f"out/real/{k}.stl")
build.write_3mf(meshes, "out/real/revelstoke.3mf", "Revelstoke")
