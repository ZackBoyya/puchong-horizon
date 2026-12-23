import { ActivityManager } from '../gameplay/ActivityManager';
import { ActivityDef, LANDMARKS, LandmarkCoord, PIT_STOPS } from '../types';
import { CarPhysics } from '../vehicle/CarPhysics';
import { WorldMapData } from '../world/MapDataLoader';

export class WorldMapModal {
  public readonly el: HTMLDivElement;
  public isOpen = false;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sidebar: HTMLDivElement;
  private readonly mapData: WorldMapData;
  private readonly activities: ActivityManager;
  private readonly onFastTravel: (x: number, z: number, label: string) => void;
  private readonly onStartRace: (act: ActivityDef) => void;

  private viewScale = 0.24;
  private offsetX = 0;
  private offsetZ = 0;
  private lastCar: CarPhysics | null = null;

  constructor(
    mapData: WorldMapData,
    activities: ActivityManager,
    onFastTravel: (x: number, z: number, label: string) => void,
    onStartRace: (act: ActivityDef) => void
  ) {
    this.mapData = mapData;
    this.activities = activities;
    this.onFastTravel = onFastTravel;
    this.onStartRace = onStartRace;

    this.el = document.createElement('div');
    this.el.className = 'world-map-overlay hidden';
    this.el.innerHTML = `
      <div class="world-map-card">
        <div class="world-map-header">
          <div>
            <span class="map-kicker">BANDAR PUCHONG JAYA • SELANGOR</span>
            <h2>INTERACTIVE WORLD MAP</h2>
          </div>
          <button class="map-close-btn" type="button">✕ CLOSE</button>
        </div>
        <div class="world-map-body">
          <div class="world-map-canvas-wrap">
            <canvas class="world-map-canvas"></canvas>
            <div class="map-hint">Click any landmark or activity pin to fast travel</div>
          </div>
          <div class="world-map-sidebar"></div>
        </div>
      </div>
    `;

    this.canvas = this.el.querySelector('.world-map-canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.sidebar = this.el.querySelector('.world-map-sidebar') as HTMLDivElement;

    this.el.querySelector('.map-close-btn')!.addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.close();
    });
    this.canvas.addEventListener('click', (e) => this.handleCanvasClick(e));
    const onResize = () => {
      if (this.isOpen && this.lastCar) {
        this.render(this.lastCar);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
    this.buildSidebar();
  }

  private buildSidebar(): void {
    const lmHtml = LANDMARKS.map(
      (lm) => `
      <button class="map-item" data-lm="${lm.id}">
        <span class="map-dot" style="background:${lm.color}"></span>
        <span class="map-item-text">
          <strong>${lm.name}</strong>
          <small>${lm.subtitle}</small>
        </span>
        <span class="map-item-cta">GO</span>
      </button>
    `
    ).join('');

    const actHtml = this.activities.activities
      .map((act) => {
        const col = act.type === 'speedtrap' ? '#06b6d4' : act.type === 'driftzone' ? '#f97316' : '#a855f7';
        const best = this.activities.bests[act.id];
        const earned = this.activities.getActivityStars(act.id);
        const starStr = '★'.repeat(earned) + '☆'.repeat(3 - earned);
        const pb = best
          ? act.unit === 's'
            ? `PB ${best.toFixed(2)}s`
            : `PB ${best.toLocaleString()} ${act.unit}`
          : act.type === 'race'
            ? 'STREET RACE'
            : act.type === 'driftzone'
              ? 'DRIFT ZONE'
              : 'SPEED TRAP';
        const topRival = act.rivals?.[0];
        const rivalLine = topRival
          ? `Rival: ${topRival.driver} (${act.unit === 's' ? `${topRival.value.toFixed(1)}s` : `${topRival.value.toLocaleString()} ${act.unit}`})`
          : '';
        return `
      <button class="map-item" data-act="${act.id}">
        <span class="map-dot" style="background:${col}"></span>
        <span class="map-item-text">
          <strong>${act.name}</strong>
          <small><span style="color:#facc15">${starStr}</span> • ${pb}</small>
          ${rivalLine ? `<small class="map-rival-line">${rivalLine}</small>` : ''}
        </span>
        <span class="map-item-cta">${act.type === 'race' ? 'RACE' : 'GO'}</span>
      </button>
    `;
      })
      .join('');

    const pitHtml = PIT_STOPS.map(
      (pit) => `
      <button class="map-item" data-pit="${pit.id}">
        <span class="map-dot" style="background:${pit.color};border-radius:2px;transform:rotate(45deg)"></span>
        <span class="map-item-text">
          <strong>${pit.name}</strong>
          <small>${pit.subtitle}</small>
        </span>
        <span class="map-item-cta">NOS</span>
      </button>
    `
    ).join('');

    const totalStars = this.activities.progression.getTotalStars();
    const maxStars = this.activities.progression.getMaxStars(this.activities.activities);

    this.sidebar.innerHTML = `
      <div class="map-progress-banner">★ ${totalStars}/${maxStars} STARS  •  ${LANDMARKS.length} LANDMARKS  •  ${this.activities.activities.length} EVENTS</div>
      <div class="map-section-title">LANDMARKS (FAST TRAVEL)</div>
      ${lmHtml}
      <div class="map-section-title" style="margin-top:14px">PIT-STOPS (100% NOS REFILL)</div>
      ${pitHtml}
      <div class="map-section-title" style="margin-top:14px">HORIZON EVENTS &amp; LEADERBOARDS</div>
      ${actHtml}
    `;

    this.sidebar.querySelectorAll<HTMLButtonElement>('[data-lm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lm = LANDMARKS.find((l) => l.id === btn.dataset.lm);
        if (lm) {
          this.close();
          this.onFastTravel(lm.x, lm.z, lm.name);
        }
      });
    });

    this.sidebar.querySelectorAll<HTMLButtonElement>('[data-pit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pit = PIT_STOPS.find((p) => p.id === btn.dataset.pit);
        if (pit) {
          this.close();
          this.onFastTravel(pit.x, pit.z, pit.name);
        }
      });
    });

    this.sidebar.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = this.activities.activities.find((a) => a.id === btn.dataset.act);
        if (!act) return;
        this.close();
        if (act.type === 'race') {
          this.onStartRace(act);
        } else {
          this.onFastTravel(act.x, act.z, act.name);
        }
      });
    });
  }

  public open(car: CarPhysics): void {
    this.isOpen = true;
    this.lastCar = car;
    this.buildSidebar();
    this.el.classList.remove('hidden');
    requestAnimationFrame(() => this.render(car));
  }

  public close(): void {
    this.isOpen = false;
    this.el.classList.add('hidden');
  }

  public toggle(car: CarPhysics): void {
    if (this.isOpen) this.close();
    else this.open(car);
  }

  private worldToCanvas(wx: number, wz: number, w: number, h: number): [number, number] {
    return [w * 0.5 + (wx - this.offsetX) * this.viewScale, h * 0.5 + (wz - this.offsetZ) * this.viewScale];
  }

  private handleCanvasClick(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const mx = (e.clientX - rect.left) * (this.canvas.width / rect.width);
    const my = (e.clientY - rect.top) * (this.canvas.height / rect.height);
    const w = this.canvas.width;
    const h = this.canvas.height;

    const wx = (mx - w * 0.5) / this.viewScale + this.offsetX;
    const wz = (my - h * 0.5) / this.viewScale + this.offsetZ;

    // Snap click to nearest landmark or race if close
    let hitLm: LandmarkCoord | null = null;
    for (const lm of LANDMARKS) {
      if (Math.hypot(lm.x - wx, lm.z - wz) < 110) {
        hitLm = lm;
        break;
      }
    }
    if (hitLm) {
      this.close();
      this.onFastTravel(hitLm.x, hitLm.z, hitLm.name);
      return;
    }

    for (const pit of PIT_STOPS) {
      if (Math.hypot(pit.x - wx, pit.z - wz) < 100) {
        this.close();
        this.onFastTravel(pit.x, pit.z, pit.name);
        return;
      }
    }

    for (const act of this.activities.activities) {
      if (Math.hypot(act.x - wx, act.z - wz) < 100) {
        this.close();
        if (act.type === 'race') this.onStartRace(act);
        else this.onFastTravel(act.x, act.z, act.name);
        return;
      }
    }

    this.close();
    this.onFastTravel(wx, wz, 'Custom Waypoint');
  }

  public render(car: CarPhysics): void {
    const rect = this.canvas.parentElement!.getBoundingClientRect();
    const w = Math.max(480, Math.floor(rect.width * 2));
    const h = Math.max(360, Math.floor(rect.height * 2));
    this.canvas.width = w;
    this.canvas.height = h;

    const b = this.mapData.raw.meta.bounds;
    const spanX = b.maxX - b.minX;
    const spanZ = b.maxZ - b.minZ;
    this.offsetX = (b.minX + b.maxX) * 0.5;
    this.offsetZ = (b.minZ + b.maxZ) * 0.5;
    this.viewScale = Math.min(w / (spanX + 180), h / (spanZ + 180));

    const ctx = this.ctx;
    ctx.fillStyle = '#090e1a';
    ctx.fillRect(0, 0, w, h);

    // Subtle parks & water
    ctx.fillStyle = 'rgba(34, 139, 75, 0.35)';
    for (const p of this.mapData.raw.parks) {
      ctx.beginPath();
      p.ring.forEach((pt, idx) => {
        const [x, y] = this.worldToCanvas(pt[0], pt[1], w, h);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(14, 116, 144, 0.55)';
    for (const wt of this.mapData.raw.water) {
      ctx.beginPath();
      wt.ring.forEach((pt, idx) => {
        const [x, y] = this.worldToCanvas(pt[0], pt[1], w, h);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
    }

    // Road layers
    const drawLayer = (cls: string, color: string, lw: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      for (const r of this.mapData.raw.roads) {
        if (r.cls !== cls) continue;
        const p0 = r.points[0];
        if (!p0) continue;
        const [sx, sy] = this.worldToCanvas(p0[0], p0[1], w, h);
        ctx.moveTo(sx, sy);
        for (let i = 1; i < r.points.length; i++) {
          const [px, py] = this.worldToCanvas(r.points[i][0], r.points[i][1], w, h);
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
    };
    drawLayer('residential', 'rgba(148,163,184,0.28)', 1.6);
    drawLayer('secondary', 'rgba(203,213,225,0.55)', 2.8);
    drawLayer('primary', '#f1f5f9', 4.2);
    drawLayer('motorway', '#f59e0b', 6.2);

    // LRT line
    ctx.save();
    ctx.setLineDash([10, 7]);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (const rail of this.mapData.raw.rails) {
      rail.points.forEach((pt, idx) => {
        const [x, y] = this.worldToCanvas(pt[0], pt[1], w, h);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
    }
    ctx.stroke();
    ctx.restore();

    // Activity pins
    for (const act of this.activities.activities) {
      const [ax, ay] = this.worldToCanvas(act.x, act.z, w, h);
      const col = act.type === 'speedtrap' ? '#06b6d4' : act.type === 'driftzone' ? '#f97316' : '#a855f7';
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(ax, ay, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Named Landmark pins
    ctx.font = '700 20px Rajdhani, Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const lm of LANDMARKS) {
      const [lx, ly] = this.worldToCanvas(lm.x, lm.z, w, h);
      ctx.fillStyle = lm.color;
      ctx.fillRect(lx - 7, ly - 7, 14, 14);
      ctx.fillStyle = 'rgba(9, 14, 26, 0.85)';
      const tw = ctx.measureText(lm.name).width;
      ctx.fillRect(lx + 11, ly - 13, tw + 12, 26);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(lm.name, lx + 17, ly + 1);
    }

    // Pit-Stop diamonds
    for (const pit of PIT_STOPS) {
      const [px, py] = this.worldToCanvas(pit.x, pit.z, w, h);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = pit.color;
      ctx.fillRect(-9, -9, 18, 18);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-9, -9, 18, 18);
      ctx.restore();
      ctx.fillStyle = 'rgba(9, 14, 26, 0.85)';
      const tw = ctx.measureText(pit.brand).width;
      ctx.fillRect(px + 14, py - 12, tw + 10, 24);
      ctx.fillStyle = pit.color;
      ctx.fillText(pit.brand, px + 19, py + 1);
    }

    // Player car marker
    const [px, py] = this.worldToCanvas(car.x, car.z, w, h);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(car.heading - Math.PI);
    ctx.fillStyle = '#ff6a14';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(12, 12);
    ctx.lineTo(0, 7);
    ctx.lineTo(-12, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
