import { ActivityManager, ToastEvent } from '../gameplay/ActivityManager';
import { TrafficManager } from '../gameplay/TrafficManager';
import { CameraMode, CarCustomization, CarSpec, TimeOfDay, WeatherMode } from '../types';
import { CarPhysics } from '../vehicle/CarPhysics';
import { Minimap } from './Minimap';

export interface HudCallbacks {
  onStartDrive: () => void;
  onOpenGarage: () => void;
  onExitRace: () => void;
  onCycleTime: () => void;
  onCycleWeather: () => void;
  onCycleCamera: () => void;
  onToggleMap: () => void;
  onResetRoad: () => void;
  onToggleAudio: () => void;
  onStartNearbyRace: () => void;
  onToggleTouch: () => void;
  onTogglePhoto: () => void;
}

export class HUD {
  private readonly root: HTMLElement;
  private readonly minimap: Minimap;

  private readonly splashEl: HTMLElement;
  private readonly speedNumEl: HTMLElement;
  private readonly gearEl: HTMLElement;
  private readonly rpmArcEl: SVGCircleElement;
  private readonly nitroBarEl: HTMLElement;
  private readonly streetNameEl: HTMLElement;
  private readonly districtEl: HTMLElement;
  private readonly scoreTotalEl: HTMLElement;
  private readonly levelMetaEl: HTMLElement;
  private readonly skillBannerEl: HTMLElement;
  private readonly skillLabelEl: HTMLElement;
  private readonly skillValueEl: HTMLElement;
  private readonly raceHudEl: HTMLElement;
  private readonly raceTextEl: HTMLElement;
  private readonly driftHudEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly carBadgeEl: HTMLElement;
  private readonly timeBtn: HTMLButtonElement;
  private readonly weatherBtn: HTMLButtonElement;
  private readonly camBtn: HTMLButtonElement;
  private readonly audioBtn: HTMLButtonElement;
  private readonly touchBtn: HTMLButtonElement;
  private readonly menuToggleBtn: HTMLButtonElement;
  private readonly topRightDrawer: HTMLElement;
  private readonly fpsEl: HTMLElement;

  private toastTimer = 0;

