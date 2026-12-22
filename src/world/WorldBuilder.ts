import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BuildingFootprint, BuildingKind, RoadClass, RoadWay } from '../types';
import { isInsideLandmarkExclusion, ROAD_Y_OFFSET, WorldMapData } from './MapDataLoader';
import {
  createCommercialTextures,
  createConcreteRoofTexture,
  createHighriseTextures,
  createIndustrialTexture,
  createJerseyBarrierTexture,
  createResidentialTextures,
  createRoadTextures,
  createRoofTilesTexture,
  createShophouseTextures,
} from './textures';

export interface WorldHandles {
  root: THREE.Group;
  roadMaterials: THREE.MeshStandardMaterial[];
  emissiveBuildingMaterials: THREE.MeshStandardMaterial[];
  streetlightHeadMat: THREE.MeshStandardMaterial;
  waterMaterial: THREE.MeshStandardMaterial;
  updateCulling(playerX: number, playerZ: number): void;
}

const CHUNK_SIZE = 650;

function chunkKeyFor(x: number, z: number): string {
  return `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
}

function chunkCenterFromKey(key: string): [number, number] {
  const [cx, cz] = key.split(',').map(Number);
  return [(cx + 0.5) * CHUNK_SIZE, (cz + 0.5) * CHUNK_SIZE];
}

function pushChunkGeom(map: Map<string, THREE.BufferGeometry[]>, key: string, geom: THREE.BufferGeometry): void {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(geom);
}

function normalizeForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const posCount = g.getAttribute('position').count;
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

function safeMerge(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (list.length === 0) return null;
  const normalized = list.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  for (const g of list) g.dispose();
  for (const g of normalized) g.dispose();
  if (merged) {
    merged.computeBoundingSphere();
  }
  return merged;
}

interface SampledRoadPoint {
  x: number;
  z: number;
  y: number;
  lift: number;
}

function sampleRoadPoints(road: RoadWay, mapData: WorldMapData, extraY: number): SampledRoadPoint[] {
  const pts = road.points;
  const sampled: SampledRoadPoint[] = [];
  if (pts.length < 2) return sampled;

  const isElevated = road.bridge || road.layer >= 1;
  const targetStep = isElevated ? 7.5 : 14;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen < 0.2) continue;
    const l0 = mapData.getRoadVertexLift(road.id, i);
    const l1 = mapData.getRoadVertexLift(road.id, i + 1);
    const steps = Math.max(1, Math.ceil(segLen / targetStep));
    for (let s = 0; s < steps; s++) {
      const f = s / steps;
      const x = a[0] + (b[0] - a[0]) * f;
      const z = a[1] + (b[1] - a[1]) * f;
      const lift = l0 + (l1 - l0) * f;
      const y = mapData.getTerrainHeight(x, z) + extraY + lift;
      sampled.push({ x, z, y, lift });
    }
  }
  const last = pts[pts.length - 1];
  const lastLift = mapData.getRoadVertexLift(road.id, pts.length - 1);
  sampled.push({
    x: last[0],
    z: last[1],
    y: mapData.getTerrainHeight(last[0], last[1]) + extraY + lastLift,
    lift: lastLift,
  });
  return sampled;
}

interface RoadGeometryResult {
  chunkKey: string;
  surface: THREE.BufferGeometry;
  deckSide: THREE.BufferGeometry | null;
  curb: THREE.BufferGeometry | null;
  cap: THREE.BufferGeometry | null;
}

function buildEnhancedRoad(road: RoadWay, mapData: WorldMapData, extraY: number): RoadGeometryResult | null {
  const sampled = sampleRoadPoints(road, mapData, extraY);
  if (sampled.length < 2) return null;

  const midPt = sampled[Math.floor(sampled.length * 0.5)];
  const cKey = chunkKeyFor(midPt.x, midPt.z);

  const halfW = road.width * 0.5;
  const uvLenScale = road.cls === 'motorway' ? 20 : road.cls === 'primary' ? 16 : 12;

  const lefts: THREE.Vector3[] = [];
  const rights: THREE.Vector3[] = [];
  const vCoords: number[] = [];
  let distAcc = 0;

  for (let i = 0; i < sampled.length; i++) {
    const p = sampled[i];
    if (i > 0) distAcc += Math.hypot(p.x - sampled[i - 1].x, p.z - sampled[i - 1].z);

    const prev = sampled[Math.max(0, i - 1)];
    const next = sampled[Math.min(sampled.length - 1, i + 1)];
    let t1x = p.x - prev.x;
    let t1z = p.z - prev.z;
    const l1 = Math.hypot(t1x, t1z);
    if (l1 > 1e-4) {
      t1x /= l1;
      t1z /= l1;
    }
    let t2x = next.x - p.x;
    let t2z = next.z - p.z;
    const l2 = Math.hypot(t2x, t2z);
    if (l2 > 1e-4) {
      t2x /= l2;
      t2z /= l2;
    }

    let rx: number;
    let rz: number;
    let miter = 1;
    if (l1 > 1e-4 && l2 > 1e-4) {
      let tx = t1x + t2x;
      let tz = t1z + t2z;
      const tl = Math.hypot(tx, tz);
      if (tl > 1e-4) {
        tx /= tl;
        tz /= tl;
        rx = -tz;
        rz = tx;
        const n1x = -t1z;
        const n1z = t1x;
        const dot = Math.max(0.58, rx * n1x + rz * n1z);
        miter = Math.min(1.42, 1 / dot);
      } else {
        rx = -t1z;
        rz = t1x;
      }
    } else if (l2 > 1e-4) {
      rx = -t2z;
      rz = t2x;
    } else {
      rx = -t1z;
      rz = t1x;
    }

    lefts.push(new THREE.Vector3(p.x - rx * halfW * miter, p.y, p.z - rz * halfW * miter));
    rights.push(new THREE.Vector3(p.x + rx * halfW * miter, p.y, p.z + rz * halfW * miter));
    vCoords.push(distAcc / uvLenScale);
  }

  const sPos: number[] = [];
  const sNorm: number[] = [];
  const sUv: number[] = [];
  const dPos: number[] = [];
  const dUv: number[] = [];
  const cPos: number[] = [];
  const cUv: number[] = [];

  const isUrbanCurb = road.cls === 'primary' || road.cls === 'secondary';
  const deckDepth = 0.88;
  const skirtDepth = 0.62;

  for (let i = 0; i < sampled.length - 1; i++) {
    const l0 = lefts[i];
    const r0 = rights[i];
    const l1 = lefts[i + 1];
    const r1 = rights[i + 1];
    const v0 = vCoords[i];
    const v1 = vCoords[i + 1];

    sPos.push(l0.x, l0.y, l0.z, r0.x, r0.y, r0.z, l1.x, l1.y, l1.z);
    sPos.push(r0.x, r0.y, r0.z, r1.x, r1.y, r1.z, l1.x, l1.y, l1.z);
    for (let k = 0; k < 6; k++) sNorm.push(0, 1, 0);
    sUv.push(0, v0, 1, v0, 0, v1, 1, v0, 1, v1, 0, v1);

    const avgLift = (sampled[i].lift + sampled[i + 1].lift) * 0.5;
    if (avgLift > 0.65) {
      dPos.push(l0.x, l0.y - deckDepth, l0.z, l1.x, l1.y - deckDepth, l1.z, l1.x, l1.y, l1.z);
      dPos.push(l0.x, l0.y - deckDepth, l0.z, l1.x, l1.y, l1.z, l0.x, l0.y, l0.z);
      dPos.push(r0.x, r0.y - deckDepth, r0.z, r0.x, r0.y, r0.z, r1.x, r1.y, r1.z);
      dPos.push(r0.x, r0.y - deckDepth, r0.z, r1.x, r1.y, r1.z, r1.x, r1.y - deckDepth, r1.z);
      dPos.push(l0.x, l0.y - deckDepth, l0.z, l1.x, l1.y - deckDepth, l1.z, r0.x, r0.y - deckDepth, r0.z);
      dPos.push(r0.x, r0.y - deckDepth, r0.z, l1.x, l1.y - deckDepth, l1.z, r1.x, r1.y - deckDepth, r1.z);
      for (let k = 0; k < 18; k++) dUv.push(0, 0);
    } else if (isUrbanCurb || road.cls === 'motorway') {
      const lip = isUrbanCurb ? 0.06 : 0.0;
      cPos.push(l0.x, l0.y - skirtDepth, l0.z, l1.x, l1.y - skirtDepth, l1.z, l1.x, l1.y + lip, l1.z);
      cPos.push(l0.x, l0.y - skirtDepth, l0.z, l1.x, l1.y + lip, l1.z, l0.x, l0.y + lip, l0.z);
      cPos.push(r0.x, r0.y - skirtDepth, r0.z, r0.x, r0.y + lip, r0.z, r1.x, r1.y + lip, r1.z);
      cPos.push(r0.x, r0.y - skirtDepth, r0.z, r1.x, r1.y + lip, r1.z, r1.x, r1.y - skirtDepth, r1.z);
      for (let k = 0; k < 12; k++) cUv.push(0, 0);
    }
  }

  const surface = new THREE.BufferGeometry();
  surface.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  surface.setAttribute('normal', new THREE.Float32BufferAttribute(sNorm, 3));
  surface.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
  surface.computeVertexNormals();

  let deckSide: THREE.BufferGeometry | null = null;
  if (dPos.length > 0) {
    deckSide = new THREE.BufferGeometry();
    deckSide.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    deckSide.setAttribute('uv', new THREE.Float32BufferAttribute(dUv, 2));
    deckSide.computeVertexNormals();
  }

  let curb: THREE.BufferGeometry | null = null;
  if (cPos.length > 0) {
    curb = new THREE.BufferGeometry();
    curb.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    curb.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
    curb.computeVertexNormals();
  }

  const capParts: THREE.BufferGeometry[] = [];
  if (road.cls !== 'service') {
    for (const end of [sampled[0], sampled[sampled.length - 1]]) {
      if (end.lift > 0.3) continue;
      const cap = new THREE.CircleGeometry(halfW * 0.99, 10);
      cap.rotateX(-Math.PI / 2);
      cap.translate(end.x, end.y - 0.015, end.z);
      capParts.push(cap);
    }
  }
  const cap = safeMerge(capParts);

  return { chunkKey: cKey, surface, deckSide, curb, cap };
}

function appendSlopedBarrier(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  barrierChunks: Map<string, THREE.BufferGeometry[]>,
  mapData: WorldMapData
): void {
  const len = Math.hypot(x2 - x1, z2 - z1);
  if (len < 0.8) return;
  const h = 0.96;
  const bW = 0.30;
  const tW = 0.14;

  const tx = (x2 - x1) / len;
  const tz = (z2 - z1) / len;
  const rx = -tz;
  const rz = tx;

  const p0LB = [x1 - rx * bW, y1 - 0.08, z1 - rz * bW];
  const p0RB = [x1 + rx * bW, y1 - 0.08, z1 + rz * bW];
  const p0LT = [x1 - rx * tW, y1 + h, z1 - rz * tW];
  const p0RT = [x1 + rx * tW, y1 + h, z1 + rz * tW];
  const p1LB = [x2 - rx * bW, y2 - 0.08, z2 - rz * bW];
  const p1RB = [x2 + rx * bW, y2 - 0.08, z2 + rz * bW];
  const p1LT = [x2 - rx * tW, y2 + h, z2 - rz * tW];
  const p1RT = [x2 + rx * tW, y2 + h, z2 + rz * tW];

  const pos: number[] = [];
  const uv: number[] = [];
  const u1 = Math.max(0.5, len / 4.2);

  const quad = (a: number[], b: number[], c: number[], d: number[], uEnd: number, vEnd = 1) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    pos.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    uv.push(0, 0, uEnd, 0, uEnd, vEnd, 0, 0, uEnd, vEnd, 0, vEnd);
  };

  quad(p0LB, p1LB, p1LT, p0LT, u1, 1);
  quad(p1RB, p0RB, p0RT, p1RT, u1, 1);
  quad(p0LT, p1LT, p1RT, p0RT, u1, 0.25);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  pushChunkGeom(barrierChunks, chunkKeyFor((x1 + x2) * 0.5, (z1 + z2) * 0.5), g);

  mapData.colliders.addBarrierSegment(
    x1,
    z1,
    x2,
    z2,
    0.38,
    Math.min(y1, y2) - 0.4,
    Math.max(y1, y2) + h + 0.15
  );
}

function sanitizeRing(rawRing: [number, number][]): [number, number][] {
  const pts: [number, number][] = [];
  for (const p of rawRing) {
    if (pts.length === 0 || Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) > 0.08) {
      pts.push([p[0], p[1]]);
    }
  }
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.08) {
    pts.pop();
  }
  if (pts.length < 3) return [];

  let signedArea = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    signedArea += a[0] * b[1] - b[0] * a[1];
  }
  if (signedArea < 0) {
    pts.reverse();
  }
  return pts;
}

interface ArchBuildingResult {
  chunkKey: string;
  wall: THREE.BufferGeometry;
  roofTile: THREE.BufferGeometry | null;
  roofConcrete: THREE.BufferGeometry | null;
  trim: THREE.BufferGeometry | null;
  awning: THREE.BufferGeometry | null;
}

function buildArchitecturalBuilding(b: BuildingFootprint, mapData: WorldMapData): ArchBuildingResult | null {
  const ring = sanitizeRing(b.ring);
  if (ring.length < 3) return null;

  let cx = 0;
  let cz = 0;
  let minTy = Infinity;
  let maxTy = -Infinity;
  for (const p of ring) {
    cx += p[0];
    cz += p[1];
    const ty = mapData.getTerrainHeight(p[0], p[1]);
    if (ty < minTy) minTy = ty;
    if (ty > maxTy) maxTy = ty;
  }
  cx /= ring.length;
  cz /= ring.length;

  const baseY = minTy - 2.2;
  const topY = maxTy + b.height;

  const wPos: number[] = [];
  const wNorm: number[] = [];
  const wUv: number[] = [];
  const tileW = b.kind === 'shophouse' ? 14 : b.kind === 'residential' ? 11 : b.kind === 'highrise' ? 18 : 16;
  const tileH = b.kind === 'shophouse' ? 13 : b.kind === 'residential' ? 8.2 : b.kind === 'highrise' ? 32 : 18;

  let perimU = 0;
  let longestEdge = 0;
  let longestIdx = 0;

  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const bPt = ring[(i + 1) % ring.length];
    const dx = bPt[0] - a[0];
    const dz = bPt[1] - a[1];
    const edgeLen = Math.hypot(dx, dz);
    if (edgeLen < 0.05) continue;
    if (edgeLen > longestEdge) {
      longestEdge = edgeLen;
      longestIdx = i;
    }

    const nx = dz / edgeLen;
    const nz = -dx / edgeLen;

    const u0 = perimU / tileW;
    perimU += edgeLen;
    const u1 = perimU / tileW;
    const vBot = (baseY - maxTy) / tileH;
    const vTop = (topY - maxTy) / tileH;

    wPos.push(a[0], baseY, a[1], a[0], topY, a[1], bPt[0], topY, bPt[1]);
    wPos.push(a[0], baseY, a[1], bPt[0], topY, bPt[1], bPt[0], baseY, bPt[1]);
    for (let k = 0; k < 6; k++) wNorm.push(nx, 0, nz);
    wUv.push(u0, vBot, u0, vTop, u1, vTop, u0, vBot, u1, vTop, u1, vBot);
  }

  const wall = new THREE.BufferGeometry();
  wall.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
  wall.setAttribute('normal', new THREE.Float32BufferAttribute(wNorm, 3));
  wall.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));

  const buildFlatCap = (y: number, uvScale = 0.06): THREE.BufferGeometry => {
    const shape = new THREE.Shape();
    shape.moveTo(ring[0][0], -ring[0][1]);
    for (let i = 1; i < ring.length; i++) shape.lineTo(ring[i][0], -ring[i][1]);
    shape.closePath();
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    g.translate(0, y, 0);
    const uv = g.getAttribute('uv');
    const pos = g.getAttribute('position');
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, pos.getX(i) * uvScale, pos.getZ(i) * uvScale);
    }
    uv.needsUpdate = true;
    return g;
  };

  let roofTile: THREE.BufferGeometry | null = null;
  let roofConcrete: THREE.BufferGeometry | null = null;
  let trim: THREE.BufferGeometry | null = null;
  let awning: THREE.BufferGeometry | null = null;

  if (b.kind === 'residential' || b.kind === 'shophouse') {
    const ridgeH = b.kind === 'residential' ? 1.85 : 1.35;
    const tPos: number[] = [];
    const tUv: number[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const bPt = ring[(i + 1) % ring.length];
      const dx = bPt[0] - a[0];
      const dz = bPt[1] - a[1];
      const el = Math.hypot(dx, dz) || 1;
      const nx = dz / el;
      const nz = -dx / el;
      const ov = b.kind === 'residential' ? 0.35 : 0.15;
      tPos.push(a[0] + nx * ov, topY, a[1] + nz * ov);
      tPos.push(cx, topY + ridgeH, cz);
      tPos.push(bPt[0] + nx * ov, topY, bPt[1] + nz * ov);
      tUv.push(0, 0, Math.max(0.5, el * 0.12), 1, Math.max(1, el * 0.24), 0);
    }
    roofTile = new THREE.BufferGeometry();
    roofTile.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    roofTile.setAttribute('uv', new THREE.Float32BufferAttribute(tUv, 2));
    roofTile.computeVertexNormals();

    if (b.kind === 'shophouse') {
      const trimParts: THREE.BufferGeometry[] = [];
      const a = ring[longestIdx];
      const bPt = ring[(longestIdx + 1) % ring.length];
      const dx = bPt[0] - a[0];
      const dz = bPt[1] - a[1];
      const el = Math.hypot(dx, dz);
      if (el > 2) {
        const ang = Math.atan2(dx, dz);
        const mx = (a[0] + bPt[0]) * 0.5;
        const mz = (a[1] + bPt[1]) * 0.5;
        const nx = dz / el;
        const nz = -dx / el;

        const cornice = new THREE.BoxGeometry(0.48, 0.72, el + 0.2);
        cornice.rotateY(ang);
        cornice.translate(mx + nx * 0.15, topY + 0.32, mz + nz * 0.15);
        trimParts.push(cornice);

        const canopy = new THREE.BoxGeometry(1.85, 0.18, Math.max(2, el - 0.3));
        canopy.rotateY(ang);
        canopy.translate(mx + nx * 0.9, maxTy + 3.45, mz + nz * 0.9);
        awning = canopy;
      }
      trim = safeMerge(trimParts);
    }
  } else {
    roofConcrete = buildFlatCap(topY, 0.055);

    const trimParts: THREE.BufferGeometry[] = [];
    // Lightweight 3-quad perimeter parapet strips (half the vertices of BoxGeometry!)
    const pH = b.kind === 'highrise' ? 1.15 : 0.78;
    const pThick = 0.42;
    const pPos: number[] = [];
    const pUv: number[] = [];

    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const bPt = ring[(i + 1) % ring.length];
      const dx = bPt[0] - a[0];
      const dz = bPt[1] - a[1];
      const el = Math.hypot(dx, dz);
      if (el < 1.2) continue;
      const nx = dz / el;
      const nz = -dx / el;

      const aoX = a[0] + nx * pThick * 0.5;
      const aoZ = a[1] + nz * pThick * 0.5;
      const boX = bPt[0] + nx * pThick * 0.5;
      const boZ = bPt[1] + nz * pThick * 0.5;
      const aiX = a[0] - nx * pThick * 0.5;
      const aiZ = a[1] - nz * pThick * 0.5;
      const biX = bPt[0] - nx * pThick * 0.5;
      const biZ = bPt[1] - nz * pThick * 0.5;
      const yt = topY + pH;

      // Outer wall
      pPos.push(aoX, topY, aoZ, aoX, yt, aoZ, boX, yt, boZ);
      pPos.push(aoX, topY, aoZ, boX, yt, boZ, boX, topY, boZ);
      // Inner wall
      pPos.push(biX, topY, biZ, biX, yt, biZ, aiX, yt, aiZ);
      pPos.push(biX, topY, biZ, aiX, yt, aiZ, aiX, topY, aiZ);
      // Top cap
      pPos.push(aoX, yt, aoZ, aiX, yt, aiZ, biX, yt, biZ);
      pPos.push(aoX, yt, aoZ, biX, yt, biZ, boX, yt, boZ);
      for (let k = 0; k < 18; k++) pUv.push(0, 0);
    }

    if (pPos.length > 0) {
      const parapet = new THREE.BufferGeometry();
      parapet.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
      parapet.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
      parapet.computeVertexNormals();
      trimParts.push(parapet);
    }

    if ((b.kind === 'highrise' || b.kind === 'commercial') && b.height >= 16) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of ring) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minZ) minZ = p[1];
        if (p[1] > maxZ) maxZ = p[1];
      }
      const spanX = Math.max(4, (maxX - minX) * 0.34);
      const spanZ = Math.max(4, (maxZ - minZ) * 0.34);
      const crownH = b.kind === 'highrise' ? 4.2 : 2.6;
      const core = new THREE.BoxGeometry(Math.min(18, spanX), crownH, Math.min(18, spanZ));
      core.translate(cx, topY + crownH * 0.5, cz);
      trimParts.push(core);
    }

    trim = safeMerge(trimParts);
  }

  return { chunkKey: chunkKeyFor(cx, cz), wall, roofTile, roofConcrete, trim, awning };
}

function buildFlatPolygon(ring: [number, number][], y: number): THREE.BufferGeometry | null {
  if (ring.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(ring[0][0], -ring[0][1]);
  for (let i = 1; i < ring.length; i++) {
    shape.lineTo(ring[i][0], -ring[i][1]);
  }
  shape.closePath();
  const geom = new THREE.ShapeGeometry(shape);
  geom.rotateX(-Math.PI / 2);
  geom.translate(0, y, 0);
  return geom;
}

function buildTerrain(mapData: WorldMapData): THREE.Mesh {
  const b = mapData.raw.meta.bounds;
  const pad = 450;
  const width = b.maxX - b.minX + pad * 2;
  const depth = b.maxZ - b.minZ + pad * 2;
  const cx = (b.minX + b.maxX) * 0.5;
  const cz = (b.minZ + b.maxZ) * 0.5;

  const segs = 220;
  const geom = new THREE.PlaneGeometry(width, depth, segs, segs);
  geom.rotateX(-Math.PI / 2);
  geom.translate(cx, 0, cz);

  const pos = geom.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const cTmp = new THREE.Color();
  const cUrban = new THREE.Color(0x4b514c);
  const cGrass = new THREE.Color(0x3f6b3a);
  const cHill = new THREE.Color(0x2d5a32);
  const cDeepHill = new THREE.Color(0x224a2b);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = mapData.getTerrainHeight(x, z);

    const onRoadCut = mapData.roadIndex.isPointNearAnyRoad(x, z, 2.8);
    if (onRoadCut) {
      y -= 0.32;
    }
    pos.setY(i, y);

    const nearUrban = onRoadCut || mapData.roadIndex.isPointNearAnyRoad(x, z, 24);
    if (y > 20) {
      cTmp.copy(cHill).lerp(cDeepHill, Math.min(1, (y - 20) / 25));
    } else if (y > 7) {
      cTmp.copy(cGrass).lerp(cHill, (y - 7) / 13);
    } else if (nearUrban) {
      cTmp.copy(cUrban).lerp(cGrass, 0.25);
    } else {
      cTmp.copy(cGrass);
    }
    const n = Math.sin(x * 0.013) * Math.cos(z * 0.017) * 0.04;
    colors[i * 3] = Math.max(0, Math.min(1, cTmp.r + n));
    colors[i * 3 + 1] = Math.max(0, Math.min(1, cTmp.g + n));
    colors[i * 3 + 2] = Math.max(0, Math.min(1, cTmp.b + n));
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

interface CullingEntry {
  cx: number;
  cz: number;
  maxDistSq: number;
  mesh: THREE.Mesh;
}

export function buildWorld(mapData: WorldMapData): WorldHandles {
  const root = new THREE.Group();
  root.name = 'puchong-world';
  const cullingEntries: CullingEntry[] = [];

  const registerChunkMesh = (key: string, mesh: THREE.Mesh, maxDist: number) => {
    const [cx, cz] = chunkCenterFromKey(key);
    cullingEntries.push({ cx, cz, maxDistSq: maxDist * maxDist, mesh });
    root.add(mesh);
  };

  // 1. High-Res Graded Terrain
  root.add(buildTerrain(mapData));

  // 2. Parks & Water Polygons
  const parkGeoms: THREE.BufferGeometry[] = [];
  for (const p of mapData.raw.parks) {
    let cx = 0;
    let cz = 0;
    for (const pt of p.ring) {
      cx += pt[0];
      cz += pt[1];
    }
    cx /= p.ring.length;
    cz /= p.ring.length;
    const g = buildFlatPolygon(p.ring, mapData.getTerrainHeight(cx, cz) + 0.04);
    if (g) parkGeoms.push(g);
  }
  const parkMerged = safeMerge(parkGeoms);
  if (parkMerged) {
    const parkMesh = new THREE.Mesh(
      parkMerged,
      new THREE.MeshStandardMaterial({
        color: 0x3a7d44,
        roughness: 0.95,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    parkMesh.receiveShadow = true;
    root.add(parkMesh);
  }

  const waterMaterial = new THREE.MeshStandardMaterial({
    color: 0x1b6d8a,
    roughness: 0.14,
    metalness: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const waterGeoms: THREE.BufferGeometry[] = [];
  for (const w of mapData.raw.water) {
    let cx = 0;
    let cz = 0;
    for (const pt of w.ring) {
      cx += pt[0];
      cz += pt[1];
    }
    cx /= w.ring.length;
    cz /= w.ring.length;
    const g = buildFlatPolygon(w.ring, mapData.getTerrainHeight(cx, cz) + 0.05);
    if (g) waterGeoms.push(g);
  }
  const waterMerged = safeMerge(waterGeoms);
  if (waterMerged) {
    const waterMesh = new THREE.Mesh(waterMerged, waterMaterial);
    waterMesh.receiveShadow = true;
    root.add(waterMesh);
  }

  // 3. Spatially Chunked Roads, Junction Caps, Flyover Box-Girders, Piers & Collidable Dividers
  const roadTex = createRoadTextures();
  const roadBuckets: Record<RoadClass, Map<string, THREE.BufferGeometry[]>> = {
    motorway: new Map(),
    primary: new Map(),
    secondary: new Map(),
    residential: new Map(),
    service: new Map(),
  };
  const capBuckets: Record<RoadClass, Map<string, THREE.BufferGeometry[]>> = {
    motorway: new Map(),
    primary: new Map(),
    secondary: new Map(),
    residential: new Map(),
    service: new Map(),
  };
  const deckSideChunks = new Map<string, THREE.BufferGeometry[]>();
  const curbChunks = new Map<string, THREE.BufferGeometry[]>();
  const pierChunks = new Map<string, THREE.BufferGeometry[]>();
  const barrierChunks = new Map<string, THREE.BufferGeometry[]>();

  for (const road of mapData.raw.roads) {
    const built = buildEnhancedRoad(road, mapData, ROAD_Y_OFFSET[road.cls]);
    if (built) {
      pushChunkGeom(roadBuckets[road.cls], built.chunkKey, built.surface);
      if (built.cap) pushChunkGeom(capBuckets[road.cls], built.chunkKey, built.cap);
      if (built.deckSide) pushChunkGeom(deckSideChunks, built.chunkKey, built.deckSide);
      if (built.curb) pushChunkGeom(curbChunks, built.chunkKey, built.curb);
    }

    const sampled = sampleRoadPoints(road, mapData, ROAD_Y_OFFSET[road.cls]);
    if (sampled.length >= 2) {
      const isMainMotorway = road.cls === 'motorway' && road.width >= 9.5;
      const halfW = road.width * 0.5;
      const barrierOffset = halfW + 0.32;

      for (let i = 0; i < sampled.length - 1; i++) {
        const a = sampled[i];
        const b = sampled[i + 1];
        const avgLift = (a.lift + b.lift) * 0.5;
        const onFlyoverParapet = avgLift > 0.85;
        if (!isMainMotorway && !onFlyoverParapet) continue;

        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 1.2) continue;
        const rx = -((b.z - a.z) / len);
        const rz = (b.x - a.x) / len;

        const sides = onFlyoverParapet ? [-1, 1] : [1];
        for (const side of sides) {
          const bx1 = a.x + rx * barrierOffset * side;
          const bz1 = a.z + rz * barrierOffset * side;
          const bx2 = b.x + rx * barrierOffset * side;
          const bz2 = b.z + rz * barrierOffset * side;
          const mx = (bx1 + bx2) * 0.5;
          const mz = (bz1 + bz2) * 0.5;

          if (mapData.roadIndex.isInsideOtherRoadSurface(mx, mz, road.id, avgLift, -0.3, 2.5)) {
            continue;
          }
          appendSlopedBarrier(bx1, a.y, bz1, bx2, b.y, bz2, barrierChunks, mapData);
        }
      }

      let distSincePier = 14;
      for (let i = 1; i < sampled.length - 1; i++) {
        const p = sampled[i];
        distSincePier += Math.hypot(p.x - sampled[i - 1].x, p.z - sampled[i - 1].z);
        if (p.lift < 2.2 || distSincePier < 26) continue;
        distSincePier = 0;

        const prev = sampled[i - 1];
        const next = sampled[i + 1];
        const tx = next.x - prev.x;
        const tz = next.z - prev.z;
        const ang = Math.atan2(tx, tz);
        const tl = Math.hypot(tx, tz) || 1;
        const rx = -(tz / tl);
        const rz = tx / tl;

        const groundY = mapData.getTerrainHeight(p.x, p.z);
        const deckBottomY = p.y - 0.88;
        const colH = Math.max(1.2, deckBottomY - (groundY - 1.5));
        const pKey = chunkKeyFor(p.x, p.z);

        const groundHit = mapData.roadIndex.findIntersectingOtherRoad(p.x, p.z, road.id, 0, 1.5, 2.5);
        if (groundHit) {
          const spanHalf = Math.min(11.5, Math.max(7.2, groundHit.road.width * 0.5 + 2.4));
          const beam = new THREE.BoxGeometry(spanHalf * 2 + 2.0, 1.25, 1.65);
          beam.rotateY(ang);
          beam.translate(p.x, deckBottomY - 0.62, p.z);
          pushChunkGeom(pierChunks, pKey, beam);

          for (const side of [-1, 1]) {
            const cx = p.x + rx * spanHalf * side;
            const cz = p.z + rz * spanHalf * side;
            const cgy = mapData.getTerrainHeight(cx, cz);
            const ch = Math.max(1.2, deckBottomY - 0.62 - (cgy - 1.5));
            const col = new THREE.CylinderGeometry(0.88, 1.02, ch, 8);
            col.translate(cx, cgy - 1.5 + ch * 0.5, cz);
            pushChunkGeom(pierChunks, pKey, col);
            mapData.colliders.addPillar(cx, cz, 1.02, cgy - 1.2, deckBottomY);
          }
        } else {
          const capBeam = new THREE.BoxGeometry(Math.max(5.5, road.width * 0.88), 1.05, 1.75);
          capBeam.rotateY(ang);
          capBeam.translate(p.x, deckBottomY - 0.52, p.z);
          pushChunkGeom(pierChunks, pKey, capBeam);

          const col = new THREE.CylinderGeometry(0.95, 1.15, colH, 8);
          col.translate(p.x, groundY - 1.5 + colH * 0.5, p.z);
          pushChunkGeom(pierChunks, pKey, col);
          mapData.colliders.addPillar(p.x, p.z, 1.15, groundY - 1.2, deckBottomY);
        }
      }
    }
  }

  const roadMaterials: THREE.MeshStandardMaterial[] = [];
  const roadOrder: RoadClass[] = ['service', 'residential', 'secondary', 'primary', 'motorway'];
  const capColors: Record<RoadClass, number> = {
    service: 0x454a53,
    residential: 0x3a3f48,
    secondary: 0x30353f,
    primary: 0x292e37,
    motorway: 0x23272f,
  };

  roadOrder.forEach((cls, idx) => {
    const mat = new THREE.MeshStandardMaterial({
      map: roadTex[cls],
      roughness: cls === 'motorway' ? 0.66 : 0.76,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -(idx + 2),
      polygonOffsetUnits: -(idx + 2),
    });
    roadMaterials.push(mat);

    for (const [cKey, list] of roadBuckets[cls]) {
      const merged = safeMerge(list);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      mesh.name = `roads-${cls}-${cKey}`;
      registerChunkMesh(cKey, mesh, 2100);
    }

    const capMat = new THREE.MeshStandardMaterial({
      color: capColors[cls],
      roughness: 0.76,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -(idx + 1),
      polygonOffsetUnits: -(idx + 1),
    });
    roadMaterials.push(capMat);
    for (const [cKey, list] of capBuckets[cls]) {
      const capsMerged = safeMerge(list);
      if (!capsMerged) continue;
      const capMesh = new THREE.Mesh(capsMerged, capMat);
      capMesh.receiveShadow = true;
      registerChunkMesh(cKey, capMesh, 1900);
    }
  });

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x9097a1, roughness: 0.86, metalness: 0.04 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x737b86, roughness: 0.9 });
  const barrierMat = new THREE.MeshStandardMaterial({
    map: createJerseyBarrierTexture(),
    roughness: 0.78,
    metalness: 0.05,
  });

  for (const [cKey, list] of deckSideChunks) {
    const m = safeMerge(list);
    if (!m) continue;
    const mesh = new THREE.Mesh(m, concreteMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    registerChunkMesh(cKey, mesh, 2000);
  }
  for (const [cKey, list] of curbChunks) {
    const m = safeMerge(list);
    if (!m) continue;
    const mesh = new THREE.Mesh(m, curbMat);
    mesh.receiveShadow = true;
    registerChunkMesh(cKey, mesh, 980);
  }
  for (const [cKey, list] of pierChunks) {
    const m = safeMerge(list);
    if (!m) continue;
    const mesh = new THREE.Mesh(m, concreteMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    registerChunkMesh(cKey, mesh, 1950);
  }
  for (const [cKey, list] of barrierChunks) {
    const m = safeMerge(list);
    if (!m) continue;
    const mesh = new THREE.Mesh(m, barrierMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    registerChunkMesh(cKey, mesh, 1050);
  }

  // 4. Spatially Chunked Architectural City Buildings
  const buildingBuckets: Record<BuildingKind, Map<string, THREE.BufferGeometry[]>> = {
    shophouse: new Map(),
    commercial: new Map(),
    highrise: new Map(),
    residential: new Map(),
    industrial: new Map(),
  };
  const roofTileChunks = new Map<string, THREE.BufferGeometry[]>();
  const roofConcreteChunks = new Map<string, THREE.BufferGeometry[]>();
  const trimChunks = new Map<string, THREE.BufferGeometry[]>();
  const awningChunks = new Map<string, THREE.BufferGeometry[]>();

  for (const b of mapData.cleanBuildings) {
    const built = buildArchitecturalBuilding(b, mapData);
    if (!built) continue;
    pushChunkGeom(buildingBuckets[b.kind], built.chunkKey, built.wall);
    if (built.roofTile) pushChunkGeom(roofTileChunks, built.chunkKey, built.roofTile);
    if (built.roofConcrete) pushChunkGeom(roofConcreteChunks, built.chunkKey, built.roofConcrete);
    if (built.trim) pushChunkGeom(trimChunks, built.chunkKey, built.trim);
    if (built.awning) pushChunkGeom(awningChunks, built.chunkKey, built.awning);
  }

  const shopTex = createShophouseTextures();
  const commTex = createCommercialTextures();
  const highTex = createHighriseTextures();
  const resTex = createResidentialTextures();
  const indTex = createIndustrialTexture();

  const emissiveBuildingMaterials: THREE.MeshStandardMaterial[] = [];

  const buildingMatDefs: Array<{ kind: BuildingKind; mat: THREE.MeshStandardMaterial }> = [
    {
      kind: 'shophouse',
      mat: new THREE.MeshStandardMaterial({
        map: shopTex.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: shopTex.emissiveMap,
        emissiveIntensity: 0.35,
        roughness: 0.8,
        metalness: 0.05,
      }),
    },
    {
      kind: 'commercial',
      mat: new THREE.MeshStandardMaterial({
        map: commTex.map,
        emissive: new THREE.Color(0xdbeafe),
        emissiveMap: commTex.emissiveMap,
        emissiveIntensity: 0.25,
        roughness: 0.3,
        metalness: 0.48,
      }),
    },
    {
      kind: 'highrise',
      mat: new THREE.MeshStandardMaterial({
        map: highTex.map,
        emissive: new THREE.Color(0xffe0a3),
        emissiveMap: highTex.emissiveMap,
        emissiveIntensity: 0.22,
        roughness: 0.52,
        metalness: 0.22,
      }),
    },
    {
      kind: 'residential',
      mat: new THREE.MeshStandardMaterial({
        map: resTex.map,
        emissive: new THREE.Color(0xffd58c),
        emissiveMap: resTex.emissiveMap,
        emissiveIntensity: 0.14,
        roughness: 0.86,
        metalness: 0.02,
      }),
    },
    {
      kind: 'industrial',
      mat: new THREE.MeshStandardMaterial({
        map: indTex,
        roughness: 0.72,
        metalness: 0.25,
      }),
    },
  ];

  for (const def of buildingMatDefs) {
    if (def.mat.emissiveMap) emissiveBuildingMaterials.push(def.mat);
    const maxDist = def.kind === 'highrise' ? 2800 : def.kind === 'commercial' ? 2400 : 1950;
    for (const [cKey, list] of buildingBuckets[def.kind]) {
      const merged = safeMerge(list);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, def.mat);
      mesh.castShadow = def.kind !== 'residential';
      mesh.receiveShadow = true;
      mesh.name = `buildings-${def.kind}-${cKey}`;
      registerChunkMesh(cKey, mesh, maxDist);
    }
  }

  const roofTileMat = new THREE.MeshStandardMaterial({
    map: createRoofTilesTexture(),
    roughness: 0.82,
    metalness: 0.08,
  });
  const roofConcreteMat = new THREE.MeshStandardMaterial({
    map: createConcreteRoofTexture(),
    roughness: 0.88,
    metalness: 0.06,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xc2c8d0, roughness: 0.78, metalness: 0.08 });
  const awningMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.65, metalness: 0.1 });

  for (const [cKey, list] of roofTileChunks) {
    const m = safeMerge(list);
    if (!m) continue;
    const mesh = new THREE.Mesh(m, roofTileMat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    registerChunkMesh(cKey, mesh, 1850);
  }
  for (const [cKey, list] of roofConcreteChunks) {
    const m = safeMerge(list);
    if (!m) continue;
    const mesh = new THREE.Mesh(m, roofConcreteMat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    registerChunkMesh(cKey, mesh, 1950);
  }
  for (const [cKey, list] of trimChunks) {
    const m = safeMerge(list);
    if (!m) continue;
    const mesh = new THREE.Mesh(m, trimMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    registerChunkMesh(cKey, mesh, 960);
  }
  for (const [cKey, list] of awningChunks) {
    const m = safeMerge(list);
    if (!m) continue;
    const mesh = new THREE.Mesh(m, awningMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    registerChunkMesh(cKey, mesh, 920);
  }

  // 5. Instanced Tropical Foliage (Rain Trees & Royal Palms + Avenue Palms)
  const treeMatrices: THREE.Matrix4[] = [];
  const palmMatrices: THREE.Matrix4[] = [];
  const bounds = mapData.raw.meta.bounds;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const dummy = new THREE.Object3D();

  for (let i = 0; i < 2800 && treeMatrices.length + palmMatrices.length < 1300; i++) {
    const x = bounds.minX - 180 + rand() * (bounds.maxX - bounds.minX + 360);
    const z = bounds.minZ - 180 + rand() * (bounds.maxZ - bounds.minZ + 360);
    if (isInsideLandmarkExclusion(x, z)) continue;
    if (mapData.roadIndex.isPointNearAnyRoad(x, z, 4.4)) continue;
    if (mapData.colliders.isPointInsideAny(x, z, 3.2)) continue;

    const y = mapData.getTerrainHeight(x, z);
    const scale = 0.8 + rand() * 0.9;
    dummy.position.set(x, y - 0.2, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(scale, scale * (0.9 + rand() * 0.35), scale);
    dummy.updateMatrix();
    if (y > 9 || rand() > 0.38) {
      treeMatrices.push(dummy.matrix.clone());
    } else {
      palmMatrices.push(dummy.matrix.clone());
    }
  }

  // Avenue Royal Palms lining wide primary/motorway green buffers
  const palmVisited = new Set<string>();
  for (const seg of mapData.roadIndex.allSegments) {
    if (palmMatrices.length >= 900) break;
    if (seg.road.cls !== 'motorway' && seg.road.cls !== 'primary') continue;
    if (seg.lift1 > 0.4 || seg.lift2 > 0.4 || seg.len < 22) continue;
    const tx = (seg.x2 - seg.x1) / seg.len;
    const tz = (seg.z2 - seg.z1) / seg.len;
    const rx = -tz;
    const rz = tx;
    const px = (seg.x1 + seg.x2) * 0.5;
    const pz = (seg.z1 + seg.z2) * 0.5;
    const off = seg.road.width * 0.5 + 4.4;
    for (const side of [-1, 1]) {
      const ax = px + rx * off * side;
      const az = pz + rz * off * side;
      const k = `${Math.round(ax / 34)},${Math.round(az / 34)}`;
      if (palmVisited.has(k)) continue;
      palmVisited.add(k);
      if (isInsideLandmarkExclusion(ax, az)) continue;
      if (mapData.roadIndex.isPointNearAnyRoad(ax, az, 3.2)) continue;
      if (mapData.colliders.isPointInsideAny(ax, az, 3.0)) continue;
      const ay = mapData.getTerrainHeight(ax, az);
      const sc = 0.85 + rand() * 0.32;
      dummy.position.set(ax, ay - 0.15, az);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * 1.05, sc);
      dummy.updateMatrix();
      palmMatrices.push(dummy.matrix.clone());
    }
  }

  if (treeMatrices.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.52, 4.8, 6);
    trunkGeo.translate(0, 2.4, 0);
    const trunkMesh = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.95 }),
      treeMatrices.length
    );
    const canopyGeo = new THREE.DodecahedronGeometry(3.2, 0);
    canopyGeo.scale(1.25, 0.72, 1.25);
    canopyGeo.translate(0, 5.8, 0);
    const canopyMesh = new THREE.InstancedMesh(
      canopyGeo,
      new THREE.MeshStandardMaterial({ color: 0x2e7234, roughness: 0.85 }),
      treeMatrices.length
    );
    treeMatrices.forEach((m, i) => {
      trunkMesh.setMatrixAt(i, m);
      canopyMesh.setMatrixAt(i, m);
    });
    canopyMesh.receiveShadow = true;
    root.add(trunkMesh, canopyMesh);
  }

  if (palmMatrices.length > 0) {
    const pTrunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 7.6, 6);
    pTrunkGeo.translate(0, 3.8, 0);
    const pTrunkMesh = new THREE.InstancedMesh(
      pTrunkGeo,
      new THREE.MeshStandardMaterial({ color: 0x7c6f60, roughness: 0.9 }),
      palmMatrices.length
    );
    const pCrownGeo = new THREE.ConeGeometry(2.6, 2.2, 7);
    pCrownGeo.rotateX(Math.PI);
    pCrownGeo.translate(0, 7.9, 0);
    const pCrownMesh = new THREE.InstancedMesh(
      pCrownGeo,
      new THREE.MeshStandardMaterial({ color: 0x38843f, roughness: 0.8 }),
      palmMatrices.length
    );
    palmMatrices.forEach((m, i) => {
      pTrunkMesh.setMatrixAt(i, m);
      pCrownMesh.setMatrixAt(i, m);
    });
    root.add(pTrunkMesh, pCrownMesh);
  }

  // 6. Instanced Streetlights along Motorway / Primary / Secondary roads
  const lightMatrices: THREE.Matrix4[] = [];
  const lampHeadMatrices: THREE.Matrix4[] = [];
  const visitedCells = new Set<string>();

  for (const seg of mapData.roadIndex.allSegments) {
    if (lightMatrices.length >= 420) break;
    if (seg.road.cls !== 'motorway' && seg.road.cls !== 'primary' && seg.road.cls !== 'secondary') continue;
    const stepLen = seg.road.cls === 'motorway' ? 56 : 74;
    if (seg.len < 12) continue;
    const count = Math.max(1, Math.floor(seg.len / stepLen));
    const tx = (seg.x2 - seg.x1) / seg.len;
    const tz = (seg.z2 - seg.z1) / seg.len;
    const rx = -tz;
    const rz = tx;
    const ang = Math.atan2(tx, tz);

    for (let i = 0; i < count; i++) {
      if (lightMatrices.length >= 420) break;
      const u = (i + 0.5) / count;
      const px = seg.x1 + (seg.x2 - seg.x1) * u;
      const pz = seg.z1 + (seg.z2 - seg.z1) * u;
      const key = `${Math.round(px / 48)},${Math.round(pz / 48)}`;
      if (visitedCells.has(key)) continue;
      visitedCells.add(key);

      const off = seg.road.width * 0.5 + 1.25;
      const lx = px + rx * off;
      const lz = pz + rz * off;
      const lift = seg.lift1 + (seg.lift2 - seg.lift1) * u;
      if (mapData.roadIndex.isInsideOtherRoadSurface(lx, lz, seg.road.id, lift, 0.4, 2.5)) continue;
      const ly = mapData.getTerrainHeight(lx, lz) + ROAD_Y_OFFSET[seg.road.cls] + lift;

      dummy.position.set(lx, ly, lz);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lightMatrices.push(dummy.matrix.clone());

      dummy.position.set(lx - rx * 1.4, ly + 8.1, lz - rz * 1.4);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampHeadMatrices.push(dummy.matrix.clone());
    }
  }

  const streetlightHeadMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: new THREE.Color(0xffb84d),
    emissiveIntensity: 0.4,
    roughness: 0.2,
  });

  if (lightMatrices.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.1, 0.16, 8.2, 6);
    poleGeo.translate(0, 4.1, 0);
    const poleMesh = new THREE.InstancedMesh(
      poleGeo,
      new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.65, roughness: 0.4 }),
      lightMatrices.length
    );
    const headGeo = new THREE.BoxGeometry(0.55, 0.22, 1.35);
    const headMesh = new THREE.InstancedMesh(headGeo, streetlightHeadMat, lampHeadMatrices.length);
    lightMatrices.forEach((m, i) => poleMesh.setMatrixAt(i, m));
    lampHeadMatrices.forEach((m, i) => headMesh.setMatrixAt(i, m));
    root.add(poleMesh, headMesh);
  }

  let lastCullX = Infinity;
  let lastCullZ = Infinity;

  return {
    root,
    roadMaterials,
    emissiveBuildingMaterials,
    streetlightHeadMat,
    waterMaterial,
    updateCulling(playerX: number, playerZ: number) {
      // Only re-evaluate chunk visibility when player moves > 35m
      if (Math.hypot(playerX - lastCullX, playerZ - lastCullZ) < 35) return;
      lastCullX = playerX;
      lastCullZ = playerZ;
      for (const entry of cullingEntries) {
        const dx = entry.cx - playerX;
        const dz = entry.cz - playerZ;
        entry.mesh.visible = dx * dx + dz * dz <= entry.maxDistSq;
      }
    },
  };
}
