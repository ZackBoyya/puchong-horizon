import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '..', 'public', 'data', 'puchong-jaya.json');

// Origin: Heart of Bandar Puchong Jaya
const ORIGIN_LAT = 3.0455;
const ORIGIN_LON = 101.6195;

// Bounding Box: ~3.37 km N-S x 2.67 km E-W
const BBOX = {
  south: 3.0295,
  west: 101.6085,
  north: 3.0600,
  east: 101.6325,
};

const METERS_PER_DEG_LAT = 110574;
const METERS_PER_DEG_LON = 111320 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

function project(lat, lon) {
  const x = (lon - ORIGIN_LON) * METERS_PER_DEG_LON;
  const z = -(lat - ORIGIN_LAT) * METERS_PER_DEG_LAT;
  return [round1(x), round1(z)];
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const OVERPASS_QUERY = `
[out:json][timeout:45];
(
  way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|residential|unclassified|service)$"]["service"!~"^(parking_aisle|driveway)$"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["railway"~"^(light_rail|rail)$"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  node["railway"="station"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["building"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["natural"="water"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["waterway"~"^(riverbank|canal|river)$"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["leisure"="park"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["landuse"~"^(grass|forest|meadow|recreation_ground)$"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
);
out body;
>;
out skel qt;
`.trim();

async function fetchOverpass() {
  let lastErr = null;
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      console.log(`Fetching OSM data from ${url} ...`);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 55000);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'PuchongHorizonGame/1.0',
        },
        body: `data=${encodeURIComponent(OVERPASS_QUERY)}`,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const data = await res.json();
      if (!data.elements || data.elements.length < 100) {
        throw new Error(`Too few OSM elements returned: ${data.elements?.length ?? 0}`);
      }
      console.log(`Received ${data.elements.length} OSM elements from ${url}`);
      return data;
    } catch (err) {
      console.warn(`Failed ${url}: ${err.message}`);
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('All Overpass endpoints failed');
}

function classifyRoad(tags) {
  const hw = tags.highway || '';
  if (hw === 'motorway' || hw === 'motorway_link' || hw === 'trunk' || hw === 'trunk_link') {
    return 'motorway';
  }
  if (hw === 'primary' || hw === 'primary_link') return 'primary';
  if (hw === 'secondary' || hw === 'secondary_link' || hw === 'tertiary' || hw === 'tertiary_link') {
    return 'secondary';
  }
  if (hw === 'service') return 'service';
  return 'residential';
}

function roadWidth(cls, tags) {
  const lanes = Number.parseInt(tags.lanes || '', 10);
  const hw = tags.highway || '';
  const isLink = hw.endsWith('_link');
  if (cls === 'motorway') {
    if (isLink) return 7.5;
    if (Number.isFinite(lanes) && lanes >= 2) return Math.min(20, lanes * 3.8 + 1.8);
    return 15;
  }
  if (cls === 'primary') {
    if (isLink) return 7;
    if (Number.isFinite(lanes) && lanes >= 2) return Math.min(16, lanes * 3.5 + 1.2);
    return 11;
  }
  if (cls === 'secondary') {
    if (Number.isFinite(lanes) && lanes >= 2) return Math.min(13, lanes * 3.4 + 0.8);
    return 8.5;
  }
  if (cls === 'service') return 5.0;
  return 6.5;
}

function polygonArea(pts) {
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    area += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  }
  return Math.abs(area) / 2;
}

function polygonCentroid(pts) {
  let cx = 0;
  let cz = 0;
  for (const p of pts) {
    cx += p[0];
    cz += p[1];
  }
  return [cx / pts.length, cz / pts.length];
}

function seededHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function parseMeters(val) {
  if (!val) return NaN;
  const m = String(val).match(/[\d.]+/);
  return m ? Number.parseFloat(m[0]) : NaN;
}

const KENARI_CENTER = project(3.0431, 101.6211);
const IOI_CENTER = project(3.0455, 101.6198);
const SETIAWALK_CENTER = project(3.0332, 101.6168);

