// Synthesized ambience: wind (band-passed noise), waves (slow swells of low noise) and the odd seagull.
export class Ambience {
  start() {
    if (this.ctx) return this.ctx.resume();
    const ctx = this.ctx = new AudioContext(), len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.5 + b * 3; }
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    this.master = ctx.createGain(); this.master.gain.value = 0.7; this.master.connect(ctx.destination);
    // wind
    this.windBand = ctx.createBiquadFilter(); this.windBand.type = 'bandpass'; this.windBand.frequency.value = 700; this.windBand.Q.value = 0.8;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.05;
    noise().connect(this.windBand).connect(this.windGain).connect(this.master);
    const gust = ctx.createOscillator(), gustAmt = ctx.createGain(); gust.frequency.value = 0.13; gustAmt.gain.value = 250;
    gust.connect(gustAmt).connect(this.windBand.frequency); gust.start();
    // waves
    const low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 450;
    this.waveGain = ctx.createGain(); this.waveGain.gain.value = 0.12;
    const swell = ctx.createOscillator(), swellAmt = ctx.createGain(); swell.frequency.value = 0.18; swellAmt.gain.value = 0.07;
    swell.connect(swellAmt).connect(this.waveGain.gain); swell.start();
    noise().connect(low).connect(this.waveGain).connect(this.master);
    this.gullTimer = setInterval(() => { if (ctx.state === 'running' && Math.random() < 0.35) this.gull(); }, 4000);
  }

  /** @param {number} strength 0 lull, 1 normal, 2 strong */
  setWind(strength) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0.01 + 0.06 * strength, t, 0.8);
    this.windBand.frequency.setTargetAtTime(500 + 350 * strength, t, 0.8);
    this.waveGain.gain.setTargetAtTime(0.08 + 0.05 * strength, t, 1.0);
  }

  /** A short gull cry: two falling squawks. */
  gull() {
    const ctx = this.ctx, t0 = ctx.currentTime;
    for (let k = 0; k < 2 + Math.floor(Math.random() * 2); k++) {
      const t = t0 + k * 0.28, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = 'sawtooth'; f.type = 'bandpass'; f.frequency.value = 2200; f.Q.value = 2;
      o.frequency.setValueAtTime(1500 + Math.random() * 300, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.22);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + 0.25);
    }
  }

  /** A thud and splash, for a boat running aground. */
  crash() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.4);
    g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.5);
  }

  /** Stops all sound while the tab is in the background. */
  pause() { this.ctx?.suspend(); }
  resume() { this.ctx?.resume(); }

  setMuted(m) { if (this.master) this.master.gain.value = m ? 0 : 0.7; }
}
