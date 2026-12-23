import { ProgressionManager } from '../gameplay/ProgressionManager';
import {
  CAR_SPECS,
  CarSpec,
  HandlingPreset,
  PAINT_SWATCHES,
  RIM_SWATCHES,
  STAGE_COSTS,
  UNDERGLOW_SWATCHES,
} from '../types';
import { applyCustomization } from '../vehicle/CarPhysics';

export class GarageModal {
  public readonly el: HTMLDivElement;
  public isOpen = false;

  private readonly progression: ProgressionManager;
  private readonly onApplyCar: (spec: CarSpec) => void;
  private readonly onPreviewChange: (spec: CarSpec) => void;
  private readonly onCloseRestore: () => void;
  private readonly onDragShowroom: (dx: number, dy: number) => void;
  private readonly onZoomShowroom: (deltaY: number) => void;
  private readonly onToast: (title: string, subtitle: string, accent: string) => void;

  private previewCarId: string;
  private draggingStage = false;
  private lastX = 0;
  private lastY = 0;

  constructor(
    progression: ProgressionManager,
    onApplyCar: (spec: CarSpec) => void,
    onPreviewChange: (spec: CarSpec) => void,
    onCloseRestore: () => void,
    onDragShowroom: (dx: number, dy: number) => void,
    onZoomShowroom: (deltaY: number) => void,
    onToast: (title: string, subtitle: string, accent: string) => void
  ) {
    this.progression = progression;
    this.onApplyCar = onApplyCar;
    this.onPreviewChange = onPreviewChange;
    this.onCloseRestore = onCloseRestore;
    this.onDragShowroom = onDragShowroom;
    this.onZoomShowroom = onZoomShowroom;
    this.onToast = onToast;
    this.previewCarId = progression.selectedCarId;

    this.el = document.createElement('div');
    this.el.className = 'garage-overlay hidden';

    window.addEventListener('pointermove', (e) => {
      if (!this.draggingStage || !this.isOpen) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.onDragShowroom(dx, dy);
    });
    window.addEventListener('pointerup', () => {
      this.draggingStage = false;
    });
  }

  public open(): void {
    this.isOpen = true;
    this.previewCarId = this.progression.selectedCarId;
    document.body.classList.add('garage-open');
    this.render();
    this.el.classList.remove('hidden');
  }

