import * as THREE from 'three';
import { TimeOfDay, WeatherMode } from '../types';
import { WorldHandles } from './WorldBuilder';

interface LightingPreset {
  zenith: number;
  horizon: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunDir: [number, number, number];
  nightFactor: number;
  exposure: number;
}

const PRESETS: Record<TimeOfDay, LightingPreset> = {
  sunset: {
    zenith: 0x1d2b64,
    horizon: 0xf87153,
    fogColor: 0xd98064,
    fogDensity: 0.00052,
    sunColor: 0xffb36b,
    sunIntensity: 2.6,
    hemiSky: 0xff9b7a,
    hemiGround: 0x2f3b32,
    hemiIntensity: 0.85,
    sunDir: [-0.85, 0.28, -0.45],
    nightFactor: 0.42,
    exposure: 1.05,
  },
  midday: {
    zenith: 0x1e6bd6,
    horizon: 0xaed9f5,
    fogColor: 0xc2def0,
    fogDensity: 0.00038,
    sunColor: 0xfff8e7,
    sunIntensity: 3.0,
    hemiSky: 0xdbeafe,
    hemiGround: 0x455941,
    hemiIntensity: 1.15,
    sunDir: [0.35, 0.9, 0.25],
    nightFactor: 0.05,
    exposure: 1.0,
  },
  midnight: {
    zenith: 0x050918,
    horizon: 0x1a264a,
    fogColor: 0x0f172e,
    fogDensity: 0.00068,
    sunColor: 0x89a8ff,
    sunIntensity: 0.72,
    hemiSky: 0x2c3f6e,
    hemiGround: 0x0f1520,
    hemiIntensity: 0.55,
    sunDir: [0.45, 0.7, -0.55],
    nightFactor: 1.0,
    exposure: 1.12,
  },
  dawn: {
    zenith: 0x3b4d8c,
    horizon: 0xfbb698,
    fogColor: 0xe6baa8,
    fogDensity: 0.00062,
    sunColor: 0xffd0a0,
    sunIntensity: 2.1,
    hemiSky: 0xfcd5ce,
    hemiGround: 0x3a4a3f,
    hemiIntensity: 0.88,
    sunDir: [0.85, 0.26, -0.35],
    nightFactor: 0.35,
    exposure: 1.02,
  },
};

export class EnvironmentManager {
  public readonly skyMesh: THREE.Mesh;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public timeOfDay: TimeOfDay = 'sunset';
  public weather: WeatherMode = 'clear';
  public nightFactor = 0.42;

