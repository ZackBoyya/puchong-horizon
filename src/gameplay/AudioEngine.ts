type EngineProfileKey = 'hatch' | 'sedan' | 'coupe' | 'supercar';

interface EngineProfileCfg {
  osc1: OscillatorType;
  osc2: OscillatorType;
  osc2Ratio: number;
  baseFreq: number;
  freqScale: number;
  filterFreq: number;
}

const ENGINE_PROFILES: Record<EngineProfileKey, EngineProfileCfg> = {
  hatch: { osc1: 'sawtooth', osc2: 'triangle', osc2Ratio: 0.5, baseFreq: 52, freqScale: 190, filterFreq: 560 },
  sedan: { osc1: 'sawtooth', osc2: 'sine', osc2Ratio: 0.5, baseFreq: 46, freqScale: 165, filterFreq: 480 },
  coupe: { osc1: 'sawtooth', osc2: 'sawtooth', osc2Ratio: 1.5, baseFreq: 42, freqScale: 175, filterFreq: 640 },
  supercar: { osc1: 'sawtooth', osc2: 'square', osc2Ratio: 2.5, baseFreq: 68, freqScale: 260, filterFreq: 980 },
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private profile: EngineProfileKey = 'hatch';
  private prevGear = 1;
  private prevThrottle = 0;
  private lastImpactMs = 0;
  private lastFlutterMs = 0;
  private muted = false;
  private initialized = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.34;
      this.masterGain.connect(this.ctx.destination);

      // Dual oscillator engine synth
      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = ENGINE_PROFILES[this.profile].filterFreq;
      this.engineFilter = engineFilter;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.08;
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = ENGINE_PROFILES[this.profile].osc1;
      this.engineOsc1.frequency.value = 65;
      this.engineOsc1.connect(engineFilter);
      this.engineOsc1.start();

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = ENGINE_PROFILES[this.profile].osc2;
      this.engineOsc2.frequency.value = 32.5;
      this.engineOsc2.connect(engineFilter);
      this.engineOsc2.start();

      // Shared white noise buffer for tire screech, nitro whoosh & monsoon rain
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      this.noiseBuf = noiseBuf;
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      const tireSrc = this.ctx.createBufferSource();
      tireSrc.buffer = noiseBuf;
      tireSrc.loop = true;
      const tireFilter = this.ctx.createBiquadFilter();
      tireFilter.type = 'bandpass';
      tireFilter.frequency.value = 1450;
      tireFilter.Q.value = 3.5;
      this.tireGain = this.ctx.createGain();
      this.tireGain.gain.value = 0;
      tireSrc.connect(tireFilter);
      tireFilter.connect(this.tireGain);
      this.tireGain.connect(this.masterGain);
      tireSrc.start();

      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'lowpass';
      rainFilter.frequency.value = 950;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      const nitroSrc = this.ctx.createBufferSource();
      nitroSrc.buffer = noiseBuf;
      nitroSrc.loop = true;
      const nitroFilter = this.ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 480;
      this.nitroGain = this.ctx.createGain();
      this.nitroGain.gain.value = 0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.masterGain);
      nitroSrc.start();

      this.initialized = true;
    } catch {
      // AudioContext unavailable
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.34, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  public setEngineProfile(profile: EngineProfileKey): void {
    this.profile = profile;
    const cfg = ENGINE_PROFILES[profile];
    if (this.engineOsc1) this.engineOsc1.type = cfg.osc1;
    if (this.engineOsc2) this.engineOsc2.type = cfg.osc2;
    if (this.engineFilter && this.ctx) {
      this.engineFilter.frequency.setTargetAtTime(cfg.filterFreq, this.ctx.currentTime, 0.08);
    }
  }

  public update(
    rpm: number,
    throttle: number,
    driftIntensity: number,
    isNitro: boolean,
    isRain: boolean,
    gear = 1
  ): void {
    if (!this.initialized || !this.ctx || !this.engineOsc1 || !this.engineOsc2) return;
    const now = this.ctx.currentTime;
    const cfg = ENGINE_PROFILES[this.profile];
    const baseFreq = cfg.baseFreq + (rpm / 8000) * cfg.freqScale;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * cfg.osc2Ratio, now, 0.05);
    this.engineFilter?.frequency.setTargetAtTime(
      cfg.filterFreq + (rpm / 8000) * (this.profile === 'supercar' ? 900 : 420) + (isNitro ? 260 : 0),
      now,
      0.06
    );
    this.engineGain?.gain.setTargetAtTime(0.05 + throttle * 0.11 + (isNitro ? 0.05 : 0), now, 0.05);
    this.tireGain?.gain.setTargetAtTime(Math.min(0.22, driftIntensity * 0.18), now, 0.04);
    this.nitroGain?.gain.setTargetAtTime(isNitro ? 0.18 : 0, now, 0.05);
    this.rainGain?.gain.setTargetAtTime(isRain ? 0.09 : 0, now, 0.25);

    // Exhaust upshift pop
    if (gear > this.prevGear && gear >= 2 && throttle > 0.35 && !this.muted) {
      this.playShiftPop();
    }
    // Turbo blow-off valve flutter (stu-tu-tu) on high-RPM throttle lift
    const nowMs = performance.now();
    if (this.prevThrottle > 0.65 && throttle < 0.2 && rpm > 4200 && nowMs - this.lastFlutterMs > 650 && !this.muted) {
      this.lastFlutterMs = nowMs;
      this.playTurboFlutter();
    }
    this.prevGear = gear;
    this.prevThrottle = throttle;
  }

  private playShiftPop(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.24, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.09);
  }

  private playTurboFlutter(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuf) return;
    const start = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = start + i * 0.068;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200 - i * 320, t);
      filter.Q.value = 6;
      const g = this.ctx.createGain();
      const peak = 0.14 * (1 - i * 0.25);
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.058);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.065);
    }
  }

  public playImpact(strength = 8): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastImpactMs < 180) return;
    this.lastImpactMs = nowMs;

    const vol = Math.min(0.45, Math.max(0.08, strength / 24));
    const t = this.ctx.currentTime;
    // Thud oscillator
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.18);
    og.gain.setValueAtTime(vol, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.22);

    // Metallic crunch burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 720;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.65, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.16);
  }

  public playWreckage(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.11);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  public playRefill(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const start = this.ctx.currentTime;
    [440, 587.33, 880, 1174.66].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.001, start + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.22, start + i * 0.055 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, start + i * 0.055 + 0.28);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(start + i * 0.055);
      osc.stop(start + i * 0.055 + 0.3);
    });
  }

  public playChime(kind: 'trap' | 'checkpoint' | 'bank' | 'finish'): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const notes =
      kind === 'finish'
        ? [523.25, 659.25, 783.99, 1046.5]
        : kind === 'trap'
          ? [659.25, 880, 1174.66]
          : kind === 'bank'
            ? [440, 554.37, 659.25]
            : [783.99, 1046.5];

    const start = this.ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.001, start + i * 0.08);
      g.gain.exponentialRampToValueAtTime(0.2, start + i * 0.08 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, start + i * 0.08 + 0.35);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(start + i * 0.08);
      osc.stop(start + i * 0.08 + 0.38);
    });
  }
}
