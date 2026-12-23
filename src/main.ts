import * as THREE from 'three';
import './styles.css';
import { ActivityManager } from './gameplay/ActivityManager';
import { AudioEngine } from './gameplay/AudioEngine';
import { ProgressionManager } from './gameplay/ProgressionManager';
import { PropManager } from './gameplay/PropManager';
import { TrafficManager } from './gameplay/TrafficManager';
import { CarSpec, SHOWROOM_PAD } from './types';
import { GarageModal } from './ui/GarageModal';
import { HUD } from './ui/HUD';
import { Minimap } from './ui/Minimap';
import { PhotoModeController } from './ui/PhotoModeController';
import { TouchControls } from './ui/TouchControls';
import { WorldMapModal } from './ui/WorldMapModal';
import { CameraController } from './vehicle/CameraController';
import { buildCarModel, CarMeshRig } from './vehicle/CarModels';
import { applyCustomization, CarInput, CarPhysics } from './vehicle/CarPhysics';
import { ParticleSystem, SkidMarkSystem } from './vehicle/Particles';
import { EnvironmentManager } from './world/EnvironmentManager';
import { buildLandmarks } from './world/LandmarksBuilder';
import { loadMapData } from './world/MapDataLoader';
import { buildWorld } from './world/WorldBuilder';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;

  const isMobile =
    window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 900;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 4600);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Load real Bandar Puchong Jaya OSM + Elevation dataset
  const mapData = await loadMapData();

  // Build spatially chunked world & custom hero landmarks
  const world = buildWorld(mapData);
  scene.add(world.root);

  const landmarks = buildLandmarks(mapData);
  scene.add(landmarks.group);

  const env = new EnvironmentManager(scene, renderer, world);
  if (isMobile) {
    env.sunLight.shadow.mapSize.set(1024, 1024);
  }
  const particles = new ParticleSystem(scene);
  const skidMarks = new SkidMarkSystem(scene);
  const traffic = new TrafficManager(scene, mapData, 36);
  const props = new PropManager(scene, mapData);
  const progression = new ProgressionManager();
  const activities = new ActivityManager(scene, mapData, progression);
  const audio = new AudioEngine();
  const camCtrl = new CameraController(camera, canvas);
  camCtrl.onPointerLockChange = (locked) => {
    hud.showToast({
      title: locked ? 'MOUSE LOOK ON' : 'MOUSE LOOK OFF',
      subtitle: locked ? 'Move mouse freely • Esc or V to exit' : 'Drag & scroll to move camera',
      accent: locked ? '#38bdf8' : '#94a3b8',
    });
  };

  // Player vehicle (restored from ProgressionManager!)
  const initialBase = progression.getSelectedCarSpec();
  const initialCustom = progression.getCustomization(initialBase.id);
  audio.setEngineProfile(initialBase.bodyStyle);
  const physics = new CarPhysics(applyCustomization(initialBase, initialCustom), mapData);
  const spawn = mapData.findBestSpawnPoint();
  physics.teleport(spawn.x, spawn.y, spawn.z, spawn.heading);
  world.updateCulling(physics.x, physics.z);

  let carRig: CarMeshRig = buildCarModel(initialBase, initialCustom, { enableSpotlights: true });
  scene.add(carRig.root);
  let headlightsManualOverride: boolean | null = null;

  camCtrl.snapTo(physics);

  // HUD + Minimap + Interactive World Map + Garage Modal
  let started = false;
  let splashAngle = 0;

  const startDrive = () => {
    if (started) return;
    started = true;
    audio.unlock();
    hud.hideSplash();
    hud.showToast({
      title: 'WELCOME TO PUCHONG JAYA',
      subtitle: "IOI Mall • LRT • Lotus's • SkyPod • SetiaWalk",
      accent: '#ff6a14',
    });
  };

  const fastTravel = (x: number, z: number, label: string) => {
    const pose = mapData.getNearestRoadPose(x, z);
    physics.teleport(pose.x, pose.y, pose.z, pose.heading);
    world.updateCulling(physics.x, physics.z);
    camCtrl.snapTo(physics);
    hud.showToast({ title: 'FAST TRAVEL', subtitle: label, accent: '#38bdf8' });
  };

  const startRaceById = (id: string) => {
    const act = activities.startRace(id);
    if (!act) return;
    const pose = mapData.getNearestRoadPose(act.x, act.z);
    physics.teleport(pose.x, pose.y, pose.z, pose.heading);
    world.updateCulling(physics.x, physics.z);
    camCtrl.snapTo(physics);
    hud.showToast({ title: 'RACE START — 3 AI RIVALS', subtitle: act.name, accent: '#a855f7' });
    audio.playChime('trap');
  };

  const applyPlayerCar = (baseSpec: CarSpec) => {
    const custom = progression.getCustomization(baseSpec.id);
    const tuned = applyCustomization(baseSpec, custom);
    scene.remove(carRig.root);
    carRig.dispose();
    carRig = buildCarModel(baseSpec, custom, { enableSpotlights: true });
    scene.add(carRig.root);
    physics.setSpec(tuned);
    audio.setEngineProfile(baseSpec.bodyStyle);
    hud.setCarBadge(baseSpec, custom);
  };

  let savedRoadPose: { x: number; y: number; z: number; heading: number } | null = null;
  const moveToShowroomPad = () => {
    savedRoadPose = { x: physics.x, y: physics.y, z: physics.z, heading: physics.heading };
    const padY = mapData.getTerrainHeight(SHOWROOM_PAD.x, SHOWROOM_PAD.z) + 0.04;
    physics.teleport(SHOWROOM_PAD.x, padY, SHOWROOM_PAD.z, SHOWROOM_PAD.heading);
    world.updateCulling(physics.x, physics.z);
    camCtrl.snapTo(physics);
  };
  const restoreFromShowroomPad = () => {
    if (!savedRoadPose) return;
    const pose = savedRoadPose;
    savedRoadPose = null;
    physics.teleport(pose.x, pose.y, pose.z, pose.heading);
    world.updateCulling(physics.x, physics.z);
    camCtrl.snapTo(physics);
  };
  const toggleGarage = () => {
    camCtrl.exitPointerLock();
    photoMode.close();
    worldMap.close();
    if (garage.isOpen) {
      garage.close();
    } else {
      moveToShowroomPad();
      garage.open();
    }
  };
  const toggleWorldMap = () => {
    camCtrl.exitPointerLock();
    photoMode.close();
    if (garage.isOpen) {
      garage.close(false); // restore real road pose BEFORE map opens so Fast Travel can never be overwritten
    }
    worldMap.toggle(physics);
  };

  const previewPlayerCar = (baseSpec: CarSpec) => {
    const custom = progression.getCustomization(baseSpec.id);
    scene.remove(carRig.root);
    carRig.dispose();
    carRig = buildCarModel(baseSpec, custom, { enableSpotlights: true });
    scene.add(carRig.root);
  };

  const minimap = new Minimap(mapData);
  const touchControls = new TouchControls();
  const worldMap = new WorldMapModal(
    mapData,
    activities,
    (x, z, label) => {
      startDrive();
      fastTravel(x, z, label);
    },
    (act) => {
      startDrive();
      startRaceById(act.id);
    }
  );
  const garage = new GarageModal(
    progression,
    (spec) => {
      applyPlayerCar(spec);
      hud.showToast({
        title: spec.name.toUpperCase(),
        subtitle: `Stage ${progression.getCustomization(spec.id).stage} • ${progression.getCustomization(spec.id).preset.toUpperCase()}`,
        accent: '#fb923c',
      });
    },
    (spec) => previewPlayerCar(spec),
    () => {
      applyPlayerCar(progression.getSelectedCarSpec());
      restoreFromShowroomPad();
    },
    (dx, dy) => camCtrl.rotateShowroom(dx, dy),
    (deltaY) => camCtrl.applyZoomDelta(deltaY),
    (title, subtitle, accent) => hud.showToast({ title, subtitle, accent })
  );

  const photoMode = new PhotoModeController(camera, canvas, {
    onCycleTime: () => hud.setTimeLabel(env.cycleTimeOfDay()),
    onCycleWeather: () => hud.setWeatherLabel(env.cycleWeather()),
    renderNow: () => renderer.render(scene, camera),
    onToast: (title, subtitle, accent) => hud.showToast({ title, subtitle, accent }),
  });

  const hud = new HUD(hudRoot, minimap, {
    onStartDrive: startDrive,
    onOpenGarage: toggleGarage,
    onExitRace: () => {
      activities.cancelRace();
      hud.showToast({ title: 'RACE EXITED', subtitle: 'Back to Free Roam', accent: '#94a3b8' });
    },
    onCycleTime: () => hud.setTimeLabel(env.cycleTimeOfDay()),
    onCycleWeather: () => hud.setWeatherLabel(env.cycleWeather()),
    onCycleCamera: () => hud.setCameraLabel(camCtrl.cycleMode()),
    onToggleMap: toggleWorldMap,
    onResetRoad: () => {
      const pose = mapData.getNearestRoadPose(physics.x, physics.z);
      physics.teleport(pose.x, pose.y, pose.z, pose.heading);
      camCtrl.snapTo(physics);
    },
    onToggleAudio: () => {
      audio.unlock();
      hud.setMuted(audio.toggleMute());
    },
    onStartNearbyRace: () => {
      if (activities.nearbyRace) {
        startRaceById(activities.nearbyRace.id);
      }
    },
    onToggleTouch: () => {
      const on = touchControls.toggle();
      hud.setTouchLabel(on);
    },
    onTogglePhoto: () => {
      if (!started) startDrive();
      camCtrl.exitPointerLock();
      worldMap.close();
      if (garage.isOpen) garage.close(false);
      photoMode.toggle(physics);
    },
  });
  // Append AFTER new HUD(...) so HUD innerHTML setup does not clear these nodes
  hudRoot.appendChild(touchControls.el);
  hudRoot.appendChild(worldMap.el);
  hudRoot.appendChild(garage.el);
  hudRoot.appendChild(photoMode.el);
  hudRoot.appendChild(photoMode.flashEl);

  hud.setCarBadge(initialBase, initialCustom);
  hud.setTimeLabel(env.timeOfDay);
  hud.setWeatherLabel(env.weather);
  hud.setCameraLabel(camCtrl.mode);
  hud.setTouchLabel(touchControls.isEnabled());

  // Input handling
  const keys = new Set<string>();
  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    if (!keys.has(code)) {
      keys.add(code);
      audio.unlock();
      if (!started && code !== 'KeyM' && code !== 'KeyG') {
        startDrive();
      }
      if (code === 'KeyG') {
        toggleGarage();
      } else if (code === 'KeyP' && started) {
        camCtrl.exitPointerLock();
        worldMap.close();
        if (garage.isOpen) garage.close(false);
        photoMode.toggle(physics);
      } else if (code === 'KeyV' && started && !worldMap.isOpen && !garage.isOpen && !photoMode.isOpen) {
        camCtrl.togglePointerLock();
      } else if (code === 'KeyT') hud.setTimeLabel(env.cycleTimeOfDay());
      else if (code === 'KeyY') hud.setWeatherLabel(env.cycleWeather());
      else if (code === 'KeyC' && !photoMode.isOpen) hud.setCameraLabel(camCtrl.cycleMode());
      else if (code === 'KeyM') {
        toggleWorldMap();
      } else if (code === 'KeyL') {
        const autoOn = env.nightFactor > 0.3;
        headlightsManualOverride = headlightsManualOverride === null ? !autoOn : !headlightsManualOverride;
      } else if (code === 'KeyN') hud.setMuted(audio.toggleMute());
      else if (code === 'KeyR' && !photoMode.isOpen && !garage.isOpen) {
        const pose = mapData.getNearestRoadPose(physics.x, physics.z);
        physics.teleport(pose.x, pose.y, pose.z, pose.heading);
        camCtrl.snapTo(physics);
      } else if (code === 'KeyE' && activities.nearbyRace && !photoMode.isOpen) {
        startRaceById(activities.nearbyRace.id);
      } else if (code === 'Escape') {
        if (photoMode.isOpen) photoMode.close();
        else if (garage.isOpen) garage.close();
        else if (worldMap.isOpen) worldMap.close();
      }
    }
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // Main animation loop
  let prevTime = performance.now();
  let fpsSmooth = 60;
  const worldWheelPos = new THREE.Vector3();
  const worldWheelRight = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  const animate = (now: number) => {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - prevTime) / 1000);
    prevTime = now;
    fpsSmooth += (1 / Math.max(0.001, dt) - fpsSmooth) * 0.08;

    // Photo Mode freezes simulation while letting you orbit & tweak lighting/filters
    if (photoMode.isOpen) {
      env.update(0, physics.x, physics.y, physics.z);
      photoMode.update(dt, physics);
      renderer.render(scene, camera);
      return;
    }

    const modalBlocking = !started || worldMap.isOpen || garage.isOpen;
    touchControls.setHiddenForModal(modalBlocking);

    const tc = touchControls.getInput();
    const keyThrottle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
    const keyBrake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
    const keySteer =
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) -
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);

    const input: CarInput = !modalBlocking
      ? {
          throttle: Math.max(keyThrottle, tc.throttle),
          brake: Math.max(keyBrake, tc.brake),
          steer: Math.abs(tc.steer) > 0.01 ? tc.steer : keySteer,
          handbrake: keys.has('Space') || tc.handbrake,
          nitro: keys.has('ShiftLeft') || keys.has('ShiftRight') || tc.nitro,
        }
      : { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };

    physics.step(dt, input, env.getGripMultiplier());
    world.updateCulling(physics.x, physics.z);

    // Update car 3D rig
    carRig.root.position.set(physics.x, physics.y, physics.z);
    carRig.root.rotation.set(0, physics.heading, 0);
    carRig.bodyGroup.rotation.set(physics.pitch, 0, physics.roll);
    carRig.frontWheelPivots.forEach((p) => {
      p.rotation.y = physics.steerAngle;
    });
    carRig.wheels.forEach((w) => {
      w.rotation.x = physics.wheelSpin;
    });
    const headlightsOn = headlightsManualOverride !== null ? headlightsManualOverride : env.nightFactor > 0.3;
    carRig.setLights(headlightsOn, physics.isBraking, physics.isReversing);

    // Wall-scrape / impact friction sparks & sound
    if (physics.hitImpact > 2.5) {
      particles.spawnSparks(physics.x, physics.y + 0.55, physics.z, Math.min(18, Math.round(physics.hitImpact * 1.4)));
      audio.playImpact(physics.hitImpact);
    }

    // Drift asphalt skid mark ribbons
    const skidActive =
      physics.onRoad &&
      !physics.airborne &&
      (physics.isDrifting || (input.handbrake && physics.speedKmh > 25));
    if (carRig.rearWheelOffsets.length >= 2) {
      worldWheelPos.copy(carRig.rearWheelOffsets[0]).applyAxisAngle(yAxis, physics.heading);
      worldWheelRight.copy(carRig.rearWheelOffsets[1]).applyAxisAngle(yAxis, physics.heading);
      skidMarks.emitWheelPair(
        physics.x + worldWheelPos.x,
        physics.y,
        physics.z + worldWheelPos.z,
        physics.x + worldWheelRight.x,
        physics.y,
        physics.z + worldWheelRight.z,
        skidActive
      );
    }

    // Drift tire smoke & off-road dust
    if (physics.isDrifting || (!physics.onRoad && physics.speedKmh > 25)) {
      const dust = !physics.onRoad;
      for (const roff of carRig.rearWheelOffsets) {
        worldWheelPos.copy(roff).applyAxisAngle(yAxis, physics.heading);
        particles.spawn(
          physics.x + worldWheelPos.x,
          physics.y + 0.18,
          physics.z + worldWheelPos.z,
          (Math.random() - 0.5) * 1.4,
          0.9 + Math.random() * 0.9,
          (Math.random() - 0.5) * 1.4,
          0.55 + Math.random() * 0.25,
          dust ? 0.65 : 0.88,
          dust ? 0.56 : 0.89,
          dust ? 0.42 : 0.92
        );
      }
    }

    // Nitro exhaust flames
    if (physics.isNitroActive) {
      for (const ex of carRig.exhaustOffsets) {
        worldWheelPos.copy(ex).applyAxisAngle(yAxis, physics.heading);
        particles.spawn(
          physics.x + worldWheelPos.x,
          physics.y + worldWheelPos.y,
          physics.z + worldWheelPos.z,
          -Math.sin(physics.heading) * 6,
          0.25,
          -Math.cos(physics.heading) * 6,
          0.16,
          0.25,
          0.75,
          1.0
        );
      }
    }

    particles.update(dt);
    landmarks.update(dt, env.nightFactor);
    env.update(dt, physics.x, physics.y, physics.z);

    traffic.update(dt, physics, env.nightFactor, () => {
      activities.addSkill('NEAR MISS', 500);
      hud.showToast({ title: 'NEAR MISS!', subtitle: '+500 SKILL', accent: '#facc15' });
    });

    props.update(
      dt,
      physics,
      (x, y, z) => {
        activities.addSkill('WRECKAGE', 250);
        particles.spawnSparks(x, y, z, 6);
        audio.playWreckage();
      },
      (pit) => {
        progression.addRewards(250, 100);
        audio.playRefill();
        hud.showToast({
          title: `${pit.brand} PIT-STOP`,
          subtitle: '100% NOS REFILLED • +250 CR • +100 XP',
          accent: pit.color,
        });
      }
    );

    activities.update(
      dt,
      physics,
      (toast) => hud.showToast(toast),
      (kind) => audio.playChime(kind)
    );

    audio.update(
      physics.rpm,
      input.throttle,
      physics.isDrifting ? Math.min(1, Math.abs(physics.lateralSpeed) / 10) : 0,
      physics.isNitroActive,
      env.weather === 'rain',
      physics.gear
    );

    if (garage.isOpen) {
      camCtrl.update(dt, physics, undefined, true);
    } else if (!started) {
      splashAngle += dt * 0.18;
      camCtrl.update(dt, physics, splashAngle);
    } else {
      camCtrl.update(dt, physics);
    }

    hud.update(dt, physics, traffic, activities, fpsSmooth);
    renderer.render(scene, camera);
  };

  requestAnimationFrame(animate);
}

bootstrap().catch((err) => {
  console.error('Failed to boot Puchong Horizon:', err);
  const el = document.getElementById('hud-root');
  if (el) {
    el.innerHTML = `<div style="padding:32px;color:#fff;font-family:sans-serif"><h2>Error loading Puchong Horizon</h2><pre>${String(err)}</pre></div>`;
  }
});
