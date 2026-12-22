import * as THREE from 'three';
import { ActivityDef, CAR_SPECS, LANDMARKS, latLonToWorld } from '../types';
import { buildCarModel, CarMeshRig } from '../vehicle/CarModels';
import { CarPhysics } from '../vehicle/CarPhysics';
import { WorldMapData } from '../world/MapDataLoader';
import { ProgressionManager } from './ProgressionManager';

export interface ActiveRivalState {
  name: string;
  rig: CarMeshRig;
  progress: number; // 0..1 along race spline
  baseSpeed: number; // m/s
  laneOffset: number;
  x: number;
  y: number;
  z: number;
  wheelSpin: number;
  finished: boolean;
}

export interface ActiveRaceState {
  activity: ActivityDef;
  checkpointIndex: number;
  elapsed: number;
  curve: THREE.CatmullRomCurve3;
  curveLen: number;
  rivals: ActiveRivalState[];
  position: number;
  totalRacers: number;
}

export interface SkillChainState {
  active: boolean;
  label: string;
  points: number;
  multiplier: number;
  timer: number;
  totalScore: number;
}

export interface ToastEvent {
  title: string;
  subtitle: string;
  accent: string;
}

export class ActivityManager {
  public readonly activities: ActivityDef[] = [];
  public readonly progression: ProgressionManager;
  public activeRace: ActiveRaceState | null = null;
  public activeDriftZone: { activity: ActivityDef; score: number } | null = null;
  public nearbyRace: ActivityDef | null = null;
  public readonly skill: SkillChainState = {
    active: false,
    label: '',
    points: 0,
    multiplier: 1,
    timer: 0,
    totalScore: 0,
  };

  private readonly scene: THREE.Scene;
  private readonly mapData: WorldMapData;
  private readonly archGroups: Map<string, THREE.Group> = new Map();
  private readonly checkpointBeacon: THREE.Group;
  private readonly checkpointRing: THREE.Mesh;
  private readonly driftCooldowns = new Map<string, number>();
  private readonly trapCooldowns = new Map<string, number>();
  private speedSkillAccum = 0;

