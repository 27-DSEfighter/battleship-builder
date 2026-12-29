let ctx: AudioContext | undefined;
let noise: AudioBuffer;

/** 瀏覽器規定：須在使用者操作後才能啟動音訊 */
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  void ctx.resume();
}
function burst(type: BiquadFilterType, freq: number, dur: number, vol: number) {
  if (!ctx) return;
  const t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noise; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t); src.stop(t + dur);
}
function tone(freq: number, end: number, dur: number, vol: number) {
  if (!ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(end, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + dur);
}
export const sfx = {
  gun(size: number) { burst('lowpass', 900 - size * 500, 0.4 + size, 0.25 + size * 0.3); tone(110 - size * 50, 30, 0.3 + size * 0.5, 0.4); },
  hit() { burst('bandpass', 1800, 0.25, 0.35); tone(420, 90, 0.2, 0.2); },
  splash() { burst('highpass', 1200, 0.6, 0.08); },
};
