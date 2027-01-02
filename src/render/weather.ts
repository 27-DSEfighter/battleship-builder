import * as THREE from 'three';
// @ts-ignore
import { sky } from '../../kit/look.js';

/** 天氣只影響畫面：天空、光線、霧與海色。波形、物理、射程、命中與敵艦 AI 都不讀取這裡的任何值 */
export type WeatherId = 'overcast' | 'sunny' | 'dusk';

export interface WeatherPreset {
  name: string;
  slug: string;               // Poly Haven CC0 天空照片
  sunPower: number;           // 主光強度（打在船上，也決定陰影深淺）
  light: number;              // 環境光倍率（天空照亮船體）
  back: number;               // 天空背景亮度倍率
  fog: number; fogTop: number; // 霧濃度（每公尺）與高度；900 m 最大射程處仍須看得見目標
  exposure: number; contrast: number; saturation: number; warm: number;
  flare: number; shaft: number;
  seaSun: number;             // 海面上的太陽強度
  deep: string; crest: string; // 深水與浪峰顏色
  lit: number;                // 泡沫、水柱、煙等自帶顏色特效的亮度
}

export const WEATHER: Record<WeatherId, WeatherPreset> = {
  overcast: {
    name: '陰天', slug: 'kloofendal_overcast_puresky', sunPower: 1.5, light: 2.3, back: 1,
    fog: 0.00042, fogTop: 120, exposure: 1.3, contrast: 1.24, saturation: 0.86, warm: -0.012, flare: 0, shaft: 0.05,
    seaSun: 0.5, deep: '#14272d', crest: '#456463', lit: 0.86,
  },
  sunny: {
    name: '晴天', slug: 'kloofendal_48d_partly_cloudy_puresky', sunPower: 5.8, light: 2.25, back: 1,
    fog: 0.00017, fogTop: 60, exposure: 1.27, contrast: 1.33, saturation: 1.05, warm: 0.02, flare: 0.6, shaft: 0.2,
    seaSun: 3.0, deep: '#10343e', crest: '#3a7e79', lit: 1,
  },
  dusk: {
    name: '黃昏', slug: 'belfast_sunset_puresky', sunPower: 4.2, light: 1.5, back: 0.9,
    fog: 0.0003, fogTop: 90, exposure: 1.0, contrast: 1.28, saturation: 1.0, warm: 0.03, flare: 0.5, shaft: 0.25,
    seaSun: 1.6, deep: '#101f2b', crest: '#3c5a63', lit: 0.62,
  },
};
export const WEATHER_IDS = Object.keys(WEATHER) as WeatherId[];
const KEY = 'battleship.weather';

/** 記住上次選的天氣；預設為陰天北大西洋 */
export function savedWeather(): WeatherId {
  try { const v = localStorage.getItem(KEY); if (v && v in WEATHER) return v as WeatherId; } catch { /* 私密瀏覽 */ }
  return 'overcast';
}
export function saveWeather(id: WeatherId) { try { localStorage.setItem(KEY, id); } catch { /* 私密瀏覽 */ } }

export interface SkyState { sun: any; background: THREE.DataTexture; skyAvg: THREE.Color; }

/** 載入一張天空並量出太陽方向；只在選用時下載，不會一次載入三張 */
export async function loadSky(id: WeatherId, to: number, shadow: number, map: number) {
  const w = WEATHER[id], holder = new THREE.Scene();
  const sun = await sky(holder, w.slug, { to, sunPower: w.sunPower, shadow, map, light: w.light, back: w.back });
  const bg = holder.background as THREE.DataTexture;
  bg.minFilter = bg.magFilter = THREE.LinearFilter; bg.needsUpdate = true;
  holder.remove(sun, sun.target);
  return { holder, sun, bg, skyAvg: averageSky(bg) };
}

/** 上半天空的平均色：海水與泡沫吃到的漫射光 */
function averageSky(t: THREE.DataTexture) {
  const img = t.image as unknown as { data: ArrayLike<number>; width: number; height: number };
  const half = t.type === THREE.HalfFloatType, v = (i: number) => Math.min(8, half ? THREE.DataUtils.fromHalfFloat(img.data[i]) : img.data[i]);
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < img.height * 0.5; y += 4) for (let x = 0; x < img.width; x += 8) { const i = (y * img.width + x) * 4; r += v(i); g += v(i + 1); b += v(i + 2); n++; }
  return new THREE.Color(r / n, g / n, b / n);
}
