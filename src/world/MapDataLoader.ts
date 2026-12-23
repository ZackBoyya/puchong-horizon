import {
  BuildingFootprint,
  ElevationGrid,
  LANDMARKS,
  MapData,
  NearestRoadResult,
  PIT_STOPS,
  RoadClass,
  RoadWay,
  SHOWROOM_PAD,
  SpawnPoint,
} from '../types';

export const ROAD_Y_OFFSET: Record<RoadClass, number> = {
  service: 0.18,
  residential: 0.24,
  secondary: 0.30,
  primary: 0.36,
  motorway: 0.42,
};

export interface RoadSegment {
  road: RoadWay;
  segIdx: number;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  lift1: number;
  lift2: number;
  t1: number;
  t2: number;
  len: number;
  totalLen: number;
}

function quantizeNodeKey(x: number, z: number): string {
  return `${Math.round(x * 2)},${Math.round(z * 2)}`;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Connected Flyover Elevation Graph:
 * Groups connected OSM bridge/elevated ways so shared mid-flyover nodes share the
 * EXACT same height (no mid-bridge dips to 0m!), flattens short drain culverts
 * (< 48m, layer <= 1), and applies smooth 65m Hermite approach ramps up from ground.
 */
function buildFlyoverVertexLifts(roads: RoadWay[]): Map<number, number[]> {
  const lifts = new Map<number, number[]>();
  for (const r of roads) {
    lifts.set(r.id, new Array(r.points.length).fill(0));
  }

  const isElevated = (r: RoadWay) => r.bridge || r.layer >= 1;

  // Map every quantized vertex key to ground/bridge presence
  const nodeHasGround = new Set<string>();
  const bridgeNodeToWays = new Map<string, RoadWay[]>();
  const bridgeWays: RoadWay[] = [];

  for (const r of roads) {
    if (!isElevated(r)) {
      for (const p of r.points) {
        nodeHasGround.add(quantizeNodeKey(p[0], p[1]));
      }
    } else {
      bridgeWays.push(r);
      for (const p of r.points) {
        const k = quantizeNodeKey(p[0], p[1]);
        let list = bridgeNodeToWays.get(k);
        if (!list) {
          list = [];
          bridgeNodeToWays.set(k, list);
        }
        list.push(r);
      }
    }
  }

  // Group connected bridge ways into components via BFS
  const visitedWays = new Set<number>();
  for (const startWay of bridgeWays) {
    if (visitedWays.has(startWay.id)) continue;
    const comp: RoadWay[] = [];
    const queue: RoadWay[] = [startWay];
    visitedWays.add(startWay.id);
    let totalLen = 0;
    let maxLayer = 1;

    while (queue.length > 0) {
      const w = queue.shift()!;
      comp.push(w);
      maxLayer = Math.max(maxLayer, w.layer || 1);
      for (let i = 1; i < w.points.length; i++) {
        totalLen += Math.hypot(w.points[i][0] - w.points[i - 1][0], w.points[i][1] - w.points[i - 1][1]);
      }
      for (const p of w.points) {
        const k = quantizeNodeKey(p[0], p[1]);
        const adj = bridgeNodeToWays.get(k);
        if (!adj) continue;
        for (const nw of adj) {
          if (!visitedWays.has(nw.id)) {
            visitedWays.add(nw.id);
            queue.push(nw);
          }
        }
      }
    }

    // Flatten short drain culverts / tiny bridge stubs so roads never form steep humps
    if (totalLen < 48 && maxLayer <= 1) {
      continue;
    }

    // Build weighted graph of nodes inside this bridge component
    interface AdjEdge {
      to: string;
      len: number;
    }
    const adj = new Map<string, AdjEdge[]>();
    const addEdge = (a: string, b: string, len: number) => {
      let la = adj.get(a);
      if (!la) {
        la = [];
        adj.set(a, la);
      }
      la.push({ to: b, len });
    };

    const compNodes = new Set<string>();
    const nodeMaxLayer = new Map<string, number>();

    for (const w of comp) {
      const layer = Math.max(1, w.layer || 1);
      for (let i = 0; i < w.points.length; i++) {
        const k = quantizeNodeKey(w.points[i][0], w.points[i][1]);
        compNodes.add(k);
        nodeMaxLayer.set(k, Math.max(nodeMaxLayer.get(k) ?? 0, layer));
        if (i > 0) {
          const prevK = quantizeNodeKey(w.points[i - 1][0], w.points[i - 1][1]);
          const segLen = Math.hypot(
            w.points[i][0] - w.points[i - 1][0],
            w.points[i][1] - w.points[i - 1][1]
          );
          addEdge(prevK, k, segLen);
          addEdge(k, prevK, segLen);
        }
      }
    }

    // Multi-source Dijkstra from boundary ground-connected nodes
    const dist = new Map<string, number>();
    const pq: Array<{ key: string; d: number }> = [];
    for (const k of compNodes) {
      if (nodeHasGround.has(k)) {
        dist.set(k, 0);
        pq.push({ key: k, d: 0 });
      }
    }

    // If an isolated bridge component touches no ground node, seed its ends as ramps
    if (pq.length === 0) {
      const firstEnd = quantizeNodeKey(startWay.points[0][0], startWay.points[0][1]);
      dist.set(firstEnd, 0);
      pq.push({ key: firstEnd, d: 0 });
    }

    while (pq.length > 0) {
      // Pop smallest distance (components are tiny, typically < 80 nodes)
      let bestIdx = 0;
      for (let i = 1; i < pq.length; i++) {
        if (pq[i].d < pq[bestIdx].d) bestIdx = i;
      }
      const cur = pq.splice(bestIdx, 1)[0];
      if (cur.d > (dist.get(cur.key) ?? Infinity)) continue;
      const edges = adj.get(cur.key);
      if (!edges) continue;
      for (const e of edges) {
        const nd = cur.d + e.len;
        if (nd < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, nd);
          pq.push({ key: e.to, d: nd });
        }
      }
    }

    // Assign smooth continuous elevation to each way vertex
    for (const w of comp) {
      const arr = lifts.get(w.id)!;
      const deckHeight = Math.max(1, w.layer || 1) >= 2 ? 10.6 : 5.8;
      for (let i = 0; i < w.points.length; i++) {
        const k = quantizeNodeKey(w.points[i][0], w.points[i][1]);
        const dGround = dist.get(k) ?? 65;
        const h = Math.max(deckHeight, (nodeMaxLayer.get(k) ?? 1) >= 2 ? 10.6 : 5.8);
        arr[i] = smoothstep(0, 65, dGround) * h;
      }
    }
  }

  return lifts;
}

