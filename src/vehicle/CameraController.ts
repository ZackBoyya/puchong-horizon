import * as THREE from 'three';
import { CameraMode } from '../types';
import { CarPhysics } from './CarPhysics';

export class CameraController {
  public mode: CameraMode = 'chase-close';
  private readonly camera: THREE.PerspectiveCamera;
  private readonly curPos = new THREE.Vector3();
  private readonly curLook = new THREE.Vector3();
  private initialized = false;

  private orbitYaw = 0.6;
  private orbitPitch = 0.32;
  private orbitDist = 9.5;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private lastPinchDist = 0;

  constructor(camera: THREE.PerspectiveCamera, domEl: HTMLElement) {
    this.camera = camera;
    domEl.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'orbit') return;
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.dragging || this.mode !== 'orbit') return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.orbitYaw -= dx * 0.008;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.006, 0.08, 1.15);
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });
    domEl.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'orbit') return;
        this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + e.deltaY * 0.01, 4.5, 24);
      },
      { passive: true }
    );

    // Two-finger pinch-to-zoom for orbit cam on touchscreens
    domEl.addEventListener(
      'touchstart',
      (e) => {
        if (this.mode !== 'orbit' || e.touches.length !== 2) return;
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
        if (this.mode !== 'orbit' || e.touches.length !== 2) return;
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (this.lastPinchDist > 0) {
          this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + (this.lastPinchDist - dist) * 0.04, 4.5, 24);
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
  }

  public cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase-close', 'chase-far', 'hood', 'orbit'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    return this.mode;
  }

  public snapTo(car: CarPhysics): void {
    const sinH = Math.sin(car.heading);
    const cosH = Math.cos(car.heading);
    this.curPos.set(car.x - sinH * 8.2, car.y + 3.4, car.z - cosH * 8.2);
    this.curLook.set(car.x + sinH * 6, car.y + 1.3, car.z + cosH * 6);
    this.camera.position.copy(this.curPos);
    this.camera.lookAt(this.curLook);
    this.initialized = true;
  }

  public update(dt: number, car: CarPhysics, splashOrbitAngle?: number): void {
    if (!this.initialized) this.snapTo(car);

    const sinH = Math.sin(car.heading);
    const cosH = Math.cos(car.heading);
    const speedRatio = Math.min(1, car.speedKmh / 240);

    // Forza dynamic FOV rush + portrait viewport compensation so narrow phone screens keep full road width
    const aspect = this.camera.aspect || 1.6;
    const portraitBoost = aspect < 0.9 ? (1 - aspect) : 0;
    const targetFov =
      (this.mode === 'hood' ? 68 + speedRatio * 14 : this.mode === 'orbit' ? 54 : 60 + speedRatio * 18 + (car.isNitroActive ? 6 : 0)) +
      portraitBoost * 14;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    if (splashOrbitAngle !== undefined) {
      // Hero showcase camera on splash screen
      const splashDist = 8.6 + portraitBoost * 2.8;
      desiredPos.set(
        car.x + Math.sin(car.heading + Math.PI + splashOrbitAngle) * splashDist,
        car.y + 2.8 + portraitBoost * 0.5,
        car.z + Math.cos(car.heading + Math.PI + splashOrbitAngle) * splashDist
      );
      desiredLook.set(car.x, car.y + 1.15, car.z);
    } else if (this.mode === 'chase-close' || this.mode === 'chase-far') {
      const dist = (this.mode === 'chase-far' ? 10.6 : 7.6) + portraitBoost * 3.2;
      const height = (this.mode === 'chase-far' ? 4.3 : 3.05) + portraitBoost * 0.45;
      const driftSwing = THREE.MathUtils.clamp(-car.lateralSpeed * 0.14, -2.0, 2.0);
      const rx = -cosH;
      const rz = sinH;
      desiredPos.set(car.x - sinH * dist + rx * driftSwing, car.y + height, car.z - cosH * dist + rz * driftSwing);
      desiredLook.set(car.x + sinH * (7.5 + speedRatio * 4), car.y + 1.25, car.z + cosH * (7.5 + speedRatio * 4));
    } else if (this.mode === 'hood') {
      desiredPos.set(car.x + sinH * 0.45, car.y + 1.38, car.z + cosH * 0.45);
      desiredLook.set(car.x + sinH * 28, car.y + 1.0, car.z + cosH * 28);
    } else {
      const yaw = car.heading + Math.PI + this.orbitYaw;
      desiredPos.set(
        car.x + Math.sin(yaw) * Math.cos(this.orbitPitch) * this.orbitDist,
        car.y + 1.2 + Math.sin(this.orbitPitch) * this.orbitDist,
        car.z + Math.cos(yaw) * Math.cos(this.orbitPitch) * this.orbitDist
      );
      desiredLook.set(car.x, car.y + 1.05, car.z);
    }

    const lerpRate = this.mode === 'hood' ? 1 : Math.min(1, dt * (this.mode === 'orbit' ? 10 : 7.8));
    this.curPos.lerp(desiredPos, lerpRate);
    this.curLook.lerp(desiredLook, Math.min(1, dt * 12));

    // Tiny speed vibration for tactile Forza rush
    if (car.speedKmh > 190 && splashOrbitAngle === undefined) {
      const shake = (speedRatio - 0.72) * 0.09 + (car.isNitroActive ? 0.04 : 0);
      this.curPos.x += (Math.random() - 0.5) * shake;
      this.curPos.y += (Math.random() - 0.5) * shake;
    }

    this.camera.position.copy(this.curPos);
    this.camera.lookAt(this.curLook);
  }
}
