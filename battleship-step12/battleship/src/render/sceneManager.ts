import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { QualityPreset } from './quality';

export function createScene(canvas: HTMLCanvasElement, q: QualityPreset) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: q.pixelRatio > 1 });
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.pixelRatio));
  renderer.shadowMap.enabled = q.shadowSize > 0;

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const x = c.getContext('2d')!;
  const sky = x.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, '#2f619c'); sky.addColorStop(0.45, '#c3d5de'); sky.addColorStop(0.55, '#8fa9b5'); sky.addColorStop(1, '#1d3440');
  x.fillStyle = sky; x.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 90; i++) { // 雲
    x.fillStyle = `rgba(255,255,255,${0.04 + Math.random() * 0.08})`;
    x.beginPath(); x.ellipse(Math.random() * 512, 50 + Math.random() * 60, 12 + Math.random() * 30, 3 + Math.random() * 6, 0, 0, 7); x.fill();
  }
  const skyMap = new THREE.CanvasTexture(c);
  skyMap.mapping = THREE.EquirectangularReflectionMapping;
  skyMap.colorSpace = THREE.SRGBColorSpace;
  scene.background = scene.environment = skyMap;
  scene.fog = new THREE.Fog('#c3d5de', 700, 2000);
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 2000);
  camera.position.set(130, 90, 130);
  const controls = new OrbitControls(camera, canvas); // 單指旋轉、雙指縮放、滾輪
  controls.enablePan = false;
  controls.minDistance = 50;
  controls.maxDistance = 450;
  controls.maxPolarAngle = Math.PI * 0.48;

  scene.add(new THREE.HemisphereLight('#e8f2ff', '#24404f', 0.9));
  const sun = new THREE.DirectionalLight('#fff1d6', 2);
  sun.position.set(80, 140, 60);
  if (q.shadowSize) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    Object.assign(sun.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120, far: 400 });
  }
  scene.add(sun, sun.target);

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  return { renderer, scene, camera, controls, sun };
}
