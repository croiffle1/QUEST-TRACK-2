/** Web Audio API 로 만드는 기본 효과음 (파일 없이 오실레이터 · 잡음). 켜고 끄기는 localStorage 에 저장 */
export type SfxName = 'click' | 'buy' | 'sell' | 'fanfare' | 'error' | 'collapse' | 'alert' | 'repel' | 'upgrade';

const KEY = 'snowman-inc:sound';

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  enabled: boolean;

  constructor() {
    this.enabled = localStorage.getItem(KEY) !== 'off';
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    localStorage.setItem(KEY, this.enabled ? 'on' : 'off');
    if (this.enabled) this.play('click');
    return this.enabled;
  }

  /** 브라우저는 사용자 동작 뒤에만 소리를 허락하므로, 처음 재생할 때 만듦 */
  private audio(): { ctx: AudioContext; out: GainNode } | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.25;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.master ? { ctx: this.ctx, out: this.master } : null;
  }

  private tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.6, slideTo?: number): void {
    const a = this.audio();
    if (!a) return;
    const t0 = a.ctx.currentTime + start;
    const osc = a.ctx.createOscillator();
    const g = a.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(a.out);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(start: number, dur: number, vol = 0.5, lowpass = 800): void {
    const a = this.audio();
    if (!a) return;
    const t0 = a.ctx.currentTime + start;
    const len = Math.floor(a.ctx.sampleRate * dur);
    const buf = a.ctx.createBuffer(1, len, a.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = a.ctx.createBufferSource();
    src.buffer = buf;
    const filter = a.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass;
    const g = a.ctx.createGain();
    g.gain.value = vol;
    src.connect(filter).connect(g).connect(a.out);
    src.start(t0);
  }

  play(name: SfxName): void {
    if (!this.enabled) return;
    switch (name) {
      case 'click':
        this.tone(660, 0, 0.06, 'triangle', 0.3);
        break;
      case 'buy':
        this.tone(880, 0, 0.08, 'square', 0.2);
        this.tone(1320, 0.07, 0.12, 'square', 0.2);
        break;
      case 'sell':
        [523, 659, 784].forEach((f, i) => this.tone(f, i * 0.08, 0.18, 'triangle', 0.45));
        break;
      case 'fanfare':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.1, 0.3, 'triangle', 0.5));
        this.tone(1568, 0.45, 0.5, 'sine', 0.4);
        break;
      case 'error':
        this.tone(220, 0, 0.18, 'sawtooth', 0.25, 160);
        break;
      case 'collapse':
        this.noise(0, 0.6, 0.8, 600);
        this.tone(140, 0, 0.5, 'sine', 0.6, 50);
        break;
      case 'alert':
        this.tone(988, 0, 0.12, 'square', 0.25);
        this.tone(740, 0.14, 0.12, 'square', 0.25);
        break;
      case 'repel':
        this.noise(0, 0.25, 0.4, 3000);
        this.tone(400, 0, 0.2, 'sine', 0.3, 900);
        break;
      case 'upgrade':
        [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.06, 0.15, 'square', 0.18));
        break;
    }
  }
}
