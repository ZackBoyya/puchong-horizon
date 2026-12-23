import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LANDMARKS, latLonToWorld, PIT_STOPS, SHOWROOM_PAD } from '../types';
import { WorldMapData } from './MapDataLoader';
import {
  createBillboardTexture,
  createHighwaySignTexture,
  createSpeedLimitTexture,
  createStreetSignTexture,
} from './textures';

export interface LandmarksHandle {
  group: THREE.Group;
  neonMaterials: THREE.MeshStandardMaterial[];
  update(dt: number, timeOfDayFactor: number): void;
}

interface TrainTrack {
  curve: THREE.CatmullRomCurve3;
  length: number;
  cars: THREE.Group[];
  progress: number;
  dir: number;
  stationTs: number[];
  dwellTimer: number;
  lastStopIdx: number;
}

function mergeStaticGeoms(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (list.length === 0) return null;
  const norm = list.map((raw) => {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
    }
    return g;
  });
  const merged = mergeGeometries(norm, false);
  list.forEach((g) => g.dispose());
  norm.forEach((g) => g.dispose());
  if (merged) merged.computeBoundingSphere();
  return merged;
}

function addGlowSign(
  parent: THREE.Group,
  tex: THREE.CanvasTexture,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  rotY: number,
  emissiveColor: number,
  neonList: THREE.MeshStandardMaterial[],
  doubleSided = false
): THREE.Object3D {
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: new THREE.Color(emissiveColor),
    emissiveIntensity: 0.9,
    roughness: 0.35,
    side: THREE.FrontSide,
  });
  neonList.push(mat);
  if (!doubleSided) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    parent.add(mesh);
    return mesh;
  }

  // Non-mirrored back-to-back double-sided sign with thin backing frame
  const signGroup = new THREE.Group();
  signGroup.position.set(x, y, z);
  signGroup.rotation.y = rotY;

  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.15),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.35 })
  );
  signGroup.add(frame);

  const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  front.position.z = 0.09;
  signGroup.add(front);

  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  back.position.z = -0.09;
  back.rotation.y = Math.PI;
  signGroup.add(back);

  parent.add(signGroup);
  return signGroup;
}

function addLocalBoxCollider(
  mapData: WorldMapData,
  originX: number,
  originZ: number,
  rotY: number,
  localCx: number,
  localCz: number,
  w: number,
  d: number,
  minY: number,
  maxY: number,
  name?: string
): void {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const hw = w * 0.5;
  const hd = d * 0.5;
  const cornersLocal: Array<[number, number]> = [
    [localCx - hw, localCz - hd],
    [localCx + hw, localCz - hd],
    [localCx + hw, localCz + hd],
    [localCx - hw, localCz + hd],
  ];
  const ring: [number, number][] = cornersLocal.map(([lx, lz]) => [
    originX + lx * cos + lz * sin,
    originZ - lx * sin + lz * cos,
  ]);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [wx, wz] of ring) {
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
  }
  mapData.colliders.addBox({ minX, maxX, minZ, maxZ, minY, maxY, ring, name });
}

function localToWorld(originX: number, originZ: number, rotY: number, lx: number, lz: number): [number, number] {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return [originX + lx * cos + lz * sin, originZ - lx * sin + lz * cos];
}