  private readonly skyUniforms: {
    uZenith: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
  };
  private readonly fog: THREE.FogExp2;
  private readonly rainPoints: THREE.Points;
  private readonly rainPositions: Float32Array;
  private readonly rainCount = 3200;
  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly world: WorldHandles;
  private readonly pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, world: WorldHandles) {
    this.scene = scene;
    this.renderer = renderer;
    this.world = world;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    this.fog = new THREE.FogExp2(0xd98064, 0.00052);
    scene.fog = this.fog;

    this.skyUniforms = {
      uZenith: { value: new THREE.Color(PRESETS.sunset.zenith) },
      uHorizon: { value: new THREE.Color(PRESETS.sunset.horizon) },
      uSunDir: { value: new THREE.Vector3(...PRESETS.sunset.sunDir).normalize() },
      uSunColor: { value: new THREE.Color(PRESETS.sunset.sunColor) },
    };

    const skyGeo = new THREE.SphereGeometry(3800, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
          float sunDot = max(dot(normalize(vWorldDir), normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunDot, 12.0) * 0.45;
          col += vec3(1.0, 0.96, 0.9) * pow(sunDot, 220.0) * 1.1;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyMesh);

    this.sunLight = new THREE.DirectionalLight(0xffb36b, 2.6);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1536, 1536);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 460;
    const d = 115;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0xff9b7a, 0x2f3b32, 0.85);
    scene.add(this.hemiLight);

    // Tropical Monsoon Rain particle streaks
    this.rainPositions = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 110;
      this.rainPositions[i * 3 + 1] = Math.random() * 55;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 110;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xcbe5ff,
      size: 0.42,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.rainPoints.frustumCulled = false;
    scene.add(this.rainPoints);

    this.apply();
  }

  public setTimeOfDay(t: TimeOfDay): void {
    this.timeOfDay = t;
    this.apply();
  }

  public cycleTimeOfDay(): TimeOfDay {
    const order: TimeOfDay[] = ['sunset', 'midday', 'midnight', 'dawn'];
    const next = order[(order.indexOf(this.timeOfDay) + 1) % order.length];
    this.setTimeOfDay(next);
    return next;
  }

  public setWeather(w: WeatherMode): void {
    this.weather = w;
    this.apply();
  }

  public cycleWeather(): WeatherMode {
    const order: WeatherMode[] = ['clear', 'overcast', 'rain'];
    const next = order[(order.indexOf(this.weather) + 1) % order.length];
    this.setWeather(next);
    return next;
  }

  public getGripMultiplier(): number {
    return this.weather === 'rain' ? 0.78 : this.weather === 'overcast' ? 0.95 : 1.0;
  }

  private apply(): void {
    const p = PRESETS[this.timeOfDay];
    const isRain = this.weather === 'rain';
    const isOvercast = this.weather === 'overcast' || isRain;

    const zenith = new THREE.Color(p.zenith);
    const horizon = new THREE.Color(p.horizon);
    const fogCol = new THREE.Color(p.fogColor);

    if (isOvercast) {
      const grey = new THREE.Color(this.timeOfDay === 'midnight' ? 0x111827 : 0x5d6b7c);
      zenith.lerp(grey, isRain ? 0.75 : 0.48);
      horizon.lerp(grey, isRain ? 0.72 : 0.45);
      fogCol.lerp(grey, isRain ? 0.7 : 0.42);
    }

    this.skyUniforms.uZenith.value.copy(zenith);
    this.skyUniforms.uHorizon.value.copy(horizon);
    this.skyUniforms.uSunDir.value.set(...p.sunDir).normalize();
    this.skyUniforms.uSunColor.value.set(p.sunColor).multiplyScalar(isOvercast ? 0.25 : 1);

    this.rebuildEnvironmentMap(
      zenith,
      horizon,
      new THREE.Color(p.hemiGround),
      this.skyUniforms.uSunDir.value,
      new THREE.Color(p.sunColor),
      isOvercast
    );

    this.fog.color.copy(fogCol);
    this.fog.density = p.fogDensity * (isRain ? 1.85 : isOvercast ? 1.25 : 1.0);
    this.scene.background = fogCol;

    this.sunLight.color.set(p.sunColor);
    this.sunLight.intensity = p.sunIntensity * (isRain ? 0.45 : isOvercast ? 0.65 : 1.0);
    this.hemiLight.color.set(p.hemiSky);
    this.hemiLight.groundColor.set(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity * (isRain ? 0.85 : 1.0);
    this.renderer.toneMappingExposure = p.exposure;

    this.nightFactor = isRain ? Math.max(p.nightFactor, 0.58) : p.nightFactor;

    // Wet reflective roads during Tropical Monsoon
    for (const mat of this.world.roadMaterials) {
      mat.roughness = isRain ? 0.18 : isOvercast ? 0.55 : 0.72;
      mat.metalness = isRain ? 0.42 : 0.08;
    }

    // Lit building windows & streetlights at dusk/midnight/monsoon
    for (const mat of this.world.emissiveBuildingMaterials) {
      mat.emissiveIntensity = 0.08 + this.nightFactor * 1.15;
    }
    this.world.streetlightHeadMat.emissiveIntensity = 0.15 + this.nightFactor * 2.4;
    this.world.waterMaterial.roughness = isRain ? 0.06 : 0.14;

    this.rainPoints.visible = isRain;
  }

  private rebuildEnvironmentMap(
    zenith: THREE.Color,
    horizon: THREE.Color,
    ground: THREE.Color,
    sunDir: THREE.Vector3,
    sunCol: THREE.Color,
    isOvercast: boolean
  ): void {
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(40, 24, 16);
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uZenith: { value: zenith.clone() },
        uHorizon: { value: horizon.clone() },
        uGround: { value: ground.clone().multiplyScalar(0.95) },
        uSunDir: { value: sunDir.clone().normalize() },
        uSunCol: { value: sunCol.clone() },
        uOvercast: { value: isOvercast ? 1.0 : 0.0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSunDir;
        uniform vec3 uSunCol;
        uniform float uOvercast;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col;
          if (d.y >= 0.0) {
            float t = pow(d.y, 0.52);
            col = mix(uHorizon * 1.15, uZenith, t);
            // Soft overhead sky-studio reflection band for crisp automotive clearcoat highlights
            float band = exp(-pow((d.y - 0.14) * 5.0, 2.0)) * 0.22;
            col += vec3(band);
          } else {
            col = mix(uHorizon * 0.55, uGround, pow(min(1.0, -d.y * 2.5), 0.7));
          }
          float sunDot = max(dot(d, uSunDir), 0.0);
          float sunGlow = mix(pow(sunDot, 16.0) * 0.8 + pow(sunDot, 120.0) * 3.0, pow(sunDot, 6.0) * 0.25, uOvercast);
          col += uSunCol * sunGlow;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(envGeo, envMat);
    envScene.add(dome);

    const nextRT = this.pmrem.fromScene(envScene, 0.025);
    if (this.envRT) {
      this.envRT.dispose();
    }
    this.envRT = nextRT;
    this.scene.environment = nextRT.texture;
    this.scene.environmentIntensity = isOvercast ? 0.55 : 0.78;

    envGeo.dispose();
    envMat.dispose();
  }

  public update(dt: number, targetX: number, targetY: number, targetZ: number): void {
    // Keep sky dome & shadow frustum centered on player car
    this.skyMesh.position.set(targetX, targetY, targetZ);

    const sd = this.skyUniforms.uSunDir.value;
    this.sunLight.position.set(targetX + sd.x * 220, targetY + Math.max(60, sd.y * 220), targetZ + sd.z * 220);
    this.sunLight.target.position.set(targetX, targetY, targetZ);
    this.sunLight.target.updateMatrixWorld();

    if (this.weather === 'rain') {
      this.rainPoints.position.set(targetX, targetY - 10, targetZ);
      const attr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainCount; i++) {
        let y = attr.getY(i) - 58 * dt;
        let x = attr.getX(i) - 6 * dt;
        if (y < -4) {
          y = 52;
          x = (Math.random() - 0.5) * 110;
        }
        attr.setXY(i, x, y);
      }
      attr.needsUpdate = true;
    }
  }
}
