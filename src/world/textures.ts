import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function addNoise(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number, seed = 42): void {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * strength;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  return tex;
}

export interface RoadTextureSet {
  motorway: THREE.CanvasTexture;
  primary: THREE.CanvasTexture;
  secondary: THREE.CanvasTexture;
  residential: THREE.CanvasTexture;
  service: THREE.CanvasTexture;
}

export interface FacadeTexturePair {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export function createRoadTextures(): RoadTextureSet {
  const makeRoad = (
    bg: string,
    lanes: number,
    leftEdge: string,
    rightEdge: string,
    centerColor: string,
    dashedCenter: boolean,
    noiseStrength: number,
    curbEdge: boolean,
    catsEyes: boolean
  ) => {
    const w = 1024;
    const h = 1024;
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle aggregate dark/light patching
    for (let i = 0; i < 60; i++) {
      const px = ((i * 197) % w);
      const py = ((i * 311) % h);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.045)';
      ctx.fillRect(px, py, 90, 140);
    }

    // Dual wheel-track wear sheen per lane
    const trackCount = Math.max(1, lanes);
    for (let i = 0; i < trackCount; i++) {
      const cx = ((i + 0.5) / trackCount) * w;
      for (const off of [-w / (trackCount * 4.4), w / (trackCount * 4.4)]) {
        const g = ctx.createLinearGradient(cx + off - 36, 0, cx + off + 36, 0);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.5, 'rgba(0,0,0,0.22)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx + off - 36, 0, 72, h);
      }
    }

    addNoise(ctx, w, h, noiseStrength, lanes * 131 + 17);

    // Subtle concrete gutter strips at edges
    if (curbEdge) {
      ctx.fillStyle = '#5f6670';
      ctx.fillRect(0, 0, 26, h);
      ctx.fillRect(w - 26, 0, 26, h);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(26, 0, 6, h);
      ctx.fillRect(w - 32, 0, 6, h);
    }

    // Shoulder / median edge lines
    const edgeInset = curbEdge ? 42 : 28;
    ctx.fillStyle = leftEdge;
    ctx.fillRect(edgeInset, 0, 16, h);
    ctx.fillStyle = rightEdge;
    ctx.fillRect(w - edgeInset - 16, 0, 16, h);

    // Lane dividers
    for (let i = 1; i < lanes; i++) {
      const x = (i / lanes) * w;
      const isCenter = i === Math.floor(lanes / 2) && lanes % 2 === 0;
      if (isCenter && !dashedCenter) {
        ctx.fillStyle = centerColor;
        ctx.fillRect(x - 14, 0, 10, h);
        ctx.fillRect(x + 4, 0, 10, h);
      } else {
        ctx.fillStyle = isCenter ? centerColor : 'rgba(244,247,252,0.92)';
        for (let y = 24; y < h; y += 160) {
          ctx.fillRect(x - 6, y, 12, 86);
        }
        // Reflective Malaysian cat's-eye studs
        if (catsEyes) {
          ctx.fillStyle = '#fde68a';
          for (let y = 132; y < h; y += 160) {
            ctx.fillRect(x - 5, y, 10, 10);
          }
        }
      }
    }

    return finalizeTexture(c, 1, 1, true);
  };

  return {
    // E11 LDP: 3 one-way lanes, crisp white outer left shoulder & yellow right median line
    motorway: makeRoad('#23272f', 3, '#f8fafc', '#f5b82e', '#f8fafc', true, 16, false, true),
    // Persiaran Puchong Jaya: 2-lane arterial with double yellow center & concrete gutters
    primary: makeRoad('#292e37', 2, 'rgba(240,244,248,0.88)', 'rgba(240,244,248,0.88)', '#f0b429', false, 18, true, true),
    // Jalan Kenari & district roads
    secondary: makeRoad('#30353f', 2, 'rgba(226,232,240,0.68)', 'rgba(226,232,240,0.68)', 'rgba(248,250,252,0.88)', true, 20, true, false),
    // Residential streets
    residential: makeRoad('#3a3f48', 1, 'rgba(203,213,225,0.28)', 'rgba(203,213,225,0.28)', 'rgba(226,232,240,0.45)', true, 22, true, false),
    // Service / access roads
    service: makeRoad('#454a53', 1, 'rgba(180,185,190,0.18)', 'rgba(180,185,190,0.18)', 'rgba(180,185,190,0.1)', true, 24, false, false),
  };
}

