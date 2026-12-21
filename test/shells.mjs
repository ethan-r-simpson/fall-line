import fs from "fs"; import * as C from "../app/core.js";
// check each shell of a MeshB: closed (each edge used twice, opposite dirs) and signed volume
export function check(m) {
  const E = new Map(); let bad = 0;
  for (let a = 0; a < m.i.length; a += 3) for (const [u, v] of [[0,1],[1,2],[2,0]]) { const k = m.i[a+u] + "_" + m.i[a+v]; E.set(k, (E.get(k)||0)+1); }
  for (const [k, c] of E) { const [u, v] = k.split("_"); if (c !== 1 || E.get(v + "_" + u) !== 1) bad++; }
  let vol = 0; const p = m.p;
  for (let a = 0; a < m.i.length; a += 3) { const [i,j,k] = [m.i[a]*3, m.i[a+1]*3, m.i[a+2]*3];
    vol += (p[i]*(p[j+1]*p[k+2]-p[j+2]*p[k+1]) - p[i+1]*(p[j]*p[k+2]-p[j+2]*p[k]) + p[i+2]*(p[j]*p[k+1]-p[j+1]*p[k]))/6; }
  return { badEdges: bad, vol: +vol.toFixed(3) };
}
export const _x=1;
if (process.argv[1].endsWith("shells.mjs")) {
const flat = C.flatShape(C.symbols.double(10, 10, 2.2), 0, 1);
console.log("double", check(flat));
console.log("circle", check(C.flatShape(C.symbols.circle(0, 0, 1), 0, 1)));
const F = { P: { ...C.DEFAULTS }, y0: 0, depth: 100, zAt: () => 5 };
console.log("ribbon", check(C.ribbon(F, [[10,10],[20,12],[30,30]], 1.3, 0.6)));
for (const d of C.dashes([[10,10],[40,40]]).slice(0,3)) console.log("dash", d.length, check(C.ribbon(F, d, 0.7, 0.9)));
}