  constructor(root: HTMLElement, minimap: Minimap, cb: HudCallbacks) {
    this.root = root;
    this.minimap = minimap;

    this.root.innerHTML = `
      <!-- Splash Welcome Overlay -->
      <div class="splash-overlay">
        <div class="splash-content">
          <div class="splash-eyebrow">BANDAR PUCHONG JAYA • SELANGOR, MALAYSIA</div>
          <h1 class="splash-title">PUCHONG <span>HORIZON</span></h1>
          <p class="splash-sub">
            Real OpenStreetMap roads &amp; elevation • IOI Mall • LRT Sri Petaling Line • Jalan Kenari • SetiaWalk
          </p>
          <button class="splash-btn" type="button">DRIVE</button>
          <div class="splash-touch-hint">On-screen Touch Pedals &amp; Steering Ready</div>
          <div class="splash-keys">
            <span><b>WASD</b> Drive</span>
            <span><b>SPACE</b> Drift</span>
            <span><b>SHIFT</b> Nitro</span>
            <span><b>MOUSE</b> Drag / Wheel Cam</span>
            <span><b>V</b> Free Look</span>
            <span><b>P</b> Photo</span>
            <span><b>G</b> Car</span>
            <span><b>T</b> Time</span>
            <span><b>Y</b> Weather</span>
            <span><b>M</b> Map</span>
          </div>
        </div>
      </div>

      <!-- Top-Center Activity & Skill Banner -->
      <div class="top-center-hud">
        <div class="race-hud hidden">
          <span class="race-text"></span>
          <button class="race-exit-btn" type="button" title="Exit Race">✕ Exit</button>
        </div>
        <div class="drift-hud hidden"></div>
        <div class="skill-banner hidden">
          <span class="skill-label">DRIFT</span>
          <span class="skill-value">0 x1.0</span>
        </div>
        <div class="toast-banner hidden">
          <strong class="toast-title"></strong>
          <span class="toast-sub"></span>
        </div>
      </div>

      <!-- Top-Left Car & Progression Badge -->
      <div class="top-left-hud">
        <div class="score-pill">
          <small class="level-meta">LVL 1 • ★ 0/30</small>
          <strong class="score-total">15,000 CR</strong>
        </div>
        <button class="car-badge" type="button" title="Open Garage (G)"></button>
      </div>

      <!-- Top-Right Compact Controls Strip (Collapsible on Mobile) -->
      <div class="top-right-hud">
        <div class="top-right-primary">
          <button class="hud-btn" data-act="garage" title="Garage & Tuning (G)">G Garage</button>
          <button class="hud-btn" data-act="map" title="World Map (M)">M Map</button>
          <button class="hud-btn" data-act="reset" title="Reset to Road (R)">R Reset</button>
          <button class="hud-btn hud-menu-toggle" data-act="menu" title="More Controls" aria-expanded="false">☰</button>
        </div>
        <div class="top-right-drawer">
          <button class="hud-btn" data-act="time" title="Time of Day (T)">T Sunset</button>
          <button class="hud-btn" data-act="weather" title="Weather (Y)">Y Clear</button>
          <button class="hud-btn" data-act="cam" title="Camera Mode (C) • Mouse Drag/Wheel to Orbit, Double-Click Reset, V Free-Look">C Chase</button>
          <button class="hud-btn" data-act="photo" title="Photo Mode (P)">P Photo</button>
          <button class="hud-btn" data-act="audio" title="Toggle Audio (N)">N SFX</button>
          <button class="hud-btn" data-act="touch" title="Toggle Touch Controls">Touch On</button>
          <span class="fps-badge">60 FPS</span>
        </div>
      </div>

      <!-- Contextual Tappable / E-prompt -->
      <div class="race-prompt hidden" role="button" tabindex="0"></div>

      <!-- Bottom-Left Minimap + Street Banner -->
      <div class="bottom-left-hud">
        <div class="street-banner">
          <strong class="street-name">E11 LDP</strong>
          <span class="district-name">Bandar Puchong Jaya</span>
        </div>
        <div class="minimap-slot" role="button" tabindex="0" title="Open World Map (M)"></div>
      </div>

      <!-- Bottom-Right Forza Tachometer Cluster -->
      <div class="bottom-right-hud">
        <div class="tacho-wrap">
          <svg viewBox="0 0 180 180" class="tacho-svg">
            <circle cx="90" cy="90" r="76" class="tacho-track" stroke-dasharray="358 480" stroke-dashoffset="-60" />
            <circle cx="90" cy="90" r="76" class="tacho-arc" stroke-dasharray="0 480" stroke-dashoffset="-60" />
          </svg>
          <div class="tacho-center">
            <div class="gear-badge">1</div>
            <div class="speed-num">0</div>
            <div class="speed-unit">KM/H</div>
          </div>
        </div>
        <div class="nitro-wrap">
          <span>NOS</span>
          <div class="nitro-track"><div class="nitro-fill"></div></div>
        </div>
      </div>
    `;

    this.root.querySelector('.minimap-slot')!.appendChild(this.minimap.canvas);

    this.splashEl = this.root.querySelector('.splash-overlay')!;
    this.speedNumEl = this.root.querySelector('.speed-num')!;
    this.gearEl = this.root.querySelector('.gear-badge')!;
    this.rpmArcEl = this.root.querySelector('.tacho-arc') as SVGCircleElement;
    this.nitroBarEl = this.root.querySelector('.nitro-fill')!;
    this.streetNameEl = this.root.querySelector('.street-name')!;
    this.districtEl = this.root.querySelector('.district-name')!;
    this.scoreTotalEl = this.root.querySelector('.score-total')!;
    this.levelMetaEl = this.root.querySelector('.level-meta')!;
    this.skillBannerEl = this.root.querySelector('.skill-banner')!;
    this.skillLabelEl = this.root.querySelector('.skill-label')!;
    this.skillValueEl = this.root.querySelector('.skill-value')!;
    this.raceHudEl = this.root.querySelector('.race-hud')!;
    this.raceTextEl = this.root.querySelector('.race-text')!;
    this.driftHudEl = this.root.querySelector('.drift-hud')!;
    this.toastEl = this.root.querySelector('.toast-banner')!;
    this.promptEl = this.root.querySelector('.race-prompt')!;
    this.carBadgeEl = this.root.querySelector('.car-badge')!;
    this.timeBtn = this.root.querySelector('[data-act="time"]')!;
    this.weatherBtn = this.root.querySelector('[data-act="weather"]')!;
    this.camBtn = this.root.querySelector('[data-act="cam"]')!;
    this.audioBtn = this.root.querySelector('[data-act="audio"]')!;
    this.touchBtn = this.root.querySelector('[data-act="touch"]')!;
    this.menuToggleBtn = this.root.querySelector('[data-act="menu"]')!;
    this.topRightDrawer = this.root.querySelector('.top-right-drawer')!;
    this.fpsEl = this.root.querySelector('.fps-badge')!;

    this.root.querySelector('.splash-btn')!.addEventListener('click', () => cb.onStartDrive());
    this.root.querySelector('[data-act="garage"]')!.addEventListener('click', () => {
      this.closeMenuDrawer();
      cb.onOpenGarage();
    });
    this.carBadgeEl.addEventListener('click', () => cb.onOpenGarage());
    this.root.querySelector('.race-exit-btn')!.addEventListener('click', () => cb.onExitRace());
    this.timeBtn.addEventListener('click', () => cb.onCycleTime());
    this.weatherBtn.addEventListener('click', () => cb.onCycleWeather());
    this.camBtn.addEventListener('click', () => cb.onCycleCamera());
    this.root.querySelector('[data-act="photo"]')!.addEventListener('click', () => {
      this.closeMenuDrawer();
      cb.onTogglePhoto();
    });
    this.root.querySelector('[data-act="map"]')!.addEventListener('click', () => {
      this.closeMenuDrawer();
      cb.onToggleMap();
    });
    this.root.querySelector('[data-act="reset"]')!.addEventListener('click', () => cb.onResetRoad());
    this.audioBtn.addEventListener('click', () => cb.onToggleAudio());
    this.touchBtn.addEventListener('click', () => cb.onToggleTouch());
    this.menuToggleBtn.addEventListener('click', () => {
      const open = this.topRightDrawer.classList.toggle('open');
      this.menuToggleBtn.setAttribute('aria-expanded', String(open));
      this.menuToggleBtn.textContent = open ? '✕' : '☰';
    });
    this.root.querySelector('.minimap-slot')!.addEventListener('click', () => cb.onToggleMap());
    this.promptEl.addEventListener('click', () => cb.onStartNearbyRace());
  }

