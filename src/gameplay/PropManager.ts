import * as THREE from 'three';
import { PIT_STOPS, PitStopDef } from '../types';
import { CarPhysics } from '../vehicle/CarPhysics';
import { isInsideLandmarkExclusion, WorldMapData } from '../world/MapDataLoader';

interface DestructibleProp {
  mesh: THREE.Group;
  homeX: number;
  homeY: number;
  homeZ: number;
  homeRotY: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  hit: boolean;
  respawnTimer: number;
  radius: number;
  kind: 'cone' | 'barrier';
}

export class PropManager {
  public readonly group = new THREE.Group();
  private readonly props: DestructibleProp[] = [];
  private readonly pitCooldowns = new Map<string, number>();

  constructor(scene: THREE.Scene, mapData: WorldMapData) {
    this.group.name = 'destructible-props';

    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.42 });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: new THREE.Color(0xe2e8f0),
      emissiveIntensity: 0.15,
      roughness: 0.35,
    });
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });

    const coneBodyGeo = new THREE.ConeGeometry(0.24, 0.72, 10);
    const coneStripeGeo = new THREE.CylinderGeometry(0.11, 0.16, 0.14, 10);
    const coneBaseGeo = new THREE.BoxGeometry(0.46, 0.08, 0.46);

    const barrierBodyGeo = new THREE.BoxGeometry(1.45, 0.76, 0.42);
    const barrierStripeGeo = new THREE.BoxGeometry(1.48, 0.2, 0.44);

    const getY = (x: number, z: number) => mapData.getTerrainHeight(x, z);
    const placed: Array<[number, number]> = [];
    const maxProps = 110;

    // Deterministic shoulder scattering along major Puchong roads
    for (let i = 0; i < mapData.raw.roads.length && this.props.length < maxProps; i++) {
      const road = mapData.raw.roads[i];
      if (road.cls !== 'primary' && road.cls !== 'secondary' && road.cls !== 'motorway') continue;
      if (road.bridge || road.layer >= 1 || road.points.length < 2) continue;

      const midIdx = Math.floor(road.points.length * 0.5);
      const p0 = road.points[Math.max(0, midIdx - 1)];
      const p1 = road.points[Math.min(road.points.length - 1, midIdx)];
      const dx = p1[0] - p0[0];
      const dz = p1[1] - p0[1];
      const len = Math.hypot(dx, dz);
      if (len < 6) continue;
      const tx = dx / len;
      const tz = dz / len;
      const rx = -tz;
      const rz = tx;
      const side = i % 2 === 0 ? 1 : -1;
      const rotY = Math.atan2(tx, tz);

      // Cluster of 2–3 props per shoulder spot
      const isBarrier = i % 4 === 0;
      const countInCluster = isBarrier ? 2 : 3;
      const baseOff = road.width * 0.5 + 1.15;

      for (let c = 0; c < countInCluster && this.props.length < maxProps; c++) {
        const sx = p0[0] + tx * (c * (isBarrier ? 2.1 : 1.7)) + rx * baseOff * side;
        const sz = p0[1] + tz * (c * (isBarrier ? 2.1 : 1.7)) + rz * baseOff * side;

        if (isInsideLandmarkExclusion(sx, sz)) continue;
        if (mapData.roadIndex.isPointNearAnyRoad(sx, sz, 0.4)) continue;
        if (placed.some((q) => Math.hypot(q[0] - sx, q[1] - sz) < 1.3)) continue;

        const sy = getY(sx, sz);
        const mesh = new THREE.Group();
        if (isBarrier) {
          const body = new THREE.Mesh(barrierBodyGeo, c % 2 === 0 ? redMat : whiteMat);
          body.position.y = 0.38;
          mesh.add(body);
          const stripe = new THREE.Mesh(barrierStripeGeo, c % 2 === 0 ? whiteMat : redMat);
          stripe.position.y = 0.52;
          mesh.add(stripe);
        } else {
          const base = new THREE.Mesh(coneBaseGeo, baseMat);
          base.position.y = 0.04;
          mesh.add(base);
          const body = new THREE.Mesh(coneBodyGeo, orangeMat);
          body.position.y = 0.42;
          mesh.add(body);
          const stripe = new THREE.Mesh(coneStripeGeo, whiteMat);
          stripe.position.y = 0.44;
          mesh.add(stripe);
        }
        mesh.position.set(sx, sy, sz);
        mesh.rotation.y = rotY;
        this.group.add(mesh);

        this.props.push({
          mesh,
          homeX: sx,
          homeY: sy,
          homeZ: sz,
          homeRotY: rotY,
          x: sx,
          y: sy,
          z: sz,
          vx: 0,
          vy: 0,
          vz: 0,
          rx: 0,
          rz: 0,
          hit: false,
          respawnTimer: 0,
          radius: isBarrier ? 1.55 : 1.35,
          kind: isBarrier ? 'barrier' : 'cone',
        });
        placed.push([sx, sz]);
      }
    }

    scene.add(this.group);
  }

  public update(
    dt: number,
    player: CarPhysics,
    onWreckage: (x: number, y: number, z: number, kind: 'cone' | 'barrier') => void,
    onPitStop: (pit: PitStopDef) => void
  ): void {
    // 1. Update destructible roadside cones & barriers
    for (const p of this.props) {
      if (p.hit) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.hit = false;
          p.x = p.homeX;
          p.y = p.homeY;
          p.z = p.homeZ;
          p.vx = p.vy = p.vz = 0;
          p.rx = p.rz = 0;
          p.mesh.position.set(p.homeX, p.homeY, p.homeZ);
          p.mesh.rotation.set(0, p.homeRotY, 0);
          p.mesh.visible = true;
          continue;
        }
        p.vy -= 18 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < p.homeY) {
          p.y = p.homeY;
          p.vy = Math.abs(p.vy) * 0.35;
          p.vx *= 0.72;
          p.vz *= 0.72;
        }
        p.rx += p.vx * dt * 0.9;
        p.rz += p.vz * dt * 0.9;
        p.mesh.position.set(p.x, p.y, p.z);
        p.mesh.rotation.set(p.rx, p.homeRotY, p.rz);
        continue;
      }

      // Distance check against player car
      const dx = p.x - player.x;
      const dz = p.z - player.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 160 * 160) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.visible = true;

      if (distSq < p.radius * p.radius && Math.abs(player.y - p.y) < 2.2) {
        p.hit = true;
        p.respawnTimer = 16;
        const speedBoost = Math.max(8, player.speedKmh * 0.42);
        const dist = Math.sqrt(distSq) || 1;
        p.vx = player.vx * 0.95 + (dx / dist) * speedBoost * 0.55 + (Math.random() - 0.5) * 4;
        p.vy = 5.5 + Math.min(9, player.speedKmh * 0.06);
        p.vz = player.vz * 0.95 + (dz / dist) * speedBoost * 0.55 + (Math.random() - 0.5) * 4;
        onWreckage(p.x, p.y + 0.5, p.z, p.kind);
      }
    }

    // 2. Check Petronas & Shell Pit-Stop NOS Refill triggers (10s cooldown per station)
    for (const [id, cd] of this.pitCooldowns) {
      if (cd > 0) this.pitCooldowns.set(id, Math.max(0, cd - dt));
    }
    for (const pit of PIT_STOPS) {
      const cd = this.pitCooldowns.get(pit.id) ?? 0;
      if (cd > 0) continue;
      if (Math.hypot(player.x - pit.x, player.z - pit.z) < 16) {
        this.pitCooldowns.set(pit.id, 10);
        player.nitro = 100;
        onPitStop(pit);
      }
    }
  }
}
