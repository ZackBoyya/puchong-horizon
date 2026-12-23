import { ActivityManager } from '../gameplay/ActivityManager';
import { TrafficManager } from '../gameplay/TrafficManager';
import { LANDMARKS, PIT_STOPS } from '../types';
import { CarPhysics } from '../vehicle/CarPhysics';
import { WorldMapData } from '../world/MapDataLoader';

export class Minimap {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly mapData: WorldMapData;
  private readonly size = 196;
  private readonly scale = 0.28; // px per meter (~700m diameter visible)

  // Offscreen pre-rendered static OSM base map (parks, water, roads, LRT)
  private readonly baseMapCanvas: HTMLCanvasElement;
  private readonly basePad = 320;
  private readonly baseScale = 0.56; // px per meter on offscreen cache
  private readonly baseMinX: number;
  private readonly baseMinZ: number;

  constructor(mapData: WorldMapData) {
    this.mapData = mapData;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size * 2;
    this.canvas.height = this.size * 2;
    this.canvas.className = 'minimap-canvas';
    this.ctx = this.canvas.getContext('2d')!;

    const b = mapData.raw.meta.bounds;
    this.baseMinX = b.minX - this.basePad;
    this.baseMinZ = b.minZ - this.basePad;
    const worldW = b.maxX - b.minX + this.basePad * 2;
    const worldH = b.maxZ - b.minZ + this.basePad * 2;

    this.baseMapCanvas = document.createElement('canvas');
    this.baseMapCanvas.width = Math.ceil(worldW * this.baseScale);
    this.baseMapCanvas.height = Math.ceil(worldH * this.baseScale);
    this.bakeStaticBaseMap();
  }

