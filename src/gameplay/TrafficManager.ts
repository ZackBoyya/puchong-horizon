import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoadWay } from '../types';
import { CarPhysics } from '../vehicle/CarPhysics';
import { ROAD_Y_OFFSET, WorldMapData } from '../world/MapDataLoader';

export interface TrafficVehicle {
  group: THREE.Group;
  road: RoadWay;
  cumLens: number[];
  totalLen: number;
  dist: number;
  speed: number;
  dir: 1 | -1;
  laneOffset: number;
  x: number;
  y: number;
  z: number;
  nearMissCooldown: number;
}

const COLORS = [0xf8fafc, 0xcbd5e1, 0x334155, 0x991b1b, 0x1d4ed8, 0x065f46, 0xb45309, 0x111827, 0x64748b];

function buildMergedGeo(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIdx = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    }
    return g;
  });
  const merged = mergeGeometries(nonIdx, false)!;
  parts.forEach((p) => p.dispose());
  nonIdx.forEach((p) => p.dispose());
  return merged;
}

function buildTrafficGeometries(isSuv: boolean): {
  bodyGeo: THREE.BufferGeometry;
  darkGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  tailGeo: THREE.BufferGeometry;
} {
  const w = isSuv ? 1.88 : 1.76;
  const h = isSuv ? 0.85 : 0.62;
  const l = isSuv ? 4.45 : 4.05;

  const base = new THREE.BoxGeometry(w, h, l);
  base.translate(0, 0.34 + h * 0.5, 0);

  const darkParts: THREE.BufferGeometry[] = [];
  const cabin = new THREE.BoxGeometry(w * 0.82, isSuv ? 0.68 : 0.52, l * (isSuv ? 0.62 : 0.5));
  cabin.translate(0, 0.34 + h + (isSuv ? 0.3 : 0.22), isSuv ? -0.18 : -0.12);
  darkParts.push(cabin);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wg = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 8);
      wg.rotateZ(Math.PI / 2);
      wg.translate(sx * (w * 0.48), 0.32, sz * (l * 0.3));
      darkParts.push(wg);
    }
  }

  const headParts: THREE.BufferGeometry[] = [];
  const tailParts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.55, 0.55]) {
    const hl = new THREE.BoxGeometry(0.32, 0.14, 0.08);
    hl.translate(sx, 0.65, l * 0.5 + 0.02);
    headParts.push(hl);
    const tl = new THREE.BoxGeometry(0.34, 0.14, 0.08);
    tl.translate(sx, 0.68, -l * 0.5 - 0.02);
    tailParts.push(tl);
  }

  return {
    bodyGeo: base,
    darkGeo: buildMergedGeo(darkParts),
    headGeo: buildMergedGeo(headParts),
    tailGeo: buildMergedGeo(tailParts),
  };
}