export function isInsideLandmarkExclusion(x: number, z: number): boolean {
  const zones: Array<{ id: string; radius: number }> = [
    { id: 'ioi-mall', radius: 98 },
    { id: 'ioi-boulevard', radius: 52 },
    { id: 'setiawalk', radius: 66 },
    { id: 'lotus-puchong', radius: 52 },
    { id: 'skypod-binary', radius: 48 },
    { id: 'casa-square', radius: 40 },
    { id: 'ldp-toll-plaza', radius: 34 },
  ];
  for (const zone of zones) {
    const lm = LANDMARKS.find((l) => l.id === zone.id);
    if (!lm) continue;
    if (Math.hypot(x - lm.x, z - lm.z) < zone.radius) {
      return true;
    }
  }

  // Oriented bounding box exclusions for the 86m-long elevated LRT stations
  const obbStations: Array<{ id: string; rotY: number; halfW: number; halfL: number }> = [
    { id: 'lrt-ioi', rotY: -0.488, halfW: 18, halfL: 50 },
    { id: 'lrt-pbp', rotY: -0.416, halfW: 18, halfL: 50 },
  ];
  for (const st of obbStations) {
    const lm = LANDMARKS.find((l) => l.id === st.id);
    if (!lm) continue;
    const dx = x - lm.x;
    const dz = z - lm.z;
    const cos = Math.cos(st.rotY);
    const sin = Math.sin(st.rotY);
    // Inverse of localToWorld (lx * cos + lz * sin, -lx * sin + lz * cos)
    const localX = dx * cos - dz * sin;
    const localZ = dx * sin + dz * cos;
    if (Math.abs(localX) < st.halfW && Math.abs(localZ) < st.halfL) {
      return true;
    }
  }

  // Clear dedicated Showroom Turntable Pad
  if (Math.hypot(x - SHOWROOM_PAD.x, z - SHOWROOM_PAD.z) < 22) {
    return true;
  }

  // Clear Petronas & Shell Pit-Stop parcels
  for (const pit of PIT_STOPS) {
    if (Math.hypot(x - pit.x, z - pit.z) < 22) {
      return true;
    }
  }

  return false;
}

export class RoadSpatialIndex {
  private cellSize = 50;
  private grid = new Map<string, RoadSegment[]>();
  public readonly allSegments: RoadSegment[] = [];

