import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoadWay } from '../types';
import { CarPhysics } from '../vehicle/CarPhysics';
import { ROAD_Y_OFFSET, WorldMapData } from '../world/MapDataLoader';

export type TrafficArchetype = 'hatch' | 'sedan' | 'mpv' | 'bus' | 'lorry';

export interface TrafficVehicle {
  group: THREE.Group;
  road: RoadWay;
  cumLens: number[];
  totalLen: number;
  dist: number;
  speed: number;
  curSpeed: number;
  kind: TrafficArchetype;
  dir: 1 | -1;
  laneOffset: number;
  x: number;
  y: number;
  z: number;
  nearMissCooldown: number;
}

const COLORS = [0xf4f6f9, 0xcbd5e1, 0x334155, 0x991b1b, 0x1d4ed8, 0x065f46, 0xb45309, 0x18181b, 0x64748b];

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
  const hw = w * 0.5;
  const l = isSuv ? 4.42 : 4.18;
  const hl = l * 0.5;
  const sillY = 0.24;
  const beltY = isSuv ? 0.98 : 0.86;

  // 14-station sculpted low-poly lofted traffic shell (12 symmetric vertices per station)
  const stations: Array<[number, number, number, number]> = isSuv
    ? [
        [0.0, 0.72, 0.78, 0.84],
        [0.05, 0.96, 1.00, 0.98],
        [0.10, 0.98, 1.56, 0.99],
        [0.24, 0.98, 1.64, 1.00],
        [0.44, 0.96, 1.66, 1.00],
        [0.58, 0.95, 1.62, 1.00],
        [0.72, 0.92, 0.96, 0.98],
        [0.86, 0.82, 0.84, 0.95],
        [0.95, 0.68, 0.70, 0.90],
        [1.0, 0.52, 0.54, 0.80],
      ]
    : [
        [0.0, 0.68, 0.72, 0.84],
        [0.06, 0.86, 0.89, 0.97],
        [0.19, 0.87, 0.91, 1.00],
        [0.32, 0.86, 1.37, 1.00],
        [0.48, 0.85, 1.40, 1.00],
        [0.56, 0.85, 1.38, 1.00],
        [0.70, 0.84, 0.87, 0.99],
        [0.84, 0.74, 0.76, 0.95],
        [0.95, 0.60, 0.62, 0.89],
        [1.0, 0.46, 0.48, 0.80],
      ];

  const rings: Array<Array<[number, number, number]>> = stations.map(([u, bY, rY, wf]) => {
    const z = (u - 0.5) * l;
    const ow = hw * wf;
    const isCabin = rY - bY > 0.12;
    const rw = ow * (isCabin ? 0.76 : 0.88);
    return [
      [0, sillY, z],
      [ow * 0.92, sillY, z],
      [ow, sillY + 0.34, z],
      [ow * 0.95, bY, z],
      [rw, rY - 0.03, z],
      [0, rY, z],
      [-rw, rY - 0.03, z],
      [-ow * 0.95, bY, z],
      [-ow, sillY + 0.34, z],
      [-ow * 0.92, sillY, z],
    ];
  });

  const bodyPos: number[] = [];
  const darkPos: number[] = [];
  const tri = (arr: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    arr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let i = 0; i < stations.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const isGlassTop = i === (isSuv ? 1 : 2) || i === 5;
    const isSideGlass = i >= (isSuv ? 2 : 3) && i <= 4;
    for (let j = 0; j < 10; j++) {
      const jn = (j + 1) % 10;
      const isGlass = (isGlassTop && (j === 4 || j === 5)) || (isSideGlass && (j === 3 || j === 6));
      const isBottom = j === 0 || j === 9;
      const dst = isGlass || isBottom ? darkPos : bodyPos;
      tri(dst, r0[j], r0[jn], r1[jn]);
      tri(dst, r0[j], r1[jn], r1[j]);
    }
  }
  // End caps
  {
    const r = rings[0];
    const c: [number, number, number] = [0, (sillY + beltY) * 0.5, r[0][2]];
    for (let j = 0; j < 10; j++) tri(bodyPos, c, r[(j + 1) % 10], r[j]);
  }
  {
    const r = rings[rings.length - 1];
    const c: [number, number, number] = [0, (sillY + 0.5) * 0.5, r[0][2]];
    for (let j = 0; j < 10; j++) tri(bodyPos, c, r[j], r[(j + 1) % 10]);
  }

  const rawBody = new THREE.BufferGeometry();
  rawBody.setAttribute('position', new THREE.Float32BufferAttribute(bodyPos, 3));
  const weldedBody = mergeVertices(rawBody, 1e-4);
  rawBody.dispose();
  const bodyGeo = toCreasedNormals(weldedBody, Math.PI * 0.25);
  weldedBody.dispose();

  const rawDark = new THREE.BufferGeometry();
  rawDark.setAttribute('position', new THREE.Float32BufferAttribute(darkPos, 3));
  rawDark.computeVertexNormals();

  const darkParts: THREE.BufferGeometry[] = [rawDark];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wg = new THREE.CylinderGeometry(0.32, 0.32, 0.23, 12);
      wg.rotateZ(Math.PI / 2);
      wg.translate(sx * (hw - 0.06), 0.32, sz * (hl * 0.62));
      darkParts.push(wg);
    }
  }
  // Subtle dark contact ground shadow quad
  const sh = new THREE.PlaneGeometry(w + 0.3, l + 0.35);
  sh.rotateX(-Math.PI / 2);
  sh.translate(0, 0.04, 0);
  darkParts.push(sh);

  const headParts: THREE.BufferGeometry[] = [];
  const tailParts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.54, 0.54]) {
    const hlg = new THREE.BoxGeometry(0.34, 0.11, 0.08);
    hlg.translate(sx, isSuv ? 0.68 : 0.58, hl - 0.04);
    headParts.push(hlg);
    const tlg = new THREE.BoxGeometry(0.38, 0.12, 0.08);
    tlg.translate(sx, isSuv ? 0.86 : 0.72, -hl + 0.04);
    tailParts.push(tlg);
  }

  return {
    bodyGeo,
    darkGeo: buildMergedGeo(darkParts),
    headGeo: buildMergedGeo(headParts),
    tailGeo: buildMergedGeo(tailParts),
  };
}

