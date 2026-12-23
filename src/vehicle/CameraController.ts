import * as THREE from 'three';
import { CameraMode } from '../types';
import { CarPhysics } from './CarPhysics';

export class CameraController {
  public mode: CameraMode = 'chase-close';
  public isPointerLocked = false;
  public onPointerLockChange?: (locked: boolean) => void;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly domEl: HTMLElement;
  private readonly curPos = new THREE.Vector3();
  private readonly curLook = new THREE.Vector3();
  private initialized = false;

  private orbitYaw = 0.6;
  private orbitPitch = 0.32;
  private orbitDist = 9.5;
  private freeYaw = 0;
  private freePitch = 0;
  private zoomScale = 1.0;
  private freeLookIdleTimer = 0;

  private showroomYaw = 0.62; // Classic front-3/4 automotive hero angle
  private showroomPitch = 0.19;
  private showroomDist = 5.6;
  private showroomActive = false;

  private dragging = false;
  private activePointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private lastPinchDist = 0;

  constructor(camera: THREE.PerspectiveCamera, domEl: HTMLElement) {
    this.camera = camera;
    this.domEl = domEl;

    // Allow both left-drag and right-drag orbiting without browser context menu
    domEl.addEventListener('contextmenu', (e) => e.preventDefault());

    domEl.addEventListener('dblclick', () => {
      this.resetView();
    });

    domEl.addEventListener('pointerdown', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        this.resetView();
        return;
      }
      if (e.button !== 0 && e.button !== 2) return;
      this.dragging = true;
      this.activePointerId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      domEl.classList.add('is-dragging');
    });

    window.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement === this.domEl) {
        this.applyLookDelta(e.movementX, e.movementY);
        return;
      }
      if (!this.dragging || e.pointerId !== this.activePointerId) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.applyLookDelta(dx, dy);
    });

    const endDrag = (e: PointerEvent) => {
      if (e.pointerId === this.activePointerId) {
        this.dragging = false;
        this.activePointerId = null;
        domEl.classList.remove('is-dragging');
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    domEl.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.applyZoomDelta(e.deltaY);
      },
      { passive: false }
    );

    // Two-finger pinch-to-zoom across all external modes on touchscreens
    domEl.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 2) return;
        this.lastPinchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      },
      { passive: true }
    );
    domEl.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length !== 2) return;
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (this.lastPinchDist > 0) {
          this.applyZoomDelta((this.lastPinchDist - dist) * 4.5);
        }
        this.lastPinchDist = dist;
      },
      { passive: true }
    );
    domEl.addEventListener(
      'touchend',
      () => {
        this.lastPinchDist = 0;
      },
      { passive: true }
    );

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.domEl;
      if (this.isPointerLocked) {
        this.freeLookIdleTimer = 2.2;
      }
      this.onPointerLockChange?.(this.isPointerLocked);
    });
  }

  public applyLookDelta(dx: number, dy: number): void {
    if (this.showroomActive) {
      this.rotateShowroom(dx, dy);
    } else if (this.mode === 'orbit') {
      this.orbitYaw -= dx * 0.008;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.006, 0.06, 1.22);
    } else if (this.mode === 'hood') {
      this.freeYaw = THREE.MathUtils.clamp(this.freeYaw - dx * 0.0065, -2.2, 2.2);
      this.freePitch = THREE.MathUtils.clamp(this.freePitch - dy * 0.005, -0.42, 0.52);
      this.freeLookIdleTimer = 2.2;
    } else {
      this.freeYaw -= dx * 0.008;
      this.freePitch = THREE.MathUtils.clamp(this.freePitch + dy * 0.006, -0.20, 0.95);
      this.freeLookIdleTimer = 2.2;
    }
  }

  public applyZoomDelta(deltaY: number): void {
    if (this.showroomActive) {
      this.showroomDist = THREE.MathUtils.clamp(this.showroomDist + deltaY * 0.004, 3.6, 10.5);
    } else if (this.mode === 'orbit') {
      this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + deltaY * 0.01, 4.0, 24);
    } else if (this.mode !== 'hood') {
      this.zoomScale = THREE.MathUtils.clamp(this.zoomScale + deltaY * 0.0008, 0.52, 2.35);
    }
  }

  public resetView(): void {
    this.freeYaw = 0;
    this.freePitch = 0;
    this.zoomScale = 1.0;
    this.orbitYaw = 0.6;
    this.orbitPitch = 0.32;
    this.orbitDist = 9.5;
    this.showroomDist = 5.6;
    this.freeLookIdleTimer = 0;
  }

  public togglePointerLock(): void {
    if (document.pointerLockElement === this.domEl) {
      document.exitPointerLock?.();
    } else {
      try {
        const res = this.domEl.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            // Ignore pointer lock rejections in unsupported/headless environments
          });
        }
      } catch {
        // Ignore pointer lock errors
      }
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement === this.domEl) {
      document.exitPointerLock?.();
    }
  }

  public cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase-close', 'chase-far', 'hood', 'orbit'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    this.freeYaw = 0;
    this.freePitch = 0;
    this.freeLookIdleTimer = 0;
    return this.mode;
  }

  public snapTo(car: CarPhysics): void {
    this.freeYaw = 0;
    this.freePitch = 0;
    this.freeLookIdleTimer = 0;
    const sinH = Math.sin(car.heading);
    const cosH = Math.cos(car.heading);
    this.curPos.set(car.x - sinH * 8.2, car.y + 3.4, car.z - cosH * 8.2);
    this.curLook.set(car.x + sinH * 6, car.y + 1.3, car.z + cosH * 6);
    this.camera.position.copy(this.curPos);
    this.camera.lookAt(this.curLook);
    this.initialized = true;
  }

  public rotateShowroom(dx: number, dy: number): void {
    this.showroomYaw -= dx * 0.009;
    this.showroomPitch = THREE.MathUtils.clamp(this.showroomPitch + dy * 0.0055, 0.07, 0.68);
  }

  public update(
    dt: number,
    car: CarPhysics,
    splashOrbitAngle?: number,
    showroomActive = false
  ): void {
    if (!this.initialized) this.snapTo(car);
    this.showroomActive = showroomActive;

    const sinH = Math.sin(car.heading);
    const cosH = Math.cos(car.heading);
    const speedRatio = Math.min(1, car.speedKmh / 240);

    // Smooth auto-recenter only after mouse release AND while driving forward
    if (!showroomActive && this.mode !== 'orbit' && !this.dragging && !this.isPointerLocked) {
      if (this.freeLookIdleTimer > 0) {
        this.freeLookIdleTimer = Math.max(0, this.freeLookIdleTimer - dt);
      } else if (car.speedKmh > 5) {
        while (this.freeYaw > Math.PI) this.freeYaw -= Math.PI * 2;
        while (this.freeYaw < -Math.PI) this.freeYaw += Math.PI * 2;
        const decay = Math.min(1, dt * 3.2);
        this.freeYaw -= this.freeYaw * decay;
        this.freePitch -= this.freePitch * decay;
      }
    }

    // Forza dynamic FOV rush + automotive telephoto FOV in Showroom mode
    const aspect = this.camera.aspect || 1.6;
    const portraitBoost = aspect < 0.9 ? (1 - aspect) : 0;
    const targetFov =
      (showroomActive
        ? 46
        : this.mode === 'hood'
          ? 68 + speedRatio * 14
          : this.mode === 'orbit'
            ? 54
            : 60 + speedRatio * 18 + (car.isNitroActive ? 6 : 0)) +
      portraitBoost * (showroomActive ? 12 : 14);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    if (showroomActive) {
      const dist = this.showroomDist + portraitBoost * 2.7;
      const yaw = car.heading + this.showroomYaw;
      desiredPos.set(
        car.x + Math.sin(yaw) * Math.cos(this.showroomPitch) * dist,
        car.y + 0.72 + Math.sin(this.showroomPitch) * dist,
        car.z + Math.cos(yaw) * Math.cos(this.showroomPitch) * dist
      );
      // On narrow portrait phones aim below the car so the car shifts UP into the clear top 38dvh stage!
      const lookYOffset = portraitBoost > 0.15 ? -0.35 : 0.76;
      desiredLook.set(car.x, car.y + lookYOffset, car.z);
    } else if (splashOrbitAngle !== undefined) {
      // Hero showcase camera on splash screen (front 3/4 view showing realistic fascia!)
      const splashDist = 6.2 + portraitBoost * 2.6;
      desiredPos.set(
        car.x + Math.sin(car.heading + 0.55 + splashOrbitAngle) * splashDist,
        car.y + 1.85 + portraitBoost * 0.45,
        car.z + Math.cos(car.heading + 0.55 + splashOrbitAngle) * splashDist
      );
      desiredLook.set(car.x, car.y + 0.85, car.z);
    } else if (this.mode === 'chase-close' || this.mode === 'chase-far') {
      const baseDist = (this.mode === 'chase-far' ? 10.6 : 7.6) + portraitBoost * 3.2;
      const baseHeight = (this.mode === 'chase-far' ? 4.3 : 3.05) + portraitBoost * 0.45;
      const pivotY = 1.05;
      const baseRadius = Math.hypot(baseDist, baseHeight - pivotY);
      const basePitch = Math.atan2(baseHeight - pivotY, baseDist);
      const radius = THREE.MathUtils.clamp(baseRadius * this.zoomScale, 3.6, 24);
      const pitch = THREE.MathUtils.clamp(basePitch + this.freePitch, 0.04, 1.22);
      const camYaw = car.heading + Math.PI + this.freeYaw;
      const aheadBlend = Math.max(0, Math.cos(this.freeYaw));
      const driftSwing = THREE.MathUtils.clamp(-car.lateralSpeed * 0.14, -2.0, 2.0) * aheadBlend;
      const rx = -cosH;
      const rz = sinH;
      const hDist = radius * Math.cos(pitch);
      desiredPos.set(
        car.x + Math.sin(camYaw) * hDist + rx * driftSwing,
        car.y + pivotY + radius * Math.sin(pitch),
        car.z + Math.cos(camYaw) * hDist + rz * driftSwing
      );
      const aheadDist = (7.5 + speedRatio * 4) * aheadBlend;
      desiredLook.set(
        car.x + sinH * aheadDist,
        car.y + 1.05 + 0.20 * aheadBlend,
        car.z + cosH * aheadDist
      );
    } else if (this.mode === 'hood') {
      const lookYaw = car.heading + this.freeYaw;
      desiredPos.set(car.x + sinH * 0.45, car.y + 1.38, car.z + cosH * 0.45);
      desiredLook.set(
        car.x + Math.sin(lookYaw) * Math.cos(this.freePitch) * 28,
        car.y + 1.0 + Math.sin(this.freePitch) * 28,
        car.z + Math.cos(lookYaw) * Math.cos(this.freePitch) * 28
      );
    } else {
      const yaw = car.heading + Math.PI + this.orbitYaw;
      desiredPos.set(
        car.x + Math.sin(yaw) * Math.cos(this.orbitPitch) * this.orbitDist,
        car.y + 1.2 + Math.sin(this.orbitPitch) * this.orbitDist,
        car.z + Math.cos(yaw) * Math.cos(this.orbitPitch) * this.orbitDist
      );
      desiredLook.set(car.x, car.y + 1.05, car.z);
    }

    const lerpRate =
      this.mode === 'hood' && !showroomActive
        ? 1
        : this.dragging || this.isPointerLocked
          ? Math.min(1, dt * 18)
          : Math.min(1, dt * (this.mode === 'orbit' || showroomActive ? 10 : 7.8));
    this.curPos.lerp(desiredPos, lerpRate);
    this.curLook.lerp(desiredLook, Math.min(1, dt * (this.dragging || this.isPointerLocked ? 18 : 12)));

    // Tiny speed vibration for tactile Forza rush
    if (car.speedKmh > 190 && splashOrbitAngle === undefined && !showroomActive) {
      const shake = (speedRatio - 0.72) * 0.09 + (car.isNitroActive ? 0.04 : 0);
      this.curPos.x += (Math.random() - 0.5) * shake;
      this.curPos.y += (Math.random() - 0.5) * shake;
    }

    this.camera.position.copy(this.curPos);
    this.camera.lookAt(this.curLook);
  }
}