  constructor(roads: RoadWay[], wayVertexLifts: Map<number, number[]>) {
    for (const road of roads) {
      const pts = road.points;
      if (pts.length < 2) continue;
      const vLifts = wayVertexLifts.get(road.id);
      let totalLen = 0;
      const cumLens: number[] = [0];
      for (let i = 1; i < pts.length; i++) {
        totalLen += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        cumLens.push(totalLen);
      }
      if (totalLen < 0.5) continue;

      for (let i = 0; i < pts.length - 1; i++) {
        const x1 = pts[i][0];
        const z1 = pts[i][1];
        const x2 = pts[i + 1][0];
        const z2 = pts[i + 1][1];
        const len = Math.hypot(x2 - x1, z2 - z1);
        if (len < 0.2) continue;
        const seg: RoadSegment = {
          road,
          segIdx: i,
          x1,
          z1,
          x2,
          z2,
          lift1: vLifts?.[i] ?? 0,
          lift2: vLifts?.[i + 1] ?? 0,
          t1: cumLens[i] / totalLen,
          t2: cumLens[i + 1] / totalLen,
          len,
          totalLen,
        };
        this.allSegments.push(seg);

        const minCx = Math.floor(Math.min(x1, x2) / this.cellSize);
        const maxCx = Math.floor(Math.max(x1, x2) / this.cellSize);
        const minCz = Math.floor(Math.min(z1, z2) / this.cellSize);
        const maxCz = Math.floor(Math.max(z1, z2) / this.cellSize);
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const key = `${cx},${cz}`;
            let bucket = this.grid.get(key);
            if (!bucket) {
              bucket = [];
              this.grid.set(key, bucket);
            }
            bucket.push(seg);
          }
        }
      }
    }
  }

  public queryNearestRoad(
    x: number,
    z: number,
    maxDist: number,
    getTerrainHeight: (px: number, pz: number) => number,
    allowedClasses?: RoadClass[],
    refY?: number
  ): NearestRoadResult | null {
    const rad = Math.ceil(maxDist / this.cellSize);
    const cx0 = Math.floor(x / this.cellSize);
    const cz0 = Math.floor(z / this.cellSize);
    const seen = new Set<RoadSegment>();

    let bestScore = Infinity;
    let best: NearestRoadResult | null = null;

    for (let dx = -rad; dx <= rad; dx++) {
      for (let dz = -rad; dz <= rad; dz++) {
        const bucket = this.grid.get(`${cx0 + dx},${cz0 + dz}`);
        if (!bucket) continue;
        for (const seg of bucket) {
          if (seen.has(seg)) continue;
          seen.add(seg);
          if (allowedClasses && !allowedClasses.includes(seg.road.cls)) continue;

          const vx = seg.x2 - seg.x1;
          const vz = seg.z2 - seg.z1;
          const lenSq = vx * vx + vz * vz;
          const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - seg.x1) * vx + (z - seg.z1) * vz) / lenSq)) : 0;
          const px = seg.x1 + vx * u;
          const pz = seg.z1 + vz * u;
          const dist = Math.hypot(x - px, z - pz);
          if (dist > maxDist) continue;

          const lift = seg.lift1 + (seg.lift2 - seg.lift1) * u;
          const surfaceY = getTerrainHeight(px, pz) + ROAD_Y_OFFSET[seg.road.cls] + lift;
          const onRoad = dist <= seg.road.width * 0.5 + 1.0;

          // Prefer roads matching car's current vertical level (drive over & under flyovers!)
          let vertPenalty = 0;
          if (refY !== undefined) {
            const dy = Math.abs(surfaceY - refY);
            vertPenalty = dy > 2.6 ? 45 + dy * 4 : dy * 1.2;
          }

          const classBias =
            seg.road.cls === 'motorway'
              ? 0
              : seg.road.cls === 'primary'
                ? 0.4
                : seg.road.cls === 'secondary'
                  ? 0.8
                  : 1.4;
          const score = dist + (onRoad ? -5 : 0) + classBias + vertPenalty;

          if (score < bestScore) {
            bestScore = score;
            const invLen = lenSq > 1e-6 ? 1 / Math.sqrt(lenSq) : 1;
            best = {
              dist,
              x: px,
              z: pz,
              surfaceY,
              tangentX: vx * invLen,
              tangentZ: vz * invLen,
              road: seg.road,
              onRoad,
              onBridge: lift > 0.35,
            };
          }
        }
      }
    }
    return best;
  }

  public isPointNearAnyRoad(x: number, z: number, extraMargin = 3.0, onlyClasses?: RoadClass[]): boolean {
    const rad = Math.ceil((12 + extraMargin) / this.cellSize);
    const cx0 = Math.floor(x / this.cellSize);
    const cz0 = Math.floor(z / this.cellSize);
    for (let dx = -rad; dx <= rad; dx++) {
      for (let dz = -rad; dz <= rad; dz++) {
        const bucket = this.grid.get(`${cx0 + dx},${cz0 + dz}`);
        if (!bucket) continue;
        for (const seg of bucket) {
          if (onlyClasses && !onlyClasses.includes(seg.road.cls)) continue;
          const vx = seg.x2 - seg.x1;
          const vz = seg.z2 - seg.z1;
          const lenSq = vx * vx + vz * vz;
          const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - seg.x1) * vx + (z - seg.z1) * vz) / lenSq)) : 0;
          const px = seg.x1 + vx * u;
          const pz = seg.z1 + vz * u;
          if (Math.hypot(x - px, z - pz) < seg.road.width * 0.5 + extraMargin) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Returns true if (x, z) lies on the driving surface of a road OTHER than excludeRoadId
   * at a compatible vertical level (used to carve clean gaps in barriers at ramps & junctions
   * and to avoid dropping flyover piers directly into ground traffic lanes).
   */
  public findIntersectingOtherRoad(
    x: number,
    z: number,
    excludeRoadId: number,
    refLift: number,
    margin = -0.35,
    maxLiftDiff = 2.6
  ): RoadSegment | null {
    const cx0 = Math.floor(x / this.cellSize);
    const cz0 = Math.floor(z / this.cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = this.grid.get(`${cx0 + dx},${cz0 + dz}`);
        if (!bucket) continue;
        for (const seg of bucket) {
          if (seg.road.id === excludeRoadId) continue;
          const vx = seg.x2 - seg.x1;
          const vz = seg.z2 - seg.z1;
          const lenSq = vx * vx + vz * vz;
          const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - seg.x1) * vx + (z - seg.z1) * vz) / lenSq)) : 0;
          const lift = seg.lift1 + (seg.lift2 - seg.lift1) * u;
          if (Math.abs(lift - refLift) > maxLiftDiff) continue;
          const px = seg.x1 + vx * u;
          const pz = seg.z1 + vz * u;
          if (Math.hypot(x - px, z - pz) < seg.road.width * 0.5 + margin) {
            return seg;
          }
        }
      }
    }
    return null;
  }

  public isInsideOtherRoadSurface(
    x: number,
    z: number,
    excludeRoadId: number,
    refLift: number,
    margin = -0.35,
    maxLiftDiff = 2.6
  ): boolean {
    return this.findIntersectingOtherRoad(x, z, excludeRoadId, refLift, margin, maxLiftDiff) !== null;
  }
}