  public closeMenuDrawer(): void {
    this.topRightDrawer.classList.remove('open');
    this.menuToggleBtn.setAttribute('aria-expanded', 'false');
    this.menuToggleBtn.textContent = '☰';
  }

  public setTouchLabel(enabled: boolean): void {
    this.touchBtn.textContent = enabled ? 'Touch On' : 'Touch Off';
  }

  public hideSplash(): void {
    this.splashEl.classList.add('fade-out');
    setTimeout(() => this.splashEl.classList.add('hidden'), 450);
  }

  public setCarBadge(spec: CarSpec, custom?: CarCustomization): void {
    const stageTxt = custom && custom.stage > 0 ? `STG ${custom.stage}` : 'STOCK';
    const presetTxt = custom ? custom.preset.toUpperCase() : 'BALANCED';
    this.carBadgeEl.innerHTML = `<small>${stageTxt} • ${presetTxt}</small><strong>${spec.name}</strong>`;
  }

  public setTimeLabel(t: TimeOfDay): void {
    const map: Record<TimeOfDay, string> = {
      sunset: 'T Sunset',
      midday: 'T Midday',
      midnight: 'T Night',
      dawn: 'T Dawn',
    };
    this.timeBtn.textContent = map[t];
  }

  public setWeatherLabel(w: WeatherMode): void {
    const map: Record<WeatherMode, string> = {
      clear: 'Y Clear',
      overcast: 'Y Cloud',
      rain: 'Y Rain',
    };
    this.weatherBtn.textContent = map[w];
  }

