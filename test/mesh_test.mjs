// node test/mesh_test.mjs — builds a synthetic hill with every option and checks each part is closed.
import * as C from "../core.js";
import { check } from "./shells.mjs";
const box = { s: 50.0, w: -118.0, n: 50.02, e: -117.97 };
const elev = (x, y) => 1200 + 600 * Math.exp(-((x - 1100) ** 2 + (y - 1300) ** 2) / 6e5) + 20 * Math.sin(x / 90);
const line = (a, b, n = 20) => Array.from({ length: n }, (_, k) => [a[0] + (b[0] - a[0]) * k / (n - 1), a[1] + (b[1] - a[1]) * k / (n - 1)]);
const feats = {
  runs: ["novice", "easy", "intermediate", "advanced", "expert", "unrated"].map((diff, k) =>
    ({ diff, id: "t" + k, pts: line([-117.988 + k * 0.002, 50.015], [-117.992 + k * 0.003, 50.003]) })),
  lifts: [line([-117.986, 50.004], [-117.985, 50.016])],
};
let fails = 0;
for (const scheme of ["na", "eu"]) for (const liftColour of ["red", "black", "none"]) for (const tiltDeg of [0, 40]) {
  const F = C.makeFrame(box, elev, { ...C.DEFAULTS, tiltDeg, smoothLevel: 0.6 });
  const parts = C.buildModel(F, feats, { scheme, liftColour });
  for (const [k, m] of Object.entries(parts)) if (m.i.length) {
    const r = check(m); if (r.badEdges || r.vol <= 0) { fails++; console.log("FAIL", scheme, liftColour, tiltDeg, k, r); }
  }
}
console.log(fails ? `${fails} failures` : "all parts closed");
process.exit(fails ? 1 : 0);
