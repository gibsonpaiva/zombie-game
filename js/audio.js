import { settings } from './settings.js';

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31];

/** All sounds are synthesized at runtime with oscillators and filtered noise. */
class AudioEngine {
  constructor() {
    this.ctx = null;
    this.last = Object.create(null);
    this.xpStep = 0;
    this.xpLast = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    // filtro que abafa tudo por um instante depois de uma explosão perto (zumbido no ouvido)
    this.muff = c.createBiquadFilter();
    this.muff.type = 'lowpass';
    this.muff.frequency.value = 20000;
    this.master.connect(this.muff);
    this.muff.connect(comp);
    comp.connect(c.destination);

    const buf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.applyVolume();
  }

  applyVolume() {
    if (!this.ctx) return;
    const v = settings.muted ? 0 : settings.volume * 0.55;
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
  }

  /** Returns true when the sound may play (context running, not muted, not throttled). */
  ready(name, ms = 0) {
    if (!this.ctx || settings.muted || this.ctx.state !== 'running') return false;
    if (name) {
      const now = performance.now();
      if (now - (this.last[name] || 0) < ms) return false;
      this.last[name] = now;
    }
    return true;
  }

  env(g, t, attack, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  tone({ type = 'sine', f0, f1 = f0, dur = 0.1, vol = 0.2, attack = 0.004, when = 0, filter = null }) {
    const c = this.ctx, t = c.currentTime + when;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.env(g, t, attack, vol, dur);
    let node = o;
    if (filter) {
      const f = c.createBiquadFilter();
      f.type = filter.type;
      f.frequency.value = filter.freq;
      f.Q.value = filter.q || 1;
      o.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise({ dur = 0.1, vol = 0.2, type = 'lowpass', f0 = 1000, f1 = f0, q = 1, attack = 0.002, when = 0 }) {
    const c = this.ctx, t = c.currentTime + when;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    this.env(g, t, attack, vol, dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.master);
    s.start(t, Math.random() * 0.8, dur + 0.05);
  }

  shoot() {
    if (!this.ready('shoot', 40)) return;
    const p = 0.94 + Math.random() * 0.12;
    this.tone({ type: 'square', f0: 640 * p, f1: 110, dur: 0.08, vol: 0.06 });
    this.noise({ dur: 0.07, vol: 0.15, type: 'bandpass', f0: 3200 * p, f1: 700, q: 0.9 });
    this.tone({ type: 'sine', f0: 160, f1: 50, dur: 0.08, vol: 0.12 });
  }

  hit(crit) {
    if (!this.ready('hit', 28)) return;
    this.noise({ dur: 0.06, vol: crit ? 0.22 : 0.13, type: 'lowpass', f0: 1800, f1: 300 });
    this.tone({ type: 'triangle', f0: crit ? 420 : 260, f1: 90, dur: 0.07, vol: crit ? 0.14 : 0.08 });
    if (crit) this.tone({ type: 'square', f0: 1400, f1: 900, dur: 0.05, vol: 0.04, when: 0.01 });
  }

  death() {
    if (!this.ready('death', 45)) return;
    this.noise({ dur: 0.16, vol: 0.15, type: 'lowpass', f0: 1400, f1: 180, q: 3 });
    this.tone({ type: 'sawtooth', f0: 140, f1: 55, dur: 0.16, vol: 0.05, filter: { type: 'lowpass', freq: 600 } });
  }

  explosion() {
    if (!this.ready('boom', 80)) return;
    this.noise({ dur: 0.55, vol: 0.4, type: 'lowpass', f0: 1600, f1: 90, q: 0.7 });
    this.tone({ type: 'sine', f0: 110, f1: 32, dur: 0.5, vol: 0.35 });
  }

  throwGrenade() {
    if (!this.ready('throw', 80)) return;
    this.noise({ dur: 0.2, vol: 0.14, type: 'bandpass', f0: 700, f1: 2600, q: 1.2, attack: 0.03 });
    this.tone({ type: 'triangle', f0: 220, f1: 420, dur: 0.12, vol: 0.06 });
  }

  /**
   * Explosão da granada em camadas: estalo seco, estrondo grave, rumor com eco (os reflexos nos prédios) e uma chuva
   * de estalos pequenos dos pedaços caindo. `prox` (0 a 1) é a proximidade do jogador: longe soa mais baixo; muito
   * perto (> 0,7) entra um zumbido agudo e o som todo fica abafado por ~1,5 s.
   */
  bigExplosion(prox = 0.6) {
    if (!this.ready('bigboom', 80)) return;
    const v = 0.45 + 0.55 * prox;
    this.noise({ dur: 0.12, vol: 0.5 * v, type: 'highpass', f0: 2500, f1: 1200, q: 0.7, attack: 0.001 });
    this.noise({ dur: 1.1, vol: 0.6 * v, type: 'lowpass', f0: 2400, f1: 70, q: 0.7, attack: 0.004 });
    this.tone({ type: 'sine', f0: 100, f1: 22, dur: 0.9, vol: 0.55 * v });
    this.tone({ type: 'sawtooth', f0: 170, f1: 36, dur: 0.45, vol: 0.08 * v, filter: { type: 'lowpass', freq: 520 } });
    this.noise({ dur: 1.8, vol: 0.22 * v, type: 'lowpass', f0: 420, f1: 60, q: 0.9, attack: 0.25, when: 0.08 });
    for (const [w, g] of [[0.19, 0.22], [0.37, 0.12], [0.6, 0.06]]) {
      this.noise({ dur: 0.55, vol: g * v, type: 'lowpass', f0: 900, f1: 90, q: 0.8, attack: 0.01, when: w });
    }
    for (let i = 0; i < 14; i++) {
      this.noise({ dur: 0.05, vol: (0.04 + Math.random() * 0.06) * v, type: 'bandpass', f0: 900 + Math.random() * 2200, f1: 300, q: 1.6, attack: 0.001, when: 0.55 + i * 0.075 + Math.random() * 0.15 });
    }
    if (prox > 0.7) {
      const k = (prox - 0.7) / 0.3;
      this.tone({ type: 'sine', f0: 3300, dur: 1.6, vol: 0.035 * k, attack: 0.15, when: 0.12 });
      if (this.muff) {
        const t = this.ctx.currentTime, f = this.muff.frequency;
        f.cancelScheduledValues(t);
        f.setValueAtTime(700, t + 0.02);
        f.exponentialRampToValueAtTime(20000, t + 1.1 + 0.8 * k);
      }
    }
  }
  grenadeReady() {
    if (!this.ready('gready', 200)) return;
    this.tone({ type: 'square', f0: 880, dur: 0.07, vol: 0.05 });
    this.tone({ type: 'square', f0: 1320, dur: 0.1, vol: 0.05, when: 0.08 });
  }

  /** Chama contínua: ruído filtrado em loop, ligado/desligado com o disparo da torreta. */
  flame(on) {
    if (!this.ctx) return;
    const c = this.ctx;
    if (!this.flameNode) {
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1100;
      f.Q.value = 0.8;
      const lfo = c.createOscillator();
      lfo.frequency.value = 7;
      const lg = c.createGain();
      lg.gain.value = 380;
      lfo.connect(lg);
      lg.connect(f.frequency);
      const g = c.createGain();
      g.gain.value = 0;
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start();
      lfo.start();
      this.flameNode = { g };
    }
    const want = on && !settings.muted && c.state === 'running' ? 0.2 : 0;
    this.flameNode.g.gain.setTargetAtTime(want, c.currentTime, on ? 0.06 : 0.15);
  }

  placeTurret() {
    if (!this.ready('place', 100)) return;
    this.tone({ type: 'square', f0: 140, f1: 60, dur: 0.12, vol: 0.12, filter: { type: 'lowpass', freq: 700 } });
    this.noise({ dur: 0.1, vol: 0.18, type: 'bandpass', f0: 1800, f1: 600, q: 1.5 });
    this.tone({ type: 'triangle', f0: 320, f1: 640, dur: 0.18, vol: 0.06, when: 0.12 });
    this.tone({ type: 'square', f0: 960, dur: 0.05, vol: 0.04, when: 0.28 });
  }

  restStart() {
    if (!this.ready('rest', 500)) return;
    this.tone({ type: 'sine', f0: 392, dur: 0.35, vol: 0.06 });
    this.tone({ type: 'sine', f0: 523.25, dur: 0.5, vol: 0.06, when: 0.14 });
    this.tone({ type: 'triangle', f0: 784, dur: 0.35, vol: 0.02, when: 0.14 });
  }

  placeBarricade() {
    if (!this.ready('bplace', 60)) return;
    this.tone({ type: 'sine', f0: 120, f1: 55, dur: 0.14, vol: 0.16 });
    this.noise({ dur: 0.12, vol: 0.14, type: 'lowpass', f0: 1400, f1: 300 });
    this.tone({ type: 'triangle', f0: 240, f1: 180, dur: 0.06, vol: 0.05, when: 0.02 });
  }

  droneCall() {
    if (!this.ready('dcall', 200)) return;
    this.noise({ dur: 0.5, vol: 0.12, type: 'bandpass', f0: 400, f1: 2400, q: 1.1, attack: 0.08 });
    this.tone({ type: 'sawtooth', f0: 90, f1: 220, dur: 0.45, vol: 0.05, filter: { type: 'lowpass', freq: 800 } });
    this.tone({ type: 'square', f0: 1100, dur: 0.05, vol: 0.03, when: 0.4 });
  }

  droneLeave() {
    if (!this.ready('dleave', 200)) return;
    this.noise({ dur: 0.7, vol: 0.1, type: 'bandpass', f0: 2200, f1: 300, q: 1.1 });
    this.tone({ type: 'sawtooth', f0: 220, f1: 70, dur: 0.6, vol: 0.04, filter: { type: 'lowpass', freq: 800 } });
  }

  /** Jetpack: estalo de ignição e jato de ruído filtrado que sobe (~0,3 s). */
  jetpack() {
    if (!this.ready('jet', 120)) return;
    this.noise({ dur: 0.1, vol: 0.12, type: 'highpass', f0: 3000 });
    this.noise({ dur: 0.32, vol: 0.14, type: 'bandpass', f0: 500, f1: 2600, q: 0.9, attack: 0.04 });
    this.tone({ type: 'sawtooth', f0: 80, f1: 190, dur: 0.28, vol: 0.05, filter: { type: 'lowpass', freq: 900 } });
  }

  droneShot() {
    if (!this.ready('dshot', 45)) return;
    this.tone({ type: 'square', f0: 1500 + Math.random() * 200, f1: 600, dur: 0.045, vol: 0.022 });
    this.noise({ dur: 0.035, vol: 0.03, type: 'highpass', f0: 4500 });
  }

  /** Zumbido dos rotores: serra grave com tremolo, ligado enquanto o drone está no ar. */
  droneHum(on) {
    if (!this.ctx) return;
    const c = this.ctx;
    if (!this.droneNode) {
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 96;
      const osc2 = c.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 193;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 650;
      const trem = c.createGain();
      trem.gain.value = 0.6;
      const lfo = c.createOscillator();
      lfo.frequency.value = 27;
      const lg = c.createGain();
      lg.gain.value = 0.3;
      lfo.connect(lg);
      lg.connect(trem.gain);
      const lvl = c.createGain();
      lvl.gain.value = 0;
      osc.connect(f);
      osc2.connect(f);
      f.connect(trem);
      trem.connect(lvl);
      lvl.connect(this.master);
      osc.start();
      osc2.start();
      lfo.start();
      this.droneNode = { lvl };
    }
    const want = on && !settings.muted && c.state === 'running' ? 0.06 : 0;
    this.droneNode.lvl.gain.setTargetAtTime(want, c.currentTime, on ? 0.15 : 0.25);
  }

  barricadeGone() {
    if (!this.ready('bgone', 80)) return;
    this.noise({ dur: 0.18, vol: 0.1, type: 'lowpass', f0: 1100, f1: 200 });
    this.tone({ type: 'triangle', f0: 200, f1: 110, dur: 0.12, vol: 0.05 });
  }

  barricadeHit() {
    if (!this.ready('bhit', 80)) return;
    this.noise({ dur: 0.07, vol: 0.12, type: 'lowpass', f0: 900, f1: 220 });
    this.tone({ type: 'triangle', f0: 170, f1: 90, dur: 0.08, vol: 0.09 });
  }

  barricadeBreak() {
    if (!this.ready('bbreak', 120)) return;
    this.noise({ dur: 0.4, vol: 0.28, type: 'lowpass', f0: 2200, f1: 150, q: 0.9 });
    this.tone({ type: 'sawtooth', f0: 150, f1: 45, dur: 0.3, vol: 0.09, filter: { type: 'lowpass', freq: 700 } });
    this.noise({ dur: 0.15, vol: 0.12, type: 'highpass', f0: 2500, when: 0.05 });
  }

  botShot() {
    if (!this.ready('bshot', 70)) return;
    this.tone({ type: 'square', f0: 980 + Math.random() * 120, f1: 380, dur: 0.06, vol: 0.03, filter: { type: 'lowpass', freq: 2600 } });
    this.noise({ dur: 0.05, vol: 0.05, type: 'highpass', f0: 2800 });
  }

  botHit() {
    if (!this.ready('bhit', 120)) return;
    this.tone({ type: 'triangle', f0: 420, f1: 150, dur: 0.12, vol: 0.07 });
    this.noise({ dur: 0.07, vol: 0.06, type: 'lowpass', f0: 1200, f1: 300 });
  }

  /** Bot caiu (descendo) ou levantou (subindo). */
  botDown(up) {
    if (!this.ready('bdown', 200)) return;
    const f = up ? [392, 523, 659] : [330, 247, 165];
    f.forEach((x, i) => this.tone({ type: 'triangle', f0: x, dur: 0.16, vol: up ? 0.09 : 0.08, when: i * 0.08 }));
  }

  /** Cadeado abrindo: clique metálico e acorde curto. */
  botFree() {
    if (!this.ready('bfree', 300)) return;
    this.noise({ dur: 0.08, vol: 0.12, type: 'bandpass', f0: 3200, q: 3 });
    this.noise({ dur: 0.08, vol: 0.1, type: 'bandpass', f0: 2400, q: 3, when: 0.12 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone({ type: 'triangle', f0: f, dur: 0.25, vol: 0.1, when: 0.3 + i * 0.08 }));
  }

  turretHit() {
    if (!this.ready('thit', 90)) return;
    this.tone({ type: 'square', f0: 520, f1: 240, dur: 0.07, vol: 0.06, filter: { type: 'bandpass', freq: 900, q: 2 } });
    this.noise({ dur: 0.05, vol: 0.08, type: 'highpass', f0: 3500 });
  }

  turretGone(destroyed) {
    if (!this.ready('tgone', 150)) return;
    if (destroyed) {
      this.noise({ dur: 0.5, vol: 0.3, type: 'lowpass', f0: 1800, f1: 120, q: 0.8 });
      this.tone({ type: 'sawtooth', f0: 200, f1: 40, dur: 0.35, vol: 0.1, filter: { type: 'lowpass', freq: 600 } });
    } else {
      this.tone({ type: 'triangle', f0: 520, f1: 180, dur: 0.3, vol: 0.07 });
    }
  }

  deny() {
    if (!this.ready('deny', 120)) return;
    this.tone({ type: 'square', f0: 190, f1: 120, dur: 0.12, vol: 0.06, filter: { type: 'lowpass', freq: 900 } });
  }

  xp() {
    if (!this.ready('xp', 22)) return;
    const now = performance.now();
    this.xpStep = now - this.xpLast < 450 ? Math.min(this.xpStep + 1, PENTA.length - 1) : 0;
    this.xpLast = now;
    const f = 660 * Math.pow(2, PENTA[this.xpStep] / 12);
    this.tone({ type: 'sine', f0: f, f1: f * 1.5, dur: 0.07, vol: 0.07 });
    this.tone({ type: 'triangle', f0: f * 2, dur: 0.04, vol: 0.025 });
  }

  heal() {
    if (!this.ready('heal', 100)) return;
    [523, 784, 1046].forEach((f, i) => this.tone({ type: 'sine', f0: f, dur: 0.15, vol: 0.09, when: i * 0.06 }));
  }

  levelUp() {
    if (!this.ready()) return;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this.tone({ type: 'triangle', f0: f, dur: 0.22, vol: 0.12, when: i * 0.07 });
      this.tone({ type: 'square', f0: f * 2, dur: 0.08, vol: 0.02, when: i * 0.07 });
    });
    this.noise({ dur: 0.6, vol: 0.05, type: 'highpass', f0: 6000, when: 0.1 });
  }

  hurt() {
    if (!this.ready('hurt', 120)) return;
    this.tone({ type: 'sawtooth', f0: 260, f1: 70, dur: 0.28, vol: 0.16, filter: { type: 'lowpass', freq: 900 } });
    this.noise({ dur: 0.18, vol: 0.18, type: 'lowpass', f0: 900, f1: 200 });
    this.tone({ type: 'square', f0: 880, dur: 0.07, vol: 0.045, when: 0.02 });
    this.tone({ type: 'square', f0: 660, dur: 0.09, vol: 0.045, when: 0.11 });
  }

  zap() {
    if (!this.ready('zap', 90)) return;
    this.tone({ type: 'sawtooth', f0: 1800 + Math.random() * 600, f1: 300, dur: 0.12, vol: 0.045, filter: { type: 'highpass', freq: 800 } });
    this.noise({ dur: 0.1, vol: 0.05, type: 'highpass', f0: 4000 });
  }

  screech() {
    if (!this.ready('screech', 160)) return;
    this.tone({ type: 'sawtooth', f0: 320, f1: 950, dur: 0.3, vol: 0.035, filter: { type: 'bandpass', freq: 1200, q: 4 } });
  }

  alarm() {
    if (!this.ready('alarm', 500)) return;
    for (let i = 0; i < 3; i++) {
      this.tone({ type: 'square', f0: 220, f1: 180, dur: 0.18, vol: 0.06, when: i * 0.26, filter: { type: 'lowpass', freq: 1200 } });
    }
  }

  gameOver() {
    if (!this.ready()) return;
    [392, 311, 233, 174].forEach((f, i) => this.tone({ type: 'triangle', f0: f, f1: f * 0.97, dur: 0.4, vol: 0.12, when: i * 0.22 }));
  }

  uiHover() {
    if (!this.ready('hover', 25)) return;
    this.tone({ type: 'square', f0: 1200, dur: 0.025, vol: 0.02 });
  }

  uiClick() {
    if (!this.ready('click', 30)) return;
    this.tone({ type: 'square', f0: 600, f1: 1100, dur: 0.06, vol: 0.045 });
  }
}

export const sfx = new AudioEngine();