export function createRoofTilesTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);
  // Warm Malaysian terracotta-brown corrugated roof tiles
  ctx.fillStyle = '#7c3f2e';
  ctx.fillRect(0, 0, w, h);

  const rowH = 16;
  const colW = 16;
  for (let r = 0; r < h / rowH; r++) {
    const y = r * rowH;
    const g = ctx.createLinearGradient(0, y, 0, y + rowH);
    g.addColorStop(0, '#9a4f38');
    g.addColorStop(0.7, '#753928');
    g.addColorStop(1, '#4a2117');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, w, rowH);

    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let x = (r % 2) * (colW / 2); x < w; x += colW) {
      ctx.fillRect(x, y, 2, rowH);
    }
  }
  addNoise(ctx, w, h, 12, 303);
  return finalizeTexture(c, 1, 1, true);
}

export function createConcreteRoofTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#6f7782';
  ctx.fillRect(0, 0, w, h);

  // Concrete membrane panel grid
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.25)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= w; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(w, i);
    ctx.stroke();
  }

  // Subtle rooftop mechanical / gravel patches
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fillRect(20, 20, 88, 64);
  ctx.fillRect(140, 132, 92, 76);

  addNoise(ctx, w, h, 16, 404);
  return finalizeTexture(c, 1, 1, true);
}

export function createJerseyBarrierTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#aeb5be';
  ctx.fillRect(0, 0, w, h);

  // Concrete panel joint
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(126, 0, 4, h);

  // Subtle dirt gradient along bottom
  const g = ctx.createLinearGradient(0, h * 0.5, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(40,42,46,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, h * 0.5, w, h * 0.5);

  // Crisp Malaysian yellow/black hazard reflector strip along upper ridge
  for (let x = 0; x < w; x += 32) {
    ctx.fillStyle = (x / 32) % 2 === 0 ? '#facc15' : '#1e293b';
    ctx.fillRect(x, 10, 32, 12);
  }
  addNoise(ctx, w, h, 14, 606);
  return finalizeTexture(c, 1, 1, true);
}

