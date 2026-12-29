import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { QualityPreset } from './quality';

export function createScene(canvas: HTMLCanvasElement, q: QualityPreset) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: q.pixelRatio > 1 });
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.pixelRatio));
  renderer.shadowMap.enabled = q.shadowSize > 0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a9c3d1');
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 2000);
  camera.position.set(130, 90, 130);
  const controls = new OrbitControls(camera, canvas); // 單指旋轉、雙指縮放、滾輪
  controls.enablePan = false;
  controls.minDistance = 50;
  controls.maxDistance = 450;
  controls.maxPolarAngle = Math.PI * 0.48;

  scene.add(new THREE.HemisphereLight('#e8f2ff', '#24404f', 1.8));
  const sun = new THREE.DirectionalLight('#fff1d6', 2);
  sun.position.set(80, 140, 60);
  if (q.shadowSize) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    Object.assign(sun.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120, far: 400 });
  }
  scene.add(sun);

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  return { renderer, scene, camera, controls };
}
