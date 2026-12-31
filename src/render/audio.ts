let ctx: AudioContext | undefined;
let noise: AudioBuffer;
let master: GainNode | undefined;
let seaGain: GainNode, hissGain: GainNode, windGain: GainNode, washGain: GainNode, engGain: GainNode, engLP: BiquadFilterNode;
let engOsc: OscillatorNode[] = [], engSub: OscillatorNode[] = [];
let started = false, gullTimer = 6;

function makeNoise(c: AudioContext, sec: number) {
  const b = c.createBuffer(1, c.sampleRate * sec, c.sampleRate), d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.6 + last * 3.0; }
  return b;
}
function loop(c: AudioContext, buf: AudioBuffer, type: BiquadFilterType, freq: number, q: number, gain: number) {
  const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(master!);
  src.start();
  return { f, g };
}

/** 瀏覽器規定：須在使用者操作後才能啟動音訊 */
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    noise = makeNoise(ctx, 2.5);
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    // sea bed (94): near wind swell + far surf hiss, each breathing on its own slow LFO
    const bed = loop(ctx, noise, 'lowpass', 360, 0.5, 0.16); seaGain = bed.g;
    const hiss = loop(ctx, noise, 'bandpass', 2100, 0.45, 0.05); hissGain = hiss.g;
    const wind = loop(ctx, noise, 'bandpass', 480, 0.6, 0.0); windGain = wind.g;
    const wash = loop(ctx, noise, 'lowpass', 190, 0.7, 0.0); washGain = wash.g;
    for (const [node, rate, depth, base] of [[seaGain, 0.09, 0.45, 0.16], [hissGain, 0.125, 0.7, 0.05]] as const) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = rate; lg.gain.value = depth * base;
      lfo.connect(lg).connect(node.gain); lfo.start();
    }
    // ship's machinery (91 adapted to a steam plant): 4 saws at the shaft rate and its half, soft-clipped, low-passed by throttle, plus intake noise
    engLP = ctx.createBiquadFilter(); engLP.type = 'lowpass'; engLP.frequency.value = 260; engLP.Q.value = 0.8;
    const shaper = ctx.createWaveShaper(); const curve = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = (i / 127.5) - 1; curve[i] = Math.tanh(x * 2.2); } shaper.curve = curve;
    engGain = ctx.createGain(); engGain.gain.value = 0;
    engLP.connect(shaper).connect(engGain).connect(master);
    for (const [mul, type, det] of [[1, 'sawtooth', 0], [0.5, 'sawtooth', 3], [1, 'sawtooth', 7], [2.01, 'square', -5]] as const) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = 30 * mul; o.detune.value = det; g.gain.value = mul === 0.5 ? 0.5 : 0.22;
      o.connect(g).connect(engLP); o.start(); engOsc.push(o);
      if (mul === 1) engSub.push(o);
    }
    const intake = ctx.createBufferSource(); intake.buffer = noise; intake.loop = true;
    const ib = ctx.createBiquadFilter(); ib.type = 'bandpass'; ib.frequency.value = 900; ib.Q.value = 0.5;
    const ig = ctx.createGain(); ig.gain.value = 0.12; intake.connect(ib).connect(ig).connect(engLP); intake.start();
    started = true;
  }
  void ctx.resume();
}
function burst(type: BiquadFilterType, freq: number, dur: number, vol: number) {
  if (!ctx || !master) return;
  const t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noise; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t); src.stop(t + dur);
}
function tone(freq: number, end: number, dur: number, vol: number) {
  if (!ctx || !master) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(end, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur);
}
/** one gull cry somewhere off the bow or quarter */
function gull(pan: number, far: number) {
  if (!ctx || !master) return;
  const t = ctx.currentTime, n = 2 + Math.floor(Math.random() * 3);
  for (let k = 0; k < n; k++) {
    const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
    const t0 = t + k * (0.22 + Math.random() * 0.08), f0 = 1500 + Math.random() * 500;
    o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f0 * 0.62, t0 + 0.16);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f0; bp.Q.value = 2.5;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.045 / far, t0 + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.19);
    p.pan.value = pan;
    o.connect(bp).connect(g).connect(p).connect(master); o.start(t0); o.stop(t0 + 0.22);
  }
}
export const sfx = {
  gun(size: number) { burst('lowpass', 900 - size * 500, 0.4 + size, 0.25 + size * 0.3); tone(110 - size * 50, 30, 0.3 + size * 0.5, 0.4); },
  hit() { burst('bandpass', 1800, 0.25, 0.35); tone(420, 90, 0.2, 0.2); },
  splash() { burst('highpass', 1200, 0.6, 0.08); burst('lowpass', 320, 0.9, 0.1); },
  /** called every frame from the game loop: speed and throttle 0..1, sailing = in trial-sail mode, power = the ship has engines */
  ship(dt: number, speed: number, throttle: number, sailing: boolean, power: boolean, t: number) {
    if (!ctx || !started) return;
    const now = ctx.currentTime, s = Math.max(0, Math.min(1, speed)), th = Math.max(0, Math.min(1, Math.abs(throttle)));
    const k = sailing ? 1 : 0.45; // drydock: quieter sea, no engines
    seaGain.gain.setTargetAtTime(0.16 * k, now, 0.6);
    hissGain.gain.setTargetAtTime(0.05 * k, now, 0.6);
    windGain.gain.setTargetAtTime(sailing ? 0.015 + 0.16 * s * s : 0.02, now, 0.4);
    washGain.gain.setTargetAtTime(sailing ? 0.02 + 0.22 * s * s : 0, now, 0.3);
    const drive = sailing && power ? Math.max(s, th * 0.75) : 0;
    const f = 24 + 34 * drive;
    for (const o of engOsc) { const mul = o.frequency.value / Math.max(1, 30); o.frequency.setTargetAtTime(f * (mul > 1.5 ? 2.01 : mul > 0.7 && mul < 1.4 ? 1 : 0.5) * (mul > 0.7 && mul < 1.4 && o.detune.value === 7 ? 1 : 1), now, 0.25); }
    engLP.frequency.setTargetAtTime(220 + 2100 * (0.25 * th + 0.75 * drive), now, 0.2);
    engGain.gain.setTargetAtTime(sailing && power ? 0.05 + 0.2 * drive : 0, now, 0.3);
    gullTimer -= dt;
    if (gullTimer <= 0) { gullTimer = 7 + Math.random() * 16; if (sailing) gull(Math.random() * 1.6 - 0.8, 0.7 + Math.random() * 1.3); }
  },
};
export type Sfx = typeof sfx;
