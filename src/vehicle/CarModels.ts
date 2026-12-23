import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CarCustomization, CarSpec } from '../types';
import { createLicensePlateTexture } from '../world/textures';

export interface CarMeshRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  headlights: THREE.SpotLight[];
  headlightMeshes: THREE.Mesh[];
  taillightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  exhaustOffsets: THREE.Vector3[];
  rearWheelOffsets: THREE.Vector3[];
  setLights(headlightsOn: boolean, braking: boolean, reversing: boolean): void;
  dispose(): void;
}

interface CarProfile {
  wheelR: number;
  frontAxleU: number; // 0 = rear bumper, 1 = front bumper
  rearAxleU: number;
  hoodStartU: number; // front base of windshield
  windshieldTopU: number; // top of windshield / front of roof
  roofBackU: number; // rear edge of roof / top of rear glass
  rearGlassBotU: number; // base of rear glass
  noseHeight: number;
  hoodBackHeight: number;
  beltFront: number;
  beltRear: number;
  roofHeight: number;
  trunkHeight: number;
  rearBumperHeight: number;
  sillY: number;
  tumblehome: number; // 0..1 ratio of roof half-width to body half-width
  fenderFlare: number; // extra lateral bulge around wheels
  doors: 2 | 4;
  wheelStyle: 'twin5' | 'te37' | 'turbine';
  bPillarU: number; // normalized u for B-pillar black divider
  cPillarU: number;
}

