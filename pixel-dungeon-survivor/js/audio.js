/** audio.js - 8-bit style sound effects synthesised with the Web Audio API. */
const VOLUME = 0.35;
const GEM_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];   // pentatonic, in semitones

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.last = {};
    this.gemStep = 0;
    // Browsers only allow audio after a user gesture.
    for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => this.unlock());
  }

  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : VOLUME;
      this.master.connect(this.ctx.destination);
      // Half a second of noise; holding each value for 4 samples makes it crunchier.
      const length = this.ctx.sampleRate / 2;
      this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const samples = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) samples[i] = i % 4 ? samples[i - 1] : Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : VOLUME;
  }

  /** Connects a source through a decaying volume envelope and plays it. */
  start(source, output, at, duration, volume) {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    output.connect(gain).connect(this.master);
    source.start(at);
    source.stop(at + duration);
  }

  /** Oscillator that slides from one pitch to another. */
  tone(type, from, to, duration, volume, delay = 0) {
    const at = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + duration);
    this.start(osc, osc, at, duration, volume);
  }

  /** Noise through a low-pass filter that slides between two frequencies. */
  noise(from, to, duration, volume) {
    const at = this.ctx.currentTime;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + duration);
    source.connect(filter);
    this.start(source, filter, at, duration, volume);
  }

  notes(pitches, step, duration, volume) {
    pitches.forEach((pitch, i) => this.tone('square', pitch, pitch, duration, volume, i * step));
  }

  /** Plays a named effect. Repeats within 35 ms are dropped to avoid a wall of noise. */
  play(name) {
    if (this.muted || this.ctx?.state !== 'running') return;
    const now = this.ctx.currentTime;
    const since = now - (this.last[name] ?? -1);
    if (since < 0.035) return;
    this.last[name] = now;
    switch (name) {
      case 'shoot': this.tone('square', 760, 220, 0.09, 0.13); break;
      case 'hit': this.tone('square', 260, 120, 0.06, 0.16); break;
      case 'kill': this.noise(3200, 200, 0.18, 0.4); this.tone('square', 320, 50, 0.16, 0.18); break;
      case 'gem': {                                       // quick pickups climb the scale
        this.gemStep = since < 0.5 ? Math.min(this.gemStep + 1, GEM_SCALE.length - 1) : 0;
        const pitch = 620 * 2 ** (GEM_SCALE[this.gemStep] / 12);
        this.tone('square', pitch, pitch * 1.5, 0.08, 0.12);
        break;
      }
      case 'heal': this.notes([523, 784], 0.07, 0.12, 0.18); break;
      case 'dash': this.noise(600, 5000, 0.16, 0.3); break;
      case 'hurt': this.tone('sawtooth', 240, 60, 0.25, 0.35); this.noise(1500, 200, 0.15, 0.3); break;
      case 'spit': this.tone('triangle', 180, 520, 0.18, 0.4); break;
      case 'levelup': this.notes([523, 659, 784, 1047], 0.07, 0.16, 0.2); break;
      case 'wave': this.notes([330, 330, 494], 0.1, 0.14, 0.18); break;
      case 'boss': this.notes([110, 104, 98, 82], 0.16, 0.3, 0.35); break;
      case 'click': this.tone('square', 440, 660, 0.05, 0.15); break;
      case 'gameover': this.notes([392, 330, 262, 196, 131], 0.16, 0.3, 0.25); break;
    }
  }
}
