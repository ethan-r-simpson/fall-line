import fs from "fs"; import * as C from "../app/core.js"; import { check } from "./shells.mjs";
const meta = JSON.parse(fs.readFileSync("data/dem.json")), [ny, nx] = meta.shape, res = meta.res;
const H = new Float32Array(fs.readFileSync("data/dem.f32").buffer.slice(0));
const [s, w, n, e] = meta.bbox;
const elev = (x, y) => { const c = Math.min(Math.max(x / res, 0), nx - 1.001), r = Math.min(Math.max((ny - 1) - y / res, 0), ny - 1.001);
  const i = Math.floor(c), j = Math.floor(r), a = c - i, b = r - j;
  return H[j*nx+i]*(1-a)*(1-b)+H[j*nx+i+1]*a*(1-b)+H[(j+1)*nx+i]*(1-a)*b+H[(j+1)*nx+i+1]*a*b; };
const F = C.makeFrame({ s, w, n, e }, elev, { ...C.DEFAULTS, tiltDeg: 40 });
const feats = JSON.parse(fs.readFileSync("data/sample_features_ll.json"));
const parts = C.buildModel(F, feats);
for (const k in parts) console.log(k, check(parts[k]));
// legend symbols sit on the slope: check every strip vertex is within 1 mm above the slope plane
const t = Math.tan(40 * Math.PI / 180); let worst = 0, n2 = 0;
for (const c of ["green", "blue", "black"]) { const p = parts[c].p; for (let k = 0; k < p.length; k += 3) if (p[k + 1] < F.y0 - 0.01) { n2++; const d = (p[k + 2] - (3 + p[k + 1] * t)) * Math.cos(40 * Math.PI / 180); worst = Math.max(worst, Math.abs(d)); } }
console.log("strip verts", n2, "max distance from slope", worst.toFixed(3), "mm");
fs.writeFileSync("/tmp/tilt_parts.json", JSON.stringify(Object.fromEntries(Object.entries(parts).map(([k, m]) => [k, { p: m.p, i: m.i }]))));
