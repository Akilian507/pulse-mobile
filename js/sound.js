class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.8;
    this._metroInterval = null;
    this._metroOn = false;
    this._beatIndex = 0;
    this.onBeat = null;
    this.bpm = 160;
    this.accentEvery = 4;
  }

  ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  _tone(freq, duration = 0.08, { type = 'sine', gain = 0.05, when = 0, slideTo = null } = {}) {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const start = Math.max(ctx.currentTime, when || 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), start + duration);
    const peak = gain * this.volume;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  click() {
    this._tone(920, 0.045, { type: 'triangle', gain: 0.035 });
  }

  tick() {
    this._tone(760, 0.06, { type: 'sine', gain: 0.045 });
  }

  countdown() {
    this._tone(680, 0.1, { type: 'sine', gain: 0.07 });
  }

  go() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + 0.01;
    this._tone(780, 0.09, { type: 'sine', gain: 0.07, when: now });
    this._tone(1180, 0.16, { type: 'sine', gain: 0.07, when: now + 0.09 });
  }

  rest() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + 0.01;
    this._tone(520, 0.14, { type: 'sine', gain: 0.06, when: now, slideTo: 420 });
  }

  finish() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + 0.02;
    [660, 880, 1100, 1320].forEach((freq, i) => {
      this._tone(freq, 0.28, { type: 'sine', gain: 0.065, when: now + i * 0.12 });
    });
  }

  error() {
    this._tone(160, 0.18, { type: 'square', gain: 0.045, slideTo: 110 });
  }

  tapTone() {
    this._tone(1000, 0.05, { type: 'triangle', gain: 0.04 });
  }

  startMetronome(bpm, { accentEvery = 4, onBeat = null } = {}) {
    const ctx = this.ensure();
    if (!ctx) return;
    this.stopMetronome();
    this.bpm = Math.min(240, Math.max(30, Math.round(bpm)));
    this.accentEvery = Math.max(1, Math.round(accentEvery));
    this.onBeat = onBeat;
    this._metroOn = true;
    this._beatIndex = 0;
    const secondsPerBeat = 60 / this.bpm;
    let nextTime = ctx.currentTime + 0.08;
    const schedule = () => {
      if (!this._metroOn) return;
      while (nextTime < ctx.currentTime + 0.25) {
        const accent = this._beatIndex % this.accentEvery === 0;
        this._tone(accent ? 1420 : 900, accent ? 0.07 : 0.045, {
          type: 'square',
          gain: accent ? 0.055 : 0.03,
          when: nextTime,
        });
        const index = this._beatIndex;
        const delay = Math.max(0, (nextTime - ctx.currentTime) * 1000);
        setTimeout(() => {
          if (this._metroOn) this.onBeat?.(index, accent);
        }, delay);
        nextTime += secondsPerBeat;
        this._beatIndex++;
      }
    };
    this._metroInterval = setInterval(schedule, 70);
    schedule();
  }

  stopMetronome() {
    this._metroOn = false;
    this.onBeat = null;
    if (this._metroInterval) clearInterval(this._metroInterval);
    this._metroInterval = null;
  }

  get metronomeRunning() {
    return this._metroOn;
  }
}

export const sound = new SoundEngine();