  constructor(scene: THREE.Scene, mapData: WorldMapData, progression: ProgressionManager) {
    this.scene = scene;
    this.mapData = mapData;
    this.progression = progression;
    this.defineActivities();

    this.checkpointBeacon = new THREE.Group();
    const beamGeo = new THREE.CylinderGeometry(5.5, 5.5, 42, 18, 1, true);
    beamGeo.translate(0, 21, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    const ringGeo = new THREE.TorusGeometry(6.0, 0.45, 10, 28);
    ringGeo.rotateX(Math.PI / 2);
    this.checkpointRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0x0ea5e9 })
    );
    this.checkpointRing.position.y = 0.8;
    this.checkpointBeacon.add(beam, this.checkpointRing);
    this.checkpointBeacon.visible = false;
    this.scene.add(this.checkpointBeacon);

    this.buildWorldMarkers();
  }

  public get bests(): Record<string, number> {
    return this.progression.bests;
  }

  public getActivityStars(id: string): number {
    return this.progression.stars[id] ?? 0;
  }

  private snap(lat: number, lon: number): [number, number] {
    const [wx, wz] = latLonToWorld(lat, lon);
    const near = this.mapData.roadIndex.queryNearestRoad(wx, wz, 220, (x, z) =>
      this.mapData.getTerrainHeight(x, z)
    );
    return near ? [near.x, near.z] : [wx, wz];
  }

  private snapWorld(wx: number, wz: number): [number, number] {
    const near = this.mapData.roadIndex.queryNearestRoad(wx, wz, 220, (x, z) =>
      this.mapData.getTerrainHeight(x, z)
    );
    return near ? [near.x, near.z] : [wx, wz];
  }

  private defineActivities(): void {
    const ioi = LANDMARKS.find((l) => l.id === 'ioi-mall')!;
    const blvd = LANDMARKS.find((l) => l.id === 'ioi-boulevard')!;
    const kenari = LANDMARKS.find((l) => l.id === 'jalan-kenari')!;
    const merak = LANDMARKS.find((l) => l.id === 'jalan-merak')!;
    const sw = LANDMARKS.find((l) => l.id === 'setiawalk')!;
    const lotus = LANDMARKS.find((l) => l.id === 'lotus-puchong')!;
    const skypod = LANDMARKS.find((l) => l.id === 'skypod-binary')!;
    const casa = LANDMARKS.find((l) => l.id === 'casa-square')!;
    const lrtIoi = LANDMARKS.find((l) => l.id === 'lrt-ioi')!;

    // 4 Speed Traps
    const t1 = this.snap(3.0458, 101.6194);
    const t2 = this.snap(3.0358, 101.6164);
    const t3 = this.snap(3.0472, 101.6242);
    const t4 = this.snap(3.0338, 101.6159);

    this.activities.push(
      {
        id: 'st-ldp-ioi',
        type: 'speedtrap',
        name: 'LDP IOI Mall Straight',
        subtitle: 'Expressway Speed Trap',
        x: t1[0],
        z: t1[1],
        radius: 16,
        stars: [140, 190, 240],
        unit: 'km/h',
        rivals: [
          { driver: 'Hakim_LDP', car: 'Hyper Apex V10', value: 264 },
          { driver: 'WeiLun', car: 'Horizon GT-R', value: 238 },
          { driver: 'MyviKing88', car: 'Perodua Myvi GT', value: 205 },
        ],
      },
      {
        id: 'st-ldp-setiawalk',
        type: 'speedtrap',
        name: 'LDP SetiaWalk Express',
        subtitle: 'Southern Corridor Trap',
        x: t2[0],
        z: t2[1],
        radius: 16,
        stars: [135, 185, 235],
        unit: 'km/h',
        rivals: [
          { driver: 'AfiqR3', car: 'Touge Type-R FL5', value: 251 },
          { driver: 'DarrenPJ', car: 'Horizon GT-R', value: 224 },
          { driver: 'SitiTurbo', car: 'Saga BLM Turbo', value: 190 },
        ],
      },
      {
        id: 'st-persiaran',
        type: 'speedtrap',
        name: 'Persiaran Puchong Jaya Climb',
        subtitle: 'Uphill Speed Trap',
        x: t3[0],
        z: t3[1],
        radius: 16,
        stars: [105, 145, 185],
        unit: 'km/h',
        rivals: [
          { driver: 'TougeKenari', car: 'Touge Type-R FL5', value: 198 },
          { driver: 'FarahGT', car: 'Satria Neo R3', value: 164 },
          { driver: 'JasonKL', car: 'Perodua Myvi GT', value: 138 },
        ],
      },
      {
        id: 'st-ldp-lotus',
        type: 'speedtrap',
        name: "Lotus's Highway Sprint",
        subtitle: 'South LDP Express Trap',
        x: t4[0],
        z: t4[1],
        radius: 16,
        stars: [140, 195, 245],
        unit: 'km/h',
        rivals: [
          { driver: 'PuchongGhost', car: 'Hyper Apex V10', value: 271 },
          { driver: 'RizalBoost', car: 'Horizon GT-R', value: 235 },
          { driver: 'AhBoy_E11', car: 'Myvi GT', value: 202 },
        ],
      }
    );

    // 3 Drift Zones
    const d1Pts: [number, number][] = [
      this.snap(3.0446, 101.6208),
      [kenari.x, kenari.z],
      this.snap(3.0414, 101.6216),
    ];
    const d2Pts: [number, number][] = [
      this.snap(3.0485, 101.6238),
      this.snap(3.0510, 101.6245),
      [merak.x, merak.z],
    ];
    const d3Pts: [number, number][] = [
      this.snap(3.0484, 101.6217),
      this.snapWorld(casa.x, casa.z),
      this.snap(3.0502, 101.6232),
    ];

    this.activities.push(
      {
        id: 'dz-kenari',
        type: 'driftzone',
        name: 'Jalan Kenari Night Drift',
        subtitle: 'Commercial Neon Drift Zone',
        x: kenari.x,
        z: kenari.z,
        zonePoints: d1Pts,
        zoneWidth: 42,
        stars: [2500, 6000, 11000],
        unit: 'pts',
        rivals: [
          { driver: 'DK_Kenari', car: 'Saga BLM Turbo', value: 14200 },
          { driver: 'NadiaSideways', car: 'Horizon GT-R', value: 9800 },
          { driver: 'Taufik_M', car: 'Satria Neo R3', value: 5400 },
        ],
      },
      {
        id: 'dz-bukit-merak',
        type: 'driftzone',
        name: 'Bukit Puchong Jaya Touge',
        subtitle: 'Jalan Merak / Pipit Hill Drift',
        x: d2Pts[1][0],
        z: d2Pts[1][1],
        zonePoints: d2Pts,
        zoneWidth: 46,
        stars: [3000, 7000, 13000],
        unit: 'pts',
        rivals: [
          { driver: 'MerakAkina', car: 'Touge Type-R FL5', value: 16500 },
          { driver: 'Kenji_MY', car: 'Horizon GT-R', value: 11200 },
          { driver: 'AzimSlide', car: 'Saga BLM Turbo', value: 6400 },
        ],
      },
      {
        id: 'dz-casa-rio',
        type: 'driftzone',
        name: 'Casa Square & Rio S-Curves',
        subtitle: 'North Commercial Drift Zone',
        x: d3Pts[1][0],
        z: d3Pts[1][1],
        zonePoints: d3Pts,
        zoneWidth: 44,
        stars: [2500, 5500, 10500],
        unit: 'pts',
        rivals: [
          { driver: 'RioDriftMY', car: 'Horizon GT-R', value: 12800 },
          { driver: 'MeiLing_R3', car: 'Satria Neo R3', value: 8400 },
          { driver: 'DanialGT', car: 'Perodua Myvi GT', value: 4900 },
        ],
      }
    );

    // 3 Street Races (with AI opponents + target star times [1★, 2★, 3★] seconds)
    const r1Start = this.snap(3.0446, 101.6195);
    const r1Checks: [number, number][] = [
      this.snap(3.0410, 101.6181),
      this.snap(3.0372, 101.6168),
      this.snapWorld(sw.x - 105, sw.z),
      this.snap(3.0322, 101.6188),
      this.snap(3.0365, 101.6202),
      this.snap(3.0405, 101.6215),
      this.snapWorld(kenari.x, kenari.z),
      this.snapWorld(blvd.x, blvd.z),
      this.snap(3.0485, 101.6204),
      this.snapWorld(ioi.x + 115, ioi.z + 25),
      r1Start,
    ];

    const r2Start = this.snapWorld(blvd.x, blvd.z);
    const r2Checks: [number, number][] = [
      this.snapWorld(kenari.x, kenari.z),
      this.snap(3.0435, 101.6238),
      this.snap(3.0462, 101.6258),
      this.snap(3.0492, 101.6252),
      this.snap(3.0518, 101.6232),
      this.snapWorld(merak.x, merak.z),
    ];

    const r3Start = this.snapWorld(lotus.x + 90, lotus.z);
    const r3Checks: [number, number][] = [
      this.snap(3.0365, 101.6166),
      this.snap(3.0392, 101.6176),
      this.snapWorld(skypod.x, skypod.z - 62),
      this.snap(3.0442, 101.6194),
      this.snap(3.0465, 101.6200),
      this.snapWorld(lrtIoi.x, lrtIoi.z),
    ];

    this.activities.push(
      {
        id: 'race-horizon-circuit',
        type: 'race',
        name: 'Puchong Jaya Horizon Circuit',
        subtitle: 'IOI Mall → LDP → SetiaWalk → Kenari',
        x: r1Start[0],
        z: r1Start[1],
        radius: 18,
        checkpoints: r1Checks,
        stars: [140, 108, 86],
        unit: 's',
        rivals: [
          { driver: 'Hakim_LDP', car: 'Touge Type-R FL5', value: 84.2 },
          { driver: 'WeiLun', car: 'Horizon GT-R', value: 95.8 },
          { driver: 'MyviKing88', car: 'Perodua Myvi GT', value: 112.4 },
        ],
      },
      {
        id: 'race-merak-hillclimb',
        type: 'race',
        name: 'Kenari-to-Merak Hillclimb',
        subtitle: 'IOI Boulevard → Jalan Kenari → Merak Summit',
        x: r2Start[0],
        z: r2Start[1],
        radius: 18,
        checkpoints: r2Checks,
        stars: [98, 76, 58],
        unit: 's',
        rivals: [
          { driver: 'MerakAkina', car: 'Touge Type-R FL5', value: 56.4 },
          { driver: 'FarahGT', car: 'Satria Neo R3', value: 68.1 },
          { driver: 'AzimSlide', car: 'Saga BLM Turbo', value: 79.5 },
        ],
      },
      {
        id: 'race-lotus-skypod',
        type: 'race',
        name: "Lotus's-to-SkyPod LDP Sprint",
        subtitle: "Lotus's → E11 LDP → SkyPod → LRT IOI",
        x: r3Start[0],
        z: r3Start[1],
        radius: 18,
        checkpoints: r3Checks,
        stars: [72, 54, 41],
        unit: 's',
        rivals: [
          { driver: 'PuchongGhost', car: 'Hyper Apex V10', value: 39.8 },
          { driver: 'RizalBoost', car: 'Horizon GT-R', value: 47.6 },
          { driver: 'MyviKing88', car: 'Perodua Myvi GT', value: 56.9 },
        ],
      }
    );
  }

  private buildWorldMarkers(): void {
    for (const act of this.activities) {
      const g = new THREE.Group();
      const y = this.mapData.getSurfaceInfo(act.x, act.z).y;
      g.position.set(act.x, y, act.z);

      const color =
        act.type === 'speedtrap' ? 0x06b6d4 : act.type === 'driftzone' ? 0xf97316 : 0xa855f7;

      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.78,
      });

      const pylonGeo = new THREE.CylinderGeometry(0.32, 0.55, 12, 8);
      for (const sx of [-7.5, 7.5]) {
        const p = new THREE.Mesh(pylonGeo, mat);
        p.position.set(sx, 6, 0);
        g.add(p);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.7, 0.7), mat);
      bar.position.set(0, 11.8, 0);
      g.add(bar);

      const skyPin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, 65, 6),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false })
      );
      skyPin.position.set(0, 44, 0);
      g.add(skyPin);

      this.archGroups.set(act.id, g);
      this.scene.add(g);
    }
  }

  public addSkill(label: string, basePts: number): void {
    this.skill.active = true;
    this.skill.label = label;
    this.skill.points += basePts;
    this.skill.multiplier = Math.min(5, +(this.skill.multiplier + (label === 'NEAR MISS' ? 0.5 : 0.04)).toFixed(1));
    this.skill.timer = 3.5;
  }

  private buildRaceSpline(act: ActivityDef): THREE.CatmullRomCurve3 {
    const rawPts: Array<[number, number]> = [[act.x, act.z], ...(act.checkpoints ?? [])];
    const roadPts: THREE.Vector3[] = [];
    for (let i = 0; i < rawPts.length; i++) {
      const [px, pz] = rawPts[i];
      if (i > 0) {
        const [prevX, prevZ] = rawPts[i - 1];
        const segDist = Math.hypot(px - prevX, pz - prevZ);
        const steps = Math.min(5, Math.floor(segDist / 90));
        for (let s = 1; s < steps; s++) {
          const f = s / steps;
          const mx = prevX + (px - prevX) * f;
          const mz = prevZ + (pz - prevZ) * f;
          const snapped = this.snapWorld(mx, mz);
          roadPts.push(new THREE.Vector3(snapped[0], this.mapData.getSurfaceInfo(snapped[0], snapped[1]).y, snapped[1]));
        }
      }
      roadPts.push(new THREE.Vector3(px, this.mapData.getSurfaceInfo(px, pz).y, pz));
    }
    return new THREE.CatmullRomCurve3(roadPts);
  }

  public startRace(id: string): ActivityDef | null {
    const act = this.activities.find((a) => a.id === id && a.type === 'race');
    if (!act || !act.checkpoints || act.checkpoints.length === 0) return null;

    this.cancelRace();

    const curve = this.buildRaceSpline(act);
    const curveLen = curve.getLength();

    // Spawn 3 live AI opponent cars (no SpotLights for blazing FPS!)
    const rivalDefs = [
      { id: 'myvi-king-gt', name: 'MyviKing88', paint: 0xfacc15, underglow: 0xf59e0b, speed: 34, lane: -2.4 },
      { id: 'satria-neo-r3', name: 'FarahGT', paint: 0xe62e2d, underglow: 0xec4899, speed: 38, lane: 2.4 },
      { id: 'touge-type-r', name: 'Hakim_LDP', paint: 0xf8fafc, underglow: 0x06b6d4, speed: 42, lane: -1.4 },
    ];

    const rivals: ActiveRivalState[] = rivalDefs.map((rd, idx) => {
      const spec = CAR_SPECS.find((c) => c.id === rd.id) ?? CAR_SPECS[idx % CAR_SPECS.length];
      const rig = buildCarModel(spec, { paintColor: rd.paint, underglowColor: rd.underglow }, { enableSpotlights: false });
      const initT = Math.min(0.03, (6 + idx * 5) / Math.max(100, curveLen));
      const p0 = curve.getPointAt(initT);
      const t0 = curve.getTangentAt(initT);
      const rx = -t0.z;
      const rz = t0.x;
      const wx = p0.x + rx * rd.lane;
      const wz = p0.z + rz * rd.lane;
      const wy = this.mapData.getSurfaceInfo(wx, wz, p0.y).y;
      rig.root.position.set(wx, wy, wz);
      rig.root.rotation.y = Math.atan2(t0.x, t0.z);
      rig.setLights(true, false, false);
      this.scene.add(rig.root);

      return {
        name: rd.name,
        rig,
        progress: initT,
        baseSpeed: rd.speed,
        laneOffset: rd.lane,
        x: wx,
        y: wy,
        z: wz,
        wheelSpin: 0,
        finished: false,
      };
    });

    this.activeRace = {
      activity: act,
      checkpointIndex: 0,
      elapsed: 0,
      curve,
      curveLen,
      rivals,
      position: 4,
      totalRacers: rivals.length + 1,
    };
    this.updateCheckpointBeacon();
    return act;
  }

  public cancelRace(): void {
    if (this.activeRace) {
      for (const r of this.activeRace.rivals) {
        this.scene.remove(r.rig.root);
        r.rig.dispose();
      }
    }
    this.activeRace = null;
    this.checkpointBeacon.visible = false;
  }

  public getNextCheckpoint(): [number, number] | null {
    if (!this.activeRace || !this.activeRace.activity.checkpoints) return null;
    return this.activeRace.activity.checkpoints[this.activeRace.checkpointIndex] ?? null;
  }

  private updateCheckpointBeacon(): void {
    const cp = this.getNextCheckpoint();
    if (!cp) {
      this.checkpointBeacon.visible = false;
      return;
    }
    const y = this.mapData.getSurfaceInfo(cp[0], cp[1]).y;
    this.checkpointBeacon.position.set(cp[0], y, cp[1]);
    this.checkpointBeacon.visible = true;
  }

  public getStars(act: ActivityDef, val: number): number {
    if (!act.stars) return 0;
    if (act.unit === 's') {
      // Lower time is better: stars = [1★, 2★, 3★]
      if (val <= act.stars[2]) return 3;
      if (val <= act.stars[1]) return 2;
      if (val <= act.stars[0]) return 1;
      return 0;
    }
    if (val >= act.stars[2]) return 3;
    if (val >= act.stars[1]) return 2;
    if (val >= act.stars[0]) return 1;
    return 0;
  }

  public update(
    dt: number,
    player: CarPhysics,
    onToast: (t: ToastEvent) => void,
    onChime: (kind: 'trap' | 'checkpoint' | 'bank' | 'finish') => void
  ): void {
    for (const [k, v] of this.trapCooldowns) {
      if (v - dt <= 0) this.trapCooldowns.delete(k);
      else this.trapCooldowns.set(k, v - dt);
    }
    for (const [k, v] of this.driftCooldowns) {
      if (v - dt <= 0) this.driftCooldowns.delete(k);
      else this.driftCooldowns.set(k, v - dt);
    }

    // Skill chain accumulation
    if (player.isDrifting) {
      const rate = 220 + Math.abs(player.lateralSpeed) * 28;
      this.addSkill(Math.abs(player.lateralSpeed) > 8 ? 'GREAT DRIFT' : 'DRIFT', rate * dt);
    }
    if (player.speedKmh > 175 && player.onRoad) {
      this.speedSkillAccum += dt;
      if (this.speedSkillAccum >= 0.45) {
        this.speedSkillAccum = 0;
        this.addSkill('SPEED', 150);
      }
    } else {
      this.speedSkillAccum = 0;
    }
    if (player.airborne && player.airtime > 0.35) {
      this.addSkill('AIRTIME', 180 * dt);
    }

    if (this.skill.active) {
      if (player.hitImpact > 14) {
        this.skill.active = false;
        this.skill.points = 0;
        this.skill.multiplier = 1;
        this.skill.timer = 0;
        onToast({ title: 'SKILL LOST', subtitle: 'Hard collision!', accent: '#ef4444' });
      } else {
        this.skill.timer -= dt;
        if (this.skill.timer <= 0) {
          const banked = Math.round(this.skill.points * this.skill.multiplier);
          if (banked >= 100) {
            this.skill.totalScore += banked;
            const cr = Math.round(banked * 0.15);
            const xp = Math.round(banked * 0.25);
            const lvl = this.progression.addRewards(cr, xp);
            if (lvl.leveledUp) {
              onToast({ title: `LEVEL ${lvl.newLevel}!`, subtitle: `+${cr.toLocaleString()} CR Banked`, accent: '#facc15' });
            }
            onChime('bank');
          }
          this.skill.active = false;
          this.skill.points = 0;
          this.skill.multiplier = 1;
        }
      }
    }

    // Speed Traps
    for (const act of this.activities) {
      if (act.type !== 'speedtrap') continue;
      if (this.trapCooldowns.has(act.id)) continue;
      const d = Math.hypot(player.x - act.x, player.z - act.z);
      if (d < (act.radius ?? 16)) {
        this.trapCooldowns.set(act.id, 6.0);
        const speed = Math.round(player.speedKmh);
        const stars = this.getStars(act, speed);
        this.progression.recordActivityScore(act, speed, stars);
        const crReward = 350 + stars * 450;
        this.progression.addRewards(crReward, 120 + stars * 160);
        const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        onToast({
          title: `${act.name.toUpperCase()} — ${speed} KM/H`,
          subtitle: `${starStr}  •  +${crReward.toLocaleString()} CR  •  PB: ${this.progression.bests[act.id]} km/h`,
          accent: '#06b6d4',
        });
        onChime('trap');
      }
    }

    // Drift Zones
    let inAnyZone: ActivityDef | null = null;
    for (const act of this.activities) {
      if (act.type !== 'driftzone' || !act.zonePoints) continue;
      const w = act.zoneWidth ?? 42;
      for (let i = 0; i < act.zonePoints.length - 1; i++) {
        const a = act.zonePoints[i];
        const b = act.zonePoints[i + 1];
        const vx = b[0] - a[0];
        const vz = b[1] - a[1];
        const lenSq = vx * vx + vz * vz;
        const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((player.x - a[0]) * vx + (player.z - a[1]) * vz) / lenSq)) : 0;
        const d = Math.hypot(player.x - (a[0] + vx * u), player.z - (a[1] + vz * u));
        if (d < w) {
          inAnyZone = act;
          break;
        }
      }
      if (inAnyZone) break;
    }

    if (inAnyZone) {
      if (!this.activeDriftZone || this.activeDriftZone.activity.id !== inAnyZone.id) {
        if (!this.driftCooldowns.has(inAnyZone.id)) {
          this.activeDriftZone = { activity: inAnyZone, score: 0 };
        }
      } else if (player.isDrifting) {
        this.activeDriftZone.score += Math.round((380 + Math.abs(player.lateralSpeed) * 48) * dt);
      }
    } else if (this.activeDriftZone) {
      const done = this.activeDriftZone;
      this.activeDriftZone = null;
      this.driftCooldowns.set(done.activity.id, 3.0);
      if (done.score >= 300) {
        const stars = this.getStars(done.activity, done.score);
        this.progression.recordActivityScore(done.activity, done.score, stars);
        const crReward = 400 + stars * 600;
        this.progression.addRewards(crReward, 150 + stars * 200);
        const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        onToast({
          title: `${done.activity.name.toUpperCase()} — ${done.score.toLocaleString()} PTS`,
          subtitle: `${starStr}  •  +${crReward.toLocaleString()} CR  •  PB: ${this.progression.bests[done.activity.id].toLocaleString()} pts`,
          accent: '#f97316',
        });
        onChime('trap');
      }
    }

    // Nearby race portal prompt
    this.nearbyRace = null;
    if (!this.activeRace) {
      for (const act of this.activities) {
        if (act.type !== 'race') continue;
        if (Math.hypot(player.x - act.x, player.z - act.z) < 22) {
          this.nearbyRace = act;
          break;
        }
      }
    }

    // Active Street Race + Live AI Opponents
    if (this.activeRace && this.activeRace.activity.checkpoints) {
      const race = this.activeRace;
      const cps = race.activity.checkpoints!;
      race.elapsed += dt;
      this.checkpointRing.rotation.z += dt * 1.4;

      // Estimate player normalized progress along route checkpoints
      const nextCp = cps[race.checkpointIndex];
      const prevCp = race.checkpointIndex === 0 ? [race.activity.x, race.activity.z] : cps[race.checkpointIndex - 1];
      const segSpan = Math.hypot(nextCp[0] - prevCp[0], nextCp[1] - prevCp[1]) || 1;
      const playerToNext = Math.hypot(nextCp[0] - player.x, nextCp[1] - player.z);
      const fracInSeg = Math.max(0, Math.min(1, 1 - playerToNext / segSpan));
      const playerProgress = (race.checkpointIndex + fracInSeg) / cps.length;

      // Update AI rivals with corner slowing + competitive rubber-banding
      let aheadCount = 0;
      for (const rival of race.rivals) {
        if (!rival.finished) {
          const tAhead = Math.min(0.99, rival.progress + 0.025);
          const tanNow = race.curve.getTangentAt(Math.min(0.99, rival.progress));
          const tanAhead = race.curve.getTangentAt(tAhead);
          const dot = Math.max(-1, Math.min(1, tanNow.dot(tanAhead)));
          const cornerSlow = dot < 0.94 ? 0.62 : 1.0;

          // Keep races thrilling without feeling unfair
          const gap = rival.progress - playerProgress;
          const rubberBand = gap > 0.09 ? 0.72 : gap < -0.07 ? 1.24 : 1.0;
          const speed = rival.baseSpeed * cornerSlow * rubberBand;

          rival.progress += (speed * dt) / Math.max(100, race.curveLen);
          if (rival.progress >= 1) {
            rival.progress = 1;
            rival.finished = true;
          }

          const pt = race.curve.getPointAt(rival.progress);
          const tan = race.curve.getTangentAt(rival.progress);
          const rx = -tan.z;
          const rz = tan.x;
          const wx = pt.x + rx * rival.laneOffset;
          const wz = pt.z + rz * rival.laneOffset;
          const wy = this.mapData.getSurfaceInfo(wx, wz, pt.y).y;

          rival.x = wx;
          rival.y = wy;
          rival.z = wz;
          rival.wheelSpin += (speed / 0.35) * dt;
          rival.rig.root.position.set(wx, wy, wz);
          rival.rig.root.rotation.y = Math.atan2(tan.x, tan.z);
          rival.rig.wheels.forEach((w) => {
            w.rotation.x = rival.wheelSpin;
          });

          // Soft player-vs-rival bumper contact
          const dx = player.x - wx;
          const dz = player.z - wz;
          const d = Math.hypot(dx, dz);
          if (d < 2.65 && Math.abs(player.y - wy) < 2.2) {
            const nx = dx / (d || 1);
            const nz = dz / (d || 1);
            player.x += nx * (2.65 - d);
            player.z += nz * (2.65 - d);
            player.vx += nx * 4.2;
            player.vz += nz * 4.2;
            player.hitImpact = Math.max(player.hitImpact, 6);
          }
        }
        if (rival.progress > playerProgress) aheadCount++;
      }

      race.position = aheadCount + 1;

      if (nextCp && Math.hypot(player.x - nextCp[0], player.z - nextCp[1]) < 15.5) {
        race.checkpointIndex++;
        if (race.checkpointIndex >= cps.length) {
          const act = race.activity;
          const time = +race.elapsed.toFixed(2);
          const pos = race.position;
          const timeStars = this.getStars(act, time);
          const stars = Math.max(timeStars, pos === 1 ? 2 : pos === 2 ? 1 : 0);
          this.progression.recordActivityScore(act, time, stars);

          const crPrize = pos === 1 ? 7500 : pos === 2 ? 5000 : pos === 3 ? 3500 : 2000;
          const xpPrize = pos === 1 ? 900 : pos === 2 ? 650 : 450;
          const lvl = this.progression.addRewards(crPrize, xpPrize);
          const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);

          onToast({
            title: `FINISHED P${pos}! ${act.name.toUpperCase()}`,
            subtitle: `${starStr}  •  ${time.toFixed(2)}s  •  +${crPrize.toLocaleString()} CR${lvl.leveledUp ? `  •  LVL ${lvl.newLevel}!` : ''}`,
            accent: '#a855f7',
          });
          this.skill.totalScore += crPrize;
          this.cancelRace();
          onChime('finish');
        } else {
          this.updateCheckpointBeacon();
          onChime('checkpoint');
        }
      }
    }
  }
}
