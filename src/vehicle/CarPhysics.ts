import * as THREE from 'three';
import { CarCustomization, CarSpec } from '../types';
import { WorldMapData } from '../world/MapDataLoader';

export function applyCustomization(baseSpec: CarSpec, custom: CarCustomization): CarSpec {
  let maxSpeedKmh = baseSpec.maxSpeedKmh;
  let accel = baseSpec.accel;
  let brake = baseSpec.brake;
  let grip = baseSpec.grip;
  let driftGrip = baseSpec.driftGrip;
  let turnRate = baseSpec.turnRate;
  let nitroPower = baseSpec.nitroPower;

  if (custom.stage === 1) {
    maxSpeedKmh *= 1.06;
    accel *= 1.1;
    nitroPower *= 1.08;
  } else if (custom.stage === 2) {
    maxSpeedKmh *= 1.12;
    accel *= 1.2;
    nitroPower *= 1.16;
    brake *= 1.06;
  }

  if (custom.preset === 'drift') {
    driftGrip *= 0.84;
    turnRate *= 1.1;
  } else if (custom.preset === 'grip') {
    grip *= 1.16;
    driftGrip *= 1.12;
    turnRate *= 1.05;
  }

  return {
    ...baseSpec,
    color: custom.paintColor,
    maxSpeedKmh: Math.round(maxSpeedKmh),
    accel,
    brake,
    grip,
    driftGrip,
    turnRate,
    nitroPower,
  };
}

export interface CarInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  nitro: boolean;
}

export class CarPhysics {
  public spec: CarSpec;
  public x = 0;
  public y = 0;
  public z = 0;
  public heading = 0; // radians, 0 faces +Z
  public vx = 0;
  public vy = 0;
  public vz = 0;
  public pitch = 0;
  public roll = 0;

  public speedKmh = 0;
  public forwardSpeed = 0;
  public lateralSpeed = 0;
  public steerAngle = 0;
  public wheelSpin = 0;
  public gear = 1;
  public rpm = 1100;
  public nitro = 100; // 0..100
  public isDrifting = false;
  public isBraking = false;
  public isReversing = false;
  public isNitroActive = false;
  public onRoad = true;
  public onBridge = false;
  public airborne = false;
  public airtime = 0;
  public roadName = 'E11 LDP';
  public districtName = 'Bandar Puchong Jaya';
  public hitImpact = 0; // >0 on hard collision this frame

  private readonly mapData: WorldMapData;

  constructor(spec: CarSpec, mapData: WorldMapData) {
    this.spec = spec;
    this.mapData = mapData;
  }

  public setSpec(spec: CarSpec): void {
    this.spec = spec;
  }

  public teleport(x: number, y: number, z: number, heading: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.heading = heading;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.pitch = 0;
    this.roll = 0;
    this.speedKmh = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.steerAngle = 0;
    this.airtime = 0;
    this.airborne = false;
  }

  public step(dt: number, input: CarInput, weatherGripMult: number): void {
    this.hitImpact = 0;
    const clampedDt = Math.min(0.05, dt);

    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    // Forward vector = (sinH, cosH); Right vector = (-cosH, sinH)
    const fwdX = sinH;
    const fwdZ = cosH;
    const rightX = -cosH;
    const rightZ = sinH;

    let fwdVel = this.vx * fwdX + this.vz * fwdZ;
    let latVel = this.vx * rightX + this.vz * rightZ;

    // Sample surface height-aware so car stays cleanly on/under flyovers
    const surface = this.mapData.getSurfaceInfo(this.x, this.z, this.y);
    this.onRoad = surface.onRoad;
    this.onBridge = surface.onBridge;
    this.roadName = surface.roadName;
    this.districtName = this.mapData.getDistrictName(this.x, this.z);

    // Nitro boost
    this.isNitroActive = input.nitro && this.nitro > 1 && input.throttle > 0.05;
    if (this.isNitroActive) {
      this.nitro = Math.max(0, this.nitro - 28 * clampedDt);
    } else {
      const recharge = (this.isDrifting ? 15 : 0) + (Math.abs(fwdVel) > 22 ? 4.5 : 1.5);
      this.nitro = Math.min(100, this.nitro + recharge * clampedDt);
    }

    const maxSpeedMs = (this.spec.maxSpeedKmh / 3.6) * (this.isNitroActive ? 1.18 : 1.0);
    const surfGrip = this.onRoad ? 1.0 : 0.62;
    const effectiveGrip = surfGrip * weatherGripMult;

    // Acceleration / braking / reversing
    this.isBraking = false;
    this.isReversing = false;
    if (input.throttle > 0) {
      const accelBoost = this.isNitroActive ? this.spec.nitroPower : 0;
      const topDrag = Math.max(0, 1 - Math.abs(fwdVel) / (maxSpeedMs + 6));
      fwdVel += (this.spec.accel * (0.45 + 0.55 * topDrag) + accelBoost) * input.throttle * clampedDt;
    }

    if (input.brake > 0) {
      if (fwdVel > 1.5) {
        fwdVel -= this.spec.brake * input.brake * clampedDt;
        this.isBraking = true;
      } else {
        fwdVel -= 18 * input.brake * clampedDt;
        this.isReversing = true;
      }
    }

    if (input.handbrake) {
      this.isBraking = true;
      fwdVel *= Math.exp(-1.15 * clampedDt);
    }

    // Natural drag & off-road rolling resistance
    const drag = this.onRoad ? 0.24 : 0.85;
    fwdVel *= Math.exp(-drag * clampedDt);
    fwdVel = Math.max(-22, Math.min(maxSpeedMs, fwdVel));

    // Steering with speed sensitivity + buttery keyboard drifting
    const speedFactor = Math.min(1, Math.abs(fwdVel) / 10);
    const highSpeedTame = 1 / (1 + Math.abs(fwdVel) * 0.015);
    const driftBoost = input.handbrake ? 1.38 : 1.0;
    const targetSteer = input.steer * 0.52;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, clampedDt * 11);

