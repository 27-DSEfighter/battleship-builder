import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { QualityPreset } from './quality';
// @ts-ignore
import { sky, Look, ready } from '../../kit/look.js';

export const SKY_SLUG = 'kloofendal_48d_partly_cloudy_puresky';
export const SUN_TO = 0.72; // radians: ahead of the chase camera (+z), toward +x (screen left), 49 deg off the chase view

export async function createScene(canvas: HTMLCanvasElement, q: QualityPreset) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, Math.min(q.pixelRatio, 1.5)));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 2, 6000);
  camera.position.set(130, 90, 130);
  const controls = new OrbitControls(camera, canvas); // 單指旋轉、雙指縮放、滾輪
  controls.enablePan = false;
  controls.minDistance = 50;
  controls.maxDistance = 450;
  controls.maxPolarAngle = Math.PI * 0.48;

  // one photographed sky: it is background, soft light and mirror at once; the sun lamp is measured from the same photo
  const sun = await sky(scene, SKY_SLUG, { to: SUN_TO, sunPower: 5.8, shadow: 105, map: q.shadowSize >= 2048 ? 2048 : 1024, light: 2.25, back: 1 });
  if (scene.background && (scene.background as THREE.Texture).isTexture) {
    const t = scene.background as THREE.Texture;
    t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  }
  // the kit's camera: contact shade, depth fog that takes the horizon of the photo, sun flare, bloom, film grade
  const look = new Look(renderer, scene, camera, {
    lamp: sun, fog: 0.00017, fogTop: 60, fogColor: '#fff', flare: 0.6, bloom: 0.07, shaft: 0.2,
    exposure: 1.27, contrast: 1.33, saturation: 1.05, warm: 0.02, ao: 1, aoSize: 1.8,
    steps: 16, fill: 0.18, eye: 1, vignette: 0.26, grain: 0.03,
  });
  look.bloom.threshold = 2.2; look.bloom.radius = 0.4; // glow for lamps and sun glints only, never for white paint or sea glare
  await ready();

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  return { renderer, scene, camera, controls, sun, look };
}