  public close(skipRestore = false): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.draggingStage = false;
    document.body.classList.remove('garage-open');
    this.el.classList.add('hidden');
    if (!skipRestore) {
      this.onCloseRestore();
    }
  }

  public toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  private render(): void {
    const spec = CAR_SPECS.find((c) => c.id === this.previewCarId) ?? CAR_SPECS[0];
    const custom = this.progression.getCustomization(spec.id);
    const owned = this.progression.isOwned(spec.id);
    const tuned = applyCustomization(spec, custom);

    const speedPct = Math.min(100, Math.round((tuned.maxSpeedKmh / 365) * 100));
    const accelPct = Math.min(100, Math.round((tuned.accel / 48) * 100));
    const gripPct = Math.min(100, Math.round((tuned.grip / 13.5) * 100));
    const driftPct = Math.min(100, Math.round(((4.0 - tuned.driftGrip) / 2.4) * 100));

    const rosterHtml = CAR_SPECS.map((c) => {
      const cOwned = this.progression.isOwned(c.id);
      const isActive = c.id === this.previewCarId;
      const isEquipped = c.id === this.progression.selectedCarId;
      const cPaint = this.progression.getCustomization(c.id).paintColor;
      const hex = `#${cPaint.toString(16).padStart(6, '0')}`;
      const tag = isEquipped
        ? 'EQUIPPED'
        : cOwned
          ? 'OWNED'
          : `${c.priceCr.toLocaleString()} CR`;
      return `
        <button class="garage-car-card ${isActive ? 'selected' : ''}" data-car-id="${c.id}" type="button">
          <span class="garage-car-swatch" style="background:${hex}"></span>
          <span class="garage-car-meta">
            <strong>${c.name}</strong>
            <small>${c.category}</small>
          </span>
          <span class="garage-car-tag ${cOwned ? 'owned' : 'locked'}">${tag}</span>
        </button>
      `;
    }).join('');

    const stageButtons = ([0, 1, 2] as const)
      .map((st) => {
        const label = st === 0 ? 'Stock' : st === 1 ? 'Stage 1' : 'Stage 2 Pro';
        const cost = STAGE_COSTS[st];
        const active = custom.stage === st;
        const sub = active ? 'ACTIVE' : st < custom.stage ? 'FREE' : cost === 0 ? 'FREE' : `${cost.toLocaleString()} CR`;
        return `
          <button class="garage-chip ${active ? 'active' : ''}" data-stage="${st}" type="button">
            <strong>${label}</strong>
            <small>${sub}</small>
          </button>
        `;
      })
      .join('');

    const presetButtons = (['balanced', 'drift', 'grip'] as HandlingPreset[])
      .map((p) => {
        const label = p === 'balanced' ? 'Balanced' : p === 'drift' ? 'Drift' : 'Grip';
        return `<button class="garage-chip ${custom.preset === p ? 'active' : ''}" data-preset="${p}" type="button"><strong>${label}</strong></button>`;
      })
      .join('');

    const paintHtml = PAINT_SWATCHES.map((sw) => {
      const hex = `#${sw.hex.toString(16).padStart(6, '0')}`;
      return `<button class="garage-swatch ${custom.paintColor === sw.hex ? 'active' : ''}" style="background:${hex}" data-paint="${sw.hex}" title="${sw.name}" type="button"></button>`;
    }).join('');

    const rimHtml = RIM_SWATCHES.map((sw) => {
      const hex = `#${sw.hex.toString(16).padStart(6, '0')}`;
      return `<button class="garage-swatch ${custom.rimColor === sw.hex ? 'active' : ''}" style="background:${hex}" data-rim="${sw.hex}" title="${sw.name}" type="button"></button>`;
    }).join('');

    const underglowHtml = UNDERGLOW_SWATCHES.map((sw) => {
      const bg =
        sw.hex === null
          ? 'repeating-linear-gradient(45deg,#1e293b,#1e293b 4px,#334155 4px,#334155 8px)'
          : `#${sw.hex.toString(16).padStart(6, '0')}`;
      const active = custom.underglowColor === sw.hex;
      return `<button class="garage-swatch ${active ? 'active' : ''}" style="background:${bg}" data-glow="${sw.hex === null ? 'none' : sw.hex}" title="${sw.name}" type="button"></button>`;
    }).join('');

    const canAfford = this.progression.credits >= spec.priceCr;
    const ctaText = owned
      ? 'DRIVE THIS CAR'
      : canAfford
        ? `UNLOCK CAR • ${spec.priceCr.toLocaleString()} CR`
        : `NEED ${spec.priceCr.toLocaleString()} CR`;

    this.el.innerHTML = `
      <div class="garage-topbar">
        <div>
          <span class="map-kicker">LVL ${this.progression.level}  •  ★ ${this.progression.getTotalStars()} STARS  •  ${this.progression.credits.toLocaleString()} CR</span>
          <h2>SHOWROOM GARAGE</h2>
        </div>
        <button class="map-close-btn garage-close-btn" type="button">✕ CLOSE</button>
      </div>

      <div class="garage-showroom-layout">
        <aside class="garage-panel garage-roster">${rosterHtml}</aside>

        <div class="garage-stage" aria-label="Drag to rotate car 360 degrees">
          <div class="garage-stage-hint">↔ DRAG TO ROTATE 360°</div>
        </div>

        <aside class="garage-panel garage-workshop">
          <div class="garage-title-row">
            <div>
              <div class="garage-cat">${spec.category} • ${spec.plateText}</div>
              <h3>${spec.name}</h3>
            </div>
            <div class="garage-speed-badge">${tuned.maxSpeedKmh} <small>KM/H</small></div>
          </div>

          <div class="garage-stats">
            <div class="stat-row"><span>TOP SPEED</span><div class="stat-track"><div class="stat-fill" style="width:${speedPct}%"></div></div></div>
            <div class="stat-row"><span>ACCEL</span><div class="stat-track"><div class="stat-fill" style="width:${accelPct}%"></div></div></div>
            <div class="stat-row"><span>GRIP</span><div class="stat-track"><div class="stat-fill" style="width:${gripPct}%"></div></div></div>
            <div class="stat-row"><span>DRIFT</span><div class="stat-track"><div class="stat-fill drift" style="width:${driftPct}%"></div></div></div>
          </div>

          <div class="garage-group">
            <label>PERFORMANCE STAGE</label>
            <div class="garage-chip-row">${stageButtons}</div>
          </div>

          <div class="garage-group">
            <label>HANDLING SETUP (FREE)</label>
            <div class="garage-chip-row">${presetButtons}</div>
          </div>

          <div class="garage-group">
            <label>PAINT FINISH</label>
            <div class="garage-swatch-row">${paintHtml}</div>
          </div>

          <div class="garage-group-inline">
            <div class="garage-group">
              <label>RIMS</label>
              <div class="garage-swatch-row">${rimHtml}</div>
            </div>
            <div class="garage-group">
              <label>UNDERGLOW</label>
              <div class="garage-swatch-row">${underglowHtml}</div>
            </div>
          </div>

          <button class="garage-cta-btn ${!owned && !canAfford ? 'disabled' : ''}" type="button" ${!owned && !canAfford ? 'disabled' : ''}>
            ${ctaText}
          </button>
        </aside>
      </div>
    `;

    this.el.querySelector('.garage-close-btn')!.addEventListener('click', () => this.close());

    const stage = this.el.querySelector('.garage-stage')!;
    stage.addEventListener('pointerdown', (e) => {
      const pe = e as PointerEvent;
      this.draggingStage = true;
      this.lastX = pe.clientX;
      this.lastY = pe.clientY;
    });
    stage.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.onZoomShowroom((e as WheelEvent).deltaY);
      },
      { passive: false }
    );

    this.el.querySelectorAll<HTMLButtonElement>('[data-car-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSpec = CAR_SPECS.find((c) => c.id === btn.dataset.carId!);
        if (!nextSpec) return;
        this.previewCarId = nextSpec.id;
        this.onPreviewChange(nextSpec);
        this.render();
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = Number(btn.dataset.stage) as 0 | 1 | 2;
        if (!this.progression.isOwned(spec.id)) {
          this.onToast('CAR LOCKED', 'Unlock this car first!', '#ef4444');
          return;
        }
        const ok = this.progression.buyStage(spec.id, st);
        if (!ok) {
          this.onToast('NOT ENOUGH CR', `Need ${STAGE_COSTS[st].toLocaleString()} CR`, '#ef4444');
          return;
        }
        this.onPreviewChange(spec);
        this.render();
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.progression.updateCustomization(spec.id, { preset: btn.dataset.preset as HandlingPreset });
        this.onPreviewChange(spec);
        this.render();
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-paint]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.progression.updateCustomization(spec.id, { paintColor: Number(btn.dataset.paint) });
        this.onPreviewChange(spec);
        this.render();
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-rim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.progression.updateCustomization(spec.id, { rimColor: Number(btn.dataset.rim) });
        this.onPreviewChange(spec);
        this.render();
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-glow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.glow === 'none' ? null : Number(btn.dataset.glow);
        this.progression.updateCustomization(spec.id, { underglowColor: val });
        this.onPreviewChange(spec);
        this.render();
      });
    });

    this.el.querySelector('.garage-cta-btn')?.addEventListener('click', () => {
      if (!this.progression.isOwned(spec.id)) {
        if (!this.progression.buyCar(spec)) {
          this.onToast('NOT ENOUGH CR', `Need ${spec.priceCr.toLocaleString()} CR`, '#ef4444');
          return;
        }
        this.onToast('CAR UNLOCKED!', spec.name.toUpperCase(), '#facc15');
      } else {
        this.progression.selectCar(spec.id);
      }
      this.onApplyCar(spec);
      this.close(true);
    });
  }
}