    const dirSign = fwdVel >= -0.4 ? 1 : -1;
    this.heading += input.steer * this.spec.turnRate * speedFactor * highSpeedTame * driftBoost * dirSign * clampedDt;

    // Recompute basis after yaw update
    const nSin = Math.sin(this.heading);
    const nCos = Math.cos(this.heading);

    // Lateral velocity damping (simcade grip vs drift slide)
    const latGrip = (input.handbrake ? this.spec.driftGrip : this.spec.grip) * effectiveGrip;
    latVel *= Math.exp(-latGrip * clampedDt);

    // Gentle extra slide when aggressively steering at high speed
    if (Math.abs(input.steer) > 0.5 && Math.abs(fwdVel) > 18 && input.handbrake) {
      latVel -= input.steer * 2.2 * clampedDt;
    }

    // Subtle self-aligning counter-steer assist for long controllable touge drifts
    if (Math.abs(latVel) > 3.2 && fwdVel > 10 && Math.abs(input.steer) < 0.15) {
      this.heading += THREE.MathUtils.clamp(-latVel * 0.045, -0.45, 0.45) * clampedDt;
    }

    // Recombine world velocity
    this.vx = nSin * fwdVel - nCos * latVel;
    this.vz = nCos * fwdVel + nSin * latVel;

    // Sub-stepped oriented 3-circle collision (front, center, rear) so car can NEVER tunnel
    // through thin concrete highway dividers, flyover parapets, or viaduct pillars!
    const stepMove = Math.hypot(this.vx, this.vz) * clampedDt;
    const subSteps = Math.max(1, Math.min(6, Math.ceil(stepMove / 0.5)));
    const subDt = clampedDt / subSteps;
    const circleRadius = this.spec.width * 0.48;
    const halfOffset = this.spec.length * 0.27;
    const localOffsets = [0, halfOffset, -halfOffset];
    const b = this.mapData.raw.meta.bounds;
    const pad = 85;

    for (let s = 0; s < subSteps; s++) {
      this.x += this.vx * subDt;
      this.z += this.vz * subDt;

      // World bounds soft bounce
      if (this.x < b.minX - pad) {
        this.x = b.minX - pad;
        this.vx = Math.abs(this.vx) * 0.4;
        this.hitImpact = Math.max(this.hitImpact, 8);
      } else if (this.x > b.maxX + pad) {
        this.x = b.maxX + pad;
        this.vx = -Math.abs(this.vx) * 0.4;
        this.hitImpact = Math.max(this.hitImpact, 8);
      }
      if (this.z < b.minZ - pad) {
        this.z = b.minZ - pad;
        this.vz = Math.abs(this.vz) * 0.4;
        this.hitImpact = Math.max(this.hitImpact, 8);
      } else if (this.z > b.maxZ + pad) {
        this.z = b.maxZ + pad;
        this.vz = -Math.abs(this.vz) * 0.4;
        this.hitImpact = Math.max(this.hitImpact, 8);
      }

      for (const off of localOffsets) {
        const cx = this.x + nSin * off;
        const cz = this.z + nCos * off;
        const col = this.mapData.colliders.resolveCircle(cx, cz, circleRadius, this.y);
        if (col.hit) {
          this.x += col.x - cx;
          this.z += col.z - cz;
          const vn = this.vx * col.nx + this.vz * col.nz;
          if (vn < 0) {
            this.hitImpact = Math.max(this.hitImpact, Math.abs(vn));
            if (col.isBarrier) {
              // Forza-style smooth concrete divider wall-slide & subtle nose realignment
              this.vx -= 1.12 * vn * col.nx;
              this.vz -= 1.12 * vn * col.nz;
              this.vx *= 0.94;
              this.vz *= 0.94;
              const speed = Math.hypot(this.vx, this.vz);
              if (speed > 4) {
                const tangHeading = Math.atan2(this.vx, this.vz);
                let diff = tangHeading - this.heading;
                while (diff > Math.PI) diff -= Math.PI * 2;
                while (diff < -Math.PI) diff += Math.PI * 2;
                if (Math.abs(diff) < 0.75) {
                  this.heading += diff * 0.14;
                }
              }
            } else {
              // Solid building / viaduct pillar bounce
              this.vx -= 1.32 * vn * col.nx;
              this.vz -= 1.32 * vn * col.nz;
              this.vx *= 0.78;
              this.vz *= 0.78;
            }
          }
        }
      }
    }

