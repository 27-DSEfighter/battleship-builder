import * as THREE from 'three';
import { createDrydock } from './modes/drydockMode';
import { createSail } from './modes/sailMode';
import { unlockAudio, sfx } from './render/audio';
import { createFx } from './render/fx';
import { createOcean } from './render/ocean';
import { detectQuality } from './render/quality';
import { createScene } from './render/sceneManager';
import { ShipEntity } from './render/shipEntity';
import { watchDeviceMode } from './ui/deviceMode';
import { STEEL } from './render/partMeshes';
import { createWake } from './render/wake';
import { createGulls } from './render/birds';
import { loadIslandKit, setFoamLight, tickFoam } from './render/island';
import { WEATHER } from './render/weather';
import { createWeatherPicker } from './ui/weatherPicker';
import { tickFlags } from './render/hullBuilder';
// @ts-ignore
import { Spray } from '../kit/look.js';
// @ts-ignore
import { Mirror } from '../kit/steel.js';

async function boot() {
  watchDeviceMode();
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
  const q = detectQuality();
  const { renderer, scene, camera, controls, sun, look, weather } = await createScene(canvas, q);
  if (matchMedia('(pointer: fine)').matches)
    controls.mouseButtons = { LEFT: -1 as THREE.MOUSE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };

  const ocean = createOcean(q.oceanSegments, sun, scene.background as THREE.Texture);
  const ship = new ShipEntity();
  scene.add(ocean.mesh, ship);
  const spray = new Spray(scene, { max: q.sprayMax, color: '#dce8ee', sun, size: 2.6 });
  const wake = createWake(scene, sun);
  const fx = createFx(scene, q.maxParticles, sun, { puffs: q.maxParticles });
  fx.attachSpray(spray);
  const gulls = createGulls(scene, 14, sun);
  // everything that keeps its own copy of the light is told when the weather changes (looks only: no game value depends on it)
  weather.onChange(() => {
    const w = WEATHER[weather.id], u = ocean.uniforms;
    u.tSky.value = scene.background as THREE.Texture; u.tRing.value = sun.ring;
    u.uSkyRot.value = (sun.turn || 0) / (2 * Math.PI);
    u.uSkyI.value = scene.backgroundIntensity * 0.78;
    u.uEnvI.value = scene.environmentIntensity * 0.66; // the sea keeps its own exposure while the ship takes more sky light
    u.uSunPow.value = w.seaSun;
    u.uSunDir.value.copy(sun.dir); u.uSunCol.value.copy(sun.color);
    u.uSkyAvg.value.copy(weather.skyAvg);
    u.uDeep.value.set(w.deep); u.uCrest.value.set(w.crest); u.uFog.value = w.fog;
    fx.setLight(sun, w.lit, w.wind);
    gulls.setLight(sun, w.lit);
    setFoamLight(w.lit);
    spray.m.uniforms.uC.value.set('#dce8ee').multiplyScalar(w.lit);
    spray.m.uniforms.uL.value.copy(sun.color).multiplyScalar(Math.min(1.1, sun.intensity * 0.3));
  });
  createWeatherPicker(weather);
  const mirror = new Mirror(renderer, scene, ship, { size: 128, height: 14 });
  mirror.use(STEEL);
  const islandKit = await loadIslandKit();
  const drydock = createDrydock(canvas, document.querySelector<HTMLElement>('#panel')!, camera, ship);
  const sail = createSail(canvas, scene, camera, controls, ship, fx, drydock, {
    islandKit, spray, wake,
    audio: (dt, speedRatio, throttle, sailing, power) => sfx.ship(dt, speedRatio, throttle, sailing, power, performance.now() / 1000),
  });
  addEventListener('pointerdown', unlockAudio);
  addEventListener('keydown', unlockAudio);

  // 90: quality that takes care of itself: measure, step down once per step, never back up
  const steps: (() => void)[] = [
    () => { sun.shadow.mapSize.set(1024, 1024); sun.shadow.map?.dispose(); (sun.shadow as any).map = null; renderer.shadowMap.needsUpdate = true; },
    () => { gulls.setCount(6); spray.n = Math.min(spray.n, 420); spray.o.geometry.instanceCount = spray.n; },
    () => { look.o.steps = 8; look.mHalf.defines.STEPS = 8; look.mHalf.needsUpdate = true; },
    () => renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25)),
    () => renderer.setPixelRatio(1),
    () => renderer.setPixelRatio(0.85),
    () => renderer.setPixelRatio(0.72),
  ];
  let stepped = 0, winT = 0, winN = 0, warm = 2.2, windows = 0;
  const measure = (dt: number) => {
    if (windows >= 4) return;
    if (warm > 0) { warm -= dt; return; }
    winT += dt; winN++;
    if (winT < 1.5) return;
    const fps = winN / winT;
    winT = 0; winN = 0; windows++;
    if (fps < 45 && stepped < steps.length) { steps[stepped++](); windows = 0; warm = 0.6; }
  };

  let last = 0, t = 0;
  renderer.setAnimationLoop((ms) => {
    const dt = Math.min(0.05, (ms - last) / 1000);
    last = ms;
    t += dt;
    drydock.update();
    sail.update(dt);
    ocean.update(t, ship.position.x, ship.position.z);
    {
      const si = sail.shipInfo();
      ocean.uniforms.uShip.value.set(si.x, si.z, si.yaw, si.speed);
      ocean.uniforms.uShipDim.value.set(si.length, si.beam, si.height, si.sailing ? 1 : 0);
    }
    tickFlags(t); tickFoam(t);
    controls.update();
    fx.update(dt);
    spray.update(dt);
    gulls.update(dt, t, ship.position, 0);
    sun.follow(ship.position);
    look.o.lamp = sun;
    const shake = fx.offset();
    camera.position.add(shake);
    mirror.update();
    look.render();
    camera.position.sub(shake);
    measure(dt);
  });

  (window as any).game = { ship, look, sun, scene, camera, renderer, ocean, sail, drydock, gulls, spray, wake, fx, controls, weather };
}

void boot();
