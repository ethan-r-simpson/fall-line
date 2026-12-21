// Sharper elevation where public lidar exists: Canada (NRCan HRDEM mosaic, 2 m) and the US (USGS 3DEP).
// Returns a sampler (lon, lat) -> metres or NaN where there is no lidar, so callers can fall back.
import { fromUrl, fromArrayBuffer } from "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/+esm";
import proj4 from "https://cdn.jsdelivr.net/npm/proj4@2.11.0/+esm";

proj4.defs("EPSG:3979", "+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs");
const STAC = "https://datacube.services.geo.ca/pgstac/api/search";
const USGS = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage";
const MAX_PX = 1600;

const ok = v => Number.isFinite(v) && v > -500 && v < 9000;
function bilinear(g, c, r) {
  if (c < 0 || r < 0 || c > g.W - 1 || r > g.H - 1) return NaN;
  const i = Math.min(Math.floor(c), g.W - 2), j = Math.min(Math.floor(r), g.H - 2), a = c - i, b = r - j, d = g.data, W = g.W;
  const v00 = d[j * W + i], v10 = d[j * W + i + 1], v01 = d[(j + 1) * W + i], v11 = d[(j + 1) * W + i + 1];
  if (!ok(v00) || !ok(v10) || !ok(v01) || !ok(v11) || [v00, v10, v01, v11].includes(g.nod)) return NaN;
  return v00 * (1 - a) * (1 - b) + v10 * a * (1 - b) + v01 * (1 - a) * b + v11 * a * b;
}
function coverage(sampler, box) {
  let good = 0, n = 0;
  for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) { n++; if (ok(sampler(box.w + (box.e - box.w) * i / 10, box.s + (box.n - box.s) * j / 10))) good++; }
  return good / n;
}

async function canada(box) {
  const r = await fetch(`${STAC}?collections=hrdem-mosaic-2m&bbox=${box.w},${box.s},${box.e},${box.n}&limit=10`);
  if (!r.ok) return null;
  const items = ((await r.json()).features || []).filter(f => f.assets && f.assets.dtm);
  if (!items.length) return null;
  const P = proj4("EPSG:4326", "EPSG:3979");
  const pts = [[box.w, box.s], [box.e, box.s], [box.e, box.n], [box.w, box.n], [(box.w + box.e) / 2, box.s], [(box.w + box.e) / 2, box.n]].map(p => P.forward(p));
  const minx = Math.min(...pts.map(p => p[0])) - 60, maxx = Math.max(...pts.map(p => p[0])) + 60;
  const miny = Math.min(...pts.map(p => p[1])) - 60, maxy = Math.max(...pts.map(p => p[1])) + 60;
  const grids = [];
  for (const it of items) {
    const tiff = await fromUrl(it.assets.dtm.href);
    const img = await tiff.getImage();
    const [ox, oy] = img.getOrigin(), [rx, ry] = img.getResolution(), W0 = img.getWidth(), H0 = img.getHeight();
    const x0 = Math.max(0, Math.floor((minx - ox) / rx)), x1 = Math.min(W0, Math.ceil((maxx - ox) / rx));
    const y0 = Math.max(0, Math.floor((maxy - oy) / ry)), y1 = Math.min(H0, Math.ceil((miny - oy) / ry));
    if (x1 - x0 < 4 || y1 - y0 < 4) continue;
    const k = Math.max(1, Math.ceil(Math.max(x1 - x0, y1 - y0) / MAX_PX)), W = Math.ceil((x1 - x0) / k), H = Math.ceil((y1 - y0) / k);
    const data = await tiff.readRasters({ window: [x0, y0, x1, y1], width: W, height: H, samples: [0], interleave: true, resampleMethod: "bilinear" });
    grids.push({ data, W, H, nod: img.getGDALNoData(), x0: ox + x0 * rx, y0: oy + y0 * ry, dx: (x1 - x0) * rx / W, dy: (y1 - y0) * ry / H });
  }
  if (!grids.length) return null;
  return (lon, lat) => {
    const [x, y] = P.forward([lon, lat]);
    for (const g of grids) { const v = bilinear(g, (x - g.x0) / g.dx - 0.5, (y - g.y0) / g.dy - 0.5); if (ok(v)) return v; }
    return NaN;
  };
}

async function usa(box) {
  const k = Math.cos((box.s + box.n) / 2 * Math.PI / 180), ar = ((box.n - box.s)) / ((box.e - box.w) * k);
  const W = ar > 1 ? Math.round(MAX_PX / ar) : MAX_PX, H = ar > 1 ? MAX_PX : Math.round(MAX_PX * ar);
  const url = `${USGS}?bbox=${box.w},${box.s},${box.e},${box.n}&bboxSR=4326&imageSR=4326&size=${W},${H}&format=tiff&pixelType=F32&noData=-9999&interpolation=RSP_BilinearInterpolation&f=image`;
  const r = await fetch(url); if (!r.ok) return null;
  const tiff = await fromArrayBuffer(await r.arrayBuffer()), img = await tiff.getImage();
  const data = await img.readRasters({ samples: [0], interleave: true });
  const g = { data, W: img.getWidth(), H: img.getHeight(), nod: -9999 };
  return (lon, lat) => bilinear(g, (lon - box.w) / (box.e - box.w) * g.W - 0.5, (box.n - lat) / (box.n - box.s) * g.H - 0.5);
}

// Try Canada, then the US. Only for areas up to ~15 km across, where it makes a visible difference.
export async function lidarSampler(box) {
  const km = Math.max((box.e - box.w) * 111.32 * Math.cos(box.s * Math.PI / 180), (box.n - box.s) * 110.54);
  if (km > 15) return null;
  const lon = (box.w + box.e) / 2, lat = (box.s + box.n) / 2;
  if (lon > -50 || lon < -180 || lat < 17) return null; // only North America has these lidar sets
  // 3DEP also answers outside the US with coarser data, so only ask it for places south of the border
  const inUS = (lat < 49 && lon < -95) || (lat < 45.3 && lon >= -95) || (lon < -141 && lat > 51) || lat < 25;
  for (const [name, credit, fn] of [["Natural Resources Canada HRDEM", "Natural Resources Canada HRDEM lidar (Open Government Licence, Canada) where it covers the area, and Terrarium tiles elsewhere", canada], ["USGS 3DEP", "USGS 3D Elevation Program lidar where it covers the area, and Terrarium tiles elsewhere", usa]]) {
    if (fn === usa && !inUS) continue;
    try { const s = await fn(box); if (s && coverage(s, box) > 0.3) return { sampler: s, name, credit, resM: Math.max(2, km * 1000 / 1600) }; } catch (err) { /* try the next source */ }
  }
  return null;
}
