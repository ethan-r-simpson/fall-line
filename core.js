// Fall Line core: heightmap + ski runs/lifts -> multicolour printable meshes -> 3MF.
// Pure functions, no DOM, so they run in the browser and in Node tests.

export const PARTS = [ // print order; AMS slots are given in this order to the colours a model uses
  { key: "snow", colour: "#F2F1EC", label: "White", use: "snow" },
  { key: "green", colour: "#1E9E4A", label: "Green" },
  { key: "blue", colour: "#1565C0", label: "Blue" },
  { key: "red", colour: "#D3302F", label: "Red" },
  { key: "black", colour: "#161616", label: "Black" },
];
// Trail rating schemes: OSM piste:difficulty -> print colour, plus legend symbols
export const SCHEMES = {
  na: { name: "North America",
    diff: { novice: "green", easy: "green", intermediate: "blue", advanced: "black", expert: "black", freeride: "black", extreme: "black" },
    uses: { green: "easy runs", blue: "intermediate runs", black: "advanced and expert runs" },
    legend: [["green", "circle"], ["blue", "square"], ["black", "diamond"], ["black", "double"]] },
  eu: { name: "Europe",
    diff: { novice: "green", easy: "blue", intermediate: "red", advanced: "black", expert: "black", freeride: "black", extreme: "black" },
    uses: { green: "beginner runs", blue: "easy runs", red: "intermediate runs", black: "difficult runs" },
    legend: [["green", "circle"], ["blue", "circle"], ["red", "circle"], ["black", "circle"]] },
};
export const DIFF = SCHEMES.na.diff;
export const DEFAULTS = { widthMM: 140, exag: "auto", baseMM: 4, plinthMM: 13, plinthH: 6, gridMM: 0.5, smoothM: "auto",
  runW: 1.0, runH: 0.6, liftW: 0.6, liftH: 0.9, front: "W", tiltDeg: 0, tiltFrontH: 3 };

// ---------- geography ----------
export function lonLatToPx(lon, lat, z) {
  const n = 256 * 2 ** z, r = lat * Math.PI / 180;
  return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n];
}
export function tilesFor(b, z) { // b = {s,w,n,e}
  const [x0, y0] = lonLatToPx(b.w, b.n, z), [x1, y1] = lonLatToPx(b.e, b.s, z);
  return { z, tx0: Math.floor(x0 / 256), ty0: Math.floor(y0 / 256), tx1: Math.floor(x1 / 256), ty1: Math.floor(y1 / 256) };
}
export function pickZoom(b) { for (let z = 15; z >= 9; z--) { const t = tilesFor(b, z); if ((t.tx1 - t.tx0 + 1) * (t.ty1 - t.ty0 + 1) <= 20) return z; } return 9; }
export function terrariumDecode(rgba) { // Uint8ClampedArray 256*256*4 -> Float32Array metres
  const h = new Float32Array(256 * 256);
  for (let i = 0; i < h.length; i++) h[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768;
  return h;
}
export function localMetres(b) { // lon/lat -> metres from SW corner
  const k = 111320 * Math.cos((b.s + b.n) / 2 * Math.PI / 180);
  return { w: (b.e - b.w) * k, h: (b.n - b.s) * 110540, f: (lon, lat) => [(lon - b.w) * k, (lat - b.s) * 110540] };
}

// ---------- heightmap ----------
// mosaic: {data: Float32Array, W, H, tx0, ty0, z}; returns sampler(lon,lat) in metres
export function mosaicSampler(m) {
  return (lon, lat) => {
    const [px, py] = lonLatToPx(lon, lat, m.z);
    const x = Math.min(Math.max(px - m.tx0 * 256 - 0.5, 0), m.W - 1.001), y = Math.min(Math.max(py - m.ty0 * 256 - 0.5, 0), m.H - 1.001);
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, d = m.data, W = m.W;
    return d[j * W + i] * (1 - fx) * (1 - fy) + d[j * W + i + 1] * fx * (1 - fy) + d[(j + 1) * W + i] * (1 - fx) * fy + d[(j + 1) * W + i + 1] * fx * fy;
  };
}
function median(a, nx, ny, r) { // square median filter: drops small bumps and pits, keeps slopes and ridges
  if (r < 1) return a;
  const out = new Float32Array(a.length), win = new Float32Array((2 * r + 1) ** 2);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    let n = 0;
    for (let j = -r; j <= r; j++) { const yy = Math.min(Math.max(y + j, 0), ny - 1) * nx;
      for (let i = -r; i <= r; i++) win[n++] = a[yy + Math.min(Math.max(x + i, 0), nx - 1)]; }
    const w = win.subarray(0, n).sort(); out[y * nx + x] = w[n >> 1];
  }
  return out;
}
function blur(a, nx, ny, r) { // separable box blur x3 ~ gaussian
  if (r < 1) return a;
  let src = Float32Array.from(a), tmp = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      let s = 0, c = 0; for (let k = -r; k <= r; k++) { const xx = Math.min(Math.max(x + k, 0), nx - 1); s += src[y * nx + xx]; c++; }
      tmp[y * nx + x] = s / c;
    }
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      let s = 0, c = 0; for (let k = -r; k <= r; k++) { const yy = Math.min(Math.max(y + k, 0), ny - 1); s += tmp[yy * nx + x]; c++; }
      src[y * nx + x] = s / c;
    }
  }
  return src;
}