function dist2D(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function classifyBuilding(tags, area, centroid, idStr) {
  const b = (tags.building || '').toLowerCase();
  const name = (tags.name || '').toLowerCase();
  const levels = parseMeters(tags['building:levels']);
  const explicitH = parseMeters(tags.height);
  const rand = seededHash(idStr);

  const nearKenari = dist2D(centroid, KENARI_CENTER) < 340;
  const nearIOI = dist2D(centroid, IOI_CENTER) < 280;
  const nearSetia = dist2D(centroid, SETIAWALK_CENTER) < 280;

  let kind = 'residential';
  if (
    b === 'apartments' ||
    b === 'condominium' ||
    b === 'hotel' ||
    (Number.isFinite(levels) && levels >= 8) ||
    name.includes('residence') ||
    name.includes('condo') ||
    name.includes('apart') ||
    name.includes('tower') ||
    name.includes('suite')
  ) {
    kind = 'highrise';
  } else if (b === 'industrial' || b === 'warehouse' || b === 'factory' || b === 'manufacture') {
    kind = 'industrial';
  } else if (b === 'retail' && (nearKenari || nearSetia || area < 650)) {
    kind = 'shophouse';
  } else if (
    b === 'commercial' ||
    b === 'office' ||
    b === 'retail' ||
    b === 'supermarket' ||
    name.includes('mall') ||
    name.includes('plaza') ||
    name.includes('boulevard') ||
    name.includes('bank') ||
    name.includes('hotel') ||
    name.includes('setiawalk')
  ) {
    kind = area < 450 && nearKenari ? 'shophouse' : 'commercial';
  } else if (nearKenari && area >= 60 && area <= 600) {
    kind = 'shophouse';
  } else if ((nearIOI || nearSetia) && area > 220) {
    kind = 'commercial';
  } else if (area > 2200 && b === 'yes') {
    kind = 'commercial';
  } else if (b === 'terrace' || b === 'house' || b === 'residential' || b === 'semidetached_house' || b === 'detached') {
    kind = 'residential';
  } else if (area > 500 && area < 2000 && (nearKenari || nearIOI || nearSetia)) {
    kind = 'commercial';
  }

  let height;
  if (Number.isFinite(explicitH) && explicitH >= 3 && explicitH <= 180) {
    height = explicitH;
  } else if (Number.isFinite(levels) && levels >= 1 && levels <= 50) {
    const floorH = kind === 'highrise' ? 3.2 : kind === 'commercial' ? 3.8 : kind === 'shophouse' ? 3.6 : 3.1;
    height = levels * floorH + (kind === 'highrise' ? 3 : 1);
  } else if (kind === 'highrise') {
    height = 36 + rand * 38;
  } else if (kind === 'commercial') {
    height = 13 + rand * 16;
  } else if (kind === 'shophouse') {
    height = 9.8 + rand * 4.4;
  } else if (kind === 'industrial') {
    height = 8.5 + rand * 5;
  } else {
    height = 6.5 + rand * 2.8;
  }

  return { kind, height: round1(height) };
}

async function fetchElevationGrid() {
  const cols = 20;
  const rows = 20;
  const lats = [];
  const lons = [];
  for (let r = 0; r < rows; r++) {
    // Row 0 = north, Row rows-1 = south (so mapping from z works smoothly)
    const lat = BBOX.north - (r / (rows - 1)) * (BBOX.north - BBOX.south);
    for (let c = 0; c < cols; c++) {
      const lon = BBOX.west + (c / (cols - 1)) * (BBOX.east - BBOX.west);
      lats.push(lat.toFixed(5));
      lons.push(lon.toFixed(5));
    }
  }

  try {
    const values = [];
    for (let i = 0; i < lats.length; i += 100) {
      const latChunk = lats.slice(i, i + 100).join(',');
      const lonChunk = lons.slice(i, i + 100).join(',');
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${latChunk}&longitude=${lonChunk}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json.elevation) || json.elevation.length !== 100) {
        throw new Error('Unexpected elevation response shape');
      }
      values.push(...json.elevation);
    }

    // Sample LDP center (~3.0455, 101.6195) as baseline
    const baseIdx = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
    const baseline = values[baseIdx] ?? 26;

    // Gentle 3x3 smoothing pass for great drivability
    const smoothed = values.map((v) => v - baseline);
    const out = new Array(smoothed.length);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        let count = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) {
              const w = dr === 0 && dc === 0 ? 4 : 1;
              sum += smoothed[rr * cols + cc] * w;
              count += w;
            }
          }
        }
        // Keep vertical relief enjoyable without extreme cliffs
        out[r * cols + c] = round1(Math.max(-6, Math.min(48, (sum / count) * 0.85)));
      }
    }

    const [minX, minZ] = project(BBOX.north, BBOX.west);
    const [maxX, maxZ] = project(BBOX.south, BBOX.east);
    console.log(
      `Fetched real Open-Meteo DEM elevation (baseline ${baseline.toFixed(1)}m, local min ${Math.min(...out).toFixed(1)}m, max ${Math.max(...out).toFixed(1)}m)`
    );
    return {
      cols,
      rows,
      minX,
      maxX,
      minZ,
      maxZ,
      values: out,
      source: 'open-meteo',
    };
  } catch (err) {
    console.warn(`Open-Meteo elevation fallback triggered: ${err.message}`);
    const [minX, minZ] = project(BBOX.north, BBOX.west);
    const [maxX, maxZ] = project(BBOX.south, BBOX.east);
    const out = [];
    for (let r = 0; r < rows; r++) {
      const z = minZ + (r / (rows - 1)) * (maxZ - minZ);
      for (let c = 0; c < cols; c++) {
        const x = minX + (c / (cols - 1)) * (maxX - minX);
        // Flat LDP valley near x ~ -100..250, rising smoothly eastward into Bukit Puchong Jaya
        const eastDist = Math.max(0, x - 260);
        const hill = Math.min(36, Math.pow(eastDist / 1000, 1.45) * 28);
        const northRoll = Math.sin(z * 0.0022) * 3.5 * Math.min(1, eastDist / 500);
        const westGentle = x < -450 ? Math.min(8, ((-450 - x) / 800) * 6) : 0;
        out.push(round1(Math.max(0, hill + northRoll + westGentle)));
      }
    }
    return {
      cols,
      rows,
      minX,
      maxX,
      minZ,
      maxZ,
      values: out,
      source: 'synthetic-fallback',
    };
  }
}