export function buildLandmarks(mapData: WorldMapData): LandmarksHandle {
  const group = new THREE.Group();
  group.name = 'puchong-landmarks';
  const neonMaterials: THREE.MeshStandardMaterial[] = [];

  const getY = (x: number, z: number) => mapData.getTerrainHeight(x, z);

  // ------------------------------------------------------------------
  // 1. IOI MALL PUCHONG
  // ------------------------------------------------------------------
  const ioi = LANDMARKS.find((l) => l.id === 'ioi-mall')!;
  {
    const g = new THREE.Group();
    const baseY = getY(ioi.x, ioi.z);
    const rotY = -0.18;
    g.position.set(ioi.x, baseY, ioi.z);
    g.rotation.y = rotY;

    const whiteFacade = new THREE.MeshStandardMaterial({ color: 0xeee9df, roughness: 0.55, metalness: 0.08 });
    const champagne = new THREE.MeshStandardMaterial({ color: 0xd9c2a3, roughness: 0.45, metalness: 0.25 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x1d4e78,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.35,
      roughness: 0.12,
      metalness: 0.72,
    });
    neonMaterials.push(glassMat);

    const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(118, 22, 162), whiteFacade);
    mainBlock.position.set(0, 11, 0);
    mainBlock.castShadow = true;
    mainBlock.receiveShadow = true;
    g.add(mainBlock);
    addLocalBoxCollider(mapData, ioi.x, ioi.z, rotY, 0, 0, 118, 162, baseY - 2, baseY + 24, 'IOI Mall Puchong');

    const atrium = new THREE.Mesh(
      new THREE.CylinderGeometry(28, 30, 26, 20, 1, false, 0, Math.PI),
      glassMat
    );
    atrium.position.set(52, 13, 0);
    atrium.castShadow = true;
    g.add(atrium);

    for (let i = -3; i <= 3; i++) {
      if (Math.abs(i) < 1) continue;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(3.2, 24, 6), champagne);
      fin.position.set(60, 12, i * 22);
      fin.castShadow = true;
      g.add(fin);
    }

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(18, 1.4, 34), champagne);
    canopy.position.set(68, 7.2, 0);
    canopy.castShadow = true;
    g.add(canopy);

    const carpark = new THREE.Mesh(
      new THREE.BoxGeometry(46, 28, 92),
      new THREE.MeshStandardMaterial({ color: 0xbac2cb, roughness: 0.75 })
    );
    carpark.position.set(-72, 14, -22);
    carpark.castShadow = true;
    g.add(carpark);
    addLocalBoxCollider(mapData, ioi.x, ioi.z, rotY, -72, -22, 46, 92, baseY - 2, baseY + 30, 'IOI Mall Carpark');

    const ioiSign = createBillboardTexture('IOI MALL', 'PUCHONG JAYA', '#0b2545', '#ffffff', '#38bdf8');
    addGlowSign(g, ioiSign, 52, 13, 60.5, 29, 0, Math.PI / 2, 0xffffff, neonMaterials);
    addGlowSign(g, ioiSign, 52, 13, 0, 29, 82, 0, 0xffffff, neonMaterials);
    addGlowSign(g, ioiSign, 52, 13, 0, 29, -82, Math.PI, 0xffffff, neonMaterials);

    const bridgeBody = new THREE.Mesh(new THREE.BoxGeometry(155, 4.2, 6.2), glassMat);
    bridgeBody.position.set(130, 11.5, -18);
    bridgeBody.castShadow = true;
    g.add(bridgeBody);
    const bridgeRoof = new THREE.Mesh(new THREE.BoxGeometry(156, 0.8, 7.2), whiteFacade);
    bridgeRoof.position.set(130, 14, -18);
    g.add(bridgeRoof);

    const pierMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.85 });
    const midPier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 12.2, 3.8), pierMat);
    midPier.position.set(152, 6.1, -18);
    midPier.castShadow = true;
    g.add(midPier);
    const [mpx, mpz] = localToWorld(ioi.x, ioi.z, rotY, 152, -18);
    mapData.colliders.addPillar(mpx, mpz, 2.0, getY(mpx, mpz) - 2, baseY + 12.5);

    const endTower = new THREE.Mesh(new THREE.BoxGeometry(9.5, 16.5, 10.5), whiteFacade);
    endTower.position.set(206, 8.25, -18);
    endTower.castShadow = true;
    g.add(endTower);
    const endCap = new THREE.Mesh(new THREE.BoxGeometry(10.2, 1.1, 11.2), champagne);
    endCap.position.set(206, 16.8, -18);
    g.add(endCap);
    addLocalBoxCollider(mapData, ioi.x, ioi.z, rotY, 206, -18, 9.5, 10.5, baseY - 2, baseY + 18, 'Skybridge Tower');

    group.add(g);
  }

  // ------------------------------------------------------------------
  // 2. IOI BOULEVARD
  // ------------------------------------------------------------------
  const blvd = LANDMARKS.find((l) => l.id === 'ioi-boulevard')!;
  {
    const g = new THREE.Group();
    const baseY = getY(blvd.x, blvd.z);
    const rotY = -0.15;
    g.position.set(blvd.x, baseY, blvd.z);
    g.rotation.y = rotY;

    const podiumMat = new THREE.MeshStandardMaterial({ color: 0xdad5cc, roughness: 0.65 });
    const towerGlass = new THREE.MeshStandardMaterial({
      color: 0x243b53,
      emissive: new THREE.Color(0x93c5fd),
      emissiveIntensity: 0.3,
      roughness: 0.14,
      metalness: 0.78,
    });
    neonMaterials.push(towerGlass);

    const podium = new THREE.Mesh(new THREE.BoxGeometry(58, 12, 82), podiumMat);
    podium.position.set(0, 6, 0);
    podium.castShadow = true;
    podium.receiveShadow = true;
    g.add(podium);
    addLocalBoxCollider(mapData, blvd.x, blvd.z, rotY, 0, 0, 58, 82, baseY - 2, baseY + 16, 'IOI Boulevard');

    for (const tz of [-22, 22]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(28, 46, 28), towerGlass);
      tower.position.set(0, 35, tz);
      tower.castShadow = true;
      g.add(tower);

      const crownMat = new THREE.MeshStandardMaterial({
        color: 0xa78bfa,
        emissive: new THREE.Color(0x8b5cf6),
        emissiveIntensity: 1.2,
      });
      neonMaterials.push(crownMat);
      const crown = new THREE.Mesh(new THREE.BoxGeometry(29.5, 1.4, 29.5), crownMat);
      crown.position.set(0, 58.2, tz);
      g.add(crown);
    }

    const blvdSign = createBillboardTexture('IOI BOULEVARD', 'BANDAR PUCHONG JAYA', '#1e1b4b', '#ffffff', '#a78bfa');
    addGlowSign(g, blvdSign, 36, 9, -29.8, 15.5, 0, -Math.PI / 2, 0xffffff, neonMaterials);
    addGlowSign(g, blvdSign, 36, 9, 29.8, 15.5, 0, Math.PI / 2, 0xffffff, neonMaterials);

    group.add(g);
  }

  // ------------------------------------------------------------------
  // 3. SETIAWALK PUCHONG
  // ------------------------------------------------------------------
  const sw = LANDMARKS.find((l) => l.id === 'setiawalk')!;
  {
    const g = new THREE.Group();
    const baseY = getY(sw.x, sw.z);
    const rotY = 0.08;
    g.position.set(sw.x, baseY, sw.z);
    g.rotation.y = rotY;

    const blockMat = new THREE.MeshStandardMaterial({ color: 0x2c3440, roughness: 0.48, metalness: 0.35 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0xf472b6),
      emissiveIntensity: 0.35,
      roughness: 0.12,
      metalness: 0.65,
    });
    neonMaterials.push(glassMat);

    const canalMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: new THREE.Color(0x0284c7),
      emissiveIntensity: 0.45,
      roughness: 0.08,
      metalness: 0.85,
    });
    neonMaterials.push(canalMat);
    const canal = new THREE.Mesh(new THREE.BoxGeometry(16, 0.55, 118), canalMat);
    canal.position.set(0, 0.35, 0);
    g.add(canal);
    addLocalBoxCollider(mapData, sw.x, sw.z, rotY, 0, 0, 16, 118, baseY - 1, baseY + 2, 'SetiaWalk Canal');

    for (const side of [-1, 1]) {
      for (let i = -2; i <= 2; i++) {
        const h = 14 + ((i + 2) % 3) * 6;
        const blk = new THREE.Mesh(new THREE.BoxGeometry(28, h, 20), blockMat);
        blk.position.set(side * 28, h * 0.5, i * 24);
        blk.castShadow = true;
        blk.receiveShadow = true;
        g.add(blk);

        const strip = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3.2, 18), glassMat);
        strip.position.set(side * 13.8, 3.5, i * 24);
        g.add(strip);
      }
      addLocalBoxCollider(
        mapData,
        sw.x,
        sw.z,
        rotY,
        side * 28,
        0,
        28,
        116,
        baseY - 2,
        baseY + 26,
        'SetiaWalk Block'
      );
    }

    for (const bz of [-28, 0, 28]) {
      const footbridge = new THREE.Mesh(
        new THREE.BoxGeometry(22, 0.8, 5),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
      );
      footbridge.position.set(0, 3.2, bz);
      g.add(footbridge);
    }

    const swSign = createBillboardTexture('SETIAWALK', 'PUSAT BANDAR PUCHONG', '#1f102b', '#ffffff', '#f472b6');
    addGlowSign(g, swSign, 44, 11, 0, 22, -56, Math.PI, 0xffffff, neonMaterials);
    addGlowSign(g, swSign, 44, 11, 0, 22, 56, 0, 0xffffff, neonMaterials);

    group.add(g);
  }

  // ------------------------------------------------------------------
  // 4. LOTUS'S PUCHONG (NEW Hero Landmark #8)
  // ------------------------------------------------------------------
  const lotus = LANDMARKS.find((l) => l.id === 'lotus-puchong')!;
  {
    const g = new THREE.Group();
    const baseY = getY(lotus.x, lotus.z);
    const rotY = -0.14;
    g.position.set(lotus.x, baseY, lotus.z);
    g.rotation.y = rotY;

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.6, metalness: 0.05 });
    const tealMat = new THREE.MeshStandardMaterial({
      color: 0x0d9488,
      emissive: new THREE.Color(0x14b8a6),
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.2,
    });
    neonMaterials.push(tealMat);

    const hall = new THREE.Mesh(new THREE.BoxGeometry(62, 13, 84), wallMat);
    hall.position.set(0, 6.5, 0);
    hall.castShadow = true;
    hall.receiveShadow = true;
    g.add(hall);
    addLocalBoxCollider(mapData, lotus.x, lotus.z, rotY, 0, 0, 62, 84, baseY - 2, baseY + 15, "Lotus's Puchong");

    // Signature teal fascia band wrapping roofline
    const band = new THREE.Mesh(new THREE.BoxGeometry(63.4, 2.8, 85.4), tealMat);
    band.position.set(0, 12.2, 0);
    g.add(band);

    // Entrance atrium canopy + pillars facing LDP
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(10, 1.2, 30), tealMat);
    canopy.position.set(35.5, 6.6, 0);
    canopy.castShadow = true;
    g.add(canopy);
    for (const pz of [-11, 11]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 6.6, 8), wallMat);
      p.position.set(39.2, 3.3, pz);
      g.add(p);
    }

    const lotusSign = createBillboardTexture("LOTUS'S", 'PUCHONG HYPERMARKET', '#064e3b', '#ffffff', '#2dd4bf');
    addGlowSign(g, lotusSign, 44, 10.5, 32.1, 17.5, 0, Math.PI / 2, 0xffffff, neonMaterials);
    addGlowSign(g, lotusSign, 44, 10.5, 0, 17.5, -43.1, Math.PI, 0xffffff, neonMaterials);
    addGlowSign(g, lotusSign, 44, 10.5, 0, 17.5, 43.1, 0, 0xffffff, neonMaterials);

    group.add(g);
  }

  // ------------------------------------------------------------------
  // 5. SKYPOD & BINARY UNIVERSITY (NEW Hero Landmark #9)
  // ------------------------------------------------------------------
  const skypod = LANDMARKS.find((l) => l.id === 'skypod-binary')!;
  {
    const g = new THREE.Group();
    const baseY = getY(skypod.x, skypod.z);
    const rotY = -0.16;
    g.position.set(skypod.x, baseY, skypod.z);
    g.rotation.y = rotY;

    const podiumMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55, metalness: 0.15 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a8a,
      emissive: new THREE.Color(0x60a5fa),
      emissiveIntensity: 0.34,
      roughness: 0.14,
      metalness: 0.78,
    });
    const finMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.0,
    });
    neonMaterials.push(glassMat, finMat);

    // Commercial & academic podium
    const podium = new THREE.Mesh(new THREE.BoxGeometry(56, 14, 66), podiumMat);
    podium.position.set(0, 7, 0);
    podium.castShadow = true;
    podium.receiveShadow = true;
    g.add(podium);
    addLocalBoxCollider(mapData, skypod.x, skypod.z, rotY, 0, 0, 56, 66, baseY - 2, baseY + 18, 'SkyPod & Binary Uni');

    // Twin 74m SkyPod residential towers
    for (const tz of [-17, 17]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(22, 60, 22), glassMat);
      tower.position.set(0, 44, tz);
      tower.castShadow = true;
      g.add(tower);

      const crown = new THREE.Mesh(new THREE.BoxGeometry(23.8, 2.2, 23.8), finMat);
      crown.position.set(0, 74.5, tz);
      g.add(crown);
    }

    // Iconic illuminated SkyPod sky-bridge linking the twin towers
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(10, 4.2, 16), podiumMat);
    bridge.position.set(0, 58, 0);
    g.add(bridge);

    const binarySign = createBillboardTexture('BINARY UNI', 'IOI BUSINESS PARK', '#0c4a6e', '#ffffff', '#60a5fa');
    const skySign = createBillboardTexture('SKYPOD', 'RESIDENCES PUCHONG', '#0f172a', '#ffffff', '#38bdf8');
    addGlowSign(g, binarySign, 38, 8.8, -28.8, 18.2, 0, -Math.PI / 2, 0xffffff, neonMaterials);
    addGlowSign(g, skySign, 38, 8.8, 28.8, 18.2, 0, Math.PI / 2, 0xffffff, neonMaterials);

    group.add(g);
  }

  // ------------------------------------------------------------------
  // 6. CASA SQUARE & IOI RIO (NEW Hero Landmark #10)
  // ------------------------------------------------------------------
  const casa = LANDMARKS.find((l) => l.id === 'casa-square')!;
  {
    const g = new THREE.Group();
    const baseY = getY(casa.x, casa.z);
    const rotY = 0.22;
    g.position.set(casa.x, baseY, casa.z);
    g.rotation.y = rotY;

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.62 });
    const louverMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.55, metalness: 0.22 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.6,
    });
    neonMaterials.push(accentMat);

    // U-shaped modern retail wings
    const backWing = new THREE.Mesh(new THREE.BoxGeometry(46, 18, 16), concreteMat);
    backWing.position.set(0, 9, -18);
    backWing.castShadow = true;
    backWing.receiveShadow = true;
    g.add(backWing);
    addLocalBoxCollider(mapData, casa.x, casa.z, rotY, 0, -18, 46, 16, baseY - 2, baseY + 20, 'Casa Square');

    for (const sx of [-16, 16]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(14, 15, 34), concreteMat);
      wing.position.set(sx, 7.5, 5);
      wing.castShadow = true;
      wing.receiveShadow = true;
      g.add(wing);

      const louvers = new THREE.Mesh(new THREE.BoxGeometry(14.8, 3.6, 34.4), louverMat);
      louvers.position.set(sx, 12.2, 5);
      g.add(louvers);

      addLocalBoxCollider(mapData, casa.x, casa.z, rotY, sx, 5, 14, 34, baseY - 2, baseY + 17, 'Casa Square Wing');
    }

    const crownBar = new THREE.Mesh(new THREE.BoxGeometry(47.2, 1.2, 1.2), accentMat);
    crownBar.position.set(0, 18.4, -10.2);
    g.add(crownBar);

    const casaSign = createBillboardTexture('CASA SQUARE', 'PUCHONG JAYA • RIO', '#1e293b', '#ffffff', '#facc15');
    addGlowSign(g, casaSign, 34, 8.2, 0, 22.8, -10.1, 0, 0xffffff, neonMaterials);
    addGlowSign(g, casaSign, 34, 8.2, 0, 22.8, -26.2, Math.PI, 0xffffff, neonMaterials);

    group.add(g);
  }

  // ------------------------------------------------------------------
  // 7. OSM SRI PETALING LINE VIADUCT (built FIRST so stations snap dead-center!)
  // ------------------------------------------------------------------
  const trains: TrainTrack[] = [];
  const sampleClosestOnCurve = (curve: THREE.CatmullRomCurve3, targetX: number, targetZ: number) => {
    let bestT = 0.5;
    let bestDist = Infinity;
    const tmp = new THREE.Vector3();
    for (let i = 0; i <= 200; i++) {
      const t = i / 200;
      curve.getPointAt(t, tmp);
      const d = Math.hypot(tmp.x - targetX, tmp.z - targetZ);
      if (d < bestDist) {
        bestDist = d;
        bestT = t;
      }
    }
    const pt = curve.getPointAt(bestT);
    const tan = curve.getTangentAt(bestT);
    return { t: bestT, pt, rotY: Math.atan2(tan.x, tan.z) };
  };

  let railCurve: THREE.CatmullRomCurve3;
  let railTotalLen = 0;
  {
    const rawRail = mapData.raw.rails[0]?.points ?? [];
    const bounds = mapData.raw.meta.bounds;
    const clipped = rawRail.filter(
      (p) =>
        p[0] >= bounds.minX - 220 &&
        p[0] <= bounds.maxX + 220 &&
        p[1] >= bounds.minZ - 220 &&
        p[1] <= bounds.maxZ + 220
    );

    let railPts: THREE.Vector3[];
    if (clipped.length >= 6) {
      const stride = Math.max(1, Math.floor(clipped.length / 26));
      railPts = [];
      for (let i = 0; i < clipped.length; i += stride) {
        const [x, z] = clipped[i];
        railPts.push(new THREE.Vector3(x, getY(x, z) + 8.6, z));
      }
      const last = clipped[clipped.length - 1];
      railPts.push(new THREE.Vector3(last[0], getY(last[0], last[1]) + 8.6, last[1]));
    } else {
      const lrtPbp = LANDMARKS.find((l) => l.id === 'lrt-pbp')!;
      const lrtIoi = LANDMARKS.find((l) => l.id === 'lrt-ioi')!;
      const [northX, northZ] = latLonToWorld(3.0585, 101.6228);
      const [southX, southZ] = latLonToWorld(3.0300, 101.6152);
      railPts = [
        new THREE.Vector3(southX, getY(southX, southZ) + 8.6, southZ),
        new THREE.Vector3(lrtPbp.x, getY(lrtPbp.x, lrtPbp.z) + 8.6, lrtPbp.z),
        new THREE.Vector3(lrtIoi.x, getY(lrtIoi.x, lrtIoi.z) + 8.6, lrtIoi.z),
        new THREE.Vector3(northX, getY(northX, northZ) + 8.6, northZ),
      ];
    }

    railCurve = new THREE.CatmullRomCurve3(railPts);
    railTotalLen = railCurve.getLength();
    const concreteGeoms: THREE.BufferGeometry[] = [];
    const railGeoms: THREE.BufferGeometry[] = [];

    const segCount = Math.ceil(railTotalLen / 30);
    for (let i = 0; i < segCount; i++) {
      const t0 = i / segCount;
      const t1 = (i + 1) / segCount;
      const p0 = railCurve.getPointAt(t0);
      const p1 = railCurve.getPointAt(t1);
      const mid = p0.clone().add(p1).multiplyScalar(0.5);
      const segLen = p0.distanceTo(p1);
      const ang = Math.atan2(p1.x - p0.x, p1.z - p0.z);

      const deck = new THREE.BoxGeometry(8.2, 1.4, segLen + 0.6);
      deck.rotateY(ang);
      deck.translate(mid.x, mid.y, mid.z);
      concreteGeoms.push(deck);

      for (const roff of [-1.8, 1.8]) {
        const rail = new THREE.BoxGeometry(0.35, 0.3, segLen + 0.4);
        const rx = -Math.cos(ang) * roff;
        const rz = Math.sin(ang) * roff;
        rail.rotateY(ang);
        rail.translate(mid.x + rx, mid.y + 0.85, mid.z + rz);
        railGeoms.push(rail);
      }

      if (i % 2 === 0) {
        const groundY = getY(p0.x, p0.z);
        const onRoad = mapData.roadIndex.isPointNearAnyRoad(p0.x, p0.z, 1.4);
        if (onRoad) {
          const beam = new THREE.BoxGeometry(20.5, 1.2, 1.6);
          beam.rotateY(ang);
          beam.translate(p0.x, p0.y - 1.15, p0.z);
          concreteGeoms.push(beam);
          const rx = -Math.cos(ang);
          const rz = Math.sin(ang);
          for (const side of [-1, 1]) {
            const cx = p0.x + rx * 9.5 * side;
            const cz = p0.z + rz * 9.5 * side;
            const cgy = getY(cx, cz);
            const h = Math.max(2, p0.y - 1.15 - cgy);
            const pier = new THREE.CylinderGeometry(0.9, 1.1, h + 1, 8);
            pier.translate(cx, cgy + h * 0.5 - 0.5, cz);
            concreteGeoms.push(pier);
            mapData.colliders.addPillar(cx, cz, 1.15, cgy - 2, p0.y - 0.5);
          }
        } else {
          const h = Math.max(2, p0.y - groundY);
          const pier = new THREE.CylinderGeometry(1.15, 1.35, h + 1, 8);
          pier.translate(p0.x, groundY + h * 0.5 - 0.5, p0.z);
          concreteGeoms.push(pier);
          mapData.colliders.addPillar(p0.x, p0.z, 1.35, groundY - 2, p0.y - 0.5);
        }
      }
    }

    const mergedConcrete = mergeStaticGeoms(concreteGeoms);
    if (mergedConcrete) {
      const m = new THREE.Mesh(
        mergedConcrete,
        new THREE.MeshStandardMaterial({ color: 0x949ba3, roughness: 0.85 })
      );
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }
    const mergedRails = mergeStaticGeoms(railGeoms);
    if (mergedRails) {
      group.add(
        new THREE.Mesh(
          mergedRails,
          new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.85, roughness: 0.25 })
        )
      );
    }
  }

  // ------------------------------------------------------------------
  // 8. LRT STATIONS (snapped dead-center onto OSM viaduct with dwell stops!)
  // ------------------------------------------------------------------
  const stationTs: number[] = [];
  const buildStation = (id: string, label: string) => {
    const st = LANDMARKS.find((l) => l.id === id)!;
    const snap = sampleClosestOnCurve(railCurve, st.x, st.z);
    stationTs.push(snap.t);
    const sx0 = snap.pt.x;
    const sz0 = snap.pt.z;
    const deckY = snap.pt.y;
    const rotY = snap.rotY;

    const g = new THREE.Group();
    g.position.set(sx0, 0, sz0);
    g.rotation.y = rotY;

    // Under-track concourse slab (below train bed so train runs cleanly through)
    const platMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.8 });
    const underSlab = new THREE.Mesh(new THREE.BoxGeometry(16.4, 1.5, 86), platMat);
    underSlab.position.set(0, deckY - 0.35, 0);
    underSlab.castShadow = true;
    g.add(underSlab);

    // Side passenger platforms flanking the central train track
    for (const side of [-1, 1]) {
      const sidePlat = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.4, 84), platMat);
      sidePlat.position.set(side * 5.8, deckY + 1.1, 0);
      sidePlat.castShadow = true;
      g.add(sidePlat);
    }

    // Arched RapidKL canopy roof: open-ended, rotated upright along Z arching UP (+Y)
    const roofGeo = new THREE.CylinderGeometry(9.4, 9.4, 88, 16, 1, true, -Math.PI * 0.44, Math.PI * 0.88);
    roofGeo.rotateX(-Math.PI / 2);
    const roof = new THREE.Mesh(
      roofGeo,
      new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        metalness: 0.45,
        roughness: 0.32,
        side: THREE.DoubleSide,
      })
    );
    roof.position.set(0, deckY + 2.0, 0);
    roof.castShadow = true;
    g.add(roof);

    // Slim steel canopy support posts from side platform deck (deckY + 1.8) into arch interior (~deckY + 7.53)
    const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.65, roughness: 0.4 });
    const postGeo = new THREE.CylinderGeometry(0.24, 0.28, 5.9, 8);
    for (const sx of [-7.6, 7.6]) {
      for (const pz of [-34, -17, 0, 17, 34]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(sx, deckY + 4.75, pz);
        g.add(post);
      }
    }

    // Solid station piers stepped cleanly off any road lane
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x7b8591, roughness: 0.9 });
    const findClearPierX = (pz: number, dir: -1 | 1): number => {
      for (let off = 9.0; off <= 19.5; off += 1.5) {
        const [px, pzW] = localToWorld(sx0, sz0, rotY, off * dir, pz);
        if (!mapData.roadIndex.isPointNearAnyRoad(px, pzW, 1.3)) {
          return off * dir;
        }
      }
      return 12.0 * dir;
    };

    for (const pz of [-32, 0, 32]) {
      const [wx, wz] = localToWorld(sx0, sz0, rotY, 0, pz);
      const onRoad = mapData.roadIndex.isPointNearAnyRoad(wx, wz, 1.4);
      if (onRoad) {
        const leftX = findClearPierX(pz, -1);
        const rightX = findClearPierX(pz, 1);
        const beam = new THREE.Mesh(new THREE.BoxGeometry(rightX - leftX + 2.4, 1.15, 1.8), pierMat);
        beam.position.set((leftX + rightX) * 0.5, deckY - 1.4, pz);
        g.add(beam);
        for (const sx of [leftX, rightX]) {
          const [px, pzW] = localToWorld(sx0, sz0, rotY, sx, pz);
          const gy = getY(px, pzW);
          const h = Math.max(2, deckY - 1.4 - gy);
          const pier = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.2, h + 0.5, 8), pierMat);
          pier.position.set(sx, gy + h * 0.5 - 0.25, pz);
          g.add(pier);
          mapData.colliders.addPillar(px, pzW, 1.25, gy - 2, deckY - 0.5);
        }
      } else {
        const gy = getY(wx, wz);
        const h = Math.max(2, deckY - 1.0 - gy);
        const pier = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, h + 0.5, 8), pierMat);
        pier.position.set(0, gy + h * 0.5 - 0.25, pz);
        g.add(pier);
        mapData.colliders.addPillar(wx, wz, 1.8, gy - 2, deckY - 0.5);
      }
    }

    const stSign = createBillboardTexture('LRT RAPIDKL', label, '#0f172a', '#ffffff', '#22d3ee');
    addGlowSign(g, stSign, 30, 6.8, -9.6, deckY + 2.8, 0, -Math.PI / 2, 0xffffff, neonMaterials);
    addGlowSign(g, stSign, 30, 6.8, 9.6, deckY + 2.8, 0, Math.PI / 2, 0xffffff, neonMaterials);

    group.add(g);
  };

  buildStation('lrt-ioi', 'IOI PUCHONG JAYA');
  buildStation('lrt-pbp', 'PUSAT BANDAR PUCHONG');

  // Animated 6-car RapidKL LRT train with station dwell pauses
  {
    const cars: THREE.Group[] = [];
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.3, metalness: 0.25 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.35 });
    const blueMat = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.35 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: new THREE.Color(0xfef08a),
      emissiveIntensity: 0.9,
      roughness: 0.1,
    });
    neonMaterials.push(winMat);

    for (let c = 0; c < 6; c++) {
      const car = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.85, 3.2, 13.5), whiteMat);
      body.position.y = 1.9;
      body.castShadow = true;
      car.add(body);

      const redStripe = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.55, 13.6), redMat);
      redStripe.position.y = 1.1;
      car.add(redStripe);

      const blueStripe = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.35, 13.6), blueMat);
      blueStripe.position.y = 3.2;
      car.add(blueStripe);

      const windows = new THREE.Mesh(new THREE.BoxGeometry(2.95, 1.0, 12.2), winMat);
      windows.position.y = 2.35;
      car.add(windows);

      if (c === 0 || c === 5) {
        const light = new THREE.Mesh(
          new THREE.BoxGeometry(1.8, 0.45, 0.2),
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: new THREE.Color(0xfffbeb),
            emissiveIntensity: 2.0,
          })
        );
        light.position.set(0, 1.4, c === 0 ? 6.8 : -6.8);
        car.add(light);
      }

      group.add(car);
      cars.push(car);
    }

    trains.push({
      curve: railCurve,
      length: railTotalLen,
      cars,
      progress: 0.45,
      dir: 1,
      stationTs,
      dwellTimer: 0,
      lastStopIdx: -1,
    });
  }

  // ------------------------------------------------------------------
  // 8b. LANDMARK #11 — PLAZA TOL LDP (E11) CLEAR-SPAN TOLL PLAZA
  // ------------------------------------------------------------------
  const toll = LANDMARKS.find((l) => l.id === 'ldp-toll-plaza');
  if (toll) {
    const g = new THREE.Group();
    const baseY = getY(toll.x, toll.z);
    const rotY = 0.985;
    g.position.set(toll.x, baseY, toll.z);
    g.rotation.y = rotY;

    const creamMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5, metalness: 0.12 });
    const emeraldMat = new THREE.MeshStandardMaterial({
      color: 0x059669,
      emissive: new THREE.Color(0x10b981),
      emissiveIntensity: 0.28,
      roughness: 0.35,
      metalness: 0.2,
    });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.65, roughness: 0.4 });
    neonMaterials.push(emeraldMat);

    const findClearTollColX = (dir: -1 | 1): number => {
      for (let off = 22; off <= 36; off += 2) {
        const [wx, wz] = localToWorld(toll.x, toll.z, rotY, off * dir, 0);
        if (!mapData.roadIndex.isPointNearAnyRoad(wx, wz, 1.4)) {
          return off * dir;
        }
      }
      return 27 * dir;
    };

    const leftX = findClearTollColX(-1);
    const rightX = findClearTollColX(1);
    const canopySpan = rightX - leftX + 6;
    const canopyMidX = (leftX + rightX) * 0.5;

    // High clear-span canopy (bottom at y = 7.8m so every car passes freely underneath)
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(canopySpan, 1.8, 13.5), creamMat);
    canopy.position.set(canopyMidX, 8.7, 0);
    canopy.castShadow = true;
    g.add(canopy);

    const band = new THREE.Mesh(new THREE.BoxGeometry(canopySpan + 0.6, 0.75, 14.0), emeraldMat);
    band.position.set(canopyMidX, 9.75, 0);
    g.add(band);

    for (const sx of [leftX, rightX]) {
      for (const sz of [-4.2, 4.2]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, 8.4, 8), steelMat);
        col.position.set(sx, 4.2, sz);
        col.castShadow = true;
        g.add(col);
        const [wx, wz] = localToWorld(toll.x, toll.z, rotY, sx, sz);
        mapData.colliders.addPillar(wx, wz, 0.95, getY(wx, wz) - 1.5, baseY + 8.5);
      }
    }

    const tollFascia = createBillboardTexture('PLAZA TOL PUCHONG', 'E11 LDP • PUCHONG', '#064e3b', '#ffffff', '#34d399');
    addGlowSign(g, tollFascia, 34, 3.8, canopyMidX, 11.5, 6.95, 0, 0xffffff, neonMaterials);
    addGlowSign(g, tollFascia, 34, 3.8, canopyMidX, 11.5, -6.95, Math.PI, 0xffffff, neonMaterials);

    // 6 overhead Malaysian lane boards (RFID / SmartTAG / Touch 'n Go)
    const laneConfigs: Array<[string, string, string]> = [
      ['RFID', '#0284c7', '#38bdf8'],
      ['RFID', '#0284c7', '#38bdf8'],
      ['SmartTAG', '#ca8a04', '#facc15'],
      ['SmartTAG', '#ca8a04', '#facc15'],
      ["Touch 'n Go", '#1d4ed8', '#60a5fa'],
      ["Touch 'n Go", '#1d4ed8', '#60a5fa'],
    ];
    laneConfigs.forEach(([label, bg, ac], idx) => {
      const lx = canopyMidX + (idx - 2.5) * 6.8;
      const laneTex = createBillboardTexture(label, `LORONG ${idx + 1}`, bg, '#ffffff', ac);
      addGlowSign(g, laneTex, 5.4, 1.9, lx, 8.65, 7.05, 0, 0xffffff, neonMaterials);
      addGlowSign(g, laneTex, 5.4, 1.9, lx, 8.65, -7.05, Math.PI, 0xffffff, neonMaterials);
    });

    group.add(g);
  }

  // ------------------------------------------------------------------
  // 8c. PETRONAS & SHELL DRIVE-THROUGH PIT-STOPS (100% NOS Refill)
  // ------------------------------------------------------------------
  for (const pit of PIT_STOPS) {
    const g = new THREE.Group();
    const baseY = getY(pit.x, pit.z);
    g.position.set(pit.x, baseY, pit.z);
    g.rotation.y = pit.rotY;

    const isPetronas = pit.brand === 'PETRONAS';
    const primaryHex = isPetronas ? 0x00a19c : 0xdc2626;
    const accentHex = isPetronas ? 0x2dd4bf : 0xfacc15;
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45, metalness: 0.15 });
    const brandMat = new THREE.MeshStandardMaterial({
      color: primaryHex,
      emissive: new THREE.Color(accentHex),
      emissiveIntensity: 0.35,
      roughness: 0.32,
    });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.4 });
    neonMaterials.push(brandMat);

    // 5.6m clear canopy over wide 12m center drive-through lane
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(19, 1.1, 22), canopyMat);
    canopy.position.set(0, 6.15, 0);
    canopy.castShadow = true;
    g.add(canopy);

    const fasciaBand = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.85, 22.6), brandMat);
    fasciaBand.position.set(0, 6.45, 0);
    g.add(fasciaBand);

    // Glowing ground NOS refill chevron pad (flush, no collider)
    const padMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: new THREE.Color(accentHex),
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.55,
      roughness: 0.25,
    });
    neonMaterials.push(padMat);
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 16), padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(0, 0.12, 0);
    g.add(pad);

    // Outer corner pillars outside the 12m lane
    for (const sx of [-8.2, 8.2]) {
      for (const sz of [-8.5, 8.5]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.48, 6.0, 8), pillarMat);
        col.position.set(sx, 3.0, sz);
        col.castShadow = true;
        g.add(col);
        const [wx, wz] = localToWorld(pit.x, pit.z, pit.rotY, sx, sz);
        mapData.colliders.addPillar(wx, wz, 0.55, baseY - 1, baseY + 6.2);
      }
      // Side fuel islands safely outside ±7.2m
      const island = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.35, 12), pillarMat);
      island.position.set(sx, 0.18, 0);
      g.add(island);
      const pump = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.2, 1.3), brandMat);
      pump.position.set(sx, 1.25, 0);
      g.add(pump);
    }

    const pitTex = createBillboardTexture(
      pit.brand,
      'PIT-STOP • 100% NOS REFILL',
      isPetronas ? '#004d4a' : '#7f1d1d',
      '#ffffff',
      isPetronas ? '#2dd4bf' : '#facc15'
    );
    addGlowSign(g, pitTex, 15, 2.5, 0, 7.6, 11.4, 0, 0xffffff, neonMaterials);
    addGlowSign(g, pitTex, 15, 2.5, 0, 7.6, -11.4, Math.PI, 0xffffff, neonMaterials);
    addGlowSign(g, pitTex, 15, 2.5, 9.9, 7.6, 0, Math.PI / 2, 0xffffff, neonMaterials);
    addGlowSign(g, pitTex, 15, 2.5, -9.9, 7.6, 0, -Math.PI / 2, 0xffffff, neonMaterials);

    group.add(g);
  }

  // ------------------------------------------------------------------
  // 8d. DEDICATED HORIZON SHOWROOM TURNTABLE PAD (G Garage)
  // ------------------------------------------------------------------
  {
    const g = new THREE.Group();
    const baseY = getY(SHOWROOM_PAD.x, SHOWROOM_PAD.z);
    g.position.set(SHOWROOM_PAD.x, baseY, SHOWROOM_PAD.z);
    g.rotation.y = SHOWROOM_PAD.heading;

    const slateMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.34, metalness: 0.45 });
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 11.2, 0.22, 40), slateMat);
    // Sit top surface flush with terrain (+0.02m) so tires never clip into the pad
    deck.position.set(0, -0.09, 0);
    deck.receiveShadow = true;
    g.add(deck);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xff6a14,
      emissive: new THREE.Color(0xff6a14),
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    neonMaterials.push(ringMat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(10.2, 0.14, 10, 48), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.05, 0);
    g.add(ring);

    const innerRingMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.2,
    });
    neonMaterials.push(innerRingMat);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.08, 8, 48), innerRingMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.set(0, 0.04, 0);
    g.add(innerRing);

    // Backdrop Horizon Festival Truss Arch (behind the car, no colliders)
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.35 });
    for (const sx of [-9.4, 9.4]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.65, 7.6, 0.65), trussMat);
      leg.position.set(sx, 3.8, -8.8);
      g.add(leg);
    }
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.75, 0.75), trussMat);
    crossbar.position.set(0, 7.5, -8.8);
    g.add(crossbar);

    const festTex = createBillboardTexture('PUCHONG HORIZON', 'FESTIVAL SHOWROOM • BANDAR PUCHONG JAYA', '#0f172a', '#ffffff', '#fb923c');
    addGlowSign(g, festTex, 15.5, 2.8, 0, 7.6, -8.4, 0, 0xffffff, neonMaterials, true);

    group.add(g);
  }

  // ------------------------------------------------------------------
  // 9. MALAYSIAN HIGHWAY GANTRIES
  // ------------------------------------------------------------------
  const buildGantry = (lat: number, lon: number, rotY: number, badge: string, lines: string[]) => {
    const [x, z] = latLonToWorld(lat, lon);
    const y = getY(x, z);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;

    const steel = new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.65, roughness: 0.4 });
    const findClearOffset = (dir: -1 | 1): number => {
      for (let off = 18; off <= 32; off += 2) {
        const [wx, wz] = localToWorld(x, z, rotY, off * dir, 0);
        if (!mapData.roadIndex.isPointNearAnyRoad(wx, wz, 1.0)) {
          return off * dir;
        }
      }
      return 24 * dir;
    };
    const leftX = findClearOffset(-1);
    const rightX = findClearOffset(1);
    const span = rightX - leftX;
    const midX = (leftX + rightX) * 0.5;

    for (const sx of [leftX, rightX]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 9.6, 8), steel);
      col.position.set(sx, 4.8, 0);
      col.castShadow = true;
      g.add(col);
      const [cx, cz] = localToWorld(x, z, rotY, sx, 0);
      mapData.colliders.addPillar(cx, cz, 0.65, getY(cx, cz) - 1.5, y + 9.6);
    }
    const truss = new THREE.Mesh(new THREE.BoxGeometry(span + 1.4, 1.1, 1.1), steel);
    truss.position.set(midX, 9.3, 0);
    g.add(truss);

    const tex = createHighwaySignTexture(badge, lines);
    const signMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.32,
      roughness: 0.45,
      side: THREE.FrontSide,
    });
    neonMaterials.push(signMat);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(18, 6.2), signMat);
    board.position.set(0, 9.4, 0.72);
    g.add(board);

    const backing = new THREE.Mesh(
      new THREE.BoxGeometry(18.2, 6.4, 0.25),
      new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.72, metalness: 0.35 })
    );
    backing.position.set(0, 9.4, 0.56);
    g.add(backing);

    group.add(g);
  };

  buildGantry(3.0439, 101.6194, -0.18, 'E11', ['PUCHONG JAYA', 'IOI MALL  /  SUNWAY']);
  buildGantry(3.0355, 101.6165, -0.14, 'E11', ['SETIAWALK', 'PUSAT BANDAR PUCHONG']);
  buildGantry(3.0382, 101.6176, -0.16, 'E11', ["LOTUS'S PUCHONG", 'JALAN KENARI  /  SKYPOD']);

  // ------------------------------------------------------------------
  // 10. ANIMATED MALAYSIAN TRAFFIC LIGHTS (2 shared phase groups!)
  // ------------------------------------------------------------------
  const redMatA = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: new THREE.Color(0xff2020), emissiveIntensity: 0.15 });
  const amberMatA = new THREE.MeshStandardMaterial({ color: 0x78350f, emissive: new THREE.Color(0xf59e0b), emissiveIntensity: 0.1 });
  const greenMatA = new THREE.MeshStandardMaterial({ color: 0x14532d, emissive: new THREE.Color(0x22c55e), emissiveIntensity: 2.2 });
  const redMatB = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: new THREE.Color(0xff2020), emissiveIntensity: 2.2 });
  const amberMatB = new THREE.MeshStandardMaterial({ color: 0x78350f, emissive: new THREE.Color(0xf59e0b), emissiveIntensity: 0.1 });
  const greenMatB = new THREE.MeshStandardMaterial({ color: 0x14532d, emissive: new THREE.Color(0x22c55e), emissiveIntensity: 0.15 });

  {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x374151, metalness: 0.65, roughness: 0.42 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.65 });
    const placedLights: Array<[number, number]> = [];
    const nodeWays = new Map<string, Set<string>>();

    for (const r of mapData.raw.roads) {
      if (r.cls !== 'primary' && r.cls !== 'secondary') continue;
      if (r.bridge || r.layer >= 1 || r.points.length < 2) continue;
      const roadTag = r.name || String(r.id);
      for (const end of [r.points[0], r.points[r.points.length - 1]]) {
        const k = `${Math.round(end[0] / 3)},${Math.round(end[1] / 3)}`;
        let set = nodeWays.get(k);
        if (!set) {
          set = new Set();
          nodeWays.set(k, set);
        }
        set.add(roadTag);
      }
    }

    const poleGeoms: THREE.BufferGeometry[] = [];
    const housingGeoms: THREE.BufferGeometry[] = [];
    const redAGeoms: THREE.BufferGeometry[] = [];
    const amberAGeoms: THREE.BufferGeometry[] = [];
    const greenAGeoms: THREE.BufferGeometry[] = [];
    const redBGeoms: THREE.BufferGeometry[] = [];
    const amberBGeoms: THREE.BufferGeometry[] = [];
    const greenBGeoms: THREE.BufferGeometry[] = [];

    for (const [k, tags] of nodeWays) {
      if (placedLights.length >= 16) break;
      if (tags.size < 2) continue;
      const [gx, gz] = k.split(',').map((n) => Number(n) * 3);
      if (placedLights.some((p) => Math.hypot(p[0] - gx, p[1] - gz) < 145)) continue;

      const near = mapData.roadIndex.queryNearestRoad(gx, gz, 25, getY, ['primary', 'secondary']);
      if (!near) continue;

      // Step outward from centerline until pole sits cleanly off every road lane
      const rx = -near.tangentZ;
      const rz = near.tangentX;
      let px = gx;
      let pz = gz;
      let foundClear = false;
      for (let off = near.road.width * 0.5 + 1.8; off <= near.road.width * 0.5 + 9; off += 1.2) {
        const tx = gx + rx * off;
        const tz = gz + rz * off;
        if (!mapData.roadIndex.isPointNearAnyRoad(tx, tz, 1.1)) {
          px = tx;
          pz = tz;
          foundClear = true;
          break;
        }
      }
      if (!foundClear) continue;

      const py = getY(px, pz);
      const ang = Math.atan2(rx, rz);

      const post = new THREE.CylinderGeometry(0.14, 0.2, 6.4, 6);
      post.translate(px, py + 3.2, pz);
      poleGeoms.push(post);

      const arm = new THREE.BoxGeometry(0.18, 0.18, 4.2);
      arm.rotateY(ang + Math.PI);
      arm.translate(px - rx * 2.0, py + 6.1, pz - rz * 2.0);
      poleGeoms.push(arm);

      const hx = px - rx * 3.6;
      const hz = pz - rz * 3.6;
      const box = new THREE.BoxGeometry(0.58, 1.55, 0.42);
      box.rotateY(ang + Math.PI / 2);
      box.translate(hx, py + 5.75, hz);
      housingGeoms.push(box);

      const phaseA = placedLights.length % 2 === 0;
      const lensOffsets: Array<[number, THREE.BufferGeometry[]]> = [
        [6.22, phaseA ? redAGeoms : redBGeoms],
        [5.75, phaseA ? amberAGeoms : amberBGeoms],
        [5.28, phaseA ? greenAGeoms : greenBGeoms],
      ];
      for (const [ly, bucket] of lensOffsets) {
        const lens = new THREE.SphereGeometry(0.19, 8, 6);
        lens.translate(hx, py + ly, hz);
        bucket.push(lens);
      }

      mapData.colliders.addPillar(px, pz, 0.35, py - 1, py + 6.6);
      placedLights.push([gx, gz]);
    }

    const pM = mergeStaticGeoms(poleGeoms);
    if (pM) group.add(new THREE.Mesh(pM, poleMat));
    const hM = mergeStaticGeoms(housingGeoms);
    if (hM) group.add(new THREE.Mesh(hM, housingMat));
    const pushLens = (list: THREE.BufferGeometry[], mat: THREE.Material) => {
      const m = mergeStaticGeoms(list);
      if (m) group.add(new THREE.Mesh(m, mat));
    };
    pushLens(redAGeoms, redMatA);
    pushLens(amberAGeoms, amberMatA);
    pushLens(greenAGeoms, greenMatA);
    pushLens(redBGeoms, redMatB);
    pushLens(amberBGeoms, amberMatB);
    pushLens(greenBGeoms, greenMatB);
  }

  // ------------------------------------------------------------------
  // 11. MALAYSIAN STREET SIGNS & SPEED LIMIT ROUNDELS
  // ------------------------------------------------------------------
  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.42 });
  const signDefs: Array<{ lat: number; lon: number; title: string; sub: string; bg: string; limit?: number }> = [
    { lat: 3.0442, lon: 101.6208, title: 'JALAN KENARI', sub: 'BANDAR PUCHONG JAYA', bg: '#1d4ed8' },
    { lat: 3.0472, lon: 101.6226, title: 'PERSIARAN PUCHONG JAYA', sub: 'BUKIT PUCHONG', bg: '#1d4ed8' },
    { lat: 3.0518, lon: 101.6215, title: 'JALAN MERAK', sub: 'ZON KEDIAMAN', bg: '#1d4ed8' },
    { lat: 3.0352, lon: 101.6170, title: 'PUSAT BANDAR PUCHONG', sub: "LOTUS'S / SETIAWALK", bg: '#0f6c3d' },
    { lat: 3.0425, lon: 101.6184, title: 'HAD LAJU', sub: '80 KM/J', bg: '#1e293b', limit: 80 },
    { lat: 3.0390, lon: 101.6174, title: 'HAD LAJU', sub: '80 KM/J', bg: '#1e293b', limit: 80 },
    { lat: 3.0466, lon: 101.6197, title: 'HAD LAJU', sub: '80 KM/J', bg: '#1e293b', limit: 80 },
    { lat: 3.0496, lon: 101.6222, title: 'CASA SQUARE', sub: 'IOI RIO', bg: '#0f6c3d' },
  ];

  for (const sd of signDefs) {
    const [rawX, rawZ] = latLonToWorld(sd.lat, sd.lon);
    const near = mapData.roadIndex.queryNearestRoad(rawX, rawZ, 60, getY);
    if (!near) continue;
    const rx = -near.tangentZ;
    const rz = near.tangentX;
    let sx = near.x;
    let sz = near.z;
    let clear = false;
    for (let off = near.road.width * 0.5 + 1.6; off <= near.road.width * 0.5 + 9; off += 1.2) {
      const tx = near.x + rx * off;
      const tz = near.z + rz * off;
      if (!mapData.roadIndex.isPointNearAnyRoad(tx, tz, 1.35)) {
        sx = tx;
        sz = tz;
        clear = true;
        break;
      }
    }
    if (!clear) continue;

    const sy = getY(sx, sz);
    const sg = new THREE.Group();
    sg.position.set(sx, sy, sz);
    sg.rotation.y = Math.atan2(near.tangentX, near.tangentZ);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 4.2, 6), signPostMat);
    post.position.y = 2.1;
    sg.add(post);

    if (sd.limit) {
      const tex = createSpeedLimitTexture(sd.limit);
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(1.0, 20),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, side: THREE.DoubleSide })
      );
      disc.position.y = 3.85;
      sg.add(disc);
    } else {
      const tex = createStreetSignTexture(sd.title, sd.sub, sd.bg);
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(3.8, 1.45, 0.12),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 })
      );
      board.position.y = 3.9;
      sg.add(board);
    }
    group.add(sg);
  }

  // ------------------------------------------------------------------
  // 12. JALAN KENARI EXPANDED SHOPFRONT NEON SIGNAGE
  // ------------------------------------------------------------------
  const kenari = LANDMARKS.find((l) => l.id === 'jalan-kenari')!;
  const kenariLabels: Array<[string, string, string, string]> = [
    ['KENARI', 'CAFE & BAR', '#111827', '#fb923c'],
    ['DIM SUM', '24 HOURS', '#450a0a', '#facc15'],
    ['MAMAK', 'PUCHONG JAYA', '#064e3b', '#4ade80'],
    ['TECH HUB', 'KENARI 5', '#0c4a6e', '#38bdf8'],
    ['BAKERY', 'ARTISAN', '#3b0764', '#f472b6'],
    ['HEE LAI TON', 'RESTORAN', '#7f1d1d', '#fde047'],
    ['LOK LOK', 'NIGHT STREET', '#1e1b4b', '#f472b6'],
    ['KOPI KENARI', 'ROASTERY', '#451a03', '#fdba74'],
  ];
  kenariLabels.forEach(([t, s, bg, ac], i) => {
    const tex = createBillboardTexture(t, s, bg, '#ffffff', ac);
    const ox = kenari.x + (i - 3.5) * 28;
    const oz = kenari.z - 28 + (i % 2) * 56;
    const oy = getY(ox, oz) + 8.6;
    addGlowSign(group, tex, 12, 3.2, ox, oy, oz, i % 2 === 0 ? 0 : Math.PI, 0xffffff, neonMaterials, true);
  });

  const tempPos = new THREE.Vector3();
  const tempTan = new THREE.Vector3();
  let signalClock = 0;

  return {
    group,
    neonMaterials,
    update(dt: number, nightFactor: number) {
      // Animate RapidKL train with realistic 2.6s station dwell pauses
      for (const tr of trains) {
        if (tr.dwellTimer > 0) {
          tr.dwellTimer = Math.max(0, tr.dwellTimer - dt);
        } else {
          const speed = 28;
          const prevP = tr.progress;
          tr.progress += (tr.dir * speed * dt) / tr.length;
          if (tr.progress > 0.9) {
            tr.progress = 0.9;
            tr.dir = -1;
            tr.lastStopIdx = -1;
          } else if (tr.progress < 0.1) {
            tr.progress = 0.1;
            tr.dir = 1;
            tr.lastStopIdx = -1;
          }
          // Check crossing any snapped LRT station
          for (let si = 0; si < tr.stationTs.length; si++) {
            if (si === tr.lastStopIdx) continue;
            const stT = tr.stationTs[si];
            const crossedForward = tr.dir === 1 && prevP < stT && tr.progress >= stT;
            const crossedBackward = tr.dir === -1 && prevP > stT && tr.progress <= stT;
            if (crossedForward || crossedBackward) {
              tr.progress = stT;
              tr.dwellTimer = 2.6;
              tr.lastStopIdx = si;
              break;
            }
          }
        }
        const carSpacing = 14.4 / tr.length;
        tr.cars.forEach((car, i) => {
          const ct = Math.max(0.01, Math.min(0.99, tr.progress - (i - 2.5) * carSpacing));
          tr.curve.getPointAt(ct, tempPos);
          tr.curve.getTangentAt(ct, tempTan);
          car.position.copy(tempPos);
          car.position.y += 0.9;
          car.rotation.y = Math.atan2(tempTan.x, tempTan.z);
        });
      }

      // Cycle Malaysian traffic lights (24.8s total: 10s Green, 2.4s Amber, 10s Red, 2.4s Amber)
      signalClock = (signalClock + dt) % 24.8;
      const hi = 2.6 + nightFactor * 1.4;
      const lo = 0.12;
      if (signalClock < 10.0) {
        greenMatA.emissiveIntensity = hi; amberMatA.emissiveIntensity = lo; redMatA.emissiveIntensity = lo;
        greenMatB.emissiveIntensity = lo; amberMatB.emissiveIntensity = lo; redMatB.emissiveIntensity = hi;
      } else if (signalClock < 12.4) {
        greenMatA.emissiveIntensity = lo; amberMatA.emissiveIntensity = hi; redMatA.emissiveIntensity = lo;
        greenMatB.emissiveIntensity = lo; amberMatB.emissiveIntensity = lo; redMatB.emissiveIntensity = hi;
      } else if (signalClock < 22.4) {
        greenMatA.emissiveIntensity = lo; amberMatA.emissiveIntensity = lo; redMatA.emissiveIntensity = hi;
        greenMatB.emissiveIntensity = hi; amberMatB.emissiveIntensity = lo; redMatB.emissiveIntensity = lo;
      } else {
        greenMatA.emissiveIntensity = lo; amberMatA.emissiveIntensity = lo; redMatA.emissiveIntensity = hi;
        greenMatB.emissiveIntensity = lo; amberMatB.emissiveIntensity = hi; redMatB.emissiveIntensity = lo;
      }

      const glow = 0.25 + nightFactor * 1.15;
      for (const m of neonMaterials) {
        m.emissiveIntensity = glow;
      }
    },
  };
}
