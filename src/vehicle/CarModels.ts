import * as THREE from 'three';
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

  const paintColor = custom?.paintColor ?? spec.color;
  const rimColor = custom?.rimColor ?? 0xd1d5db;
  const underglowColor = custom?.underglowColor ?? null;
  const enableSpots = options?.enableSpotlights !== false;

  const paintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: paintColor,
      metalness: paintColor === 0x27272a ? 0.25 : 0.68,
      roughness: paintColor === 0x27272a ? 0.52 : 0.22,
    })
  );
  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.accentColor,
      metalness: 0.35,
      roughness: 0.42,
    })
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.9,
      roughness: 0.08,
    })
  );
  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xeef6ff),
      emissiveIntensity: 0.6,
      roughness: 0.1,
    })
  );
  const taillightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: new THREE.Color(0xff2020),
      emissiveIntensity: 0.7,
      roughness: 0.2,
    })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.88, metalness: 0.05 })
  );
  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.22, metalness: 0.86 })
  );
  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.bodyStyle === 'supercar' ? 0xfacc15 : 0xdc2626,
      roughness: 0.35,
      metalness: 0.4,
    })
  );
  const grilleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.75, metalness: 0.3 })
  );

  const w = spec.width;
  const l = spec.length;
  const h = spec.height;

  // Lower chassis skirt
  const skirt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.28, l)), carbonMat);
  skirt.position.set(0, 0.42, 0);
  skirt.castShadow = enableSpots;
  bodyGroup.add(skirt);

  // Main painted body
  const mainBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w - 0.04, 0.46, l - 0.08)), paintMat);
  mainBody.position.set(0, 0.68, 0);
  mainBody.castShadow = enableSpots;
  mainBody.receiveShadow = true;
  bodyGroup.add(mainBody);

  // Sculpted hood / front nose taper
  const nose = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(w - 0.14, 0.22, l * 0.34)),
    spec.bodyStyle === 'hatch' ? paintMat : paintMat
  );
  nose.position.set(0, 0.86, l * 0.25);
  nose.rotation.x = 0.09;
  nose.castShadow = enableSpots;
  bodyGroup.add(nose);

  // Front grille + intercooler detail
  const grille = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.6, 0.22, 0.08)), grilleMat);
  grille.position.set(0, 0.46, l * 0.49);
  bodyGroup.add(grille);

  // Cabin greenhouse tailored per body style (4 distinct profiles)
  const cabinLen =
    spec.bodyStyle === 'hatch'
      ? l * 0.58
      : spec.bodyStyle === 'sedan'
        ? l * 0.52
        : spec.bodyStyle === 'supercar'
          ? l * 0.44
          : l * 0.48;
  const cabinZ =
    spec.bodyStyle === 'hatch'
      ? -l * 0.15
      : spec.bodyStyle === 'sedan'
        ? -0.08
        : spec.bodyStyle === 'supercar'
          ? 0.05
          : -0.18;
  const cabinH = Math.max(0.36, h - 0.86);
  const cabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.79, cabinH, cabinLen)), glassMat);
  cabin.position.set(0, 0.88 + cabinH * 0.5, cabinZ);
  cabin.castShadow = enableSpots;
  bodyGroup.add(cabin);

  // Painted roof cap
  const roof = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(w * 0.75, 0.08, cabinLen * 0.78)),
    spec.bodyStyle === 'supercar' ? carbonMat : paintMat
  );
  roof.position.set(0, 0.9 + cabinH, cabinZ - 0.04);
  roof.castShadow = enableSpots;
  bodyGroup.add(roof);

  // Rear deck & wings per body style
  if (spec.bodyStyle === 'sedan') {
    const trunk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w - 0.12, 0.18, l * 0.22)), paintMat);
    trunk.position.set(0, 0.92, -l * 0.36);
    bodyGroup.add(trunk);

    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.88, 0.06, 0.28)), carbonMat);
    wing.position.set(0, 1.15, -l * 0.44);
    bodyGroup.add(wing);
    for (const sx of [-0.42, 0.42]) {
      const strut = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.22, 0.16)), carbonMat);
      strut.position.set(sx, 1.03, -l * 0.43);
      bodyGroup.add(strut);
    }
  } else if (spec.bodyStyle === 'coupe' || spec.bodyStyle === 'supercar') {
    const wingY = spec.bodyStyle === 'supercar' ? 1.12 : 1.18;
    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.94, 0.07, 0.34)), carbonMat);
    wing.position.set(0, wingY, -l * 0.44);
    wing.castShadow = enableSpots;
    bodyGroup.add(wing);

    for (const sx of [-0.46, 0.46]) {
      const strut = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.28, 0.2)), carbonMat);
      strut.position.set(sx, wingY - 0.15, -l * 0.43);
      bodyGroup.add(strut);
    }
  } else {
    const lip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.76, 0.1, 0.26)), carbonMat);
    lip.position.set(0, 0.92 + cabinH, -l * 0.43);
    bodyGroup.add(lip);
  }

  // Front splitter & rear diffuser
  const splitter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.06, 0.06, 0.32)), carbonMat);
  splitter.position.set(0, 0.26, l * 0.48);
  bodyGroup.add(splitter);
  const diffuser = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.82, 0.14, 0.18)), carbonMat);
  diffuser.position.set(0, 0.29, -l * 0.48);
  bodyGroup.add(diffuser);

  // Side mirrors
  for (const sx of [-1, 1]) {
    const mirror = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.1, 0.14)), paintMat);
    mirror.position.set(sx * (w * 0.5 + 0.06), 0.94, l * 0.12);
    bodyGroup.add(mirror);
  }

  // Malaysian license plates (front & rear)
  const plateTex = createLicensePlateTexture(spec.plateText);
  disposableTex.push(plateTex);
  const plateMat = trackMat(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.45 }));
  const plateGeo = trackGeo(new THREE.PlaneGeometry(0.56, 0.14));
  const fPlate = new THREE.Mesh(plateGeo, plateMat);
  fPlate.position.set(0, 0.45, l * 0.506);
  bodyGroup.add(fPlate);
  const rPlate = new THREE.Mesh(plateGeo, plateMat);
  rPlate.position.set(0, 0.52, -l * 0.496);
  rPlate.rotation.y = Math.PI;
  bodyGroup.add(rPlate);

  // Headlights (+Z is forward)
  const headlightMeshes: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.12, 0.08)), headlightMat);
    hl.position.set(sx * (w * 0.32), 0.72, l * 0.485);
    bodyGroup.add(hl);
    headlightMeshes.push(hl);
  }

  // Taillight bar / signature rings
  if (spec.bodyStyle === 'coupe') {
    for (const sx of [-1, 1]) {
      for (const ox of [-0.15, 0.15]) {
        const ring = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 12)), taillightMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(sx * (w * 0.32) + ox, 0.74, -l * 0.485);
        bodyGroup.add(ring);
      }
    }
  } else {
    const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.84, 0.11, 0.08)), taillightMat);
    bar.position.set(0, 0.74, -l * 0.485);
    bodyGroup.add(bar);
  }

  // Dual exhaust tips
  const exhaustMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.9, roughness: 0.25 })
  );
  const exhaustOffsets: THREE.Vector3[] = [];
  for (const sx of [-0.36, 0.36]) {
    const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.18, 10)), exhaustMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(sx, 0.34, -l * 0.5);
    bodyGroup.add(tip);
    exhaustOffsets.push(new THREE.Vector3(sx, 0.34, -l * 0.52));
  }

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
    underglowMesh.position.y = 0.08;
    root.add(underglowMesh);
  }

  // Working headlights (SpotLights only created on player car; hidden during daytime!)
  const headlights: THREE.SpotLight[] = [];
  if (enableSpots) {
    for (const sx of [-0.58, 0.58]) {
      const spot = new THREE.SpotLight(0xfff4d9, 0, 95, Math.PI * 0.24, 0.55, 1.3);
      spot.position.set(sx, 0.76, l * 0.48);
      spot.target.position.set(sx * 1.4, -0.4, l * 0.48 + 26);
      spot.visible = false;
      root.add(spot);
      root.add(spot.target);
      headlights.push(spot);
    }
  }

  // 4 separate wheels with 5-spoke alloys + brake calipers
  const wheelR = 0.35;
  const wheelW = 0.28;
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 18));
  wheelGeo.rotateZ(Math.PI / 2);
  const rimBarrelGeo = trackGeo(new THREE.CylinderGeometry(wheelR * 0.64, wheelR * 0.64, wheelW + 0.02, 10));
  rimBarrelGeo.rotateZ(Math.PI / 2);
  const spokeGeo = trackGeo(new THREE.BoxGeometry(wheelW + 0.04, wheelR * 1.12, 0.07));
  const caliperGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.22, 0.16));

  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const rearWheelOffsets: THREE.Vector3[] = [];

  const trackHalf = w * 0.5 - 0.06;
  const frontZ = l * 0.31;
  const rearZ = -l * 0.31;

  const wheelDefs: Array<{ x: number; z: number; front: boolean }> = [
    { x: -trackHalf, z: frontZ, front: true },
    { x: trackHalf, z: frontZ, front: true },
    { x: -trackHalf, z: rearZ, front: false },
    { x: trackHalf, z: rearZ, front: false },
  ];

  for (const wd of wheelDefs) {
    const pivot = new THREE.Group();
    pivot.position.set(wd.x, wheelR, wd.z);

    // Non-spinning brake caliper tucked behind rim
    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(wd.x > 0 ? 0.05 : -0.05, 0.08, 0.12);
    pivot.add(caliper);

    const wheelMesh = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.castShadow = enableSpots;
    const rim = new THREE.Mesh(rimBarrelGeo, rimMat);
    wheelMesh.add(tire, rim);

    // 5-spoke star alloy look
    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (s * Math.PI) / 3;
      wheelMesh.add(spoke);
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
      headlightMat.emissiveIntensity = headlightsOn ? 3.2 : 0.4;
      if (underglowMesh) {
        (underglowMesh.material as THREE.MeshBasicMaterial).opacity = headlightsOn ? 0.92 : 0.5;
      }
      if (braking) {
        taillightMat.emissive.setHex(0xff1414);
        taillightMat.emissiveIntensity = 3.8;
      } else if (reversing) {
        taillightMat.emissive.setHex(0xf8fafc);
        taillightMat.emissiveIntensity = 2.4;
      } else {
        taillightMat.emissive.setHex(0xe11d48);
        taillightMat.emissiveIntensity = headlightsOn ? 1.8 : 0.45;
      }
    },
    dispose() {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTex.forEach((t) => t.dispose());
    },
  };
}