export function autoExag(reliefMM, widthMM) {
  return Math.round(Math.min(3.5, Math.max(1.3, 0.33 * widthMM / Math.max(reliefMM, 0.1))) * 10) / 10;
}
// Box around the runs and lifts, padded, so the print is filled by the ski area
export function fitBox(features, padFrac = 0.12, minPadM = 250) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const line of [...features.runs.map(r => r.pts), ...features.lifts]) for (const [lon, lat] of line) { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lon); e = Math.max(e, lon); }
  if (s > n) return null;
  const k = 111320 * Math.cos((s + n) / 2 * Math.PI / 180);
  const pl = Math.max((n - s) * padFrac, minPadM / 110540), pw = Math.max((e - w) * padFrac, minPadM / k);
  return { s: s - pl, w: w - pw, n: n + pl, e: e + pw };
}
// View frame: u to the right, v away from the viewer, for the chosen front side.
function viewFrame(front, wm, hm) {
  if (front === "S") return { uw: wm, vh: hm, fwd: (x, y) => [x, y], inv: (u, v) => [u, v] };
  if (front === "W") return { uw: hm, vh: wm, fwd: (x, y) => [hm - y, x], inv: (u, v) => [v, hm - u] };
  if (front === "N") return { uw: wm, vh: hm, fwd: (x, y) => [wm - x, hm - y], inv: (u, v) => [wm - u, hm - v] };
  return { uw: hm, vh: wm, fwd: (x, y) => [y, wm - x], inv: (u, v) => [wm - v, u] }; // E
}

