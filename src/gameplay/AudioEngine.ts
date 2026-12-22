export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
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
      engineFilter.frequency.value = 520;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.08;
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 65;
      this.engineOsc1.connect(engineFilter);
      this.engineOsc1.start();

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 32.5;
      this.engineOsc2.connect(engineFilter);
      this.engineOsc2.start();

      // Shared white noise buffer for tire screech, nitro whoosh & monsoon rain
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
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

  public update(rpm: number, throttle: number, driftIntensity: number, isNitro: boolean, isRain: boolean): void {
    if (!this.initialized || !this.ctx || !this.engineOsc1 || !this.engineOsc2) return;
    const now = this.ctx.currentTime;
    const baseFreq = 46 + (rpm / 8000) * 165;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.05);
    this.engineGain?.gain.setTargetAtTime(0.05 + throttle * 0.11 + (isNitro ? 0.05 : 0), now, 0.05);
    this.tireGain?.gain.setTargetAtTime(Math.min(0.22, driftIntensity * 0.18), now, 0.04);
    this.nitroGain?.gain.setTargetAtTime(isNitro ? 0.18 : 0, now, 0.05);
    this.rainGain?.gain.setTargetAtTime(isRain ? 0.09 : 0, now, 0.25);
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
