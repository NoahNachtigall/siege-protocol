// audio.js — synthesized Web Audio SFX with indoor reverb feel + the
// user-supplied lobby music track (inlined as a data URI at build time).
// build-standalone.ps1 replaces the token below with base64 audio; when the
// token survives (dev server) the sibling lobby-loop.mp3 file is used.
const LOBBY_AUDIO_SRC = '__LOBBY_AUDIO__';
const SHOTGUN_RELOAD_SRC = '__SHOTGUN_RELOAD_SRC__';

class AudioSystem {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.7;
    this._noiseBuf = null;
    this._lobbyMusicRequested = false;
    this._lobbyEl = null;
    this._shotgunEl = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);

    // Simple indoor "reverb": two feedback delays through a lowpass.
    this.echoIn = this.ctx.createGain();
    this.echoIn.gain.value = 0.22;
    const d1 = this.ctx.createDelay(0.5); d1.delayTime.value = 0.083;
    const d2 = this.ctx.createDelay(0.5); d2.delayTime.value = 0.151;
    const f1 = this.ctx.createGain(); f1.gain.value = 0.34;
    const f2 = this.ctx.createGain(); f2.gain.value = 0.24;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    this.echoIn.connect(d1); d1.connect(f1); f1.connect(lp);
    this.echoIn.connect(d2); d2.connect(f2); f2.connect(lp);
    lp.connect(this.master);

    // Pre-baked white/pink noise buffer.
    const len = this.ctx.sampleRate * 1.2;
    this._noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this._noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + 0.0555 * w;
      b1 = 0.963 * b1 + 0.0750 * w;
      b2 = 0.570 * b2 + 0.1538 * w;
      data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.4;
    }
    if (this._lobbyMusicRequested && this._lobbyEl) this._lobbyEl.play().catch(() => {});
  }

  setVolume(v01) {
    const value = Number(v01);
    if (!Number.isFinite(value)) return;
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master) {
      const now = this._now();
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.volume, now, 0.025);
    }
    this._syncLobbyVolume();
    if (this._shotgunEl && !this._shotgunEl.paused) this._shotgunEl.volume = this.volume * 0.9;
  }

  _now() { return this.ctx.currentTime; }

  // ---- lobby music: the user-supplied track. build-standalone.ps1 replaces
  // LOBBY_AUDIO_SRC with a base64 data URI; in dev the sibling file loads.
  startLobbyMusic() {
    this._lobbyMusicRequested = true;
    if (!this._lobbyEl) {
      const src = LOBBY_AUDIO_SRC.startsWith('__LOBBY') ? './lobby-loop.mp3' : LOBBY_AUDIO_SRC;
      this._lobbyEl = new Audio(src);
      this._lobbyEl.loop = true;
      this._lobbyEl.preload = 'auto';
      window.__lobbyEl = this._lobbyEl;
    }
    this._syncLobbyVolume();
    this.init();
    this._lobbyEl.play().catch(() => {});
  }

  stopLobbyMusic() {
    this._lobbyMusicRequested = false;
    if (this._lobbyEl) this._lobbyEl.pause();
  }

  _syncLobbyVolume() {
    if (this._lobbyEl) this._lobbyEl.volume = Math.max(0, Math.min(1, this.volume)) * 0.55;
  }

  // ---- shotgun reload sample (user-supplied; inlined at build time) ----
  shotgunReload() {
    if (!this._shotgunEl) {
      const src = SHOTGUN_RELOAD_SRC.startsWith('__SHOTGUN') ? './shotgun-reload.mp3' : SHOTGUN_RELOAD_SRC;
      this._shotgunEl = new Audio(src);
      this._shotgunEl.preload = 'auto';
      window.__shotgunEl = this._shotgunEl;
    }
    const el = this._shotgunEl;
    el.currentTime = 0;
    el.volume = Math.max(0, Math.min(1, this.volume)) * 0.9;
    el.play().catch(() => {});
  }

  // quick fade-out when only part of the sample's shells were needed
  shotgunReloadStop() {
    const el = this._shotgunEl;
    if (!el) return;
    const v0 = el.volume;
    const t0 = performance.now();
    const fade = () => {
      const u = Math.min(1, (performance.now() - t0) / 220);
      el.volume = v0 * (1 - u);
      if (u < 1) requestAnimationFrame(fade);
      else { el.pause(); el.currentTime = 0; }
    };
    fade();
  }

  // ---- defender utility SFX (barbed wire / proximity alarm) ----
  utilityPlace() {
    if (!this.ctx) return;
    const t = this._now();
    const osc = this.ctx.createOscillator();
    const level = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.08);
    level.gain.setValueAtTime(0.11, t);
    level.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(level); level.connect(this.master);
    osc.start(t); osc.stop(t + 0.12);
    this._noise(0.12, { gain: 0.16, type: 'highpass', freq: 2400 });
  }

  alarmBeep() {
    if (!this.ctx) return;
    const t = this._now();
    for (let i = 0; i < 3; i++) {
      const at = t + i * 0.16;
      const osc = this.ctx.createOscillator();
      const level = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, at);
      level.gain.setValueAtTime(0.0001, at);
      level.gain.exponentialRampToValueAtTime(0.15, at + 0.015);
      level.gain.exponentialRampToValueAtTime(0.001, at + 0.12);
      osc.connect(level); level.connect(this.master);
      osc.start(at); osc.stop(at + 0.14);
    }
  }

  wireRustle() {
    if (!this.ctx) return;
    this._noise(0.22, { gain: 0.13, type: 'bandpass', freq: 3200, q: 0.8 });
  }

  _noise(dur, { gain = 0.5, type = 'lowpass', freq = 3000, q = 0.8, attack = 0.001, echo = true, playbackRate = 1 } = {}) {
    if (!this.ctx) return;
    const t = this._now();
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    src.playbackRate.value = playbackRate;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g);
    g.connect(this.master);
    if (echo) g.connect(this.echoIn);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  _tone(dur, { freq = 200, freqEnd = null, gain = 0.4, type = 'sine', echo = false } = {}) {
    if (!this.ctx) return;
    const t = this._now();
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd !== null) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    if (echo) g.connect(this.echoIn);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // ---- game sounds ----
  gunshot(kind = 'rifle') {
    if (!this.ctx) return;
    if (kind === 'shotgun') {
      this._noise(0.34, { gain: 0.95, freq: 1400, q: 0.5, playbackRate: 0.7 });
      this._tone(0.22, { freq: 130, freqEnd: 42, gain: 0.8, type: 'triangle' });
    } else if (kind === 'smg') {
      this._noise(0.13, { gain: 0.6, freq: 3400, q: 0.7, playbackRate: 1.3 });
      this._tone(0.07, { freq: 300, freqEnd: 90, gain: 0.4, type: 'square' });
    } else if (kind === 'pistol') {
      this._noise(0.16, { gain: 0.65, freq: 2800, q: 0.7 });
      this._tone(0.09, { freq: 240, freqEnd: 70, gain: 0.45, type: 'square' });
    } else { // rifle
      this._noise(0.2, { gain: 0.8, freq: 2400, q: 0.6 });
      this._tone(0.12, { freq: 200, freqEnd: 55, gain: 0.6, type: 'triangle' });
    }
  }

  botGunshot(dist) {
    if (!this.ctx) return;
    const att = Math.max(0.08, 1 - dist / 45);
    this._noise(0.16, { gain: 0.35 * att, freq: 2000, q: 0.6, playbackRate: 1.1 });
  }

  woodHit()  { this._noise(0.09, { gain: 0.35, type: 'bandpass', freq: 900, q: 2.5, echo: false }); }
  woodBreak() {
    this._noise(0.35, { gain: 0.7, type: 'bandpass', freq: 700, q: 1.2, playbackRate: 0.9 });
    this._noise(0.18, { gain: 0.4, type: 'highpass', freq: 1800, echo: false });
  }
  wallHit()  { this._noise(0.07, { gain: 0.25, type: 'highpass', freq: 1200, echo: false }); }

  explosion() {
    this._noise(0.9, { gain: 1.0, freq: 900, q: 0.4, playbackRate: 0.55 });
    this._tone(0.6, { freq: 90, freqEnd: 26, gain: 1.0, type: 'sine' });
    this._tone(0.25, { freq: 220, freqEnd: 50, gain: 0.5, type: 'sawtooth' });
  }

  flashbang() {
    this._noise(0.12, { gain: 0.8, freq: 4000, q: 0.5 });
    this._tone(1.6, { freq: 3200, gain: 0.16, type: 'sine', echo: true });
    this._tone(1.6, { freq: 4700, gain: 0.1, type: 'sine' });
  }
  throwWhoosh() { this._noise(0.25, { gain: 0.2, type: 'bandpass', freq: 600, q: 1.5, echo: false }); }

  reloadClick(hi = false) {
    this._tone(0.045, { freq: hi ? 1900 : 1100, gain: 0.22, type: 'square', echo: false });
    this._noise(0.05, { gain: 0.16, type: 'highpass', freq: 2500, echo: false });
  }
  reloadDone() { this._tone(0.06, { freq: 1500, gain: 0.25, type: 'square', echo: false }); this._noise(0.06, { gain: 0.2, type: 'highpass', freq: 3000, echo: false }); }

  footstep(crouched = false) {
    this._noise(0.07, { gain: crouched ? 0.05 : 0.13, type: 'lowpass', freq: crouched ? 500 : 900, q: 0.6, echo: false });
  }

  hitmarker() { this._tone(0.05, { freq: 2400, gain: 0.14, type: 'sine', echo: false }); }
  killConfirm() { this._tone(0.09, { freq: 3200, gain: 0.2, type: 'sine', echo: false }); }
  playerHurt() { this._noise(0.2, { gain: 0.4, type: 'lowpass', freq: 500, echo: false }); this._tone(0.18, { freq: 160, freqEnd: 60, gain: 0.3, type: 'sine' }); }

  meleeSwing() { this._noise(0.16, { gain: 0.22, type: 'bandpass', freq: 500, q: 2, echo: false }); }
  meleeHit() { this._noise(0.12, { gain: 0.5, type: 'lowpass', freq: 800, echo: false }); this._tone(0.08, { freq: 120, freqEnd: 50, gain: 0.4, type: 'sine' }); }

  chargePlace() { this._tone(0.08, { freq: 800, gain: 0.2, type: 'square', echo: false }); this._tone(0.08, { freq: 1200, gain: 0.2, type: 'square', echo: false }); }
  chargeBeep() { this._tone(0.06, { freq: 1600, gain: 0.12, type: 'sine', echo: false }); }

  uiClick() { this._tone(0.05, { freq: 900, gain: 0.12, type: 'square', echo: false }); }
}

export const AudioSys = new AudioSystem();