async function main() {
  const osm = await fetchOverpass();
  const nodeMap = new Map();
  for (const el of osm.elements) {
    if (el.type === 'node') {
      nodeMap.set(el.id, [el.lat, el.lon, el.tags]);
    }
  }

  const roads = [];
  const rails = [];
  const stations = [];
  const buildings = [];
  const parks = [];
  const water = [];

  for (const el of osm.elements) {
    if (el.type === 'node' && el.tags?.railway === 'station') {
      const [x, z] = project(el.lat, el.lon);
      stations.push({
        id: el.id,
        name: el.tags.name || 'LRT Station',
        x,
        z,
      });
      continue;
    }
    if (el.type !== 'way' || !Array.isArray(el.nodes) || el.nodes.length < 2) continue;
    const tags = el.tags || {};

    const pts = [];
    for (const nid of el.nodes) {
      const n = nodeMap.get(nid);
      if (!n) continue;
      pts.push(project(n[0], n[1]));
    }
    if (pts.length < 2) continue;

    if (tags.highway) {
      const cls = classifyRoad(tags);
      const layer = Number.parseInt(tags.layer || '0', 10) || 0;
      const isBridge = tags.bridge === 'yes' || tags.bridge === 'viaduct' || layer >= 1;
      const oneway = tags.oneway === 'yes' || tags.oneway === '1' || tags.highway === 'motorway' || tags.highway === 'motorway_link';
      roads.push({
        id: el.id,
        cls,
        name: tags.name || tags.ref || '',
        ref: tags.ref || '',
        width: round1(roadWidth(cls, tags)),
        oneway,
        bridge: isBridge,
        layer,
        points: pts,
      });
      continue;
    }

    if (tags.railway === 'light_rail' || tags.railway === 'rail') {
      rails.push({
        id: el.id,
        name: tags.name || 'LRT Sri Petaling Line',
        points: pts,
      });
      continue;
    }

    if (tags.building && pts.length >= 4) {
      // Remove closing duplicate point if present
      const ring =
        pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
          ? pts.slice(0, -1)
          : pts;
      if (ring.length < 3) continue;
      const area = polygonArea(ring);
      if (area < 8 || area > 50000) continue;
      const centroid = polygonCentroid(ring);
      const { kind, height } = classifyBuilding(tags, area, centroid, String(el.id));
      buildings.push({
        id: el.id,
        kind,
        height,
        name: tags.name || undefined,
        ring,
      });
      continue;
    }

    if (tags.natural === 'water' || tags.waterway === 'riverbank' || tags.waterway === 'canal' || tags.waterway === 'river') {
      if (pts.length >= 4) {
        const ring =
          pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
            ? pts.slice(0, -1)
            : pts;
        if (ring.length >= 3 && polygonArea(ring) >= 30) {
          water.push({ id: el.id, ring });
        }
      }
      continue;
    }

    if (tags.leisure === 'park' || tags.landuse === 'grass' || tags.landuse === 'forest' || tags.landuse === 'meadow' || tags.landuse === 'recreation_ground') {
      if (pts.length >= 4) {
        const ring =
          pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
            ? pts.slice(0, -1)
            : pts;
        if (ring.length >= 3 && polygonArea(ring) >= 50) {
          parks.push({ id: el.id, ring });
        }
      }
    }
  }

  const elevation = await fetchElevationGrid();
  const [minX, minZ] = project(BBOX.north, BBOX.west);
  const [maxX, maxZ] = project(BBOX.south, BBOX.east);

  const output = {
    meta: {
      name: 'Bandar Puchong Jaya',
      originLat: ORIGIN_LAT,
      originLon: ORIGIN_LON,
      bbox: BBOX,
      bounds: { minX, maxX, minZ, maxZ },
      generatedAt: new Date().toISOString(),
    },
    elevation,
    roads,
    rails,
    stations,
    buildings,
    parks,
    water,
  };

  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  await fs.writeFile(OUT_PATH, JSON.stringify(output), 'utf-8');

  const stat = await fs.stat(OUT_PATH);
  const elevMin = Math.min(...elevation.values);
  const elevMax = Math.max(...elevation.values);
  console.log('--- Puchong Jaya Map Data Saved ---');
  console.log(`Path:      ${OUT_PATH} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`Roads:     ${roads.length}`);
  console.log(`Buildings: ${buildings.length}`);
  console.log(`Rails:     ${rails.length} | Stations: ${stations.length}`);
  console.log(`Parks:     ${parks.length} | Water: ${water.length}`);
  console.log(`Elevation: ${elevMin.toFixed(1)}m .. ${elevMax.toFixed(1)}m (${elevation.source})`);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
