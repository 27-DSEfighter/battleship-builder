import * as THREE from 'three';
import { createDrydock } from './modes/drydockMode';
import { createSail } from './modes/sailMode';
import { unlockAudio } from './render/audio';
import { createFx } from './render/fx';
import { createOcean } from './render/ocean';
import { detectQuality } from './render/quality';
import { createScene } from './render/sceneManager';
import { ShipEntity } from './render/shipEntity';
import { watchDeviceMode } from './ui/deviceMode';

watchDeviceMode();
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const q = detectQuality();
const { renderer, scene, camera, controls, sun } = createScene(canvas, q);
if (matchMedia('(pointer: fine)').matches)
  controls.mouseButtons = { LEFT: -1 as THREE.MOUSE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
const ocean = createOcean(q.oceanSegments);
const ship = new ShipEntity();
scene.add(ocean.mesh, ship);
const drydock = createDrydock(canvas, document.querySelector<HTMLElement>('#panel')!, camera, ship);

const fx = createFx(scene, q.maxParticles);
const sail = createSail(canvas, scene, camera, controls, ship, fx, drydock);
addEventListener('pointerdown', unlockAudio);
addEventListener('keydown', unlockAudio);
let last = 0;

renderer.setAnimationLoop((ms) => {
  const dt = Math.min(0.05, (ms - last) / 1000);
  last = ms;
  drydock.update();
  sail.update(dt);
  ocean.update(ms / 1000, ship.position.x, ship.position.z);
  controls.update();
  fx.update(dt);
  sun.target.position.copy(ship.position);
  sun.position.set(ship.position.x + 80, 140, ship.position.z + 60);
  const shake = fx.offset();
  camera.position.add(shake);
  renderer.render(scene, camera);
  camera.position.sub(shake);
});