export interface ColliderBox {
  kind: 'box';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  ring?: [number, number][];
  name?: string;
}

export interface ColliderPillar {
  kind: 'pillar';
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
}

export interface ColliderBarrier {
  kind: 'barrier';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  halfThickness: number;
  minY: number;
  maxY: number;
}

type ColliderEntry = ColliderBox | ColliderPillar | ColliderBarrier;

export interface CollisionResult {
  x: number;
  z: number;
  hit: boolean;
  nx: number;
  nz: number;
  isBarrier: boolean;
}

export class BuildingColliderGrid {
  private cellSize = 40;
  private grid = new Map<string, ColliderEntry[]>();

  private insertAABB(entry: ColliderEntry, minX: number, maxX: number, minZ: number, maxZ: number): void {
    const minCx = Math.floor(minX / this.cellSize);
    const maxCx = Math.floor(maxX / this.cellSize);
    const minCz = Math.floor(minZ / this.cellSize);
    const maxCz = Math.floor(maxZ / this.cellSize);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = `${cx},${cz}`;
        let bucket = this.grid.get(key);
        if (!bucket) {
          bucket = [];
          this.grid.set(key, bucket);
        }
        bucket.push(entry);
      }
    }
  }

  public addBox(box: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    minY?: number;
    maxY?: number;
    height?: number;
    ring?: [number, number][];
    name?: string;
  }): void {
    const minY = box.minY ?? -15;
    const maxY = box.maxY ?? (box.height !== undefined ? minY + box.height + 20 : 120);
    const entry: ColliderBox = {
      kind: 'box',
      minX: box.minX,
      maxX: box.maxX,
      minZ: box.minZ,
      maxZ: box.maxZ,
      minY,
      maxY,
      ring: box.ring,
      name: box.name,
    };
    this.insertAABB(entry, entry.minX, entry.maxX, entry.minZ, entry.maxZ);
  }

  public addPillar(x: number, z: number, radius: number, minY: number, maxY: number): void {
    const entry: ColliderPillar = { kind: 'pillar', x, z, radius, minY, maxY };
    this.insertAABB(entry, x - radius, x + radius, z - radius, z + radius);
  }

  public addBarrierSegment(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    halfThickness: number,
    minY: number,
    maxY: number
  ): void {
    const entry: ColliderBarrier = { kind: 'barrier', x1, z1, x2, z2, halfThickness, minY, maxY };
    this.insertAABB(
      entry,
      Math.min(x1, x2) - halfThickness,
      Math.max(x1, x2) + halfThickness,
      Math.min(z1, z2) - halfThickness,
      Math.max(z1, z2) + halfThickness
    );
  }

  public addFootprint(b: BuildingFootprint, minY: number, maxY: number): void {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of b.ring) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    this.addBox({ minX, maxX, minZ, maxZ, minY, maxY, ring: b.ring, name: b.name });
  }

  public isPointInsideAny(x: number, z: number, margin = 2.5): boolean {
    const rad = Math.ceil(margin / this.cellSize) + 1;
    const cx0 = Math.floor(x / this.cellSize);
    const cz0 = Math.floor(z / this.cellSize);
    for (let dx = -rad; dx <= rad; dx++) {
      for (let dz = -rad; dz <= rad; dz++) {
        const bucket = this.grid.get(`${cx0 + dx},${cz0 + dz}`);
        if (!bucket) continue;
        for (const col of bucket) {
          if (col.kind !== 'box') continue;
          if (x < col.minX - margin || x > col.maxX + margin || z < col.minZ - margin || z > col.maxZ + margin) {
            continue;
          }
          if (!col.ring || this.pointInPolygon(x, z, col.ring) || this.distToPolygon(x, z, col.ring) < margin) {
            return true;
          }
        }
      }
    }
    return false;
  }

  public resolveCircle(x: number, z: number, radius: number, carY = 0): CollisionResult {
    const cx0 = Math.floor(x / this.cellSize);
    const cz0 = Math.floor(z / this.cellSize);
    const seen = new Set<ColliderEntry>();
    let outX = x;
    let outZ = z;
    let hit = false;
    let isBarrier = false;
    let nx = 0;
    let nz = 0;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = this.grid.get(`${cx0 + dx},${cz0 + dz}`);
        if (!bucket) continue;
        for (const col of bucket) {
          if (seen.has(col)) continue;
          seen.add(col);

          // Height-aware vertical overlap test (allows driving under elevated decks & over underpasses!)
          if (carY + 1.5 < col.minY || carY - 0.3 > col.maxY) continue;

          if (col.kind === 'pillar') {
            const vx = outX - col.x;
            const vz = outZ - col.z;
            const minDist = radius + col.radius;
            const distSq = vx * vx + vz * vz;
            if (distSq < minDist * minDist) {
              const dist = Math.sqrt(distSq) || 1e-4;
              const pnx = distSq > 1e-6 ? vx / dist : 1;
              const pnz = distSq > 1e-6 ? vz / dist : 0;
              const push = minDist - dist;
              outX += pnx * push;
              outZ += pnz * push;
              nx = pnx;
              nz = pnz;
              hit = true;
            }
            continue;
          }

          if (col.kind === 'barrier') {
            const svx = col.x2 - col.x1;
            const svz = col.z2 - col.z1;
            const lenSq = svx * svx + svz * svz;
            const u =
              lenSq > 1e-6
                ? Math.max(0, Math.min(1, ((outX - col.x1) * svx + (outZ - col.z1) * svz) / lenSq))
                : 0;
            const px = col.x1 + svx * u;
            const pz = col.z1 + svz * u;
            const vx = outX - px;
            const vz = outZ - pz;
            const minDist = radius + col.halfThickness;
            const distSq = vx * vx + vz * vz;
            if (distSq < minDist * minDist) {
              let pnx: number;
              let pnz: number;
              let dist: number;
              if (distSq > 1e-6) {
                dist = Math.sqrt(distSq);
                pnx = vx / dist;
                pnz = vz / dist;
              } else {
                const sl = Math.sqrt(lenSq) || 1;
                pnx = -svz / sl;
                pnz = svx / sl;
                dist = 0;
              }
              const push = minDist - dist;
              outX += pnx * push;
              outZ += pnz * push;
              nx = pnx;
              nz = pnz;
              hit = true;
              isBarrier = true;
            }
            continue;
          }

          // Box / Polygon building or landmark
          if (
            outX < col.minX - radius ||
            outX > col.maxX + radius ||
            outZ < col.minZ - radius ||
            outZ > col.maxZ + radius
          ) {
            continue;
          }

          if (col.ring && col.ring.length >= 3) {
            const res = this.resolveCirclePolygon(outX, outZ, radius, col.ring);
            if (res.hit) {
              outX = res.x;
              outZ = res.z;
              nx = res.nx;
              nz = res.nz;
              hit = true;
            }
          } else {
            const closestX = Math.max(col.minX, Math.min(outX, col.maxX));
            const closestZ = Math.max(col.minZ, Math.min(outZ, col.maxZ));
            const vx = outX - closestX;
            const vz = outZ - closestZ;
            const distSq = vx * vx + vz * vz;
            if (distSq < radius * radius) {
              hit = true;
              if (distSq > 1e-6) {
                const dist = Math.sqrt(distSq);
                const pnx = vx / dist;
                const pnz = vz / dist;
                const push = radius - dist;
                outX += pnx * push;
                outZ += pnz * push;
                nx = pnx;
                nz = pnz;
              } else {
                const left = Math.abs(outX - col.minX);
                const right = Math.abs(col.maxX - outX);
                const top = Math.abs(outZ - col.minZ);
                const bottom = Math.abs(col.maxZ - outZ);
                const m = Math.min(left, right, top, bottom);
                if (m === left) {
                  outX = col.minX - radius;
                  nx = -1;
                  nz = 0;
                } else if (m === right) {
                  outX = col.maxX + radius;
                  nx = 1;
                  nz = 0;
                } else if (m === top) {
                  outZ = col.minZ - radius;
                  nx = 0;
                  nz = -1;
                } else {
                  outZ = col.maxZ + radius;
                  nx = 0;
                  nz = 1;
                }
              }
            }
          }
        }
      }
    }

    return { x: outX, z: outZ, hit, nx, nz, isBarrier };
  }

  private pointInPolygon(x: number, z: number, ring: [number, number][]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0];
      const zi = ring[i][1];
      const xj = ring[j][0];
      const zj = ring[j][1];
      const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  private distToPolygon(x: number, z: number, ring: [number, number][]): number {
    let best = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const vx = b[0] - a[0];
      const vz = b[1] - a[1];
      const lenSq = vx * vx + vz * vz;
      const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / lenSq)) : 0;
      const d = Math.hypot(x - (a[0] + vx * u), z - (a[1] + vz * u));
      if (d < best) best = d;
    }
    return best;
  }

  private resolveCirclePolygon(
    x: number,
    z: number,
    radius: number,
    ring: [number, number][]
  ): { x: number; z: number; hit: boolean; nx: number; nz: number } {
    const inside = this.pointInPolygon(x, z, ring);
    let bestDist = Infinity;
    let bestPx = x;
    let bestPz = z;

    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const vx = b[0] - a[0];
      const vz = b[1] - a[1];
      const lenSq = vx * vx + vz * vz;
      const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / lenSq)) : 0;
      const px = a[0] + vx * u;
      const pz = a[1] + vz * u;
      const d = Math.hypot(x - px, z - pz);
      if (d < bestDist) {
        bestDist = d;
        bestPx = px;
        bestPz = pz;
      }
    }

    if (!inside && bestDist >= radius) {
      return { x, z, hit: false, nx: 0, nz: 0 };
    }

    let dx = x - bestPx;
    let dz = z - bestPz;
    let len = Math.hypot(dx, dz);
    if (len < 1e-5) {
      let cx = 0;
      let cz = 0;
      for (const p of ring) {
        cx += p[0];
        cz += p[1];
      }
      cx /= ring.length;
      cz /= ring.length;
      dx = x - cx;
      dz = z - cz;
      len = Math.hypot(dx, dz) || 1;
    }
    const nx = (inside ? -dx : dx) / len;
    const nz = (inside ? -dz : dz) / len;
    const push = inside ? bestDist + radius : radius - bestDist;
    return {
      x: x + nx * push,
      z: z + nz * push,
      hit: true,
      nx,
      nz,
    };
  }
}