function buildHeavyGeometries(kind: 'bus' | 'lorry'): {
  bodyGeo: THREE.BufferGeometry;
  darkGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  tailGeo: THREE.BufferGeometry;
} {
  const isBus = kind === 'bus';
  const w = isBus ? 2.48 : 2.38;
  const hw = w * 0.5;
  const l = isBus ? 10.6 : 7.6;
  const hl = l * 0.5;

  const bodyParts: THREE.BufferGeometry[] = [];
  const darkParts: THREE.BufferGeometry[] = [];
  const headParts: THREE.BufferGeometry[] = [];
  const tailParts: THREE.BufferGeometry[] = [];

  if (isBus) {
    // RapidKL single-deck city bus body
    const main = new THREE.BoxGeometry(w, 2.55, l);
    main.translate(0, 1.68, 0);
    bodyParts.push(main);

    // Side & front dark window bands
    const sideWin = new THREE.BoxGeometry(w + 0.04, 0.92, l - 1.1);
    sideWin.translate(0, 2.15, 0);
    darkParts.push(sideWin);
    const frontWin = new THREE.BoxGeometry(w - 0.16, 1.15, 0.12);
    frontWin.translate(0, 2.05, hl + 0.02);
    darkParts.push(frontWin);
    // Roof AC pod
    const ac = new THREE.BoxGeometry(1.4, 0.28, 3.0);
    ac.translate(0, 3.08, 0.2);
    darkParts.push(ac);
  } else {
    // Malaysian white box lorry (cab + cargo box)
    const cab = new THREE.BoxGeometry(w * 0.88, 1.75, 2.1);
    cab.translate(0, 1.38, hl - 1.05);
    bodyParts.push(cab);

    const cargo = new THREE.BoxGeometry(w, 2.55, l - 2.35);
    cargo.translate(0, 1.98, -1.15);
    bodyParts.push(cargo);

    const cabWin = new THREE.BoxGeometry(w * 0.82, 0.72, 0.12);
    cabWin.translate(0, 1.72, hl - 0.01);
    darkParts.push(cabWin);
  }

  for (const sx of [-1, 1]) {
    for (const sz of [hl - 1.6, -hl + 1.8]) {
      const wg = new THREE.CylinderGeometry(0.46, 0.46, 0.3, 12);
      wg.rotateZ(Math.PI / 2);
      wg.translate(sx * (hw - 0.12), 0.46, sz);
      darkParts.push(wg);
    }
  }
  const sh = new THREE.PlaneGeometry(w + 0.4, l + 0.5);
  sh.rotateX(-Math.PI / 2);
  sh.translate(0, 0.04, 0);
  darkParts.push(sh);

  for (const sx of [-0.82, 0.82]) {
    const hlg = new THREE.BoxGeometry(0.38, 0.16, 0.1);
    hlg.translate(sx, 0.78, hl + 0.03);
    headParts.push(hlg);
    const tlg = new THREE.BoxGeometry(0.38, 0.18, 0.1);
    tlg.translate(sx, 0.88, -hl - 0.03);
    tailParts.push(tlg);
  }

  return {
    bodyGeo: buildMergedGeo(bodyParts),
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

    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x111622,
      roughness: 0.24,
      metalness: 0.35,
      envMapIntensity: 1.4,
    });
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
      (color) =>
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.24,
          metalness: 0.34,
          envMapIntensity: 1.25,
        })
    );

    const sedanGeos = buildTrafficGeometries(false);
    const suvGeos = buildTrafficGeometries(true);
    const busGeos = buildHeavyGeometries('bus');
    const lorryGeos = buildHeavyGeometries('lorry');
    const rapidKlBlueMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.28,
      metalness: 0.25,
      envMapIntensity: 1.25,
    });
    const lorryWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.35,
      metalness: 0.15,
      envMapIntensity: 1.15,
    });
    const rapidStripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });

    if (this.drivableRoads.length === 0) return;

    for (let i = 0; i < count; i++) {
      const pick = this.drivableRoads[Math.floor((i * 7 + 3) % this.drivableRoads.length)];
      const isMajor = pick.road.cls === 'motorway' || pick.road.cls === 'primary';
      let kind: TrafficArchetype;
      if (isMajor && i % 9 === 0) kind = 'bus';
      else if (isMajor && i % 9 === 4) kind = 'lorry';
      else if (i % 3 === 0) kind = 'mpv';
      else if (i % 2 === 0) kind = 'hatch';
      else kind = 'sedan';

      const geos =
        kind === 'bus'
          ? busGeos
          : kind === 'lorry'
            ? lorryGeos
            : kind === 'mpv'
              ? suvGeos
              : sedanGeos;
      const bodyMat =
        kind === 'bus'
          ? rapidKlBlueMat
          : kind === 'lorry'
            ? lorryWhiteMat
            : bodyMats[i % bodyMats.length];

      // Only 4–5 lightweight meshes per traffic vehicle using shared materials!
      const group = new THREE.Group();
      const bodyMesh = new THREE.Mesh(geos.bodyGeo, bodyMat);
      if (kind === 'hatch') bodyMesh.scale.set(0.96, 1.04, 0.90);
      group.add(
        bodyMesh,
        new THREE.Mesh(geos.darkGeo, darkMat),
        new THREE.Mesh(geos.headGeo, this.sharedHeadMat),
        new THREE.Mesh(geos.tailGeo, this.sharedTailMat)
      );
      if (kind === 'bus') {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.42, 10.65), rapidStripeMat);
        stripe.position.y = 1.05;
        group.add(stripe);
      }
      scene.add(group);

      const dir: 1 | -1 = pick.road.oneway ? 1 : i % 2 === 0 ? 1 : -1;
      const laneOff = pick.road.oneway
        ? (i % 2 === 0 ? -2.2 : 2.2)
        : Math.max(1.8, pick.road.width * 0.25) * -1;
      const baseSpeed =
        kind === 'bus' || kind === 'lorry'
          ? pick.road.cls === 'motorway' ? 15 + Math.random() * 4 : 9 + Math.random() * 4
          : pick.road.cls === 'motorway' ? 18 + Math.random() * 8 : 10 + Math.random() * 6;

      this.vehicles.push({
        group,
        road: pick.road,
        cumLens: pick.cumLens,
        totalLen: pick.totalLen,
        dist: Math.random() * pick.totalLen,
        speed: baseSpeed,
        curSpeed: baseSpeed,
        kind,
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
      v.dist += v.curSpeed * v.dir * dt;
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
        v.curSpeed = v.speed;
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

      // Forward-cone AI braking when player blocks lane ahead
      const dist = Math.sqrt(distSq);
      let shouldBrake = false;
      if (dist > 0.5 && dist < 18 && Math.abs(player.y - oy) < 2.2) {
        const forwardDist = pdx * tx + pdz * tz;
        const lateralDist = Math.abs(pdx * (-tz) + pdz * tx);
        const dot = forwardDist / dist;
        if (forwardDist > 0 && dot > 0.8 && lateralDist < 2.5) {
          shouldBrake = true;
        }
      }
      const targetSpeed = shouldBrake ? 0 : v.speed;
      const rate = shouldBrake ? 12 : 4.5;
      v.curSpeed += (targetSpeed - v.curSpeed) * Math.min(1, dt * rate);

      if (v.nearMissCooldown > 0) v.nearMissCooldown -= dt;
      const hitRad = v.kind === 'bus' || v.kind === 'lorry' ? 3.35 : 2.65;
      const nearMissRad = hitRad + 3.0;
      if (dist < hitRad && Math.abs(player.y - oy) < 2.2) {
        const nx = pdx / (dist || 1);
        const nz = pdz / (dist || 1);
        player.x += nx * (hitRad - dist);
        player.z += nz * (hitRad - dist);
        player.vx = player.vx * 0.65 + nx * 6;
        player.vz = player.vz * 0.65 + nz * 6;
        player.hitImpact = Math.max(player.hitImpact, 10);
      } else if (dist < nearMissRad && player.speedKmh > 65 && v.nearMissCooldown <= 0 && Math.abs(player.y - oy) < 2.2) {
        v.nearMissCooldown = 3.0;
        onNearMiss();
      }
    }
  }
}
