import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { QualityPreset } from './quality';
// @ts-ignore
import { Look, ready } from '../../kit/look.js';
import { loadSky, savedWeather, WEATHER, WEATHER_IDS, type WeatherId } from './weather';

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
  const load = (id: WeatherId) => loadSky(id, SUN_TO, 105, q.shadowSize >= 2048 ? 2048 : 1024);
  let current = savedWeather(), first: Awaited<ReturnType<typeof load>> | null = null;
  // a missing sky file must not stop the game: try the chosen one first, then the others
  for (const id of [current, ...WEATHER_IDS.filter((w) => w !== current)]) {
    try { first = await load(id); current = id; break; } catch (e) { console.warn('sky failed', id, e); }
  }
  if (!first) throw new Error('no sky could be loaded');
  const sun = first.sun;
  let skyAvg = first.skyAvg;
  scene.add(sun, sun.target);
  const useSky = (h: THREE.Scene) => {
    scene.environment = h.environment; scene.background = h.background;
    scene.environmentRotation.copy(h.environmentRotation); scene.backgroundRotation.copy(h.backgroundRotation);
    scene.environmentIntensity = h.environmentIntensity; scene.backgroundIntensity = h.backgroundIntensity;
  };
  useSky(first.holder);
  // the kit's camera: contact shade, depth fog that takes the horizon of the photo, sun flare, bloom, film grade
  const look = new Look(renderer, scene, camera, {
    lamp: sun, fog: 0.00017, fogTop: 60, fogColor: '#fff', flare: 0.6, bloom: 0.07, shaft: 0.2,
    exposure: 1.27, contrast: 1.33, saturation: 1.05, warm: 0.02, ao: 1, aoSize: 1.8,
    steps: 16, fill: 0.18, eye: 1, vignette: 0.26, grain: 0.03,
  });
  look.bloom.threshold = 2.2; look.bloom.radius = 0.4; // glow for lamps and sun glints only, never for white paint or sea glare
  await ready();

  const grade = (id: WeatherId) => {
    look.u.tR.value = sun.ring; // the fog pass reads this before Look refreshes it, so never leave a disposed strip here
    const w = WEATHER[id];
    Object.assign(look.o, { fog: w.fog, fogTop: w.fogTop, exposure: w.exposure, contrast: w.contrast, saturation: w.saturation, warm: w.warm, flare: w.flare, shaft: w.shaft, ring: sun.ring });
  };
  grade(current);
  const listeners: (() => void)[] = [];
  let ticket = 0;
  const weather = {
    get id() { return current; },
    get skyAvg() { return skyAvg; },
    /** run now and again after every change of weather */
    onChange(f: () => void) { listeners.push(f); f(); },
    /** swap sky, light, fog and grade. The lamp object stays the same one, so everything holding it stays valid. false = superseded or not loaded, nothing changed */
    async set(id: WeatherId) {
      const mine = ++ticket;
      if (id === current) return true;
      let n: Awaited<ReturnType<typeof load>>;
      try { n = await load(id); } catch (e) { console.warn('sky failed', id, e); return false; }
      if (mine !== ticket) { n.bg.dispose(); n.sun.ring.dispose(); n.sun.dispose(); return false; }
      const oldBg = scene.background as THREE.Texture, oldRing = sun.ring as THREE.Texture;
      current = id; skyAvg = n.skyAvg;
      sun.color.copy(n.sun.color); sun.intensity = n.sun.intensity;
      sun.dir.copy(n.sun.dir); sun.turn = n.sun.turn; sun.k = n.sun.k; sun.ring = n.sun.ring;
      useSky(n.holder); grade(id);
      n.sun.dispose();
      listeners.forEach((f) => f());
      oldBg.dispose(); oldRing.dispose(); // one sky in memory at a time
      return true;
    },
  };

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  return { renderer, scene, camera, controls, sun, look, weather };
}
