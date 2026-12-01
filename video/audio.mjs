// Synthesises the soundtrack (music + effects as ONE piece on ONE beat grid) and writes a 16-bit stereo WAV.
// 96 BPM, A minor feel: Am – F – C – G. Every hit is counted from the first frame (t = 0), so nothing drifts.
import fs from "node:fs";

const SR = 44100;
const BPM = 96, BEAT = 60 / BPM, EIGHTH = BEAT / 2;
const beats = [8, 10, 8, 14, 12, 8, 14, 10, 12, 10];
const starts = []; let acc = 0; for (const b of beats) { starts.push(acc * BEAT); acc += b; }
const TOTAL = acc * BEAT;
const N = Math.ceil(TOTAL * SR) + SR; // +1s tail
const L = new Float32Array(N), R = new Float32Array(N);

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const env = (t, a, d) => (t < 0 ? 0 : Math.min(1, t / a) * Math.exp(-t / d));
function add(t0, dur, fn, gain = 1, pan = 0) {
  const i0 = Math.floor(t0 * SR), n = Math.floor(dur * SR);
  const gl = gain * (pan <= 0 ? 1 : 1 - pan), gr = gain * (pan >= 0 ? 1 : 1 + pan);
  for (let i = 0; i < n && i0 + i < N; i++) { const v = fn(i / SR); L[i0 + i] += v * gl; R[i0 + i] += v * gr; }
}
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;

// chords (MIDI): Am F C G, one per bar (4 beats)
const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const bars = Math.ceil(TOTAL / (4 * BEAT));
for (let b = 0; b < bars; b++) {
  const t0 = b * 4 * BEAT, ch = chords[b % 4], dur = 4 * BEAT;
  // pad: soft sines with slow attack/release, slightly detuned between channels
  ch.forEach((m) => {
    for (const [pan, det] of [[-0.5, 0.997], [0.5, 1.003]]) {
      const f = mtof(m + 12) * det;
      add(t0, dur + 0.4, (t) => Math.sin(2 * Math.PI * f * t) * Math.min(1, t / 0.5) * Math.min(1, (dur + 0.4 - t) / 0.6) * 0.045, 1, pan);
    }
  });
  // bass: root on beat 1 and the "and" of 2
  const root = mtof(ch[0] - 12);
  for (const off of [0, 2.5 * BEAT]) add(t0 + off, 0.6, (t) => Math.sin(2 * Math.PI * root * t) * env(t, 0.01, 0.22) * 0.32);
  // pluck arpeggio on eighths
  const pat = [0, 1, 2, 1, 0, 1, 2, 1];
  pat.forEach((k, i) => {
    const f = mtof(ch[k] + 24), tt = t0 + i * EIGHTH;
    add(tt, 0.7, (t) => { const ph = 2 * Math.PI * f * t; return (Math.sin(ph) + 0.25 * Math.sin(2 * ph)) * env(t, 0.004, 0.16) * 0.085; }, 1, i % 2 ? 0.35 : -0.35);
  });
}
// drums: soft kick on every beat, closed hat on every off-eighth
for (let k = 0; k * BEAT < TOTAL; k++) {
  add(k * BEAT, 0.3, (t) => Math.sin(2 * Math.PI * (45 + 90 * Math.exp(-t * 28)) * t) * env(t, 0.002, 0.09) * 0.42);
  add(k * BEAT + EIGHTH, 0.06, (t) => rnd() * env(t, 0.001, 0.018) * 0.06, 1, 0.3);
}
// scene cuts: riser into the cut (the last beat), soft boom exactly on the cut
starts.slice(1).forEach((s) => {
  add(s - BEAT, BEAT, (t) => rnd() * Math.pow(t / BEAT, 2.2) * 0.07, 1, 0);
  add(s, 1.1, (t) => Math.sin(2 * Math.PI * (38 + 60 * Math.exp(-t * 9)) * t) * env(t, 0.002, 0.35) * 0.55);
});
// key moments on the eighth-note grid: AI card (t≈20.31), opt-out (t≈33.44), headcount total (t≈55.94)
for (const m of [20.3125, 33.4375, 55.9375]) {
  const tq = Math.round(m / EIGHTH) * EIGHTH;
  [[880, 0], [1318.5, 0.04]].forEach(([f, d]) => add(tq + d, 1.4, (t) => Math.sin(2 * Math.PI * f * t) * env(t, 0.003, 0.5) * 0.07, 1, 0.2));
}
// final chord swell on the outro downbeat
{ const t0 = starts[9]; [57, 60, 64, 69].forEach((m) => add(t0, 6.4, (t) => Math.sin(2 * Math.PI * mtof(m) * t) * Math.min(1, t / 0.12) * Math.min(1, (6.4 - t) / 1.2) * 0.05, 1, m % 2 ? 0.3 : -0.3)); }

// master: fade in/out, soft limiter, normalise to about -3 dBFS
let peak = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR, f = Math.min(1, t / 0.4) * Math.min(1, Math.max(0, (TOTAL + 0.6 - t) / 1.6));
  L[i] = Math.tanh(L[i] * f * 1.2); R[i] = Math.tanh(R[i] * f * 1.2);
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const norm = 0.7 / peak;
const out = Buffer.alloc(44 + N * 4);
out.write("RIFF", 0); out.writeUInt32LE(36 + N * 4, 4); out.write("WAVEfmt ", 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { out.writeInt16LE(Math.round(L[i] * norm * 32767), 44 + i * 4); out.writeInt16LE(Math.round(R[i] * norm * 32767), 46 + i * 4); }
fs.writeFileSync("brag-output/work/music.wav", out);
console.log(`music.wav: ${TOTAL.toFixed(2)}s of video, ${(N / SR).toFixed(2)}s of audio, ${BPM} BPM, cuts at`, starts.map((s) => s.toFixed(2)).join(", "));