export class WorldMapData {
  public readonly raw: MapData;
  public readonly roadIndex: RoadSpatialIndex;
  public readonly colliders: BuildingColliderGrid;
  public readonly cleanBuildings: BuildingFootprint[] = [];
  private readonly elev: ElevationGrid;
  private readonly wayVertexLifts: Map<number, number[]>;

  constructor(data: MapData) {
    this.raw = data;
    this.elev = data.elevation;

    // 1. Normalize road widths so parallel one-way LDP carriageways leave clean median space
    for (const r of data.roads) {
      if (r.cls === 'motorway') {
        r.width = r.width <= 8.5 ? 7.0 : 10.6;
      } else if (r.cls === 'primary') {
        r.width = Math.min(r.width, 9.8);
      } else if (r.cls === 'secondary') {
        r.width = Math.min(r.width, 8.2);
      } else if (r.cls === 'residential') {
        r.width = 6.4;
      } else {
        r.width = 4.8;
      }
    }

    // 2. Build connected flyover elevation graph
    this.wayVertexLifts = buildFlyoverVertexLifts(data.roads);

    // 3. Build road spatial index with precomputed vertex lifts
    this.roadIndex = new RoadSpatialIndex(data.roads, this.wayVertexLifts);
    this.colliders = new BuildingColliderGrid();

    // 4. Filter, deduplicate & index OSM buildings
    const seenCentroids = new Map<string, Array<[number, number]>>();
    for (const b of data.buildings) {
      if (b.ring.length < 3) continue;
      let cx = 0;
      let cz = 0;
      let minTy = Infinity;
      let maxTy = -Infinity;
      for (const p of b.ring) {
        cx += p[0];
        cz += p[1];
        const ty = this.getTerrainHeight(p[0], p[1]);
        if (ty < minTy) minTy = ty;
        if (ty > maxTy) maxTy = ty;
      }
      cx /= b.ring.length;
      cz /= b.ring.length;

      if (isInsideLandmarkExclusion(cx, cz)) continue;

      // Skip erroneous footprints sitting directly on top of a motorway/primary centerline
      if (this.roadIndex.isPointNearAnyRoad(cx, cz, -0.5, ['motorway', 'primary'])) continue;

      // Deduplicate near-identical overlapping footprints
      const cellKey = `${Math.floor(cx / 10)},${Math.floor(cz / 10)}`;
      let dup = false;
      for (let ox = -1; ox <= 1 && !dup; ox++) {
        for (let oz = -1; oz <= 1 && !dup; oz++) {
          const list = seenCentroids.get(`${Math.floor(cx / 10) + ox},${Math.floor(cz / 10) + oz}`);
          if (!list) continue;
          for (const prev of list) {
            if (Math.hypot(cx - prev[0], cz - prev[1]) < 2.5) {
              dup = true;
              break;
            }
          }
        }
      }
      if (dup) continue;
      let bucket = seenCentroids.get(cellKey);
      if (!bucket) {
        bucket = [];
        seenCentroids.set(cellKey, bucket);
      }
      bucket.push([cx, cz]);

      this.cleanBuildings.push(b);
      this.colliders.addFootprint(b, minTy - 2.2, maxTy + b.height + 2.5);
    }
  }