export function createShophouseTextures(): FacadeTexturePair {
  const w = 512;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const [ec, ectx] = makeCanvas(w, h);

  ctx.fillStyle = '#dfd5c6';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const bayColors = ['#e8dfd0', '#d8c9b4', '#cfdbe2', '#e5d1c5', '#d7e0cf', '#e0d5df'];
  const awningColors = ['#d93829', '#1d6cc2', '#178a5c', '#e67e22', '#8e24aa', '#0d7377'];
  const signColors = ['#facc15', '#38bdf8', '#fb7185', '#4ade80', '#fb923c', '#f8fafc'];

  const bays = 4;
  const bayW = w / bays;
  for (let b = 0; b < bays; b++) {
    const bx = b * bayW;
    ctx.fillStyle = bayColors[b % bayColors.length];
    ctx.fillRect(bx, 0, bayW, h);

    // Deeper pilaster column shading
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(bx, 0, 7, h);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(bx + 7, 0, 3, h);

    // 3 upper floors with recessed casement windows & AC boxes
    for (let floor = 0; floor < 3; floor++) {
      const fy = 36 + floor * 110;
      // Floor slab cornice band
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(bx + 4, fy + 64, bayW - 8, 5);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(bx + 4, fy + 69, bayW - 8, 8);

      for (let wi = 0; wi < 2; wi++) {
        const wx = bx + 18 + wi * 50;
        const lit = (b * 7 + floor * 3 + wi) % 3 !== 0;
        ctx.fillStyle = lit ? '#365570' : '#22303c';
        ctx.fillRect(wx, fy, 36, 56);
        // Window mullion & frame
        ctx.strokeStyle = '#f3f1ec';
        ctx.lineWidth = 3;
        ctx.strokeRect(wx, fy, 36, 56);
        ctx.fillStyle = '#f3f1ec';
        ctx.fillRect(wx + 17, fy, 2, 56);

        if (lit) {
          ectx.fillStyle = floor === 0 ? '#ffe09e' : '#ffd285';
          ectx.fillRect(wx + 3, fy + 3, 13, 50);
          ectx.fillRect(wx + 20, fy + 3, 13, 50);
        }
      }

      // Small outdoor AC unit on alternate floors
      if ((b + floor) % 2 === 0) {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(bx + bayW - 24, fy + 44, 16, 14);
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.arc(bx + bayW - 18, fy + 51, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Ground floor Malaysian glowing signboard & awning
    const signY = h - 140;
    ctx.fillStyle = signColors[b % signColors.length];
    ctx.fillRect(bx + 6, signY, bayW - 12, 26);
    ctx.fillStyle = '#111827';
    ctx.fillRect(bx + 18, signY + 8, bayW - 36, 10);

    ectx.fillStyle = signColors[b % signColors.length];
    ectx.globalAlpha = 0.92;
    ectx.fillRect(bx + 6, signY, bayW - 12, 26);
    ectx.globalAlpha = 1;

    ctx.fillStyle = awningColors[b % awningColors.length];
    ctx.fillRect(bx + 2, signY + 28, bayW - 4, 22);
    // Striped awning ribs
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let ax = bx + 10; ax < bx + bayW - 8; ax += 18) {
      ctx.fillRect(ax, signY + 28, 6, 22);
    }

    // Warm shop interior glazing
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(bx + 10, signY + 52, bayW - 20, 88);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(bx + 16, signY + 58, bayW - 32, 62);

    ectx.fillStyle = '#ffdfa0';
    ectx.fillRect(bx + 16, signY + 58, bayW - 32, 62);
  }

  addNoise(ctx, w, h, 10, 123);

  return {
    map: finalizeTexture(c, 1, 1, true),
    emissiveMap: finalizeTexture(ec, 1, 1, true),
  };
}

export function createCommercialTextures(): FacadeTexturePair {
  const w = 512;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const [ec, ectx] = makeCanvas(w, h);

  ctx.fillStyle = '#475b70';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const cols = 8;
  const rows = 8;
  const cw = w / cols;
  const rh = h / rows;

  for (let r = 0; r < rows; r++) {
    // Deep architectural spandrel band
    ctx.fillStyle = '#2d3b4d';
    ctx.fillRect(0, r * rh, w, 14);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, r * rh + 14, w, 2);

    for (let col = 0; col < cols; col++) {
      const hash = ((r * 13 + col * 29) % 17) / 17;
      const x = col * cw + 3;
      const y = r * rh + 16;
      const ww = cw - 6;
      const wh = rh - 18;
      const grad = ctx.createLinearGradient(x, y, x + ww, y + wh);
      grad.addColorStop(0, hash > 0.5 ? '#79a4c9' : '#537796');
      grad.addColorStop(1, '#263b4f');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, ww, wh);

      // Vertical curtain wall mullion
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(x + ww * 0.5, y, 2, wh);

      if (hash > 0.42) {
        ectx.fillStyle = hash > 0.78 ? '#d6ecff' : '#ffe5b4';
        ectx.fillRect(x + 2, y + 2, ww - 4, wh - 4);
      }
    }
  }

  return {
    map: finalizeTexture(c, 1, 1, true),
    emissiveMap: finalizeTexture(ec, 1, 1, true),
  };
}

export function createHighriseTextures(): FacadeTexturePair {
  const w = 512;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const [ec, ectx] = makeCanvas(w, h);

  ctx.fillStyle = '#d6dbe2';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const floors = 12;
  const units = 6;
  const fh = h / floors;
  const uw = w / units;

  for (let f = 0; f < floors; f++) {
    const y = f * fh;
    ctx.fillStyle = '#aeb6c0';
    ctx.fillRect(0, y + fh - 9, w, 9);
    ctx.fillStyle = '#edf1f5';
    ctx.fillRect(0, y + fh - 11, w, 2);

    for (let u = 0; u < units; u++) {
      const x = u * uw;
      const hash = ((f * 19 + u * 31) % 23) / 23;
      ctx.fillStyle = '#475569';
      ctx.fillRect(x + 6, y + 5, uw - 12, fh - 16);
      // Glass balcony rail
      ctx.fillStyle = '#93c5fd';
      ctx.fillRect(x + 6, y + fh - 22, uw - 12, 11);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(x + 6, y + fh - 23, uw - 12, 2);

      if (hash > 0.56) {
        ectx.fillStyle = hash > 0.8 ? '#ffdf9a' : '#ffd27d';
        ectx.fillRect(x + 10, y + 7, uw - 20, fh - 28);
      }
    }
  }

  addNoise(ctx, w, h, 8, 555);
  return {
    map: finalizeTexture(c, 1, 1, true),
    emissiveMap: finalizeTexture(ec, 1, 1, true),
  };
}

