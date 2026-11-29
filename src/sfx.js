// ============================================================================
//  sfx.js — WebAudio で合成する効果音 (音声ファイルなし)
//  Tiny synthesized sound effects, no audio files.
// ============================================================================
export class Sfx {
  constructor() { this.ac = null; this.muted = false; }
  unlock() {
    if (!this.ac) { try { this.ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; } }
    if (this.ac.state === 'suspended') this.ac.resume();
  }
  tone(f0, f1, dur, type = 'square', vol = 0.08, delay = 0) {
    if (this.muted || !this.ac) return;
    const ac = this.ac, t = ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  noise(dur, vol = 0.1, freq = 800) {
    if (this.muted || !this.ac) return;
    const ac = this.ac, t = ac.currentTime;
    const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
    s.connect(f).connect(g).connect(ac.destination); s.start(t);
  }
  jump() { this.tone(260, 520, 0.12, 'square', 0.05); }
  wall() { this.tone(330, 700, 0.12, 'square', 0.05); this.noise(0.06, 0.06, 2000); }
  land(v) { this.noise(0.08, Math.min(0.12, v / 2000), 600); }
  nudge() { this.tone(880, 1200, 0.04, 'triangle', 0.04); }
  bonk() { this.tone(180, 90, 0.08, 'square', 0.05); }
  gem() { this.tone(988, 988, 0.07, 'square', 0.04); this.tone(1319, 1319, 0.16, 'square', 0.04, 0.07); }
  checkpoint() { [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.12, 'triangle', 0.06, i * 0.07)); }
  die() { this.tone(400, 60, 0.35, 'sawtooth', 0.06); this.noise(0.2, 0.08, 1200); }
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, f, 0.18, 'square', 0.05, i * 0.11)); }
}