  public getRoadVertexLift(roadId: number, vertexIdx: number): number {
    const arr = this.wayVertexLifts.get(roadId);
    if (!arr || arr.length === 0) return 0;
    const idx = Math.max(0, Math.min(arr.length - 1, vertexIdx));
    return arr[idx] ?? 0;
  }

  public getRoadSegmentLift(roadId: number, segIdx: number, u: number): number {
    const l1 = this.getRoadVertexLift(roadId, segIdx);
    const l2 = this.getRoadVertexLift(roadId, segIdx + 1);
    return l1 + (l2 - l1) * Math.max(0, Math.min(1, u));
  }

  public getTerrainHeight(x: number, z: number): number {
    const e = this.elev;
    const u = (x - e.minX) / (e.maxX - e.minX);
    const v = (z - e.minZ) / (e.maxZ - e.minZ);
    const fx = Math.max(0, Math.min(e.cols - 1.0001, u * (e.cols - 1)));
    const fz = Math.max(0, Math.min(e.rows - 1.0001, v * (e.rows - 1)));
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const tx = fx - x0;
    const tz = fz - z0;

    const v00 = e.values[z0 * e.cols + x0] ?? 0;
    const v10 = e.values[z0 * e.cols + x0 + 1] ?? v00;
    const v01 = e.values[(z0 + 1) * e.cols + x0] ?? v00;
    const v11 = e.values[(z0 + 1) * e.cols + x0 + 1] ?? v00;

    const a = v00 + (v10 - v00) * tx;
    const b = v01 + (v11 - v01) * tx;
    return a + (b - a) * tz;
  }

