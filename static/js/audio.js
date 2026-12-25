// Tiny synth for music and sound effects. No audio files needed.

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.muted = false;
    try {
      this.muted = localStorage.getItem("ringout_muted") === "1";
    } catch (_) { /* ignore */ }
    this.wantMusic = false;
    this.musicTimer = null;
    this.step = 0;
    this._gates = new Map();
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended" && !this.muted) {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.62;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.85;
      this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.42;
      this.musicBus.connect(this.master);
    } catch (_) {
      this.ctx = null;
      return;
    }
    if (this.ctx.state === "suspended" && !this.muted) {
      this.ctx.resume().catch(() => {});
    }
    if (this.wantMusic) this._startMusic();
  }

  setMuted(muted) {
    this.muted = !!muted;
    try {
      localStorage.setItem("ringout_muted", this.muted ? "1" : "0");
    } catch (_) { /* ignore */ }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.62, this.ctx.currentTime, 0.02);
    }
    if (this.muted) {
      this._stopMusic();
    } else {
      this.unlock();
      if (this.wantMusic) this._startMusic();
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  enterGame() {
    this.wantMusic = true;
    if (!this.muted) {
      this.unlock();
      this._startMusic();
    }
  }

  leaveGame() {
    this.wantMusic = false;
    this._stopMusic();
  }

  _gate(key, ms) {
    const t = performance.now();
    const last = this._gates.get(key) || 0;
    if (t - last < ms) return false;
    this._gates.set(key, t);
    return true;
  }

  _tone(freq, opts = {}) {
    if (!this.ctx || this.muted) return;
    const {
      end = freq, type = "sine", dur = 0.15, vol = 0.2, delay = 0,
      attack = 0.006, bus = "sfx",
    } = opts;
    try {
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (end !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), t0 + dur);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(bus === "music" ? this.musicBus : this.sfxBus);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
    } catch (_) { /* audio can fail silently */ }
  }

  _noise(opts = {}) {
    if (!this.ctx || this.muted) return;
    const {
      dur = 0.12, vol = 0.15, type = "lowpass", freq = 1200, endFreq = null,
      q = 0.8, delay = 0, bus = "sfx",
    } = opts;
    try {
      const sr = this.ctx.sampleRate;
      const len = Math.max(1, Math.floor(sr * dur));
      const buf = this.ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = type;
      filt.Q.value = q;
      const t0 = this.ctx.currentTime + delay;
      filt.frequency.setValueAtTime(Math.max(40, freq), t0);
      if (endFreq) {
        filt.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
      }
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filt);
      filt.connect(gain);
      gain.connect(bus === "music" ? this.musicBus : this.sfxBus);
      src.start(t0);
      src.stop(t0 + dur + 0.04);
    } catch (_) { /* ignore */ }
  }

  click() {
    this._tone(640, { end: 820, type: "square", dur: 0.045, vol: 0.035 });
  }

  dash(vol = 1, mega = false) {
    if (!this._gate("dash", 35)) return;
    this._noise({ dur: 0.16, vol: 0.2 * vol, type: "bandpass", freq: mega ? 1350 : 820, endFreq: mega ? 320 : 260, q: 1.1 });
    this._tone(mega ? 360 : 300, { end: mega ? 110 : 92, type: "sawtooth", dur: 0.18, vol: 0.07 * vol });
    if (mega) this._tone(880, { end: 440, type: "triangle", dur: 0.2, vol: 0.09 * vol });
  }

  hit(mega = false, vol = 1) {
    if (!this._gate("hit", 28)) return;
    this._tone(mega ? 115 : 140, { end: 42, type: "sine", dur: mega ? 0.3 : 0.22, vol: 0.42 * vol });
    this._noise({ dur: 0.12, vol: 0.24 * vol, type: "lowpass", freq: 950, endFreq: 200 });
    this._tone(85, { end: 40, type: "square", dur: 0.07, vol: 0.07 * vol });
    if (mega) {
      this._tone(180, { end: 50, type: "sine", dur: 0.34, vol: 0.24 * vol, delay: 0.03 });
      this._tone(1200, { end: 500, type: "triangle", dur: 0.16, vol: 0.08 * vol });
    }
  }

  block(vol = 1) {
    if (!this._gate("block", 40)) return;
    this._tone(880, { end: 1320, type: "triangle", dur: 0.14, vol: 0.22 * vol });
    this._tone(1760, { type: "sine", dur: 0.22, vol: 0.1 * vol, delay: 0.03 });
  }

  pickup(kind, vol = 1) {
    if (!this._gate("pickup-" + kind, 60)) return;
    const notes = kind === "shield" ? [76, 83, 88] : kind === "star" ? [79, 83, 86, 91] : [72, 76, 79, 84];
    notes.forEach((n, i) => {
      this._tone(midi(n), { type: "triangle", dur: 0.12, vol: 0.14 * vol, delay: i * 0.055 });
    });
    this._tone(midi(notes[notes.length - 1] + 12), { type: "sine", dur: 0.25, vol: 0.08 * vol, delay: notes.length * 0.055 });
  }

  steal(vol = 1) {
    if (!this._gate("steal", 70)) return;
    this._tone(880, { end: 1320, type: "square", dur: 0.09, vol: 0.07 * vol });
    this._tone(1320, { end: 660, type: "triangle", dur: 0.16, vol: 0.13 * vol, delay: 0.05 });
    this._noise({ dur: 0.08, vol: 0.1 * vol, type: "highpass", freq: 2800 });
  }

  zoneMove(vol = 1) {
    if (!this._gate("zonemove", 260)) return;
    [72, 76, 79].forEach((n, i) => this._tone(midi(n), { type: "sine", dur: 0.16, vol: 0.1 * vol, delay: i * 0.06 }));
  }

  meteorWarn(vol = 1) {
    if (!this._gate("meteorwarn", 180)) return;
    this._tone(190, { end: 130, type: "sawtooth", dur: 0.2, vol: 0.055 * vol });
  }

  meteorBoom(vol = 1) {
    if (!this._gate("meteorboom", 60)) return;
    this._tone(130, { end: 34, type: "sine", dur: 0.36, vol: 0.4 * vol });
    this._noise({ dur: 0.3, vol: 0.22 * vol, type: "lowpass", freq: 1100, endFreq: 140 });
    this._tone(70, { end: 40, type: "square", dur: 0.12, vol: 0.06 * vol });
  }

  bombPass(vol = 1) {
    if (!this._gate("bombpass", 55)) return;
    this._tone(520, { end: 980, type: "triangle", dur: 0.11, vol: 0.15 * vol });
    this._tone(980, { end: 740, type: "square", dur: 0.07, vol: 0.045 * vol, delay: 0.05 });
  }

  bombBoom(vol = 1) {
    if (!this._gate("bombboom", 120)) return;
    this._tone(160, { end: 32, type: "sine", dur: 0.48, vol: 0.46 * vol });
    this._tone(90, { end: 40, type: "sawtooth", dur: 0.3, vol: 0.12 * vol });
    this._noise({ dur: 0.4, vol: 0.28 * vol, type: "lowpass", freq: 1400, endFreq: 120 });
    this._tone(1200, { end: 300, type: "triangle", dur: 0.14, vol: 0.07 * vol });
  }

  ko(vol = 1) {
    if (!this._gate("ko", 55)) return;
    this._tone(420, { end: 55, type: "sawtooth", dur: 0.45, vol: 0.14 * vol });
    this._tone(150, { end: 38, type: "sine", dur: 0.35, vol: 0.4 * vol });
    this._noise({ dur: 0.3, vol: 0.16 * vol, type: "bandpass", freq: 700, endFreq: 140, q: 0.8 });
  }

  count(n) {
    if (!this._gate("count", 45)) return;
    this._tone(n <= 1 ? 700 : 540, { type: "square", dur: 0.09, vol: 0.075 });
  }

  go() {
    if (!this._gate("go", 100)) return;
    this._tone(660, { type: "square", dur: 0.12, vol: 0.1 });
    this._tone(990, { type: "triangle", dur: 0.35, vol: 0.18, delay: 0.05 });
    this._tone(1320, { type: "sine", dur: 0.3, vol: 0.1, delay: 0.09 });
  }

  roundWin(isMe = false) {
    if (!this._gate("roundwin", 200)) return;
    const seq = isMe ? [72, 76, 79, 84] : [67, 72, 76];
    seq.forEach((n, i) => this._tone(midi(n), { type: "triangle", dur: 0.22, vol: 0.15, delay: i * 0.1 }));
    if (isMe) this._tone(midi(88), { type: "sine", dur: 0.45, vol: 0.14, delay: 0.42 });
  }

  champion(isMe = false) {
    if (!this._gate("champion", 300)) return;
    const seq = isMe ? [72, 76, 79, 84, 88, 84, 88, 91] : [69, 72, 76, 79, 76, 72, 76, 79];
    seq.forEach((n, i) => this._tone(midi(n), { type: "triangle", dur: 0.25, vol: 0.15, delay: i * 0.11 }));
    [72, 76, 79, 84].forEach((n) => this._tone(midi(n), { type: "sawtooth", dur: 0.7, vol: 0.03, delay: 0.95 }));
  }

  shrinkWarn() {
    if (!this._gate("shrinkwarn", 500)) return;
    [0, 0.17].forEach((d) => this._tone(300, { end: 248, type: "sawtooth", dur: 0.14, vol: 0.065, delay: d }));
  }

  join(vol = 0.5) {
    if (!this._gate("join", 80)) return;
    this._tone(520, { end: 780, type: "triangle", dur: 0.12, vol: 0.1 * vol });
  }

  // ---- background music ------------------------------------------------
  _startMusic() {
    if (this.musicTimer || !this.ctx || this.muted || !this.wantMusic) return;
    this.step = 0;
    this.musicTimer = setInterval(() => this._musicStep(), 196);
    this._musicStep();
  }

  _stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  _musicStep() {
    if (!this.ctx || this.muted || !this.wantMusic) return;
    const s = this.step++ % 16;
    const bass = [33, 0, 33, 36, 0, 33, 40, 0, 33, 0, 36, 33, 0, 43, 40, 36];
    const arp = [0, 69, 0, 72, 76, 0, 72, 0, 69, 0, 76, 79, 0, 76, 72, 0];
    if (bass[s]) {
      this._tone(midi(bass[s]), { type: "sawtooth", dur: 0.2, vol: 0.06, bus: "music" });
      this._tone(midi(bass[s] + 12), { type: "triangle", dur: 0.14, vol: 0.035, bus: "music" });
    }
    if (s % 4 === 0) {
      this._tone(140, { end: 42, type: "sine", dur: 0.16, vol: 0.22, bus: "music" });
    }
    if (s % 2 === 0) {
      this._noise({ dur: 0.035, vol: 0.03, type: "highpass", freq: 6500, bus: "music" });
    }
    if (s === 4 || s === 12) {
      this._noise({ dur: 0.09, vol: 0.055, type: "bandpass", freq: 1800, q: 1.2, bus: "music" });
    }
    if (arp[s]) {
      this._tone(midi(arp[s] + 12), { type: "triangle", dur: 0.26, vol: 0.022, bus: "music" });
    }
  }
}