export class TrafficManager {
  public readonly vehicles: TrafficVehicle[] = [];
  private readonly mapData: WorldMapData;
  private readonly drivableRoads: Array<{ road: RoadWay; cumLens: number[]; totalLen: number }> = [];
  private readonly sharedHeadMat: THREE.MeshStandardMaterial;
  private readonly sharedTailMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, mapData: WorldMapData, count = 36) {
    this.mapData = mapData;

    for (const road of mapData.raw.roads) {
      if (road.cls !== 'motorway' && road.cls !== 'primary' && road.cls !== 'secondary') continue;
      if (road.points.length < 2) continue;
      const cumLens: number[] = [0];
      let total = 0;
      for (let i = 1; i < road.points.length; i++) {
        total += Math.hypot(
          road.points[i][0] - road.points[i - 1][0],
          road.points[i][1] - road.points[i - 1][1]
        );
        cumLens.push(total);
      }
      if (total >= 80) {
        this.drivableRoads.push({ road, cumLens, totalLen: total });
      }
    }

    const darkMat = new THREE.MeshStandardMaterial({ color: 0x151923, roughness: 0.42, metalness: 0.55 });
    this.sharedHeadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xfff4c2),
      emissiveIntensity: 0.5,
    });
    this.sharedTailMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: new THREE.Color(0xff2020),
      emissiveIntensity: 0.8,
    });
    const bodyMats = COLORS.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.45 })
    );

    const sedanGeos = buildTrafficGeometries(false);
    const suvGeos = buildTrafficGeometries(true);

    if (this.drivableRoads.length === 0) return;

    for (let i = 0; i < count; i++) {
      const pick = this.drivableRoads[Math.floor((i * 7 + 3) % this.drivableRoads.length)];
      const isSuv = i % 3 === 0;
      const geos = isSuv ? suvGeos : sedanGeos;

      // Only 4 lightweight meshes per traffic car using shared materials & merged static parts!
      const group = new THREE.Group();
      group.add(
        new THREE.Mesh(geos.bodyGeo, bodyMats[i % bodyMats.length]),
        new THREE.Mesh(geos.darkGeo, darkMat),
        new THREE.Mesh(geos.headGeo, this.sharedHeadMat),
        new THREE.Mesh(geos.tailGeo, this.sharedTailMat)
      );
      scene.add(group);

      const dir: 1 | -1 = pick.road.oneway ? 1 : i % 2 === 0 ? 1 : -1;
      const laneOff = pick.road.oneway
        ? (i % 2 === 0 ? -2.2 : 2.2)
        : Math.max(1.8, pick.road.width * 0.25) * -1;

      this.vehicles.push({
        group,
        road: pick.road,
        cumLens: pick.cumLens,
        totalLen: pick.totalLen,
        dist: Math.random() * pick.totalLen,
        speed: pick.road.cls === 'motorway' ? 18 + Math.random() * 8 : 10 + Math.random() * 6,
        dir,
        laneOffset: laneOff,
        x: 0,
        y: 0,
        z: 0,
        nearMissCooldown: 0,
      });
    }
  }

  public update(
    dt: number,
    player: CarPhysics,
    nightFactor: number,
    onNearMiss: () => void
  ): void {
    this.sharedHeadMat.emissiveIntensity = 0.2 + nightFactor * 2.4;
    this.sharedTailMat.emissiveIntensity = 0.5 + nightFactor * 2.2;

    for (const v of this.vehicles) {
      v.dist += v.speed * v.dir * dt;
      if (v.dist > v.totalLen) {
        v.dist = 0;
      } else if (v.dist < 0) {
        v.dist = v.totalLen;
      }

      const pts = v.road.points;
      let seg = 0;
      while (seg < v.cumLens.length - 2 && v.cumLens[seg + 1] < v.dist) {
        seg++;
      }
      const s0 = v.cumLens[seg];
      const s1 = v.cumLens[seg + 1];
      const u = s1 > s0 ? (v.dist - s0) / (s1 - s0) : 0;
      const x1 = pts[seg][0];
      const z1 = pts[seg][1];
      const x2 = pts[seg + 1][0];
      const z2 = pts[seg + 1][1];
      const px = x1 + (x2 - x1) * u;
      const pz = z1 + (z2 - z1) * u;
      let tx = x2 - x1;
      let tz = z2 - z1;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      if (v.dir === -1) {
        tx = -tx;
        tz = -tz;
      }
      const lx = tz;
      const lz = -tx;

      const ox = px + lx * Math.abs(v.laneOffset) * (v.road.oneway ? Math.sign(v.laneOffset) : 1);
      const oz = pz + lz * Math.abs(v.laneOffset) * (v.road.oneway ? Math.sign(v.laneOffset) : 1);

      v.x = ox;
      v.z = oz;

      // Distance sleep: skip terrain lookups, matrix updates & collision when > 520m away
      const pdx = player.x - ox;
      const pdz = player.z - oz;
      const distSq = pdx * pdx + pdz * pdz;
      if (distSq > 520 * 520) {
        v.group.visible = false;
        continue;
      }

      v.group.visible = true;
      const oy =
        this.mapData.getTerrainHeight(ox, oz) +
        ROAD_Y_OFFSET[v.road.cls] +
        this.mapData.getRoadSegmentLift(v.road.id, seg, u);
      v.y = oy;
      v.group.position.set(ox, oy, oz);
      v.group.rotation.y = Math.atan2(tx, tz);

      if (v.nearMissCooldown > 0) v.nearMissCooldown -= dt;
      const dist = Math.sqrt(distSq);
      if (dist < 2.65 && Math.abs(player.y - oy) < 2.2) {
        const nx = pdx / (dist || 1);
        const nz = pdz / (dist || 1);
        player.x += nx * (2.65 - dist);
        player.z += nz * (2.65 - dist);
        player.vx = player.vx * 0.65 + nx * 6;
        player.vz = player.vz * 0.65 + nz * 6;
        player.hitImpact = Math.max(player.hitImpact, 10);
      } else if (dist < 5.6 && player.speedKmh > 65 && v.nearMissCooldown <= 0 && Math.abs(player.y - oy) < 2.2) {
        v.nearMissCooldown = 3.0;
        onNearMiss();
      }
    }
  }
}