  public getSurfaceInfo(
    x: number,
    z: number,
    refY?: number
  ): {
    y: number;
    onRoad: boolean;
    onBridge: boolean;
    roadName: string;
    roadClass: RoadClass | 'offroad';
    nearestRoad: NearestRoadResult | null;
  } {
    const terrainY = this.getTerrainHeight(x, z);
    const nearest = this.roadIndex.queryNearestRoad(
      x,
      z,
      42,
      (px, pz) => this.getTerrainHeight(px, pz),
      undefined,
      refY
    );
    if (nearest && nearest.onRoad) {
      return {
        y: nearest.surfaceY,
        onRoad: true,
        onBridge: nearest.onBridge,
        roadName: nearest.road.name || this.prettyRoadFallback(nearest.road.cls),
        roadClass: nearest.road.cls,
        nearestRoad: nearest,
      };
    }
    return {
      y: terrainY,
      onRoad: false,
      onBridge: false,
      roadName: nearest?.road.name ? `Off-road near ${nearest.road.name}` : 'Bandar Puchong Jaya',
      roadClass: 'offroad',
      nearestRoad: nearest,
    };
  }

  private prettyRoadFallback(cls: RoadClass): string {
    switch (cls) {
      case 'motorway':
        return 'E11 Lebuhraya Damansara-Puchong (LDP)';
      case 'primary':
        return 'Persiaran Puchong Jaya';
      case 'secondary':
        return 'Jalan Kenari / District Road';
      case 'residential':
        return 'Bandar Puchong Jaya Street';
      case 'service':
        return 'Access Road';
    }
  }

