/**
 * Звуки без ассетов: синтез WebAudio.
 * Браузер блокирует автозапуск — unlock() вызывается на первом жесте пользователя.
 */

class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.nextTurretAt = 0;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }

    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.25;
    this.master.connect(this.ctx.destination);

    // Буфер белого шума (2с) — основа взрывов и выстрелов
    const len = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  noise({ duration = 0.3, filterType = 'lowpass', freq = 800, gain = 1, freqEnd = null }) {
    if (!this.ready()) return;

    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    if (freqEnd !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 20), t + duration);
    }

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + duration);

    src.connect(filter).connect(env).connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.05);
  }

  tone({ freq = 440, freqEnd = null, duration = 0.2, type = 'square', gain = 0.5 }) {
    if (!this.ready()) return;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 20), t + duration);
    }

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + duration);

    osc.connect(env).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  // ==== Игровые события ====

  shot() {
    this.noise({ duration: 0.18, filterType: 'bandpass', freq: 1800, freqEnd: 400, gain: 0.7 });
    this.tone({ freq: 300, freqEnd: 80, duration: 0.2, type: 'triangle', gain: 0.3 });
  }

  projectileFlight(durationMs) {
    const duration = Math.max(0.12, Math.min((durationMs || 0) / 1000, 1.5));
    this.noise({ duration, filterType: 'bandpass', freq: 1800, freqEnd: 700, gain: 0.06 });
    this.tone({ freq: 1100, freqEnd: 650, duration, type: 'triangle', gain: 0.045 });
  }

  smoke() {
    this.noise({ duration: 0.35, filterType: 'highpass', freq: 3000, freqEnd: 6000, gain: 0.25 });
  }

  explosion(radius, profile = 'blast') {
    const r = Math.max(radius || 15, 10);
    const styles = {
      light: { noise: 0.42, tone: 110, gain: 0.45 },
      blast: { noise: 0.58, tone: 90, gain: 0.55 },
      heavy: { noise: 0.76, tone: 72, gain: 0.68 },
      nuclear: { noise: 1.05, tone: 50, gain: 0.78 },
      apocalypse: { noise: 1.25, tone: 35, gain: 0.9 },
      roller: { noise: 0.55, tone: 120, gain: 0.48 },
      cluster: { noise: 0.38, tone: 150, gain: 0.35 },
      napalm: { noise: 0.72, tone: 130, gain: 0.5 },
      digger: { noise: 0.46, tone: 100, gain: 0.42 },
      riot: { noise: 0.65, tone: 80, gain: 0.5 },
      dirt: { noise: 0.5, tone: 65, gain: 0.38 },
      tracer: { noise: 0.2, tone: 250, gain: 0.18 }
    };
    const style = styles[profile] || styles.blast;
    this.noise({
      duration: Math.min(style.noise + r / 140, 1.5),
      filterType: 'lowpass',
      freq: profile === 'napalm' ? 1400 : 900,
      freqEnd: 60,
      gain: Math.min(style.gain + r / 180, 1.1)
    });
    this.tone({
      freq: style.tone,
      freqEnd: Math.max(25, style.tone * 0.28),
      duration: Math.min(0.45 + r / 180, 1.4),
      type: profile === 'napalm' ? 'sawtooth' : 'sine',
      gain: Math.min(style.gain, 0.72)
    });

    if (profile === 'cluster' || profile === 'napalm') {
      setTimeout(() => this.noise({
        duration: profile === 'napalm' ? 0.3 : 0.12,
        filterType: 'bandpass',
        freq: profile === 'napalm' ? 1800 : 1300,
        freqEnd: 500,
        gain: profile === 'napalm' ? 0.18 : 0.1
      }), profile === 'napalm' ? 180 : 90);
    }
  }

  turret(delta = 1) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    if (now < this.nextTurretAt) return;
    this.nextTurretAt = now + 0.055;
    const step = Math.max(1, Math.min(Math.abs(delta), 10));
    this.tone({
      freq: 140 + step * 12,
      freqEnd: 95,
      duration: 0.05,
      type: 'square',
      gain: 0.08 + step * 0.006
    });
  }

  fall(distance) {
    // Свист падения
    this.tone({
      freq: 1200,
      freqEnd: 200,
      duration: Math.min(0.2 + (distance || 50) / 400, 0.8),
      type: 'sawtooth',
      gain: 0.15
    });
  }

  click() {
    this.tone({ freq: 700, duration: 0.05, type: 'square', gain: 0.2 });
  }

  coin() {
    this.tone({ freq: 900, duration: 0.08, type: 'square', gain: 0.2 });
    setTimeout(() => this.tone({ freq: 1350, duration: 0.1, type: 'square', gain: 0.2 }), 70);
  }
}

window.sound = new Sound();

// Разблокировка звука на первом жесте пользователя
['keydown', 'pointerdown', 'click'].forEach(ev => {
  window.addEventListener(ev, () => window.sound.unlock(), { once: false, passive: true });
});