function getProfile(spec: CarSpec): CarProfile {
  switch (spec.id) {
    case 'myvi-king-gt':
      // Authentic 3rd-Gen Perodua Myvi M800 GearUp proportions
      return {
        wheelR: 0.325,
        frontAxleU: 0.80,
        rearAxleU: 0.19,
        hoodStartU: 0.74,
        windshieldTopU: 0.53,
        roofBackU: 0.145,
        rearGlassBotU: 0.045,
        noseHeight: 0.72,
        hoodBackHeight: 0.90,
        beltFront: 0.92,
        beltRear: 1.00,
        roofHeight: 1.50,
        trunkHeight: 1.00,
        rearBumperHeight: 0.76,
        sillY: 0.175,
        tumblehome: 0.78,
        fenderFlare: 0.032,
        doors: 4,
        wheelStyle: 'twin5',
        bPillarU: 0.42,
        cPillarU: 0.21,
      };
    case 'satria-neo-r3':
      return {
        wheelR: 0.325,
        frontAxleU: 0.79,
        rearAxleU: 0.20,
        hoodStartU: 0.68,
        windshieldTopU: 0.47,
        roofBackU: 0.16,
        rearGlassBotU: 0.05,
        noseHeight: 0.64,
        hoodBackHeight: 0.84,
        beltFront: 0.86,
        beltRear: 0.94,
        roofHeight: 1.38,
        trunkHeight: 0.92,
        rearBumperHeight: 0.70,
        sillY: 0.16,
        tumblehome: 0.76,
        fenderFlare: 0.055,
        doors: 2,
        wheelStyle: 'te37',
        bPillarU: 0.34,
        cPillarU: 0.20,
      };
    case 'horizon-gtr':
      return {
        wheelR: 0.355,
        frontAxleU: 0.78,
        rearAxleU: 0.21,
        hoodStartU: 0.64,
        windshieldTopU: 0.45,
        roofBackU: 0.27,
        rearGlassBotU: 0.12,
        noseHeight: 0.60,
        hoodBackHeight: 0.84,
        beltFront: 0.86,
        beltRear: 0.94,
        roofHeight: 1.32,
        trunkHeight: 0.90,
        rearBumperHeight: 0.72,
        sillY: 0.15,
        tumblehome: 0.74,
        fenderFlare: 0.048,
        doors: 2,
        wheelStyle: 'te37',
        bPillarU: 0.38,
        cPillarU: 0.24,
      };
    case 'saga-street-turbo':
      return {
        wheelR: 0.335,
        frontAxleU: 0.78,
        rearAxleU: 0.22,
        hoodStartU: 0.69,
        windshieldTopU: 0.51,
        roofBackU: 0.30,
        rearGlassBotU: 0.18,
        noseHeight: 0.66,
        hoodBackHeight: 0.86,
        beltFront: 0.88,
        beltRear: 0.94,
        roofHeight: 1.41,
        trunkHeight: 0.92,
        rearBumperHeight: 0.70,
        sillY: 0.165,
        tumblehome: 0.76,
        fenderFlare: 0.032,
        doors: 4,
        wheelStyle: 'te37',
        bPillarU: 0.44,
        cPillarU: 0.25,
      };
    case 'touge-type-r':
      return {
        wheelR: 0.345,
        frontAxleU: 0.79,
        rearAxleU: 0.21,
        hoodStartU: 0.66,
        windshieldTopU: 0.48,
        roofBackU: 0.26,
        rearGlassBotU: 0.10,
        noseHeight: 0.58,
        hoodBackHeight: 0.82,
        beltFront: 0.85,
        beltRear: 0.94,
        roofHeight: 1.35,
        trunkHeight: 0.91,
        rearBumperHeight: 0.72,
        sillY: 0.145,
        tumblehome: 0.75,
        fenderFlare: 0.056,
        doors: 4,
        wheelStyle: 'twin5',
        bPillarU: 0.41,
        cPillarU: 0.23,
      };
    default:
      // Hyper Apex V10 mid-engine supercar wedge
      return {
        wheelR: 0.355,
        frontAxleU: 0.78,
        rearAxleU: 0.21,
        hoodStartU: 0.79,
        windshieldTopU: 0.54,
        roofBackU: 0.31,
        rearGlassBotU: 0.08,
        noseHeight: 0.46,
        hoodBackHeight: 0.72,
        beltFront: 0.74,
        beltRear: 0.86,
        roofHeight: 1.18,
        trunkHeight: 0.82,
        rearBumperHeight: 0.64,
        sillY: 0.135,
        tumblehome: 0.70,
        fenderFlare: 0.068,
        doors: 2,
        wheelStyle: 'turbine',
        bPillarU: 0.45,
        cPillarU: 0.30,
      };
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(1e-5, e1 - e0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function sampleRoofY(p: CarProfile, u: number): number {
  if (u >= p.hoodStartU) {
    // Curved front hood sloping gently toward nose
    const t = clamp01((u - p.hoodStartU) / Math.max(1e-4, 1 - p.hoodStartU));
    const curve = Math.pow(t, 1.38);
    let y = lerp(p.hoodBackHeight, p.noseHeight, curve);
    if (u > 0.94) {
      y -= smoothstep(0.94, 1.0, u) * 0.09;
    }
    return y;
  }
  if (u >= p.windshieldTopU) {
    // Smoothly raked front windshield
    const t = clamp01((u - p.windshieldTopU) / Math.max(1e-4, p.hoodStartU - p.windshieldTopU));
    return lerp(p.roofHeight, p.hoodBackHeight, Math.pow(t, 1.08));
  }
  if (u >= p.roofBackU) {
    // Gently crowned automotive roof arch
    const t = clamp01((u - p.roofBackU) / Math.max(1e-4, p.windshieldTopU - p.roofBackU));
    const crown = Math.sin(t * Math.PI) * (p.roofHeight > 1.44 ? 0.045 : 0.032);
    return p.roofHeight - (1 - t) * 0.025 + crown;
  }
  if (u >= p.rearGlassBotU) {
    // Sloped rear hatch / fastback / sedan glass
    const t = clamp01((u - p.rearGlassBotU) / Math.max(1e-4, p.roofBackU - p.rearGlassBotU));
    return lerp(p.trunkHeight, p.roofHeight - 0.025, Math.pow(t, 0.92));
  }
  // Rear deck / bumper drop-off
  const t = clamp01(u / Math.max(1e-4, p.rearGlassBotU));
  return lerp(p.rearBumperHeight, p.trunkHeight, smoothstep(0, 1, t));
}

function sampleBeltY(p: CarProfile, u: number): number {
  const base = lerp(p.beltRear, p.beltFront, u);
  if (u > 0.78) {
    return Math.min(base, sampleRoofY(p, u) + 0.02);
  }
  if (u < 0.08) {
    return lerp(p.rearBumperHeight, base, smoothstep(0, 0.08, u));
  }
  return base;
}

function sampleWidthFactor(p: CarProfile, u: number, frontAxleZ: number, rearAxleZ: number, z: number, l: number): number {
  // Smooth plan-view rounding at nose & tail so bumpers wrap organically
  let f = 1.0;
  if (u > 0.87) {
    const t = (u - 0.87) / 0.13;
    f = 1.0 - 0.19 * Math.pow(t, 1.9);
  } else if (u < 0.11) {
    const t = (0.11 - u) / 0.11;
    f = 1.0 - 0.14 * Math.pow(t, 1.85);
  }
  // Subtle athletic waist taper between axles
  const mid = 1 - Math.abs(u - 0.49) * 2;
  f -= Math.max(0, mid) * 0.018;

  // Blistered fender flares over front and rear axles
  const dF = Math.abs(z - frontAxleZ) / (l * 0.135);
  const dR = Math.abs(z - rearAxleZ) / (l * 0.14);
  const bulgeF = dF < 1 ? Math.cos(dF * Math.PI * 0.5) : 0;
  const bulgeR = dR < 1 ? Math.cos(dR * Math.PI * 0.5) : 0;
  f += Math.max(bulgeF, bulgeR) * (p.fenderFlare * 1.15);

  return f;
}

function wheelArchLiftAt(z: number, frontAxleZ: number, rearAxleZ: number, archR: number): number {
  let lift = 0;
  for (const axZ of [frontAxleZ, rearAxleZ]) {
    const dz = Math.abs(z - axZ);
    if (dz < archR) {
      const h = Math.sqrt(Math.max(0, archR * archR - dz * dz));
      if (h > lift) lift = h;
    }
  }
  return lift;
}

function finalizeSmooth(pos: number[], creaseAngle = Math.PI * 0.23): THREE.BufferGeometry {
  if (pos.length === 0) return new THREE.BufferGeometry();
  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const welded = mergeVertices(raw, 1e-4);
  raw.dispose();
  const creased = toCreasedNormals(welded, creaseAngle);
  welded.dispose();
  return creased;
}

function buildSculptedCoachwork(
  spec: CarSpec,
  p: CarProfile
): {
  paintGeo: THREE.BufferGeometry;
  glassGeo: THREE.BufferGeometry;
  trimGeo: THREE.BufferGeometry;
} {
  const Nz = 40;
  const l = spec.length;
  const halfW = spec.width * 0.5;
  const frontAxleZ = (p.frontAxleU - 0.5) * l;
  const rearAxleZ = (p.rearAxleU - 0.5) * l;
  const archR = p.wheelR + 0.055;
  const wheelCenterY = p.wheelR;

  const rings: Array<Array<[number, number, number]>> = [];
  const uList: number[] = [];

  for (let i = 0; i <= Nz; i++) {
    const u = i / Nz;
    uList.push(u);
    const z = (u - 0.5) * l;
    const roofY = sampleRoofY(p, u);
    const beltY = sampleBeltY(p, u);
    const wFac = sampleWidthFactor(p, u, frontAxleZ, rearAxleZ, z, l);
    const outerHalfW = halfW * wFac;

    // Wheel arch cutout raises the outer rocker sill over the axles
    const archH = wheelArchLiftAt(z, frontAxleZ, rearAxleZ, archR);
    const outerSillY = archH > 0 ? Math.max(p.sillY, wheelCenterY + archH * 0.90) : p.sillY;
    const bumpBotY = u < 0.04 ? p.sillY + 0.06 * (1 - u / 0.04) : u > 0.96 ? p.sillY + 0.05 * ((u - 0.96) / 0.04) : p.sillY;
    const yBot = bumpBotY;
    const yLower = Math.max(outerSillY, yBot + 0.05);

    const greenhouseSpan = Math.max(0, roofY - beltY);
    const isCabin = u >= p.rearGlassBotU - 0.02 && u <= p.hoodStartU + 0.02 && greenhouseSpan > 0.06;

    // Side contour heights
    const yMid = Math.max(yLower + 0.03, lerp(yBot, beltY, 0.58));
    const yBelt = Math.max(yMid + 0.02, beltY);
    const yGlassMid = isCabin ? lerp(yBelt, roofY, 0.52) : lerp(yBelt, roofY, 0.5);
    const yRoofEdge = Math.max(yGlassMid + 0.015, roofY - (isCabin ? 0.035 : 0.018));
    const yRoofMid = Math.max(yRoofEdge + 0.008, roofY - 0.006);
    const yRoofCenter = Math.max(yRoofMid + 0.004, roofY);

    // Cross-section half-widths (tumblehome pulls glass & roof inward realistically!)
    const baseW = outerHalfW * 0.86;
    const sillW = outerHalfW * 0.97;
    const midW = outerHalfW * 1.015;
    const beltW = outerHalfW * 0.945;
    const roofTaper = isCabin ? p.tumblehome : 0.84;
    const roofW = outerHalfW * roofTaper;
    const glassMidW = lerp(beltW, roofW, 0.54) + 0.018;

    // Push 16 symmetric vertices (counter-clockwise looking from +Z -> verified outward winding)
    const ring: Array<[number, number, number]> = [
      [0, yBot, z],                         // 0 bottom center
      [baseW, yBot, z],                     // 1 bottom right
      [sillW, yLower, z],                   // 2 rocker right (cut over wheel arch)
      [midW, yMid, z],                      // 3 mid door/fender right
      [beltW, yBelt, z],                    // 4 beltline right
      [glassMidW, yGlassMid, z],            // 5 side glass mid right
      [roofW, yRoofEdge, z],                // 6 roof rail right
      [roofW * 0.52, yRoofMid, z],          // 7 roof crown right
      [0, yRoofCenter, z],                  // 8 roof center
      [-roofW * 0.52, yRoofMid, z],         // 9 roof crown left
      [-roofW, yRoofEdge, z],               // 10 roof rail left
      [-glassMidW, yGlassMid, z],           // 11 side glass mid left
      [-beltW, yBelt, z],                   // 12 beltline left
      [-midW, yMid, z],                     // 13 mid door/fender left
      [-sillW, yLower, z],                  // 14 rocker left (cut over wheel arch)
      [-baseW, yBot, z],                    // 15 bottom left
    ];
    rings.push(ring);
  }

  const paintPos: number[] = [];
  const glassPos: number[] = [];
  const trimPos: number[] = [];

  const pushTri = (arr: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    arr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let i = 0; i < Nz; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const uMid = (uList[i] + uList[i + 1]) * 0.5;

    const isFrontGlass = uMid >= p.windshieldTopU + 0.015 && uMid <= p.hoodStartU - 0.015;
    const isRearGlass = uMid >= p.rearGlassBotU + 0.012 && uMid <= p.roofBackU - 0.012;
    const isSideGlassZone = uMid >= p.rearGlassBotU + 0.035 && uMid <= p.hoodStartU - 0.04;
    const isBPillar = Math.abs(uMid - p.bPillarU) < 0.018;
    const isCPillar = Math.abs(uMid - p.cPillarU) < 0.016 && p.doors === 4;
    const isAPillarQuarter = uMid > p.hoodStartU - 0.065 && uMid <= p.hoodStartU - 0.03;

    for (let j = 0; j < 16; j++) {
      const jn = (j + 1) % 16;
      const a = r0[j];
      const b = r1[j];
      const c = r1[jn];
      const d = r0[jn];

      let target = paintPos;
      // Underbody tray
      if (j === 0 || j === 15) {
        target = trimPos;
      }
      // Top windshield & rear glass panes (panels 6,7,8,9)
      else if (j >= 6 && j <= 9 && (isFrontGlass || isRearGlass)) {
        target = glassPos;
      }
      // Flush curved side glass panes (panels 4,5 right & 10,11 left)
      else if ((j === 4 || j === 5 || j === 10 || j === 11) && isSideGlassZone) {
        if (isBPillar || isCPillar || isAPillarQuarter) {
          target = trimPos;
        } else {
          target = glassPos;
        }
      }
      // Dark gloss-black A/C-pillar outer edge framing front & rear windshields
      else if ((j === 5 || j === 10) && (isFrontGlass || isRearGlass)) {
        target = trimPos;
      }

      // Verified outward winding: (A, D, C) and (A, C, B)
      pushTri(target, a, d, c);
      pushTri(target, a, c, b);
    }
  }

  // Rear bumper end-cap (i = 0, outward normal -Z)
  {
    const r = rings[0];
    const zRear = r[0][2];
    const cy = (p.sillY + p.rearBumperHeight) * 0.52;
    const center: [number, number, number] = [0, cy, zRear];
    for (let j = 0; j < 16; j++) {
      const jn = (j + 1) % 16;
      pushTri(paintPos, center, r[jn], r[j]);
    }
  }

  // Front bumper end-cap (i = Nz, outward normal +Z)
  {
    const r = rings[Nz];
    const zFront = r[0][2];
    const cy = (p.sillY + p.noseHeight) * 0.52;
    const center: [number, number, number] = [0, cy, zFront];
    for (let j = 0; j < 16; j++) {
      const jn = (j + 1) % 16;
      pushTri(paintPos, center, r[j], r[jn]);
    }
  }

  return {
    paintGeo: finalizeSmooth(paintPos, Math.PI * 0.23),
    glassGeo: finalizeSmooth(glassPos, Math.PI * 0.28),
    trimGeo: finalizeSmooth(trimPos, Math.PI * 0.2),
  };
}

function createTireTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(0, 0, 256, 128);
  // Subtle tire tread grooves
  ctx.strokeStyle = '#0c0d10';
  ctx.lineWidth = 4;
  for (let x = 0; x < 256; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 8, 128);
    ctx.stroke();
  }
  ctx.fillStyle = '#111216';
  ctx.fillRect(0, 32, 256, 6);
  ctx.fillRect(0, 90, 256, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 128, 16, 64, 128, 122);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.65, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

function createUnderglowTexture(hexColor: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const col = new THREE.Color(hexColor);
  const r = Math.round(col.r * 255);
  const g = Math.round(col.g * 255);
  const b = Math.round(col.b * 255);
  const grad = ctx.createRadialGradient(64, 128, 12, 64, 128, 118);
  grad.addColorStop(0, `rgba(${r},${g},${b},0.65)`);
  grad.addColorStop(0.55, `rgba(${r},${g},${b},0.28)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0.0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildTireGeometry(wheelR: number, wheelW: number): THREE.BufferGeometry {
  const hw = wheelW * 0.5;
  const innerR = wheelR * 0.67;
  const shoulderR = wheelR * 0.96;
  // Lathe profile revolves around Y axis; rotateZ(Math.PI/2) aligns axle along X
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(innerR, -hw * 0.92),
    new THREE.Vector2(shoulderR, -hw),
    new THREE.Vector2(wheelR, -hw * 0.72),
    new THREE.Vector2(wheelR, hw * 0.72),
    new THREE.Vector2(shoulderR, hw),
    new THREE.Vector2(innerR, hw * 0.92),
    new THREE.Vector2(innerR, -hw * 0.92),
  ];
  const g = new THREE.LatheGeometry(pts, 24);
  g.rotateZ(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

export function buildCarModel(
  spec: CarSpec,
  custom?: Partial<CarCustomization>,
  options?: { enableSpotlights?: boolean }
): CarMeshRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  const profile = getProfile(spec);
  const paintColor = custom?.paintColor ?? spec.color;
  const rimColor = custom?.rimColor ?? (spec.id === 'myvi-king-gt' ? 0xe5e7eb : 0xd1d5db);
  const underglowColor = custom?.underglowColor ?? null;
  const enableSpots = options?.enableSpotlights !== false;
  const isMatte = paintColor === 0x27272a;

  // PBR Automotive Clearcoat Paint (moderate metalness keeps Pearl White/Red/Yellow crisp!)
  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: paintColor,
      metalness: isMatte ? 0.18 : 0.36,
      roughness: isMatte ? 0.48 : 0.18,
      clearcoat: isMatte ? 0.15 : 1.0,
      clearcoatRoughness: isMatte ? 0.35 : 0.07,
      envMapIntensity: isMatte ? 0.7 : 1.45,
    })
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x09111e,
      metalness: 0.12,
      roughness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.86,
      envMapIntensity: 1.85,
    })
  );
  const glossBlackMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x11141a,
      metalness: 0.25,
      roughness: 0.18,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.2,
    })
  );
  const matteBlackMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x14171e, roughness: 0.85, metalness: 0.08 })
  );
  const carbonMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: spec.accentColor,
      metalness: 0.32,
      roughness: 0.28,
      clearcoat: 0.65,
      envMapIntensity: 1.15,
    })
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.94, roughness: 0.12, envMapIntensity: 1.6 })
  );
  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fbff,
      emissive: new THREE.Color(0xeef6ff),
      emissiveIntensity: 0.7,
      roughness: 0.1,
    })
  );
  const drlMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xf0f9ff),
      emissiveIntensity: 1.8,
      roughness: 0.1,
    })
  );
  const taillightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: new THREE.Color(0xff1e1e),
      emissiveIntensity: 0.7,
      roughness: 0.18,
    })
  );
  const brakeStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: new THREE.Color(0xff1414),
      emissiveIntensity: 0.3,
      roughness: 0.2,
    })
  );
  const reverseLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.0,
      roughness: 0.2,
    })
  );
  const tireTex = createTireTexture();
  disposableTex.push(tireTex);
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({ map: tireTex, roughness: 0.82, metalness: 0.04 })
  );
  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.18, metalness: 0.88, envMapIntensity: 1.55 })
  );
  const rimBarrelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.4, metalness: 0.65 })
  );
  const rotorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.32, metalness: 0.88 })
  );
  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.bodyStyle === 'supercar' ? 0xfacc15 : spec.id === 'myvi-king-gt' ? 0xef4444 : 0xdc2626,
      roughness: 0.32,
      metalness: 0.42,
    })
  );
  const interiorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1b1e26, roughness: 0.9, metalness: 0.05 })
  );

  const w = spec.width;
  const hw = w * 0.5;
  const l = spec.length;
  const hl = l * 0.5;
  const frontAxleZ = (profile.frontAxleU - 0.5) * l;
  const rearAxleZ = (profile.rearAxleU - 0.5) * l;

  // 1. Sculpted 3D Lofted Coachwork Shell
  const { paintGeo, glassGeo, trimGeo } = buildSculptedCoachwork(spec, profile);
  const bodyMesh = new THREE.Mesh(trackGeo(paintGeo), paintMat);
  bodyMesh.castShadow = enableSpots;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  const glassMesh = new THREE.Mesh(trackGeo(glassGeo), glassMat);
  bodyGroup.add(glassMesh);

  const trimMesh = new THREE.Mesh(trackGeo(trimGeo), glossBlackMat);
  trimMesh.castShadow = enableSpots;
  bodyGroup.add(trimMesh);

  // 2. Dark Wheel-Well Arch Liners (so wheels sit inside real recessed dark arches!)
  const archLinerGeo = trackGeo(new THREE.CylinderGeometry(profile.wheelR + 0.048, profile.wheelR + 0.048, 0.32, 16));
  archLinerGeo.rotateZ(Math.PI / 2);
  for (const axZ of [frontAxleZ, rearAxleZ]) {
    for (const sx of [-1, 1]) {
      const liner = new THREE.Mesh(archLinerGeo, matteBlackMat);
      liner.position.set(sx * (hw - 0.24), profile.wheelR + 0.01, axZ);
      bodyGroup.add(liner);
    }
  }

  // 3. Subtle Interior Cabin Tub (dashboard cowl, RHD steering wheel, twin sport seats)
  const dashZ = (profile.hoodStartU - 0.55) * l;
  const dash = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.72, 0.28, 0.48)), interiorMat);
  dash.position.set(0, profile.beltFront - 0.08, dashZ);
  bodyGroup.add(dash);

  const seatGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.52, 0.22));
  const seatZ = (profile.bPillarU - 0.5) * l;
  for (const sx of [-0.36, 0.36]) {
    const seat = new THREE.Mesh(seatGeo, interiorMat);
    seat.position.set(sx, profile.beltFront - 0.02, seatZ);
    seat.rotation.x = -0.18;
    bodyGroup.add(seat);
  }
  // RHD Steering wheel (Malaysian cars!)
  const swRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.16, 0.026, 8, 16)), glossBlackMat);
  swRing.position.set(-0.36, profile.beltFront + 0.05, dashZ - 0.14);
  swRing.rotation.x = -0.45;
  bodyGroup.add(swRing);

  // 4. Shared Micro-Details (mirrors w/ LED repeaters, door handles, wipers, shark-fin, rain visors)
  const mirrorY = profile.beltFront + 0.04;
  const mirrorZ = (profile.hoodStartU - 0.55) * l;
  for (const sx of [-1, 1]) {
    // Black stalk
    const stalk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.06, 0.08)), glossBlackMat);
    stalk.position.set(sx * (hw * 0.96), mirrorY - 0.03, mirrorZ);
    bodyGroup.add(stalk);
    // Sculpted cap
    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.17, 0.10, 0.13)), paintMat);
    cap.position.set(sx * (hw * 1.03), mirrorY + 0.02, mirrorZ - 0.02);
    cap.rotation.y = sx * -0.18;
    bodyGroup.add(cap);
    // Thin LED side repeater
    const rep = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.022, 0.02)), drlMat);
    rep.position.set(sx * (hw * 1.04), mirrorY + 0.015, mirrorZ + 0.048);
    bodyGroup.add(rep);
  }

  // Door handles (matching 2-door or 4-door profile)
  const handlePositions =
    profile.doors === 4
      ? [
          { u: profile.bPillarU + 0.045, y: profile.beltFront - 0.08 },
          { u: profile.cPillarU + 0.035, y: profile.beltRear - 0.09 },
        ]
      : [{ u: profile.bPillarU + 0.01, y: profile.beltFront - 0.08 }];
  for (const hp of handlePositions) {
    for (const sx of [-1, 1]) {
      const handle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.035, 0.038, 0.16)), spec.id === 'myvi-king-gt' ? chromeMat : paintMat);
      handle.position.set(sx * (hw * 0.975), hp.y, (hp.u - 0.5) * l);
      bodyGroup.add(handle);
    }
  }

  // Twin windshield wipers sitting flush at base of raked windshield
  const wiperU = profile.hoodStartU - 0.015;
  const wiperZ = (wiperU - 0.5) * l;
  const wiperY = sampleRoofY(profile, wiperU) + 0.018;
  for (const wx of [-0.28, 0.14]) {
    const wiper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.018, 0.022)), matteBlackMat);
    wiper.position.set(wx, wiperY, wiperZ);
    wiper.rotation.z = 0.06;
    wiper.rotation.y = 0.06;
    bodyGroup.add(wiper);
  }

  // Roof shark-fin antenna
  const fin = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.042, 0.12, 4)), paintMat);
  fin.scale.set(0.65, 1, 1.9);
  fin.position.set(0, profile.roofHeight + 0.04, (profile.roofBackU + 0.06 - 0.5) * l);
  bodyGroup.add(fin);

  // High-mount 3rd brake LED strip (visible directly under roof spoiler edge!)
  const brakeBarZ = (profile.roofBackU - 0.5) * l - 0.055;
  const brakeBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.48, 0.036, 0.045)), brakeStripMat);
  brakeBar.position.set(0, profile.roofHeight - 0.055, brakeBarZ);
  bodyGroup.add(brakeBar);

  // 5. Malaysian License Plates (3D framed & cleanly flush in front of grilles!)
  const plateTex = createLicensePlateTexture(spec.plateText);
  disposableTex.push(plateTex);
  const plateMat = trackMat(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4 }));
  const plateGeo = trackGeo(new THREE.PlaneGeometry(0.54, 0.135));
  const plateFrameGeo = trackGeo(new THREE.BoxGeometry(0.57, 0.16, 0.026));

  const frontPlateY = spec.id === 'hyper-apex-v10' ? 0.30 : spec.id === 'myvi-king-gt' ? 0.42 : 0.38;
  const frontPlateZ = hl + 0.036;
  const fFrame = new THREE.Mesh(plateFrameGeo, glossBlackMat);
  fFrame.position.set(0, frontPlateY, frontPlateZ - 0.012);
  const fPlate = new THREE.Mesh(plateGeo, plateMat);
  fPlate.position.set(0, frontPlateY, frontPlateZ + 0.004);
  bodyGroup.add(fFrame, fPlate);

  const rearPlateY = spec.id === 'hyper-apex-v10' ? 0.38 : 0.56;
  const rearPlateZ = -hl - 0.022;
  const rFrame = new THREE.Mesh(plateFrameGeo, glossBlackMat);
  rFrame.position.set(0, rearPlateY, rearPlateZ + 0.012);
  const rPlate = new THREE.Mesh(plateGeo, plateMat);
  rPlate.position.set(0, rearPlateY, rearPlateZ - 0.004);
  rPlate.rotation.y = Math.PI;
  bodyGroup.add(rFrame, rPlate);

  // Helper: computes exact lofted surface X/Y at normalized station u so lamps sit 100% flush!
  const surfWidthAt = (u: number) =>
    hw * sampleWidthFactor(profile, u, frontAxleZ, rearAxleZ, (u - 0.5) * l, l);
  const surfRoofAt = (u: number) => sampleRoofY(profile, u);

  // 6. Bespoke Facelift Front/Rear Fascias, Lighting & Bodykits
  const headlightMeshes: THREE.Mesh[] = [];
  const exhaustOffsets: THREE.Vector3[] = [];

  if (spec.id === 'myvi-king-gt') {
    // === 3RD-GEN PERODUA MYVI M800 GEARUP (Flush Contour-Fitted Reference Match!) ===
    const frontU = 0.965;
    const frontW = surfWidthAt(frontU);
    const noseY = surfRoofAt(0.985);

    // Upper gloss-black grille bar flush across the nose + chrome oval emblem
    const upperGrille = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(frontW * 0.98, 0.115, 0.06)), glossBlackMat);
    upperGrille.position.set(0, noseY - 0.04, hl - 0.006);
    upperGrille.rotation.x = 0.12;
    bodyGroup.add(upperGrille);

    const emblemRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.052, 0.011, 8, 16)), chromeMat);
    emblemRing.scale.set(1.38, 0.88, 1);
    emblemRing.position.set(0, noseY - 0.04, hl + 0.032);
    bodyGroup.add(emblemRing);

    // Wide trapezoidal gloss-black lower grille (slats tucked behind PRK 6118 plate!)
    const lowerGrille = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(frontW * 1.12, 0.25, 0.05)), glossBlackMat);
    lowerGrille.position.set(0, 0.34, hl - 0.008);
    bodyGroup.add(lowerGrille);
    for (const sy of [0.26, 0.32, 0.48]) {
      const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(frontW * 1.04, 0.016, 0.02)), chromeMat);
      slat.position.set(0, sy, hl + 0.018);
      bodyGroup.add(slat);
    }

    // Flush boomerang/C-shaped gloss-black side bumper intakes + vertical LED DRL blades
    for (const sx of [-1, 1]) {
      const cheek = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.28, 0.09)), glossBlackMat);
      cheek.position.set(sx * (frontW * 0.72), 0.34, hl - 0.04);
      cheek.rotation.y = sx * -0.30;
      bodyGroup.add(cheek);

      const drlBlade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.030, 0.17, 0.03)), drlMat);
      drlBlade.position.set(sx * (frontW * 0.73), 0.34, hl + 0.006);
      drlBlade.rotation.y = sx * -0.30;
      drlBlade.rotation.z = sx * 0.14;
      bodyGroup.add(drlBlade);

      // Flush integrated dark-housing LED headlamp recessed cleanly into the front fascia corner!
      const hlZ = hl - 0.035;
      const hlY = noseY - 0.085;
      const housing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.095, 0.095)), glossBlackMat);
      housing.position.set(sx * (frontW * 0.59), hlY, hlZ);
      housing.rotation.y = sx * -0.28;
      housing.rotation.x = -0.04;
      bodyGroup.add(housing);

      const lens = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.25, 0.058, 0.035)), headlightMat);
      lens.position.set(sx * (frontW * 0.595), hlY - 0.004, hlZ + 0.042);
      lens.rotation.y = sx * -0.28;
      lens.rotation.x = -0.04;
      bodyGroup.add(lens);
      headlightMeshes.push(lens);

      const brow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.018, 0.025)), drlMat);
      brow.position.set(sx * (frontW * 0.59), hlY + 0.028, hlZ + 0.04);
      brow.rotation.y = sx * -0.28;
      brow.rotation.x = -0.04;
      bodyGroup.add(brow);
    }

    // Sleek flush two-tone GearUp front lip splitter
    const frontLip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(frontW * 1.72, 0.045, 0.16)), glossBlackMat);
    frontLip.position.set(0, 0.175, hl - 0.04);
    bodyGroup.add(frontLip);
    for (const sx of [-1, 1]) {
      const spat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.075, 0.16)), paintMat);
      spat.position.set(sx * (frontW * 0.84), 0.19, hl - 0.10);
      spat.rotation.y = sx * -0.24;
      bodyGroup.add(spat);
    }

    // Two-tone GearUp side skirts (black center blade + silver strip + smooth white spats)
    const skirtLen = (frontAxleZ - rearAxleZ) - profile.wheelR * 2.25;
    for (const sx of [-1, 1]) {
      const blade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.065, 0.08, skirtLen)), glossBlackMat);
      blade.position.set(sx * (hw * 0.96), 0.205, (frontAxleZ + rearAxleZ) * 0.5);
      bodyGroup.add(blade);
      const pin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.015, 0.018, skirtLen * 0.94)), chromeMat);
      pin.position.set(sx * (hw * 0.996), 0.22, (frontAxleZ + rearAxleZ) * 0.5);
      bodyGroup.add(pin);
      for (const ez of [frontAxleZ - profile.wheelR - 0.12, rearAxleZ + profile.wheelR + 0.12]) {
        const endCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.078, 0.10, 0.16)), paintMat);
        endCap.position.set(sx * (hw * 0.965), 0.215, ez);
        bodyGroup.add(endCap);
      }

      // Slim flush door window rain visors strictly spanning the roof-rail side glass
      const visorLen = (profile.windshieldTopU - profile.roofBackU - 0.08) * l;
      const visor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.042, visorLen)), glossBlackMat);
      visor.position.set(sx * (hw * profile.tumblehome + 0.018), profile.roofHeight - 0.065, ((profile.windshieldTopU + profile.roofBackU) * 0.5 - 0.5) * l);
      visor.rotation.z = sx * 0.36;
      bodyGroup.add(visor);
    }

    // Rear GearUp tailgate roof spoiler
    const spoiler = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.72, 0.065, 0.24)), paintMat);
    spoiler.position.set(0, profile.roofHeight - 0.005, (profile.roofBackU - 0.5) * l - 0.11);
    spoiler.rotation.x = 0.08;
    bodyGroup.add(spoiler);

    // Rear wrap-around L-shaped LED taillights + white reverse lenses + chrome emblem
    const rearW = surfWidthAt(0.04);
    for (const sx of [-1, 1]) {
      const tail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.16, 0.10)), taillightMat);
      tail.position.set(sx * (rearW * 0.68), 0.88, -hl + 0.04);
      tail.rotation.y = sx * 0.28;
      bodyGroup.add(tail);

      const rev = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.055, 0.035)), reverseLightMat);
      rev.position.set(sx * (rearW * 0.58), 0.84, -hl - 0.012);
      bodyGroup.add(rev);
    }
    const rEmblem = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.048, 0.010, 8, 16)), chromeMat);
    rEmblem.scale.set(1.38, 0.88, 1);
    rEmblem.position.set(0, 0.84, -hl - 0.016);
    bodyGroup.add(rEmblem);

    // Rear gloss-black diffuser + single chrome sports exhaust tip
    const rDiff = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(rearW * 1.38, 0.15, 0.12)), glossBlackMat);
    rDiff.position.set(0, 0.25, -hl + 0.02);
    bodyGroup.add(rDiff);
    const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.18, 12)), chromeMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0.42, 0.24, -hl - 0.04);
    bodyGroup.add(tip);
    exhaustOffsets.push(new THREE.Vector3(0.42, 0.24, -hl - 0.12));
  } else if (spec.id === 'horizon-gtr') {
    // === HORIZON GT-R R35 ===
    const fW = surfWidthAt(0.96);
    const fY = surfRoofAt(0.96);
    const vFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(fW * 0.86, 0.22, 0.06)), chromeMat);
    vFrame.position.set(0, 0.36, hl - 0.01);
    bodyGroup.add(vFrame);
    const vMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(fW * 0.78, 0.18, 0.07)), matteBlackMat);
    vMesh.position.set(0, 0.36, hl - 0.004);
    bodyGroup.add(vMesh);

    for (const sx of [-1, 1]) {
      // Flush swept GT-R headlights tucked strictly inside rounded nose corner
      const hlMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.072, 0.11)), headlightMat);
      hlMesh.position.set(sx * (fW * 0.65), fY - 0.045, hl - 0.08);
      hlMesh.rotation.y = sx * -0.40;
      hlMesh.rotation.x = 0.2;
      bodyGroup.add(hlMesh);
      headlightMeshes.push(hlMesh);

      const duct = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.022, 0.26)), matteBlackMat);
      duct.position.set(sx * 0.34, surfRoofAt(0.75) + 0.008, hl * 0.48);
      bodyGroup.add(duct);

      // Signature QUAD circular LED ring taillights!
      for (const ox of [-0.13, 0.13]) {
        const r = ox > 0 ? 0.082 : 0.066;
        const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(r, 0.02, 10, 18)), taillightMat);
        ring.position.set(sx * (hw * 0.54) + ox * sx, 0.74, -hl - 0.012);
        bodyGroup.add(ring);
      }

      for (const ox of [-0.11, 0.08]) {
        const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.2, 12)), chromeMat);
        tip.rotation.x = Math.PI / 2;
        tip.position.set(sx * 0.50 + ox * sx, 0.24, -hl - 0.03);
        bodyGroup.add(tip);
        exhaustOffsets.push(new THREE.Vector3(sx * 0.50 + ox * sx, 0.24, -hl - 0.12));
      }
    }

    const lip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(fW * 1.66, 0.045, 0.18)), carbonMat);
    lip.position.set(0, 0.16, hl - 0.03);
    bodyGroup.add(lip);
    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.90, 0.052, 0.28)), carbonMat);
    wing.position.set(0, 1.12, -hl + 0.24);
    bodyGroup.add(wing);
    for (const sx of [-0.44, 0.44]) {
      const strut = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.24, 0.16)), carbonMat);
      strut.position.set(sx, 0.98, -hl + 0.24);
      bodyGroup.add(strut);
    }
    const rDiff = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.78, 0.15, 0.12)), carbonMat);
    rDiff.position.set(0, 0.25, -hl + 0.02);
    bodyGroup.add(rDiff);
  } else if (spec.id === 'touge-type-r') {
    // === TOUGE TYPE-R FL5 ===
    const fW = surfWidthAt(0.96);
    const fY = surfRoofAt(0.96);
    const grille = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(fW * 1.16, 0.22, 0.06)), matteBlackMat);
    grille.position.set(0, 0.34, hl - 0.01);
    bodyGroup.add(grille);
    const redBadge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.10, 0.075, 0.025)), caliperMat);
    redBadge.position.set(0, fY - 0.02, hl + 0.012);
    bodyGroup.add(redBadge);

    for (const sx of [-1, 1]) {
      const hlMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.065, 0.10)), headlightMat);
      hlMesh.position.set(sx * (fW * 0.64), fY - 0.045, hl - 0.07);
      hlMesh.rotation.y = sx * -0.36;
      hlMesh.rotation.x = 0.2;
      bodyGroup.add(hlMesh);
      headlightMeshes.push(hlMesh);

      const gill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.025, 0.24, 0.09)), glossBlackMat);
      gill.position.set(sx * (hw * 0.99), 0.54, frontAxleZ - profile.wheelR - 0.12);
      bodyGroup.add(gill);
    }

    const lightBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.80, 0.07, 0.06)), taillightMat);
    lightBar.position.set(0, 0.78, -hl + 0.005);
    bodyGroup.add(lightBar);

    for (const [ex, r] of [[-0.14, 0.042], [0, 0.054], [0.14, 0.042]]) {
      const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r, r, 0.2, 12)), chromeMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(ex, 0.23, -hl - 0.03);
      bodyGroup.add(tip);
      exhaustOffsets.push(new THREE.Vector3(ex, 0.23, -hl - 0.12));
    }

    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.88, 0.052, 0.26)), glossBlackMat);
    wing.position.set(0, 1.13, -hl + 0.24);
    bodyGroup.add(wing);
    for (const sx of [-0.40, 0.40]) {
      const strut = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.24, 0.15)), matteBlackMat);
      strut.position.set(sx, 1.00, -hl + 0.24);
      bodyGroup.add(strut);
    }
    const rDiff = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.80, 0.15, 0.12)), glossBlackMat);
    rDiff.position.set(0, 0.25, -hl + 0.02);
    bodyGroup.add(rDiff);
  } else if (spec.id === 'hyper-apex-v10') {
    // === HYPER APEX V10 SUPERCAR ===
    const fW = surfWidthAt(0.95);
    const fY = surfRoofAt(0.95);
    for (const sx of [-1, 1]) {
      const hlMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.30, 0.055, 0.15)), headlightMat);
      hlMesh.position.set(sx * (fW * 0.64), fY - 0.035, hl - 0.13);
      hlMesh.rotation.y = sx * -0.42;
      hlMesh.rotation.x = 0.22;
      bodyGroup.add(hlMesh);
      headlightMeshes.push(hlMesh);

      const scoop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.30, 0.68)), glossBlackMat);
      scoop.position.set(sx * (hw * 0.94), 0.52, -0.35);
      bodyGroup.add(scoop);

      // High-mount wide hexagonal exhausts clear of the PUTRA 10 rear plate!
      const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.2, 6)), chromeMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(sx * 0.42, 0.54, -hl - 0.02);
      bodyGroup.add(tip);
      exhaustOffsets.push(new THREE.Vector3(sx * 0.42, 0.54, -hl - 0.12));
    }

    for (let k = 0; k < 5; k++) {
      const louver = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.44, 0.028, 0.085)), matteBlackMat);
      louver.position.set(0, 0.88 - k * 0.025, -hl * 0.32 - k * 0.16);
      louver.rotation.x = -0.15;
      bodyGroup.add(louver);
    }

    const tailBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.84, 0.055, 0.06)), taillightMat);
    tailBar.position.set(0, 0.62, -hl + 0.005);
    bodyGroup.add(tailBar);
    const rDiff = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.84, 0.18, 0.14)), carbonMat);
    rDiff.position.set(0, 0.22, -hl + 0.02);
    bodyGroup.add(rDiff);
    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.92, 0.048, 0.30)), carbonMat);
    wing.position.set(0, 1.06, -hl + 0.20);
    bodyGroup.add(wing);
  } else if (spec.id === 'saga-street-turbo') {
    // === SAGA BLM TURBO DRIFT SEDAN ===
    const fW = surfWidthAt(0.96);
    const fY = surfRoofAt(0.96);
    const mouth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(fW * 1.08, 0.22, 0.06)), matteBlackMat);
    mouth.position.set(0, 0.31, hl - 0.01);
    bodyGroup.add(mouth);
    const fmic = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(fW * 0.88, 0.15, 0.04)), chromeMat);
    fmic.position.set(0, 0.31, hl + 0.008);
    bodyGroup.add(fmic);

    const upperRed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(fW * 0.90, 0.026, 0.03)), caliperMat);
    upperRed.position.set(0, fY - 0.02, hl + 0.014);
    bodyGroup.add(upperRed);

    for (const sx of [-1, 1]) {
      const hlMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.078, 0.065)), headlightMat);
      hlMesh.position.set(sx * (fW * 0.56), fY - 0.07, hl - 0.028);
      hlMesh.rotation.y = sx * -0.26;
      hlMesh.rotation.x = -0.04;
      bodyGroup.add(hlMesh);
      headlightMeshes.push(hlMesh);

      const tail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.12, 0.07)), taillightMat);
      tail.position.set(sx * (hw * 0.58), 0.72, -hl + 0.01);
      bodyGroup.add(tail);
    }

    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.84, 0.052, 0.24)), carbonMat);
    wing.position.set(0, 1.12, -hl + 0.22);
    bodyGroup.add(wing);

    const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.064, 0.064, 0.24, 12)), chromeMat);
    tip.rotation.x = Math.PI / 2;
    tip.rotation.z = -0.18;
    tip.position.set(0.46, 0.24, -hl - 0.05);
    bodyGroup.add(tip);
    exhaustOffsets.push(new THREE.Vector3(0.46, 0.24, -hl - 0.14));
  } else {
    // === SATRIA NEO R3 HOT HATCH ===
    const fW = surfWidthAt(0.96);
    const fY = surfRoofAt(0.96);
    const meshGrille = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(fW * 1.08, 0.20, 0.06)), matteBlackMat);
    meshGrille.position.set(0, 0.33, hl - 0.01);
    bodyGroup.add(meshGrille);
    const hoodScoop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.34, 0.048, 0.32)), carbonMat);
    hoodScoop.position.set(0, surfRoofAt(0.80) + 0.008, hl * 0.45);
    bodyGroup.add(hoodScoop);

    for (const sx of [-1, 1]) {
      const hlMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.074, 0.065)), headlightMat);
      hlMesh.position.set(sx * (fW * 0.56), fY - 0.07, hl - 0.028);
      hlMesh.rotation.y = sx * -0.26;
      hlMesh.rotation.x = -0.04;
      bodyGroup.add(hlMesh);
      headlightMeshes.push(hlMesh);

      const fog = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.045, 12)), drlMat);
      fog.rotation.x = Math.PI / 2;
      fog.position.set(sx * (fW * 0.72), 0.32, hl - 0.005);
      bodyGroup.add(fog);

      const tail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.34, 0.13, 0.075)), taillightMat);
      tail.position.set(sx * (hw * 0.60), 0.78, -hl + 0.02);
      bodyGroup.add(tail);
    }

    const r3Wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.80, 0.065, 0.26)), carbonMat);
    r3Wing.position.set(0, profile.roofHeight - 0.01, (profile.roofBackU - 0.5) * l - 0.13);
    r3Wing.rotation.x = 0.16;
    bodyGroup.add(r3Wing);

    for (const ex of [-0.14, 0.14]) {
      const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.18, 12)), chromeMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(ex, 0.24, -hl - 0.03);
      bodyGroup.add(tip);
      exhaustOffsets.push(new THREE.Vector3(ex, 0.24, -hl - 0.12));
    }
  }

  // 7. Ground Ambient-Occlusion Contact Shadow (keeps car solidly planted!)
  const aoTex = createContactShadowTexture();
  disposableTex.push(aoTex);
  const aoMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  const aoMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w + 0.52, l + 0.68)), aoMat);
  aoMesh.rotation.x = -Math.PI / 2;
  aoMesh.position.y = 0.03;
  root.add(aoMesh);

  // Optional Neon Underglow plane hugging the ground
  let underglowMesh: THREE.Mesh | null = null;
  if (underglowColor !== null) {
    const ugTex = createUnderglowTexture(underglowColor);
    disposableTex.push(ugTex);
    const ugMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: ugTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    underglowMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w + 1.1, l + 1.3)), ugMat);
    underglowMesh.rotation.x = -Math.PI / 2;
    underglowMesh.position.y = 0.06;
    root.add(underglowMesh);
  }

  // 8. Working Headlights (SpotLights only created on player car; hidden during daytime!)
  const headlights: THREE.SpotLight[] = [];
  if (enableSpots) {
    for (const sx of [-0.56, 0.56]) {
      const spot = new THREE.SpotLight(0xfff4d9, 0, 95, Math.PI * 0.24, 0.55, 1.3);
      spot.position.set(sx, 0.68, hl);
      spot.target.position.set(sx * 1.4, -0.4, hl + 26);
      spot.visible = false;
      root.add(spot);
      root.add(spot.target);
      headlights.push(spot);
    }
  }

  // 9. Realistic Rounded-Shoulder Tires, Ventilated Brake Rotors, Calipers & Outward-Facing Alloy Rims
  const wheelR = profile.wheelR;
  const wheelW = spec.bodyStyle === 'supercar' ? 0.30 : 0.24;
  const tireGeo = trackGeo(buildTireGeometry(wheelR, wheelW));
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(wheelR * 0.68, wheelR * 0.68, wheelW * 0.9, 20));
  barrelGeo.rotateZ(Math.PI / 2);
  const rotorGeo = trackGeo(new THREE.CylinderGeometry(wheelR * 0.51, wheelR * 0.51, 0.04, 18));
  rotorGeo.rotateZ(Math.PI / 2);
  const hubGeo = trackGeo(new THREE.CylinderGeometry(wheelR * 0.16, wheelR * 0.18, 0.06, 12));
  hubGeo.rotateZ(Math.PI / 2);
  const spokeWideGeo = trackGeo(new THREE.BoxGeometry(0.038, wheelR * 0.62, 0.056));
  const caliperGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.20, 0.13));

  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const rearWheelOffsets: THREE.Vector3[] = [];
  const trackHalf = hw - wheelW * 0.52;

  const wheelDefs: Array<{ x: number; z: number; front: boolean }> = [
    { x: -trackHalf, z: frontAxleZ, front: true },
    { x: trackHalf, z: frontAxleZ, front: true },
    { x: -trackHalf, z: rearAxleZ, front: false },
    { x: trackHalf, z: rearAxleZ, front: false },
  ];

  for (const wd of wheelDefs) {
    const sideSign = wd.x >= 0 ? 1 : -1;
    const pivot = new THREE.Group();
    pivot.position.set(wd.x, wheelR, wd.z);

    // Non-spinning brake caliper mounted to steering knuckle
    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(sideSign * (wheelW * 0.12), 0.06, wd.front ? -0.11 : 0.11);
    pivot.add(caliper);

    const wheelMesh = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = enableSpots;
    const barrel = new THREE.Mesh(barrelGeo, rimBarrelMat);
    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = sideSign * (wheelW * 0.06);

    const faceX = sideSign * (wheelW * 0.44);
    const hub = new THREE.Mesh(hubGeo, rimMat);
    hub.position.x = faceX;
    // Crisp machined outer alloy rim lip ring so wheels read super sharp!
    const lipRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelR * 0.66, 0.016, 8, 24)), rimMat);
    lipRing.rotation.y = Math.PI / 2;
    lipRing.position.x = faceX;
    wheelMesh.add(tire, barrel, rotor, hub, lipRing);

    // Outward-facing sculpted alloy spoke design (pulled clearly proud of dark barrel)
    if (profile.wheelStyle === 'twin5') {
      const thinSpoke = trackGeo(new THREE.BoxGeometry(0.028, wheelR * 0.56, 0.024));
      for (let i = 0; i < 5; i++) {
        const baseAng = (i * Math.PI * 2) / 5;
        for (const spread of [-0.13, 0.13]) {
          const ang = baseAng + spread;
          const spoke = new THREE.Mesh(thinSpoke, rimMat);
          spoke.position.set(faceX, Math.cos(ang) * wheelR * 0.36, Math.sin(ang) * wheelR * 0.36);
          spoke.rotation.x = ang - spread * 0.45;
          wheelMesh.add(spoke);
        }
      }
    } else if (profile.wheelStyle === 'turbine') {
      const turbSpoke = trackGeo(new THREE.BoxGeometry(0.028, wheelR * 0.56, 0.026));
      for (let i = 0; i < 10; i++) {
        const ang = (i * Math.PI * 2) / 10;
        const spoke = new THREE.Mesh(turbSpoke, rimMat);
        spoke.position.set(faceX, Math.cos(ang) * wheelR * 0.36, Math.sin(ang) * wheelR * 0.36);
        spoke.rotation.x = ang + 0.25;
        wheelMesh.add(spoke);
      }
    } else {
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI * 2) / 6;
        const spoke = new THREE.Mesh(spokeWideGeo, rimMat);
        spoke.position.set(faceX, Math.cos(ang) * wheelR * 0.36, Math.sin(ang) * wheelR * 0.36);
        spoke.rotation.x = ang;
        wheelMesh.add(spoke);
      }
    }

    pivot.add(wheelMesh);
    root.add(pivot);
    wheels.push(wheelMesh);
    if (wd.front) {
      frontWheelPivots.push(pivot);
    } else {
      rearWheelOffsets.push(new THREE.Vector3(wd.x, 0.08, wd.z));
    }
  }

  return {
    root,
    bodyGroup,
    wheels,
    frontWheelPivots,
    headlights,
    headlightMeshes,
    taillightMat,
    headlightMat,
    exhaustOffsets,
    rearWheelOffsets,
    setLights(headlightsOn: boolean, braking: boolean, reversing: boolean) {
      for (const spot of headlights) {
        spot.visible = headlightsOn;
        spot.intensity = headlightsOn ? 22 : 0;
      }
      headlightMat.emissiveIntensity = headlightsOn ? 3.2 : 0.6;
      drlMat.emissiveIntensity = headlightsOn ? 2.4 : 1.4;
      if (underglowMesh) {
        (underglowMesh.material as THREE.MeshBasicMaterial).opacity = headlightsOn ? 0.92 : 0.5;
      }
      if (braking) {
        taillightMat.emissive.setHex(0xff1414);
        taillightMat.emissiveIntensity = 3.8;
        brakeStripMat.emissiveIntensity = 3.6;
        reverseLightMat.emissiveIntensity = 0.0;
      } else if (reversing) {
        taillightMat.emissive.setHex(0xe11d48);
        taillightMat.emissiveIntensity = headlightsOn ? 1.8 : 0.5;
        brakeStripMat.emissiveIntensity = 0.2;
        reverseLightMat.emissiveIntensity = 2.8;
      } else {
        taillightMat.emissive.setHex(0xe11d48);
        taillightMat.emissiveIntensity = headlightsOn ? 1.9 : 0.5;
        brakeStripMat.emissiveIntensity = headlightsOn ? 0.5 : 0.12;
        reverseLightMat.emissiveIntensity = 0.0;
      }
    },
    dispose() {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTex.forEach((t) => t.dispose());
    },
  };
}