  public getDistrictName(x: number, z: number): string {
    const closest = LANDMARKS.map((lm) => ({
      lm,
      d: Math.hypot(x - lm.x, z - lm.z),
    })).sort((a, b) => a.d - b.d)[0];

    if (closest && closest.d < 360) {
      return closest.lm.name;
    }
    if (z > 650) return 'Pusat Bandar Puchong';
    if (x > 350 && z < 150) return 'Bukit Puchong Jaya';
    if (z < -650) return 'North Puchong Jaya';
    if (x < -300) return 'IOI / LDP West';
    return 'Bandar Puchong Jaya';
  }

  public findBestSpawnPoint(): SpawnPoint {
    const target = LANDMARKS.find((l) => l.id === 'ioi-mall')!;
    const searchX = target.x + 115;
    const searchZ = target.z + 150;
    const nearest =
      this.roadIndex.queryNearestRoad(searchX, searchZ, 260, (px, pz) => this.getTerrainHeight(px, pz), [
        'motorway',
        'primary',
      ]) ??
      this.roadIndex.queryNearestRoad(0, 0, 500, (px, pz) => this.getTerrainHeight(px, pz));

    if (nearest) {
      let tx = nearest.tangentX;
      let tz = nearest.tangentZ;
      if (tz > 0.25) {
        tx = -tx;
        tz = -tz;
      }
      const heading = Math.atan2(tx, tz);
      return {
        x: nearest.x,
        y: nearest.surfaceY + 0.1,
        z: nearest.z,
        heading,
        roadName: nearest.road.name || 'E11 LDP',
      };
    }

    return {
      x: 0,
      y: this.getTerrainHeight(0, 0) + 0.3,
      z: 0,
      heading: Math.PI,
      roadName: 'E11 LDP',
    };
  }

  public getNearestRoadPose(x: number, z: number): SpawnPoint {
    let sx = x;
    let sz = z;
    let classes: RoadClass[] = ['motorway', 'primary', 'secondary', 'residential'];

    const sw = LANDMARKS.find((l) => l.id === 'setiawalk');
    const lotus = LANDMARKS.find((l) => l.id === 'lotus-puchong');
    const skypod = LANDMARKS.find((l) => l.id === 'skypod-binary');
    const casa = LANDMARKS.find((l) => l.id === 'casa-square');

    if (sw && Math.hypot(x - sw.x, z - sw.z) < 75) {
      // Snap onto the adjacent LDP expressway west of SetiaWalk parcel
      sx = sw.x - 115;
      classes = ['motorway', 'primary', 'secondary'];
    } else if (lotus && Math.hypot(x - lotus.x, z - lotus.z) < 75) {
      sx = lotus.x + 88;
      classes = ['motorway', 'primary', 'secondary'];
    } else if (skypod && Math.hypot(x - skypod.x, z - skypod.z) < 75) {
      sz = skypod.z - 62;
      classes = ['motorway', 'primary', 'secondary'];
    } else if (casa && Math.hypot(x - casa.x, z - casa.z) < 75) {
      classes = ['motorway', 'primary', 'secondary'];
    }

    const nearest =
      this.roadIndex.queryNearestRoad(sx, sz, 400, (px, pz) => this.getTerrainHeight(px, pz), classes) ??
      this.roadIndex.queryNearestRoad(x, z, 400, (px, pz) => this.getTerrainHeight(px, pz), [
        'motorway',
        'primary',
        'secondary',
        'residential',
      ]);

    if (nearest) {
      let px = nearest.x;
      let pz = nearest.z;
      const py = nearest.surfaceY + 0.15;
      const resolved = this.colliders.resolveCircle(px, pz, 2.4, py);
      if (resolved.hit) {
        px = resolved.x;
        pz = resolved.z;
      }
      return {
        x: px,
        y: py,
        z: pz,
        heading: Math.atan2(nearest.tangentX, nearest.tangentZ),
        roadName: nearest.road.name || 'Bandar Puchong Jaya',
      };
    }
    return this.findBestSpawnPoint();
  }
}

export async function loadMapData(): Promise<WorldMapData> {
  const res = await fetch('/data/puchong-jaya.json');
  if (!res.ok) {
    throw new Error(`Failed to load /data/puchong-jaya.json: ${res.status} ${res.statusText}`);
  }
  const data = (await res.json()) as MapData;
  return new WorldMapData(data);
}
