import * as THREE from 'three';

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  r: number;
  g: number;
  b: number;
}

export class ParticleSystem {
  public readonly points: THREE.Points;
  private readonly max = 260;
  private readonly particles: Particle[] = [];
  private cursor = 0;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array(this.max * 3);
    this.colors = new Float32Array(this.max * 3);
    for (let i = 0; i < this.max; i++) {
      this.particles.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, r: 1, g: 1, b: 1 });
      this.positions[i * 3 + 1] = -999;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const sprite = document.createElement('canvas');
    sprite.width = 64;
    sprite.height = 64;
    const sctx = sprite.getContext('2d')!;
    const grad = sctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(sprite);
    const mat = new THREE.PointsMaterial({
      size: 2.35,
      map: tex,
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  public spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, maxLife: number, r: number, g: number, b: number): void {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.r = r;
    p.g = g;
    p.b = b;
  }

  public spawnSparks(x: number, y: number, z: number, count = 12): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 10;
      const hot = Math.random();
      this.spawn(
        x + (Math.random() - 0.5) * 0.4,
        y + Math.random() * 0.3,
        z + (Math.random() - 0.5) * 0.4,
        Math.cos(ang) * spd,
        2.5 + Math.random() * 6.5,
        Math.sin(ang) * spd,
        0.16 + Math.random() * 0.16,
        1.0,
        0.55 + hot * 0.4,
        0.1 + hot * 0.25
      );
    }
  }

  public update(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      const p = this.particles[i];
      if (p.life <= 0) {
        this.positions[i * 3 + 1] = -999;
        continue;
      }
      p.life -= dt;
      if (p.maxLife < 0.35) {
        p.vy -= 18 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.96;
      p.vz *= 0.96;
      const fade = Math.max(0, p.life / p.maxLife);
      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
      this.colors[i * 3] = p.r * fade;
      this.colors[i * 3 + 1] = p.g * fade;
      this.colors[i * 3 + 2] = p.b * fade;
    }
    this.points.geometry.getAttribute('position').needsUpdate = true;
    this.points.geometry.getAttribute('color').needsUpdate = true;
  }
}

export class SkidMarkSystem {
  public readonly mesh: THREE.Mesh;
  private readonly maxQuads = 600;
  private readonly positions: Float32Array;
  private quadCursor = 0;
  private hasPrev = false;
  private prevLx = 0;
  private prevLy = 0;
  private prevLz = 0;
  private prevRx = 0;
  private prevRy = 0;
  private prevRz = 0;

  constructor(scene: THREE.Scene) {
    // 600 quads × 2 triangles × 3 vertices × 3 floats
    this.positions = new Float32Array(this.maxQuads * 6 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const mat = new THREE.MeshBasicMaterial({
      color: 0x050608,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  private writeQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number
  ): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const halfW = 0.16; // 0.32m wide tire ribbon
    const px = (-dz / len) * halfW;
    const pz = (dx / len) * halfW;

    const ay0 = y0 + 0.055;
    const ay1 = y1 + 0.055;

    const base = this.quadCursor * 18;
    const p = this.positions;
    // Triangle 1
    p[base + 0] = x0 - px; p[base + 1] = ay0; p[base + 2] = z0 - pz;
    p[base + 3] = x0 + px; p[base + 4] = ay0; p[base + 5] = z0 + pz;
    p[base + 6] = x1 + px; p[base + 7] = ay1; p[base + 8] = z1 + pz;
    // Triangle 2
    p[base + 9] = x0 - px;  p[base + 10] = ay0; p[base + 11] = z0 - pz;
    p[base + 12] = x1 + px; p[base + 13] = ay1; p[base + 14] = z1 + pz;
    p[base + 15] = x1 - px; p[base + 16] = ay1; p[base + 17] = z1 - pz;

    this.quadCursor = (this.quadCursor + 1) % this.maxQuads;
  }

  public emitWheelPair(
    lx: number,
    ly: number,
    lz: number,
    rx: number,
    ry: number,
    rz: number,
    active: boolean
  ): void {
    if (!active) {
      this.hasPrev = false;
      return;
    }
    if (!this.hasPrev) {
      this.prevLx = lx; this.prevLy = ly; this.prevLz = lz;
      this.prevRx = rx; this.prevRy = ry; this.prevRz = rz;
      this.hasPrev = true;
      return;
    }
    const dist = Math.hypot(lx - this.prevLx, lz - this.prevLz);
    if (dist > 3.5) {
      // Teleported or jumped — reset anchor without stretching a ribbon
      this.prevLx = lx; this.prevLy = ly; this.prevLz = lz;
      this.prevRx = rx; this.prevRy = ry; this.prevRz = rz;
      return;
    }
    if (dist >= 0.35) {
      this.writeQuad(this.prevLx, this.prevLy, this.prevLz, lx, ly, lz);
      this.writeQuad(this.prevRx, this.prevRy, this.prevRz, rx, ry, rz);
      this.mesh.geometry.getAttribute('position').needsUpdate = true;
      this.prevLx = lx; this.prevLy = ly; this.prevLz = lz;
      this.prevRx = rx; this.prevRy = ry; this.prevRz = rz;
    }
  }
}