// elevAtLocal(xm, ym) -> metres. Returns a model frame used by everything else.
export function makeFrame(bbox, elevAtLocal, P) {
  const L = localMetres(bbox), V = viewFrame(P.front, L.w, L.h);
  const s = P.widthMM / V.uw, depth = V.vh * s;
  const nx = Math.round(P.widthMM / P.gridMM) + 1, ny = Math.round(depth / P.gridMM) + 1;
  let g = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const [x, y] = V.inv(i / (nx - 1) * V.uw, j / (ny - 1) * V.vh); g[j * nx + i] = elevAtLocal(x, y);
  }
  // Smoothing: wide enough to hide the elevation source's steps and noise, and at least about 1 mm on the
  // print at the Smooth setting, because the height boost makes small bumps stand out.
  const lvl = P.smoothLevel ?? 1;
  const smoothM = P.smoothM === "auto" ? Math.max(2 * (P.srcResM || 30), V.uw / 250) * lvl : P.smoothM;
  const sigmaCells = Math.max(smoothM * s / P.gridMM, 3 * lvl);
  // median passes first remove the little bumps and divots (pits, mounds, cut banks) that a blur only spreads out
  const mr = Math.round(4 * lvl); g = median(median(g, nx, ny, mr), nx, ny, mr);
  g = blur(g, nx, ny, Math.max(1, Math.round(sigmaCells / 1.2)));
  let lo = Infinity, hi = -Infinity; for (const v of g) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  // auto height boost: small hills get more lift so the relief reads, big mountains stay near true shape
  const exag = P.exag === "auto" ? autoExag((hi - lo) * s, P.widthMM) : P.exag;
  const Z = g.map(v => P.baseMM + (v - lo) * s * exag);
  const y0 = P.plinthMM, gx = P.widthMM / (nx - 1), gy = depth / (ny - 1);
  const zAt = (X, Y) => {
    const fx = Math.min(Math.max(X / gx, 0), nx - 1.001), fy = Math.min(Math.max((Y - y0) / gy, 0), ny - 1.001);
    const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j;
    return Z[j * nx + i] * (1 - a) * (1 - b) + Z[j * nx + i + 1] * a * (1 - b) + Z[(j + 1) * nx + i] * (1 - a) * b + Z[(j + 1) * nx + i + 1] * a * b;
  };
  const toMM = (lon, lat) => { const [x, y] = L.f(lon, lat), [u, v] = V.fwd(x, y); return [u * s, v * s + y0]; };
  return { P, nx, ny, Z, gx, gy, y0, depth, s, zAt, toMM, minM: lo, maxM: hi, exag, scale: Math.round(1000 / s) };
}

