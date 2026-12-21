// Closed-mesh check: every edge used once in each direction, plus signed volume.
export function check(m) {
  const E = new Map(); let bad = 0;
  for (let a = 0; a < m.i.length; a += 3) for (const [u, v] of [[0, 1], [1, 2], [2, 0]]) { const k = m.i[a + u] + "_" + m.i[a + v]; E.set(k, (E.get(k) || 0) + 1); }
  for (const [k, c] of E) { const [u, v] = k.split("_"); if (c !== 1 || E.get(v + "_" + u) !== 1) bad++; }
  let vol = 0; const p = m.p;
  for (let a = 0; a < m.i.length; a += 3) { const [i, j, k] = [m.i[a] * 3, m.i[a + 1] * 3, m.i[a + 2] * 3];
    vol += (p[i] * (p[j + 1] * p[k + 2] - p[j + 2] * p[k + 1]) - p[i + 1] * (p[j] * p[k + 2] - p[j + 2] * p[k]) + p[i + 2] * (p[j] * p[k + 1] - p[j + 1] * p[k])) / 6; }
  return { badEdges: bad, vol: +vol.toFixed(3) };
}
