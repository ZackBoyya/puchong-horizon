import { CarInput } from '../vehicle/CarPhysics';

type ControlAction = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake' | 'nitro';

export class TouchControls {
  public readonly el: HTMLDivElement;

  private readonly steerTrack: HTMLDivElement;
  private readonly btnLeft: HTMLButtonElement;
  private readonly btnRight: HTMLButtonElement;
  private readonly btnDrift: HTMLButtonElement;
  private readonly btnNitro: HTMLButtonElement;
  private readonly btnBrake: HTMLButtonElement;
  private readonly btnGas: HTMLButtonElement;
  private readonly actionButtons: Array<{ action: ControlAction; el: HTMLElement }>;

  private enabled: boolean;
  private manualOverride: boolean | null = null;
  private hiddenForModal = true;

  // Touch tracking (simultaneous multi-finger support)
  private readonly touchInput: CarInput = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
  };
  private usingNativeTouch = false;

  // Pointer tracking (mouse / DevTools emulation / stylus fallback)
  private readonly activePointers = new Map<number, { action: ControlAction; steerVal?: number }>();
  private steerPointerId: number | null = null;

  constructor() {
    this.enabled =
      window.matchMedia('(pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth <= 900;

    this.el = document.createElement('div');
    this.el.className = 'touch-controls';
    this.el.innerHTML = `
      <div class="touch-left">
        <div class="steer-track" aria-label="Steering controls">
          <button type="button" class="touch-btn touch-steer" data-action="left" aria-label="Steer Left">
            <span class="touch-icon">◀</span>
          </button>
          <button type="button" class="touch-btn touch-steer" data-action="right" aria-label="Steer Right">
            <span class="touch-icon">▶</span>
          </button>
        </div>
      </div>
      <div class="touch-right">
        <div class="touch-row-top">
          <button type="button" class="touch-btn touch-drift" data-action="handbrake" aria-label="Handbrake Drift">DRIFT</button>
          <button type="button" class="touch-btn touch-nos" data-action="nitro" aria-label="Nitro Boost">NOS</button>
        </div>
        <div class="touch-row-bottom">
          <button type="button" class="touch-btn touch-brake" data-action="brake" aria-label="Brake or Reverse">BRK</button>
          <button type="button" class="touch-btn touch-gas" data-action="throttle" aria-label="Accelerate">GAS</button>
        </div>
      </div>
    `;

    this.steerTrack = this.el.querySelector('.steer-track') as HTMLDivElement;
    this.btnLeft = this.el.querySelector('[data-action="left"]') as HTMLButtonElement;
    this.btnRight = this.el.querySelector('[data-action="right"]') as HTMLButtonElement;
    this.btnDrift = this.el.querySelector('[data-action="handbrake"]') as HTMLButtonElement;
    this.btnNitro = this.el.querySelector('[data-action="nitro"]') as HTMLButtonElement;
    this.btnBrake = this.el.querySelector('[data-action="brake"]') as HTMLButtonElement;
    this.btnGas = this.el.querySelector('[data-action="throttle"]') as HTMLButtonElement;

    this.actionButtons = [
      { action: 'left', el: this.btnLeft },
      { action: 'right', el: this.btnRight },
      { action: 'handbrake', el: this.btnDrift },
      { action: 'nitro', el: this.btnNitro },
      { action: 'brake', el: this.btnBrake },
      { action: 'throttle', el: this.btnGas },
    ];

    this.bindTouchEvents();
    this.bindPointerEvents();
    this.syncVisibility();

    // Auto-reveal controls on the very first touch anywhere on a hybrid device
    const onFirstTouch = () => {
      if (this.manualOverride === null && !this.enabled) {
        this.enabled = true;
        this.syncVisibility();
      }
      window.removeEventListener('touchstart', onFirstTouch);
    };
    window.addEventListener('touchstart', onFirstTouch, { passive: true });

    // Auto-adapt on viewport resize (e.g. desktop resizing narrow <-> wide) unless manually toggled
    window.addEventListener('resize', () => {
      if (this.manualOverride !== null) return;
      const shouldEnable =
        window.matchMedia('(pointer: coarse)').matches ||
        window.innerWidth <= 900;
      if (shouldEnable !== this.enabled) {
        this.enabled = shouldEnable;
        if (!this.enabled) this.resetState();
        this.syncVisibility();
      }
    });
  }

  private bindTouchEvents(): void {
    const updateFromTouches = (e: TouchEvent) => {
      this.usingNativeTouch = true;
      e.preventDefault();
      e.stopPropagation();

      let throttle = 0;
      let brake = 0;
      let handbrake = false;
      let nitro = false;
      let steer = 0;
      let leftActive = false;
      let rightActive = false;

      const steerRect = this.steerTrack.getBoundingClientRect();
      const btnRects = this.actionButtons.map((b) => ({
        action: b.action,
        rect: b.el.getBoundingClientRect(),
      }));

      for (let i = 0; i < e.touches.length; i++) {
        const t = e.touches[i];
        const tx = t.clientX;
        const ty = t.clientY;

        // Smooth proportional steering when thumb sits on/drags across the steer track
        const pad = 16;
        if (
          tx >= steerRect.left - pad &&
          tx <= steerRect.right + pad &&
          ty >= steerRect.top - pad &&
          ty <= steerRect.bottom + pad
        ) {
          const norm = ((tx - steerRect.left) / Math.max(1, steerRect.width)) * 2 - 1; // -1 (left) .. +1 (right)
          // Match keyboard steer convention: +1 = Left, -1 = Right
          const clamped = Math.max(-1, Math.min(1, norm));
          // Slight center deadzone + responsive curve
          if (Math.abs(clamped) < 0.08) {
            steer = 0;
          } else {
            steer = -Math.sign(clamped) * Math.min(1, Math.abs(clamped) * 1.18);
          }
          if (clamped < -0.08) leftActive = true;
          if (clamped > 0.08) rightActive = true;
          continue;
        }

        // Check right-side pedals/actions (generous hit padding for thumbs)
        for (const item of btnRects) {
          if (item.action === 'left' || item.action === 'right') continue;
          const r = item.rect;
          if (tx >= r.left - 8 && tx <= r.right + 8 && ty >= r.top - 8 && ty <= r.bottom + 8) {
            if (item.action === 'throttle') throttle = 1;
            else if (item.action === 'brake') brake = 1;
            else if (item.action === 'handbrake') handbrake = true;
            else if (item.action === 'nitro') nitro = true;
          }
        }
      }

      this.touchInput.throttle = throttle;
      this.touchInput.brake = brake;
      this.touchInput.steer = steer;
      this.touchInput.handbrake = handbrake;
      this.touchInput.nitro = nitro;

      this.setButtonVisuals(leftActive, rightActive, throttle > 0, brake > 0, handbrake, nitro);
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        this.resetState();
        this.usingNativeTouch = false;
      } else {
        updateFromTouches(e);
      }
    };

    this.el.addEventListener('touchstart', updateFromTouches, { passive: false });
    this.el.addEventListener('touchmove', updateFromTouches, { passive: false });
    this.el.addEventListener('touchend', onTouchEnd, { passive: false });
    this.el.addEventListener('touchcancel', onTouchEnd, { passive: false });
  }

  private bindPointerEvents(): void {
    // Proportional steer dragging on steerTrack (for mouse/pointer emulation)
    const updateSteerFromPointer = (clientX: number) => {
      const rect = this.steerTrack.getBoundingClientRect();
      const norm = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const clamped = Math.max(-1, Math.min(1, norm));
      const steerVal = Math.abs(clamped) < 0.08 ? 0 : -Math.sign(clamped) * Math.min(1, Math.abs(clamped) * 1.18);
      if (this.steerPointerId !== null) {
        this.activePointers.set(this.steerPointerId, {
          action: steerVal >= 0 ? 'left' : 'right',
          steerVal,
        });
      }
      this.recomputeFromPointers();
    };

    this.steerTrack.addEventListener('pointerdown', (e) => {
      if (this.usingNativeTouch || e.pointerType === 'touch') return;
      e.preventDefault();
      e.stopPropagation();
      this.steerPointerId = e.pointerId;
      this.steerTrack.setPointerCapture?.(e.pointerId);
      updateSteerFromPointer(e.clientX);
    });

    this.steerTrack.addEventListener('pointermove', (e) => {
      if (this.usingNativeTouch || e.pointerType === 'touch') return;
      if (this.steerPointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      updateSteerFromPointer(e.clientX);
    });

    const releaseSteer = (e: PointerEvent) => {
      if (this.steerPointerId !== e.pointerId) return;
      this.activePointers.delete(e.pointerId);
      this.steerPointerId = null;
      this.recomputeFromPointers();
    };
    this.steerTrack.addEventListener('pointerup', releaseSteer);
    this.steerTrack.addEventListener('pointercancel', releaseSteer);
    this.steerTrack.addEventListener('lostpointercapture', releaseSteer);

    // Individual right-side action buttons for mouse/pointer emulation
    for (const item of this.actionButtons) {
      if (item.action === 'left' || item.action === 'right') continue;
      item.el.addEventListener('pointerdown', (e) => {
        if (this.usingNativeTouch || e.pointerType === 'touch') return;
        e.preventDefault();
        e.stopPropagation();
        item.el.setPointerCapture?.(e.pointerId);
        this.activePointers.set(e.pointerId, { action: item.action });
        this.recomputeFromPointers();
      });
      const releaseBtn = (e: PointerEvent) => {
        if (!this.activePointers.has(e.pointerId)) return;
        this.activePointers.delete(e.pointerId);
        this.recomputeFromPointers();
      };
      item.el.addEventListener('pointerup', releaseBtn);
      item.el.addEventListener('pointercancel', releaseBtn);
      item.el.addEventListener('lostpointercapture', releaseBtn);
    }

    // Prevent context menu on long-press
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private recomputeFromPointers(): void {
    let throttle = 0;
    let brake = 0;
    let handbrake = false;
    let nitro = false;
    let steer = 0;

    for (const v of this.activePointers.values()) {
      if (v.steerVal !== undefined) steer = v.steerVal;
      else if (v.action === 'left') steer = 1;
      else if (v.action === 'right') steer = -1;
      else if (v.action === 'throttle') throttle = 1;
      else if (v.action === 'brake') brake = 1;
      else if (v.action === 'handbrake') handbrake = true;
      else if (v.action === 'nitro') nitro = true;
    }

    this.touchInput.throttle = throttle;
    this.touchInput.brake = brake;
    this.touchInput.steer = steer;
    this.touchInput.handbrake = handbrake;
    this.touchInput.nitro = nitro;

    this.setButtonVisuals(steer > 0.08, steer < -0.08, throttle > 0, brake > 0, handbrake, nitro);
  }

  private setButtonVisuals(
    left: boolean,
    right: boolean,
    gas: boolean,
    brake: boolean,
    drift: boolean,
    nos: boolean
  ): void {
    this.btnLeft.classList.toggle('active', left);
    this.btnRight.classList.toggle('active', right);
    this.btnGas.classList.toggle('active', gas);
    this.btnBrake.classList.toggle('active', brake);
    this.btnDrift.classList.toggle('active', drift);
    this.btnNitro.classList.toggle('active', nos);
  }

  private resetState(): void {
    this.activePointers.clear();
    this.steerPointerId = null;
    this.touchInput.throttle = 0;
    this.touchInput.brake = 0;
    this.touchInput.steer = 0;
    this.touchInput.handbrake = false;
    this.touchInput.nitro = false;
    this.setButtonVisuals(false, false, false, false, false, false);
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isVisible(): boolean {
    return this.enabled && !this.hiddenForModal;
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    this.manualOverride = this.enabled;
    if (!this.enabled) this.resetState();
    this.syncVisibility();
    return this.enabled;
  }

  public setHiddenForModal(hidden: boolean): void {
    if (this.hiddenForModal === hidden) return;
    this.hiddenForModal = hidden;
    if (hidden) this.resetState();
    this.syncVisibility();
  }

  private syncVisibility(): void {
    this.el.classList.toggle('hidden', !this.enabled || this.hiddenForModal);
  }

  public getInput(): CarInput {
    return this.touchInput;
  }
}
