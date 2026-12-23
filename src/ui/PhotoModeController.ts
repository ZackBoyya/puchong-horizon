import * as THREE from 'three';
import { CarPhysics } from '../vehicle/CarPhysics';

interface FilterPreset {
  id: string;
  label: string;
  css: string;
}

const FILTER_PRESETS: FilterPreset[] = [
  { id: 'natural', label: 'Natural', css: 'none' },
  { id: 'golden', label: 'Golden Hour', css: 'contrast(1.08) saturate(1.28) sepia(0.22) brightness(1.03)' },
  { id: 'cyber', label: 'Cyber Neon', css: 'contrast(1.2) saturate(1.55) hue-rotate(-14deg) brightness(0.96)' },
  { id: 'contrast', label: 'High Contrast', css: 'contrast(1.32) saturate(1.06) brightness(0.98)' },
];

const FOV_PRESETS = [32, 50, 75] as const;

export interface PhotoModeCallbacks {
  onCycleTime: () => void;
  onCycleWeather: () => void;
  renderNow: () => void;
  onToast: (title: string, subtitle: string, accent: string) => void;
}

export class PhotoModeController {
  public readonly el: HTMLDivElement;
  public readonly flashEl: HTMLDivElement;
  public isOpen = false;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly cb: PhotoModeCallbacks;

  private yaw = 0.65;
  private pitch = 0.18;
  private dist = 7.2;
  private offsetX = 0;
  private offsetY = 0;
  private offsetZ = 0;
  private fovIdx = 1; // 50°
  private filterIdx = 0;

  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private readonly keys = new Set<string>();
  private savedFov = 62;