    // Vertical suspension & multi-level flyover support
    const targetY = this.mapData.getSurfaceInfo(this.x, this.z, this.y).y;
    if (this.y > targetY + 0.35) {
      this.vy -= 22 * clampedDt;
      this.y += this.vy * clampedDt;
      if (this.y <= targetY) {
        this.y = targetY;
        this.vy = 0;
        this.airborne = false;
        this.airtime = 0;
      } else {
        this.airborne = true;
        this.airtime += clampedDt;
      }
    } else {
      const slopeVy = (targetY - this.y) / Math.max(0.016, clampedDt);
      if (slopeVy < -6.5 && this.speedKmh > 120) {
        this.vy = Math.max(-4, this.vy);
        this.y += this.vy * clampedDt;
        this.airborne = true;
        this.airtime += clampedDt;
      } else {
        this.y += (targetY - this.y) * Math.min(1, clampedDt * 22);
        this.vy = Math.max(-5, Math.min(10, slopeVy * 0.25));
        this.airborne = false;
        this.airtime = 0;
      }
    }

    // Pitch & roll from height-aware terrain/flyover slope + acceleration squat/dive + corner roll
    const frontProbe = this.mapData.getSurfaceInfo(this.x + nSin * 2.1, this.z + nCos * 2.1, this.y).y;
    const rearProbe = this.mapData.getSurfaceInfo(this.x - nSin * 2.1, this.z - nCos * 2.1, this.y).y;
    const terrainPitch = Math.atan2(rearProbe - frontProbe, 4.2);
    const accelSquat = input.throttle * -0.025 + (this.isBraking ? 0.032 : 0) + (this.isNitroActive ? -0.028 : 0);
    const targetPitch = terrainPitch + accelSquat;
    const targetRoll = THREE.MathUtils.clamp(-latVel * 0.008 - input.steer * Math.min(1, this.speedKmh / 140) * 0.038, -0.14, 0.14);

    this.pitch += (targetPitch - this.pitch) * Math.min(1, clampedDt * 12);
    this.roll += (targetRoll - this.roll) * Math.min(1, clampedDt * 12);

    this.forwardSpeed = fwdVel;
    this.lateralSpeed = latVel;
    this.speedKmh = Math.hypot(this.vx, this.vz) * 3.6;
    this.wheelSpin += (fwdVel / 0.35) * clampedDt;
    this.isDrifting = Math.abs(latVel) > 3.2 && this.speedKmh > 28 && !this.airborne;

    // 6-speed auto gearbox + RPM readout
    if (this.forwardSpeed < -0.5) {
      this.gear = -1;
      this.rpm = 1400 + Math.min(5800, Math.abs(this.forwardSpeed) * 280);
    } else {
      const ratio = Math.max(0, this.speedKmh / this.spec.maxSpeedKmh);
      if (ratio < 0.17) this.gear = 1;
      else if (ratio < 0.34) this.gear = 2;
      else if (ratio < 0.52) this.gear = 3;
      else if (ratio < 0.7) this.gear = 4;
      else if (ratio < 0.86) this.gear = 5;
      else this.gear = 6;
      const gStarts = [0, 0, 0.15, 0.31, 0.49, 0.67, 0.84];
      const gEnds = [0, 0.19, 0.37, 0.55, 0.73, 0.9, 1.12];
      const gFrac = THREE.MathUtils.clamp((ratio - gStarts[this.gear]) / (gEnds[this.gear] - gStarts[this.gear]), 0, 1);
      this.rpm = 1100 + gFrac * 6900 + (this.isNitroActive ? 450 : 0);
    }
  }
}
