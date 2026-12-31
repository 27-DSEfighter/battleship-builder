import * as THREE from 'three';
// @ts-ignore
import { surface } from '../../kit/look.js';

// 保留鋼板凹凸，但不使用鏽蝕色彩貼圖；顏色改為乾淨軍艦塗裝
const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white.colorSpace = THREE.SRGBColorSpace;
white.needsUpdate = true;
const CLEAN: Record<string, string> = {
  '#d4e0e7': '#7f8b93', '#1a1e21': '#15181b', '#7a342b': '#6e2b24', '#cfdde6': '#7b868e',
  '#343b41': '#2b3035', '#8a4038': '#77332c', '#c6d4dd': '#848f97', '#9aa2a6': '#646c71',
};

export function paint(o: { tint: string; rough?: number; [key: string]: unknown }) {
  const m = surface('rusty_metal_02', { ...o, tint: CLEAN[o.tint] ?? o.tint, bump: 0.35, vary: 0.07 });
  m.map = white;
  return m;
}
