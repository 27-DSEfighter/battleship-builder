export interface QualityPreset { pixelRatio: number; shadowSize: number; oceanSegments: number; maxParticles: number; }

export const QUALITY: Record<'low' | 'medium' | 'high', QualityPreset> = {
  low: { pixelRatio: 1, shadowSize: 0, oceanSegments: 32, maxParticles: 100 },
  medium: { pixelRatio: 1.5, shadowSize: 1024, oceanSegments: 64, maxParticles: 300 },
  high: { pixelRatio: 2, shadowSize: 2048, oceanSegments: 128, maxParticles: 800 },
};

export function detectQuality(): QualityPreset {
  if (matchMedia('(pointer: fine)').matches) return QUALITY.high;
  return (navigator.hardwareConcurrency ?? 4) <= 4 ? QUALITY.low : QUALITY.medium;
}