  public setCameraLabel(m: CameraMode): void {
    const map: Record<CameraMode, string> = {
      'chase-close': 'C Chase',
      'chase-far': 'C Far',
      hood: 'C Hood',
      orbit: 'C Orbit',
    };
    this.camBtn.textContent = map[m];
  }

  public setMuted(muted: boolean): void {
    this.audioBtn.textContent = muted ? 'N Mute' : 'N SFX';
  }

  public showToast(ev: ToastEvent): void {
    (this.toastEl.querySelector('.toast-title') as HTMLElement).textContent = ev.title;
    (this.toastEl.querySelector('.toast-sub') as HTMLElement).textContent = ev.subtitle;
    this.toastEl.style.borderColor = ev.accent;
    this.toastEl.classList.remove('hidden');
    this.toastTimer = 3.2;
  }

  public update(
    dt: number,
    car: CarPhysics,
    traffic: TrafficManager,
    activities: ActivityManager,
    fps: number
  ): void {
    this.speedNumEl.textContent = String(Math.round(car.speedKmh));
    this.gearEl.textContent = car.gear === -1 ? 'R' : String(car.gear);

    const rpmFrac = Math.max(0, Math.min(1, car.rpm / 8200));
    const arcLen = rpmFrac * 358;
    this.rpmArcEl.setAttribute('stroke-dasharray', `${arcLen.toFixed(1)} 480`);
    this.rpmArcEl.style.stroke = rpmFrac > 0.86 ? '#ef4444' : car.isNitroActive ? '#38bdf8' : '#ff6a14';

    this.nitroBarEl.style.width = `${car.nitro.toFixed(0)}%`;
    this.streetNameEl.textContent = car.roadName;
    this.districtEl.textContent = car.onBridge ? `${car.districtName} • FLYOVER` : car.districtName;
    this.levelMetaEl.textContent = `LVL ${activities.progression.level} • ★ ${activities.progression.getTotalStars()}/${activities.progression.getMaxStars(activities.activities)}`;
    this.scoreTotalEl.textContent = `${activities.progression.credits.toLocaleString()} CR`;
    this.fpsEl.textContent = `${Math.round(fps)} FPS`;

    // Skill chain
    if (activities.skill.active && activities.skill.points >= 25) {
      this.skillBannerEl.classList.remove('hidden');
      this.skillLabelEl.textContent = activities.skill.label;
      this.skillValueEl.textContent = `${Math.round(activities.skill.points).toLocaleString()} × ${activities.skill.multiplier.toFixed(1)}`;
    } else {
      this.skillBannerEl.classList.add('hidden');
    }

    // Drift zone live overlay
    if (activities.activeDriftZone) {
      this.driftHudEl.classList.remove('hidden');
      this.driftHudEl.textContent = `DRIFT ZONE • ${activities.activeDriftZone.activity.name} — ${activities.activeDriftZone.score.toLocaleString()} PTS`;
    } else {
      this.driftHudEl.classList.add('hidden');
    }

    // Active race HUD with live AI placement
    if (activities.activeRace && activities.activeRace.activity.checkpoints) {
      const total = activities.activeRace.activity.checkpoints.length;
      this.raceHudEl.classList.remove('hidden');
      this.raceTextEl.textContent = `POS ${activities.activeRace.position}/${activities.activeRace.totalRacers}  •  ${activities.activeRace.activity.name}  •  CP ${activities.activeRace.checkpointIndex + 1}/${total}  •  ${activities.activeRace.elapsed.toFixed(2)}s`;
    } else {
      this.raceHudEl.classList.add('hidden');
    }

    // Race entry prompt
    if (activities.nearbyRace) {
      this.promptEl.classList.remove('hidden');
      this.promptEl.innerHTML = `Tap here or press <b>E</b> to start <strong>${activities.nearbyRace.name}</strong>`;
    } else {
      this.promptEl.classList.add('hidden');
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.add('hidden');
    }

    this.minimap.render(car, traffic, activities);
  }
}
