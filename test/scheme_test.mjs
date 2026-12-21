import fs from "fs"; import * as C from "../app/core.js"; import { check } from "./shells.mjs";
const meta = JSON.parse(fs.readFileSync("data/dem.json")), [ny, nx] = meta.shape, res = meta.res;
const H = new Float32Array(fs.readFileSync("data/dem.f32").buffer.slice(0));
const [s, w, n, e] = meta.bbox;
const elev = (x, y) => { const c = Math.min(Math.max(x / res, 0), nx - 1.001), r = Math.min(Math.max((ny - 1) - y / res, 0), ny - 1.001);
  const i = Math.floor(c), j = Math.floor(r), a = c - i, b = r - j;
  return H[j*nx+i]*(1-a)*(1-b)+H[j*nx+i+1]*a*(1-b)+H[(j+1)*nx+i]*(1-a)*b+H[(j+1)*nx+i+1]*a*b; };
const F = C.makeFrame({ s, w, n, e }, elev, { ...C.DEFAULTS });
const feats = JSON.parse(fs.readFileSync("app/presets/revelstoke.json"));
for (const [scheme, lift] of [["na","red"],["eu","red"],["eu","black"],["na","none"]]) {
  const parts = C.buildModel(F, feats, { scheme, liftColour: lift });
  console.log(scheme, lift, C.slotsFor(parts).map(p => p.slot + ":" + p.key).join(" "), Object.entries(parts).filter(([k,m])=>m.i.length).map(([k, m]) => k + JSON.stringify(check(m))).join(" "));
  fs.writeFileSync(`out/${scheme}_${lift}.cfg`, C.model3mfXml(parts)["Metadata/model_settings.config"]);
}
