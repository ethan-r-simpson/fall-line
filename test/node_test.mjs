import fs from "fs";
import * as C from "../app/core.js";
const meta = JSON.parse(fs.readFileSync("data/dem.json")), [ny, nx] = meta.shape, res = meta.res;
const H = new Float32Array(fs.readFileSync("data/dem.f32").buffer.slice(0));
const [s, w, n, e] = meta.bbox, bbox = { s, w, n, e };
const elev = (x, y) => { const c = Math.min(Math.max(x / res, 0), nx - 1.001), r = Math.min(Math.max((ny - 1) - y / res, 0), ny - 1.001);
  const i = Math.floor(c), j = Math.floor(r), a = c - i, b = r - j;
  return H[j*nx+i]*(1-a)*(1-b)+H[j*nx+i+1]*a*(1-b)+H[(j+1)*nx+i]*(1-a)*b+H[(j+1)*nx+i+1]*a*b; };
const t = Date.now();
const F = C.makeFrame(bbox, elev, { ...C.DEFAULTS });
const feats = JSON.parse(fs.readFileSync("data/sample_features_ll.json"));
const parts = C.buildModel(F, feats);
const files = C.model3mfXml(parts, "Revelstoke");
fs.mkdirSync("out/js", { recursive: true });
for (const [k, v] of Object.entries(files)) { const p = "out/js/" + k; fs.mkdirSync(p.split("/").slice(0, -1).join("/"), { recursive: true }); fs.writeFileSync(p, v); }
console.log("ms", Date.now() - t, "scale 1:" + F.scale, Object.fromEntries(Object.entries(parts).map(([k, m]) => [k, m.i.length / 3])));