  private bakeStaticBaseMap(): void {
    const ctx = this.baseMapCanvas.getContext('2d')!;
    const s = this.baseScale;
    const ox = this.baseMinX;
    const oz = this.baseMinZ;

    ctx.clearRect(0, 0, this.baseMapCanvas.width, this.baseMapCanvas.height);

    // Parks & water
    ctx.fillStyle = 'rgba(34, 139, 75, 0.28)';
    for (const p of this.mapData.raw.parks) {
      ctx.beginPath();
      p.ring.forEach((pt, idx) => {
        const px = (pt[0] - ox) * s;
        const pz = (pt[1] - oz) * s;
        if (idx === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      });
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(14, 116, 144, 0.45)';
    for (const wt of this.mapData.raw.water) {
      ctx.beginPath();
      wt.ring.forEach((pt, idx) => {
        const px = (pt[0] - ox) * s;
        const pz = (pt[1] - oz) * s;
        if (idx === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      });
      ctx.closePath();
      ctx.fill();
    }

    // Roads baked once
    const drawRoads = (clsFilter: string, color: string, lw: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (const r of this.mapData.raw.roads) {
        if (r.cls !== clsFilter) continue;
        const p0 = r.points[0];
        if (!p0) continue;
        ctx.moveTo((p0[0] - ox) * s, (p0[1] - oz) * s);
        for (let i = 1; i < r.points.length; i++) {
          ctx.lineTo((r.points[i][0] - ox) * s, (r.points[i][1] - oz) * s);
        }
      }
      ctx.stroke();
    };

    drawRoads('residential', 'rgba(148, 163, 184, 0.35)', 2.4);
    drawRoads('secondary', 'rgba(203, 213, 225, 0.6)', 3.6);
    drawRoads('primary', 'rgba(241, 245, 249, 0.85)', 5.2);
    drawRoads('motorway', '#f59e0b', 6.8);

    // LRT line (cyan dashed)
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    for (const rail of this.mapData.raw.rails) {
      rail.points.forEach((p, idx) => {
        const rx = (p[0] - ox) * s;
        const rz = (p[1] - oz) * s;
        if (idx === 0) ctx.moveTo(rx, rz);
        else ctx.lineTo(rx, rz);
      });
    }
    ctx.stroke();
    ctx.restore();
  }

  public render(car: CarPhysics, traffic: TrafficManager, activities: ActivityManager): void {
    const ctx = this.ctx;
    const dpr = 2;
    const w = this.size * dpr;
    const h = this.size * dpr;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const s = this.scale * dpr;

    ctx.save();
    ctx.clearRect(0, 0, w, h);

    // Circular radar clip
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 14, 24, 0.84)';
    ctx.fill();
    ctx.clip();

    // Rotate map so car heading points UP
    ctx.translate(cx, cy);
    ctx.rotate(car.heading - Math.PI);

    // Draw pre-rendered static OSM map in one GPU blit!
    const drawX = (this.baseMinX - car.x) * s;
    const drawZ = (this.baseMinZ - car.z) * s;
    const drawW = this.baseMapCanvas.width * (s / this.baseScale);
    const drawH = this.baseMapCanvas.height * (s / this.baseScale);
    ctx.drawImage(this.baseMapCanvas, drawX, drawZ, drawW, drawH);

    // Active race route polyline + AI race opponent markers
    if (activities.activeRace && activities.activeRace.activity.checkpoints) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      const cps = activities.activeRace.activity.checkpoints;
      for (let i = activities.activeRace.checkpointIndex; i < cps.length; i++) {
        const rx = (cps[i][0] - car.x) * s;
        const rz = (cps[i][1] - car.z) * s;
        if (i === activities.activeRace.checkpointIndex) {
          ctx.moveTo(0, 0);
          ctx.lineTo(rx, rz);
        } else {
          ctx.lineTo(rx, rz);
        }
      }
      ctx.stroke();

      const next = cps[activities.activeRace.checkpointIndex];
      if (next) {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc((next[0] - car.x) * s, (next[1] - car.z) * s, 9, 0, Math.PI * 2);
        ctx.fill();
      }

      // Live AI rival dots
      for (const rival of activities.activeRace.rivals) {
        const rx = (rival.x - car.x) * s;
        const rz = (rival.z - car.z) * s;
        ctx.fillStyle = '#f43f5e';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rx, rz, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Visible nearby traffic dots
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    for (const v of traffic.vehicles) {
      if (!v.group.visible) continue;
      const dx = (v.x - car.x) * s;
      const dz = (v.z - car.z) * s;
      if (dx * dx + dz * dz > cx * cx) continue;
      ctx.fillRect(dx - 2.5, dz - 2.5, 5, 5);
    }

    // Activities icons (with gold outer ring when 3-starred!)
    for (const act of activities.activities) {
      const ax = (act.x - car.x) * s;
      const az = (act.z - car.z) * s;
      const earned = activities.getActivityStars(act.id);
      ctx.fillStyle = act.type === 'speedtrap' ? '#06b6d4' : act.type === 'driftzone' ? '#f97316' : '#a855f7';
      ctx.beginPath();
      ctx.arc(ax, az, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = earned >= 3 ? '#facc15' : '#ffffff';
      ctx.lineWidth = earned >= 3 ? 2.6 : 1.6;
      ctx.stroke();
    }

    // Landmark dots
    for (const lm of LANDMARKS) {
      const lx = (lm.x - car.x) * s;
      const lz = (lm.z - car.z) * s;
      ctx.fillStyle = lm.color;
      ctx.fillRect(lx - 4, lz - 4, 8, 8);
    }

    // Pit-Stop fuel/NOS icons
    for (const pit of PIT_STOPS) {
      const px = (pit.x - car.x) * s;
      const pz = (pit.z - car.z) * s;
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = pit.color;
      ctx.fillRect(-5.5, -5.5, 11, 11);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-5.5, -5.5, 11, 11);
      ctx.restore();
    }

    ctx.restore();

    // Outer bezel
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 3, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Fixed player directional arrow at center pointing UP
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#ff6a14';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(10, 11);
    ctx.lineTo(0, 6);
    ctx.lineTo(-10, 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North indicator pill
    const northAngle = car.heading - Math.PI - Math.PI / 2;
    const nx = cx + Math.cos(northAngle) * (cx - 18);
    const ny = cy + Math.sin(northAngle) * (cy - 18);
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(nx, ny, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f87171';
    ctx.font = 'bold 14px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);
  }
}