export function createResidentialTextures(): FacadeTexturePair {
  const w = 256;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);
  const [ec, ectx] = makeCanvas(w, h);

  ctx.fillStyle = '#eae2d6';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  // Subtle stucco eaves trim
  ctx.fillStyle = '#c8bfb0';
  ctx.fillRect(0, 0, w, 12);

  // Warm stone base plinth along bottom
  ctx.fillStyle = '#9ca3a8';
  ctx.fillRect(0, h - 24, w, 24);

  const cols = 3;
  const rows = 2;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const wx = 20 + col * 80;
      const wy = 44 + r * 102;
      ctx.fillStyle = '#2d3a4b';
      ctx.fillRect(wx, wy, 48, 52);
      ctx.strokeStyle = '#f8f5f0';
      ctx.lineWidth = 4;
      ctx.strokeRect(wx, wy, 48, 52);
      ctx.fillStyle = '#f8f5f0';
      ctx.fillRect(wx + 23, wy, 2, 52);

      // Small window overhang
      ctx.fillStyle = '#7c3f2e';
      ctx.fillRect(wx - 4, wy - 8, 56, 7);

      if ((r + col) % 2 === 0) {
        ectx.fillStyle = '#ffd58c';
        ectx.fillRect(wx + 3, wy + 3, 18, 46);
        ectx.fillRect(wx + 27, wy + 3, 18, 46);
      }
    }
  }

  addNoise(ctx, w, h, 10, 777);
  return {
    map: finalizeTexture(c, 1, 1, true),
    emissiveMap: finalizeTexture(ec, 1, 1, true),
  };
}

export function createIndustrialTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#9aa3ad';
  ctx.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 12) {
    ctx.fillStyle = x % 24 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(x, 0, 6, h);
  }
  ctx.fillStyle = '#64748b';
  ctx.fillRect(0, h - 52, w, 52);
  addNoise(ctx, w, h, 12, 91);
  return finalizeTexture(c, 1, 1, true);
}

export function createHighwaySignTexture(topBadge: string, lines: string[], bg = '#0f6c3d'): THREE.CanvasTexture {
  const w = 1024;
  const h = 384;
  const [c, ctx] = makeCanvas(w, h);

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 14;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  ctx.fillStyle = '#facc15';
  ctx.fillRect(46, 46, 170, 92);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 6;
  ctx.strokeRect(46, 46, 170, 92);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 54px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(topBadge, 131, 95);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  lines.forEach((line, idx) => {
    ctx.font = idx === 0 ? 'bold 74px Inter, sans-serif' : '600 54px Inter, sans-serif';
    ctx.fillText(line, idx === 0 ? 250 : 54, idx === 0 ? 96 : 196 + (idx - 1) * 76);
  });

  ctx.fillStyle = '#ffffff';
  for (const ax of [320, 720]) {
    ctx.beginPath();
    ctx.moveTo(ax, h - 38);
    ctx.lineTo(ax - 32, h - 78);
    ctx.lineTo(ax + 32, h - 78);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createBillboardTexture(
  title: string,
  subtitle: string,
  bg: string,
  fg: string,
  accent: string
): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = accent;
  ctx.fillRect(0, h - 22, w, 22);
  ctx.fillRect(0, 0, w, 12);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 108px Orbitron, Inter, sans-serif';
  ctx.fillText(title, w / 2, subtitle ? h * 0.44 : h * 0.52);

  if (subtitle) {
    ctx.fillStyle = accent;
    ctx.font = '700 44px Rajdhani, Inter, sans-serif';
    ctx.fillText(subtitle, w / 2, h * 0.76);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createStreetSignTexture(title: string, subtitle: string, bg = '#1d4ed8'): THREE.CanvasTexture {
  const w = 512;
  const h = 192;
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 42px Inter, sans-serif';
  ctx.fillText(title, w / 2, subtitle ? h * 0.4 : h * 0.5);

  if (subtitle) {
    ctx.fillStyle = '#fde68a';
    ctx.font = '600 28px Inter, sans-serif';
    ctx.fillText(subtitle, w / 2, h * 0.72);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createSpeedLimitTexture(limit: number): THREE.CanvasTexture {
  const s = 256;
  const [c, ctx] = makeCanvas(s, s);
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, 118, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, 102, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.font = '900 108px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(limit), s / 2, s / 2 + 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createLicensePlateTexture(text: string): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#9ca3af';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px Orbitron, Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