// ---------- meshes ----------
class MeshB { constructor() { this.p = []; this.i = []; }
  v(x, y, z) { this.p.push(x, y, z); return this.p.length / 3 - 1; }
  t(a, b, c) { this.i.push(a, b, c); }
  q(a, b, c, d) { this.t(a, b, c); this.t(a, c, d); }
  append(m) { const o = this.p.length / 3; for (const x of m.p) this.p.push(x); for (const k of m.i) this.i.push(k + o); return this; }
}
// Front strip tilted up like a nameplate: its top is a slope rising toward the terrain at tiltDeg.
// Returns a function that moves a point placed on the flat strip (top at z = plinthH) onto the slope,
// keeping sizes along the slope so the title and legend are not stretched.
export function stripTilt(F) {
  const P = F.P, a = (P.tiltDeg || 0) * Math.PI / 180;
  if (!a) return null;
  const yc = F.y0 / 2, f = P.tiltFrontH, c = Math.cos(a), sn = Math.sin(a), zc = f + yc * Math.tan(a);
  return (x, y, z) => { const h = z - P.plinthH, d = y - yc; return [x, yc + d * c - h * sn, zc + d * sn + h * c]; };
}
function stripBlock(F) { // the front strip as a solid: a flat box, or a wedge when tilted
  const P = F.P, W = (F.nx - 1) * F.gx, a = (P.tiltDeg || 0) * Math.PI / 180;
  const m = box(0, 0, 0, W, F.y0, P.plinthH);
  if (a) for (let k = 2; k < m.p.length; k += 3) if (m.p[k] > 0) m.p[k] = P.tiltFrontH + m.p[k - 1] * Math.tan(a);
  return m;
}
export function terrainSolid(F) {
  const { nx, ny, Z, gx, gy, y0, P } = F, m = new MeshB();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) m.v(i * gx, y0 + j * gy, Z[j * nx + i]);
  const id = (i, j) => j * nx + i;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) m.q(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1));
  const per = [];
  for (let i = 0; i < nx; i++) per.push(id(i, 0));
  for (let j = 1; j < ny; j++) per.push(id(nx - 1, j));
  for (let i = nx - 2; i >= 0; i--) per.push(id(i, ny - 1));
  for (let j = ny - 2; j > 0; j--) per.push(id(0, j));
  const b0 = m.p.length / 3, k = per.length;
  for (const t of per) m.v(m.p[t * 3], m.p[t * 3 + 1], 0);
  for (let a = 0; a < k; a++) { const n = (a + 1) % k; m.t(per[a], b0 + a, b0 + n); m.t(per[a], b0 + n, per[n]); }
  const c = m.v((nx - 1) * gx / 2, y0 + (ny - 1) * gy / 2, 0);
  for (let a = 0; a < k; a++) m.t(c, b0 + (a + 1) % k, b0 + a);
  m.append(stripBlock(F));
  return m;
}
export function box(x0, y0, z0, x1, y1, z1) {
  const m = new MeshB(), v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map(p => m.v(...p));
  [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].forEach(f => m.q(...f.map(k => v[k])));
  return m;
}
function resample(pts, step) {
  const out = [pts[0]];
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1], [bx, by] = pts[k], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / step));
    for (let t = 1; t <= n; t++) out.push([ax + (bx - ax) * t / n, ay + (by - ay) * t / n]);
  }
  return out;
}
function inside(F, x, y, pad) { return x > pad && x < F.P.widthMM - pad && y > F.y0 + pad && y < F.y0 + F.depth - pad; }
function clipRuns(F, pts, pad) { // split a polyline where it leaves the model
  const segs = []; let cur = [];
  for (const p of pts) { if (inside(F, p[0], p[1], pad)) cur.push(p); else { if (cur.length > 1) segs.push(cur); cur = []; } }
  if (cur.length > 1) segs.push(cur); return segs;
}
// Closed prism that follows a polyline and drapes on the terrain.
export function ribbon(F, ptsMM, w, h, out = new MeshB()) {
  for (const seg of clipRuns(F, resample(ptsMM, 0.4), w)) {
    const n = seg.length; if (n < 2) continue;
    const base = out.p.length / 3, hw = w / 2;
    for (let k = 0; k < n; k++) {
      const a = seg[Math.max(0, k - 1)], b = seg[Math.min(n - 1, k + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
      const nxv = -dy * hw, nyv = dx * hw, [x, y] = seg[k];
      const zl = F.zAt(x + nxv, y + nyv), zr = F.zAt(x - nxv, y - nyv);
      out.v(x + nxv, y + nyv, zl + h); out.v(x - nxv, y - nyv, zr + h);
      out.v(x + nxv, y + nyv, zl - 0.02); out.v(x - nxv, y - nyv, zr - 0.02);
    }
    for (let k = 0; k < n - 1; k++) {
      const A = base + k * 4, B = A + 4; // 0 lt,1 rt,2 lb,3 rb
      out.q(A + 0, A + 1, B + 1, B + 0); out.q(A + 2, B + 2, B + 3, A + 3);
      out.q(A + 0, B + 0, B + 2, A + 2); out.q(A + 1, A + 3, B + 3, B + 1);
    }
    const s0 = base, s1 = base + (n - 1) * 4;
    out.q(s0 + 0, s0 + 2, s0 + 3, s0 + 1); out.q(s1 + 0, s1 + 1, s1 + 3, s1 + 2);
  }
  return out;
}
export function dashes(pts, dash = 2.2, gap = 1.1) {
  const r = resample(pts, 0.2), out = []; let acc = 0, cur = [r[0]], on = true;
  for (let k = 1; k < r.length; k++) {
    acc += Math.hypot(r[k][0] - r[k - 1][0], r[k][1] - r[k - 1][1]);
    if (on) cur.push(r[k]);
    if (acc >= (on ? dash : gap)) { if (on && cur.length > 1) out.push(cur); on = !on; acc = 0; cur = [r[k]]; }
  }
  if (on && cur.length > 1) out.push(cur); return out;
}
// Flat raised shape on the plinth from a list of 2-D outer rings (convex or star-shaped around its mean)
export function flatShape(rings, z0, z1, out = new MeshB()) {
  for (const ring of rings) {
    const n = ring.length, b = out.p.length / 3, cx = ring.reduce((s, p) => s + p[0], 0) / n, cy = ring.reduce((s, p) => s + p[1], 0) / n;
    for (const [x, y] of ring) { out.v(x, y, z1); out.v(x, y, z0); }
    const ct = out.v(cx, cy, z1), cb = out.v(cx, cy, z0);
    for (let k = 0; k < n; k++) { const a = b + k * 2, c = b + ((k + 1) % n) * 2; out.t(ct, a, c); out.t(cb, c + 1, a + 1); out.q(a, a + 1, c + 1, c); }
  }
  return out;
}
export const symbols = {
  circle: (cx, cy, r) => [Array.from({ length: 40 }, (_, k) => [cx + r * Math.cos(k / 40 * 2 * Math.PI), cy + r * Math.sin(k / 40 * 2 * Math.PI)])],
  square: (cx, cy, r) => [[[cx - r * .85, cy - r * .85], [cx + r * .85, cy - r * .85], [cx + r * .85, cy + r * .85], [cx - r * .85, cy + r * .85]]],
  diamond: (cx, cy, r) => [[[cx, cy - r * 1.15], [cx + r * .85, cy], [cx, cy + r * 1.15], [cx - r * .85, cy]]],
  double: (cx, cy, r) => [...symbols.diamond(cx - r * .9, cy, r), ...symbols.diamond(cx + r * .9, cy, r)],
};

// features: {runs:[{diff, pts:[[lon,lat],...]}], lifts:[[[lon,lat],...]]}
// opts: scheme ("na"|"eu"), liftColour ("red"|"black"|"none"), legend (bool), textMesh
export function buildModel(F, features, opts = {}) {
  const P = F.P, S = SCHEMES[opts.scheme || "na"], liftC = opts.liftColour || "red";
  const parts = { snow: terrainSolid(F), green: new MeshB(), blue: new MeshB(), red: new MeshB(), black: new MeshB() };
  const rank = { green: 0, blue: 1, red: 2, black: 3 };
  const col = r => S.diff[r.diff] || (opts.scheme === "eu" ? "red" : "blue");
  const runs = [...features.runs].sort((a, b) => rank[col(a)] - rank[col(b)]);
  for (const r of runs) ribbon(F, r.pts.map(p => F.toMM(...p)), P.runW, P.runH + rank[col(r)] * 0.02, parts[col(r)]);
  if (liftC !== "none") for (const l of features.lifts) {
    const mm = l.map(p => F.toMM(...p));
    for (const d of dashes(mm)) ribbon(F, d, P.liftW, P.liftH, parts[liftC]);
    for (const e of [mm[0], mm[mm.length - 1]]) if (inside(F, e[0], e[1], 1)) {
      const z = F.zAt(e[0], e[1]); flatShape(symbols.circle(e[0], e[1], P.liftW * 1.4), z - 0.02, z + P.liftH, parts[liftC]);
    }
  }
  const strip = { green: new MeshB(), blue: new MeshB(), red: new MeshB(), black: new MeshB() };
  if (opts.legend !== false) {
    const W = P.widthMM, yc = F.y0 / 2, z0 = P.plinthH - 0.02, z1 = P.plinthH + 0.6;
    let x = W - 6 - 2.2;
    const used = new Set(runs.map(col));
    const items = S.legend.filter(([c]) => opts.scheme !== "eu" || used.has(c)).reverse();
    for (const [c, shape] of items) { flatShape(symbols[shape](shape === "double" ? x - 1.6 : x, yc, 2.2), z0, z1, strip[c]); x -= shape === "double" ? 13 : 10; }
    if (liftC !== "none") { // a short dashed bar for lifts
      for (let k = 0; k < 3; k++) flatShape([[[x - 4 + k * 3, yc - 0.5], [x - 2 + k * 3, yc - 0.5], [x - 2 + k * 3, yc + 0.5], [x - 4 + k * 3, yc + 0.5]]], z0, z1, strip[liftC]);
    }
  }
  if (opts.textMesh) strip.black.append(opts.textMesh);
  const tilt = stripTilt(F);
  for (const [c, m] of Object.entries(strip)) {
    if (tilt) for (let k = 0; k < m.p.length; k += 3) { const q = tilt(m.p[k], m.p[k + 1], m.p[k + 2]); m.p[k] = q[0]; m.p[k + 1] = q[1]; m.p[k + 2] = q[2]; }
    parts[c].append(m);
  }
  return parts;
}
export function slotsFor(parts) { // [{key, slot, colour, label}] for the colours this model uses
  return PARTS.filter(p => parts[p.key] && parts[p.key].i.length).map((p, n) => ({ ...p, slot: n + 1 }));
}

// ---------- 3MF ----------
export function model3mfXml(parts, name = "Fall Line model") {
  const used = slotsFor(parts), keys = used.map(p => p.key);
  const f = x => (Math.round(x * 1000) / 1000).toString();
  let objs = "", comps = "", cfg = "";
  keys.forEach((k, n) => {
    const m = parts[k], id = n + 1; let v = "", t = "";
    for (let a = 0; a < m.p.length; a += 3) v += `<vertex x="${f(m.p[a])}" y="${f(m.p[a + 1])}" z="${f(m.p[a + 2])}"/>`;
    for (let a = 0; a < m.i.length; a += 3) t += `<triangle v1="${m.i[a]}" v2="${m.i[a + 1]}" v3="${m.i[a + 2]}"/>`;
    objs += `<object id="${id}" type="model" name="${k}"><mesh><vertices>${v}</vertices><triangles>${t}</triangles></mesh></object>`;
    comps += `<component objectid="${id}"/>`;
    const slot = used[n].slot;
    cfg += `<part id="${id}" subtype="normal_part"><metadata key="name" value="${k}"/><metadata key="extruder" value="${slot}"/></part>`;
  });
  const pid = keys.length + 1, esc = s => s.replace(/[<&"]/g, c => ({ "<": "&lt;", "&": "&amp;", '"': "&quot;" }[c]));
  return {
    "[Content_Types].xml": '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
    "3D/3dmodel.model": `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(name)}</metadata><resources>${objs}<object id="${pid}" type="model" name="${esc(name)}"><components>${comps}</components></object></resources><build><item objectid="${pid}"/></build></model>`,
    "Metadata/model_settings.config": `<?xml version="1.0" encoding="UTF-8"?><config><object id="${pid}"><metadata key="name" value="${esc(name)}"/><metadata key="extruder" value="1"/>${cfg}</object></config>`,
  };
}

// ---------- OpenStreetMap ----------
export function overpassQuery(b) {
  const bb = `${b.s},${b.w},${b.n},${b.e}`;
  return `[out:json][timeout:60];(way["piste:type"="downhill"](${bb});relation["piste:type"="downhill"](${bb});way["aerialway"]["aerialway"!~"zip_line|goods|pylon|station"](${bb}););out geom;`;
}
export function parseOverpass(json) {
  const runs = [], lifts = [];
  for (const e of json.elements || []) {
    const t = e.tags || {};
    const lines = e.type === "way" ? [e.geometry] : (e.members || []).filter(m => m.type === "way" && m.geometry).map(m => m.geometry);
    lines.forEach((g, gi) => {
      if (!g || g.length < 2) return;
      const pts = g.map(p => [p.lon, p.lat]);
      if (t.aerialway) lifts.push(pts);
      else if (t["piste:type"] === "downhill") {
        const closed = g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
        if (closed && t.area !== "no") return; // ski-area and glade outlines clutter the print
        runs.push({ diff: t["piste:difficulty"] || "unrated", pts, name: t.name || "", id: (e.type === "way" ? "w" : "r") + e.id + (e.type === "way" ? "" : "_" + gi) });
      }
    });
  }
  return { runs, lifts };
}
export function resortSearchQuery(name) {
  const safe = name.replace(/["\\]/g, "");
  return `[out:json][timeout:25];nwr["landuse"="winter_sports"]["name"~"${safe}",i];out bb tags 10;`;
}
