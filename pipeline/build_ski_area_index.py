"""Build a compact ski area index for search, from OpenSkiMap ski_areas.geojson.
Usage: python3 build_ski_area_index.py ski_areas.geojson out.json"""
import json, math, sys
src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src))
rows = []
def ring_pts(g):
    t = g["type"]
    if t == "Polygon": return [p for r in g["coordinates"] for p in r]
    if t == "MultiPolygon": return [p for poly in g["coordinates"] for r in poly for p in r]
    return []
for f in d["features"]:
    p = f["properties"]
    if p.get("type") != "skiArea" or "downhill" not in (p.get("activities") or []): continue
    if p.get("status") not in (None, "operating"): continue
    name = (p.get("name") or "").strip()
    if not name: continue
    st = p.get("statistics") or {}
    runs = sum(v.get("count", 0) for v in (((st.get("runs") or {}).get("byActivity") or {}).get("downhill") or {}).get("byDifficulty", {}).values())
    if runs < 1: continue
    pts = ring_pts(f["geometry"])
    vh = p.get("viewportHint") or {}
    if pts:
        lons = [q[0] for q in pts]; lats = [q[1] for q in pts]
        s, w, n, e = min(lats), min(lons), max(lats), max(lons)
    elif vh.get("center"):
        lon, lat = vh["center"]
        half = max(vh.get("rotatedWidthMeters", 1500), vh.get("rotatedHeightMeters", 1500)) / 2 + 300
        dl = half / 111320; dn = half / (111320 * max(0.2, math.cos(math.radians(lat))))
        s, w, n, e = lat - dl, lon - dn, lat + dl, lon + dn
    else:
        lon, lat = f["geometry"]["coordinates"]
        dl = 0.015; dn = dl / max(0.2, math.cos(math.radians(lat)))
        s, w, n, e = lat - dl, lon - dn, lat + dl, lon + dn
    pl = (p.get("places") or [{}])[0]
    cc = pl.get("iso3166_1Alpha2") or ""
    region = (((pl.get("localized") or {}).get("en") or {}).get("region")) or ""
    vert = round((st.get("maxElevation") or 0) - (st.get("minElevation") or 0))
    rows.append([name, cc, region, round(s, 4), round(w, 4), round(n, 4), round(e, 4), runs, vert])
rows.sort(key=lambda r: -r[7])
json.dump({"source": "OpenSkiMap.org ski areas, data © OpenStreetMap contributors and Skimap.org, ODbL",
           "fields": ["name", "country", "region", "south", "west", "north", "east", "runs", "vertical_m"],
           "areas": rows}, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(rows))