  constructor(
    camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    cb: PhotoModeCallbacks
  ) {
    this.camera = camera;
    this.canvas = canvas;
    this.cb = cb;

    this.flashEl = document.createElement('div');
    this.flashEl.className = 'photo-shutter-flash hidden';

    this.el = document.createElement('div');
    this.el.className = 'photo-mode-overlay hidden';
    this.renderUi();

    // Drag anywhere on the canvas or photo-mode backdrop to orbit
    this.el.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.photo-mode-bar')) return;
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.isOpen || !this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.yaw -= dx * 0.008;
      this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.006, 0.02, 1.15);
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });

    this.el.addEventListener(
      'wheel',
      (e) => {
        if (!this.isOpen) return;
        e.preventDefault();
        this.dist = THREE.MathUtils.clamp(this.dist + e.deltaY * 0.008, 3.0, 22.0);
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
  }

  private renderUi(): void {
    const fov = FOV_PRESETS[this.fovIdx];
    const filter = FILTER_PRESETS[this.filterIdx];

    this.el.innerHTML = `
      <div class="photo-mode-top">
        <span class="photo-badge">PHOTO MODE • DRAG ORBIT • WASD/QE MOVE • SCROLL ZOOM</span>
      </div>
      <div class="photo-mode-bar">
        <div class="photo-group">
          <span class="photo-label">FOV</span>
          ${FOV_PRESETS.map(
            (v, idx) =>
              `<button class="photo-chip ${idx === this.fovIdx ? 'active' : ''}" data-fov="${idx}" type="button">${v}°</button>`
          ).join('')}
        </div>
        <div class="photo-group">
          <span class="photo-label">FILTER</span>
          ${FILTER_PRESETS.map(
            (f, idx) =>
              `<button class="photo-chip ${idx === this.filterIdx ? 'active' : ''}" data-filter="${idx}" type="button">${f.label}</button>`
          ).join('')}
        </div>
        <div class="photo-group">
          <button class="photo-chip" data-act="time" type="button">Time</button>
          <button class="photo-chip" data-act="weather" type="button">Weather</button>
        </div>
        <div class="photo-actions">
          <button class="photo-snap-btn" data-act="snap" type="button">📸 SNAP PNG</button>
          <button class="photo-exit-btn" data-act="exit" type="button">✕ EXIT (P)</button>
        </div>
      </div>
    `;

    this.el.querySelectorAll<HTMLButtonElement>('[data-fov]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.fovIdx = Number(btn.dataset.fov);
        this.camera.fov = FOV_PRESETS[this.fovIdx];
        this.camera.updateProjectionMatrix();
        this.renderUi();
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filterIdx = Number(btn.dataset.filter);
        this.canvas.style.filter = FILTER_PRESETS[this.filterIdx].css;
        this.renderUi();
      });
    });

    this.el.querySelector('[data-act="time"]')?.addEventListener('click', () => this.cb.onCycleTime());
    this.el.querySelector('[data-act="weather"]')?.addEventListener('click', () => this.cb.onCycleWeather());
    this.el.querySelector('[data-act="snap"]')?.addEventListener('click', () => this.capturePng());
    this.el.querySelector('[data-act="exit"]')?.addEventListener('click', () => this.close());

    if (this.isOpen) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      this.canvas.style.filter = filter.css;
    }
  }

  public open(car: CarPhysics): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.savedFov = this.camera.fov;
    this.yaw = car.heading + 0.62;
    this.pitch = 0.19;
    this.dist = 6.8;
    this.offsetX = 0;
    this.offsetY = 0;
    this.offsetZ = 0;
    this.keys.clear();

    document.body.classList.add('photo-mode-open');
    this.el.classList.remove('hidden');
    this.camera.fov = FOV_PRESETS[this.fovIdx];
    this.camera.updateProjectionMatrix();
    this.canvas.style.filter = FILTER_PRESETS[this.filterIdx].css;
    this.renderUi();
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.dragging = false;
    this.keys.clear();
    document.body.classList.remove('photo-mode-open');
    this.el.classList.add('hidden');
    this.canvas.style.filter = 'none';
    this.camera.fov = this.savedFov;
    this.camera.updateProjectionMatrix();
  }

  public toggle(car: CarPhysics): void {
    if (this.isOpen) this.close();
    else this.open(car);
  }

  public capturePng(): void {
    this.cb.renderNow();

    // Bake active CSS filter into the downloaded PNG
    const out = document.createElement('canvas');
    out.width = this.canvas.width;
    out.height = this.canvas.height;
    const ctx = out.getContext('2d');
    if (ctx) {
      const f = FILTER_PRESETS[this.filterIdx].css;
      ctx.filter = f === 'none' ? 'none' : f;
      ctx.drawImage(this.canvas, 0, 0);
    }

    const dataUrl = out.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `puchong-horizon-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    // Crisp camera shutter flash
    this.flashEl.classList.remove('hidden');
    this.flashEl.classList.remove('flash-active');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('flash-active');
    setTimeout(() => this.flashEl.classList.add('hidden'), 280);

    this.cb.onToast('PHOTO SAVED', `${FILTER_PRESETS[this.filterIdx].label} • ${FOV_PRESETS[this.fovIdx]}° PNG`, '#38bdf8');
  }

  public update(dt: number, car: CarPhysics): void {
    if (!this.isOpen) return;

    const moveSpeed = 9.0 * dt;
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const rightX = cosY;
    const rightZ = -sinY;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) {
      this.offsetX -= sinY * moveSpeed;
      this.offsetZ -= cosY * moveSpeed;
    }
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) {
      this.offsetX += sinY * moveSpeed;
      this.offsetZ += cosY * moveSpeed;
    }
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) {
      this.offsetX -= rightX * moveSpeed;
      this.offsetZ -= rightZ * moveSpeed;
    }
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) {
      this.offsetX += rightX * moveSpeed;
      this.offsetZ += rightZ * moveSpeed;
    }
    if (this.keys.has('KeyE')) this.offsetY += moveSpeed * 0.7;
    if (this.keys.has('KeyQ')) this.offsetY -= moveSpeed * 0.7;

    this.offsetX = THREE.MathUtils.clamp(this.offsetX, -14, 14);
    this.offsetY = THREE.MathUtils.clamp(this.offsetY, -2, 10);
    this.offsetZ = THREE.MathUtils.clamp(this.offsetZ, -14, 14);

    const lookX = car.x + this.offsetX;
    const lookY = car.y + 0.9 + this.offsetY;
    const lookZ = car.z + this.offsetZ;

    this.camera.position.set(
      lookX + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist,
      lookY + Math.sin(this.pitch) * this.dist,
      lookZ + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist
    );
    this.camera.lookAt(lookX, lookY, lookZ);
  }
}
