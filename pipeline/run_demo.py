import sys, time, json, numpy as np
sys.path.insert(0, "src")
import dem, build, sample_runs
from build import Params
t = time.time()
bb = (50.925, -118.170, 50.995, -118.065)
H = np.load("data/revelstoke_dem.npy"); res = 10.0
base = dem.to_local(-118.15417, 50.95417, bb); peak = dem.to_local(-118.08917, 50.96361, bb)
runs, lifts = sample_runs.make(H, res, base, peak)
print(len(runs), "runs", [r[0] for r in runs])
json.dump({"runs": runs, "lifts": lifts}, open("data/sample_features.json", "w"))
P = Params()
meshes, info = build.build(H, res, runs, lifts, P, front="W", title="REVELSTOKE", subtitle="50.95°N 118.15°W  ·  SAMPLE RUNS")
print(info, {k: (len(m.faces), m.is_watertight, round(m.volume)) for k, m in meshes.items()}, round(time.time()-t,1),"s")
import os; os.makedirs("out", exist_ok=True)
for k, m in meshes.items(): m.export(f"out/{k}.stl")
build.write_3mf(meshes, "out/revelstoke_sample.3mf", "Revelstoke")
print("done", round(time.time()-t,1))
