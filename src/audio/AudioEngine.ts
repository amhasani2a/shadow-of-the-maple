import type { BiomeId, SwordStance } from '../types';

/**
 * Zero-Asset Procedural Web Audio Engine
 * Synthesizes:
 *  - Dynamic Japanese Pentatonic Music (Hirajoshi & In Sen scales) with Koto, Shakuhachi flute & Combat Taiko drums
 *  - Ambient wind soundscape
 *  - Crisp melee combat SFX (steel parry clangs, sword whooshes, posture break gongs, arrows, surface footsteps)
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private masterVolume = 0.72;
  private musicEnabled = true;
  private combatIntensity = 0; // 0 = peaceful exploration, 1 = intense duel/boss
  private targetIntensity = 0;
  private currentBiome: BiomeId = 'bamboo';

  private stepIndex = 0;
  private nextStepTime = 0;
  private musicTimer: number | null = null;

  // Hirajoshi scale in Hz (D4, E4, F4, A4, Bb4, D5, E5, F5, A5)
  private readonly hirajoshi = [293.66, 329.63, 349.23, 440.0, 466.16, 587.33, 659.25, 698.46, 880.0];
  // In Sen scale in Hz (D4, Eb4, G4, A4, C5, D5, Eb5, G5) — darker martial tone
  private readonly inSen = [293.66, 311.13, 392.0, 440.0, 523.25, 587.33, 622.25, 783.99];

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.34 : 0;
      this.musicGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.masterGain);

      this.noiseBuffer = this.createNoiseBuffer(2.0);
      this.startAmbientWind();
      this.startMusicScheduler();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.05);
    }
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(enabled ? 0.34 : 0, this.ctx.currentTime, 0.12);
    }
  }

  public updateState(biome: BiomeId, inCombat: boolean, isBossFight: boolean, dt: number): void {
    this.currentBiome = biome;
    this.targetIntensity = isBossFight ? 1.0 : inCombat ? 0.72 : 0.0;
    const rate = this.targetIntensity > this.combatIntensity ? 2.4 : 0.7;
    this.combatIntensity += (this.targetIntensity - this.combatIntensity) * Math.min(1, dt * rate);

    if (this.windFilter && this.windGain && this.ctx) {
      const now = this.ctx.currentTime;
      const baseFreq = biome === 'shrine' ? 560 : biome === 'maple' ? 420 : biome === 'village' ? 290 : 350;
      const windLevel = biome === 'shrine' ? 0.11 : biome === 'maple' ? 0.08 : 0.06;
      const sway = Math.sin(now * 0.45) * 90;
      this.windFilter.frequency.setTargetAtTime(baseFreq + sway, now, 0.2);
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.3);
    }
  }

  private createNoiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink-ish tilt for richer organic wind & percussive transients
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.6));
    }
    return buffer;
  }

  private startAmbientWind(): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 360;
    filter.Q.value = 3.2;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.06;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.windFilter = filter;
    this.windGain = gain;
  }

  private startMusicScheduler(): void {
    if (!this.ctx) return;
    this.nextStepTime = this.ctx.currentTime + 0.15;
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || !this.musicEnabled) return;
      while (this.nextStepTime < this.ctx.currentTime + 0.25) {
        this.scheduleMusicStep(this.stepIndex, this.nextStepTime);
        const bpm = 76 + this.combatIntensity * 42; // 76 BPM calm -> 118 BPM intense Taiko
        const sixteenth = 60 / bpm / 2; // eighth-note pulse
        this.nextStepTime += sixteenth;
        this.stepIndex = (this.stepIndex + 1) % 32;
      }
    }, 65);
  }

  private scheduleMusicStep(step: number, time: number): void {
    if (!this.ctx || !this.musicGain) return;
    const scale =
      this.currentBiome === 'village' || this.currentBiome === 'shrine' || this.combatIntensity > 0.5
        ? this.inSen
        : this.hirajoshi;

    // 1. Koto plucked melody (sparse contemplative pattern during exploration, driving ostinato in combat)
    const kotoPattern = [0, -1, 3, -1, 4, 3, -1, 1, 0, -1, 5, -1, 4, -1, 3, 1];
    const noteIdx = kotoPattern[step % kotoPattern.length];
    if (noteIdx >= 0 && (this.combatIntensity > 0.35 || step % 4 === 0 || Math.random() < 0.65)) {
      const freq = scale[noteIdx % scale.length];
      this.triggerKotoPluck(freq, time, 0.22 + this.combatIntensity * 0.12);
    }

    // Bass drone Koto / Shamisen root pulse on downbeats
    if (step % 8 === 0) {
      const rootFreq = (step % 16 === 0 ? scale[0] : scale[3]) * 0.5;
      this.triggerKotoPluck(rootFreq, time, 0.26);
    }

    // 2. Breathy Shakuhachi bamboo flute phrase every 16 steps
    if (step === 0 || step === 16) {
      const fluteNote = scale[(step === 0 ? 5 : 4) % scale.length];
      this.triggerShakuhachi(fluteNote, time, 1.9, 0.13 * (1 - this.combatIntensity * 0.35));
    }

    // 3. Dynamic Combat Taiko Drums (crossfaded cleanly by combatIntensity!)
    if (this.combatIntensity > 0.08) {
      const lvl = this.combatIntensity;
      // O-Daiko deep war drum pattern
      if (step % 8 === 0 || step % 8 === 3 || (lvl > 0.8 && step % 8 === 6)) {
        this.triggerTaikoDrum(time, 78, 0.55 * lvl, true);
      }
      // Shime-Daiko crisp rhythmic sticks
      if (step % 4 === 2 || (lvl > 0.55 && step % 2 === 1 && step % 8 !== 7)) {
        this.triggerTaikoDrum(time, 215, 0.26 * lvl, false);
      }
    }
  }

  private triggerKotoPluck(freq: number, time: number, vol: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.012, time);
    osc.frequency.exponentialRampToValueAtTime(freq, time + 0.04);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(freq * 2, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 6, time);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.4, time + 0.55);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.95);

    const subGain = ctx.createGain();
    subGain.gain.value = 0.22;

    osc.connect(filter);
    osc2.connect(subGain);
    subGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain!);

    osc.start(time);
    osc2.start(time);
    osc.stop(time + 1.0);
    osc2.stop(time + 1.0);
  }

  private triggerShakuhachi(freq: number, time: number, dur: number, vol: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.97, time);
    osc.frequency.exponentialRampToValueAtTime(freq, time + 0.18);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.28);
    gain.gain.setValueAtTime(vol * 0.85, time + dur * 0.65);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + dur);

    // Subtle breath noise layer
    if (this.noiseBuffer) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq * 2;
      bp.Q.value = 6;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, time);
      nGain.gain.linearRampToValueAtTime(vol * 0.35, time + 0.22);
      nGain.gain.exponentialRampToValueAtTime(0.0008, time + dur);
      nSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.musicGain!);
      nSrc.start(time);
      nSrc.stop(time + dur + 0.05);
    }

    osc.connect(gain);
    gain.connect(this.musicGain!);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  private triggerTaikoDrum(time: number, baseFreq: number, vol: number, deep: boolean): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq * (deep ? 1.85 : 1.5), time);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, time + (deep ? 0.26 : 0.11));

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, time + (deep ? 0.42 : 0.18));

    osc.connect(gain);
    gain.connect(this.musicGain!);
    osc.start(time);
    osc.stop(time + (deep ? 0.45 : 0.2));

    // Drum skin slap transient
    if (this.noiseBuffer) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = deep ? 420 : 1200;
      hp.Q.value = 1.6;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(vol * 0.4, time);
      nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.055);
      nSrc.connect(hp);
      hp.connect(nGain);
      nGain.connect(this.musicGain!);
      nSrc.start(time);
      nSrc.stop(time + 0.07);
    }
  }

  // ===================== PROCEDURAL COMBAT & WORLD SFX =====================

  public playSlash(heavy: boolean, stance: SwordStance): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = heavy ? 0.24 : 0.14;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const startFreq = heavy ? 620 : stance === 'wind' ? 1650 : 1150;
    const endFreq = heavy ? 220 : 420;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
    filter.Q.value = heavy ? 2.4 : 3.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.48 : 0.34, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  /**
   * Iconic Sekiro-inspired metallic steel deflection clang!
   */
  public playParry(perfect: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const partials = perfect
      ? [1180, 1890, 2760, 4120, 5680]
      : [620, 980, 1480];
    const dur = perfect ? 0.58 : 0.22;

    partials.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq * (0.98 + Math.random() * 0.04), now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + dur);

      const g = this.ctx!.createGain();
      const amp = (perfect ? 0.32 : 0.16) / (1 + idx * 0.55);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur * (1 - idx * 0.1));

      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    });

    // Crisp transient spark crack
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2600;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(perfect ? 0.45 : 0.2, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.07);
    }
  }

  public playHit(heavy: boolean, isPlayerHurt = false): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = isPlayerHurt ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(heavy ? 140 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (heavy ? 0.18 : 0.11));

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(heavy ? 0.48 : 0.34, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.2 : 0.13));

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.22);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctxBandpass(this.ctx, heavy ? 850 : 1400, 1.4);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.36 : 0.24, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.11);
    }
  }

  public playPostureBreak(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Deep temple gong + cracking resonance
    [130, 196, 311, 523].forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.94, now + 0.9);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32 / (idx + 1), now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.95);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(now);
      osc.stop(now + 1.0);
    });
  }

  public playExecution(): void {
    if (!this.ctx || !this.sfxGain) return;
    this.playParry(true);
    this.playPostureBreak();
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.45);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    sub.connect(g);
    g.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.52);
  }

  public playTelegraph(heavy = false): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 660 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 1240 : 1680, now + 0.14);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(heavy ? 0.26 : 0.16, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playDodge(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctxBandpass(this.ctx, 720, 1.8);
    bp.frequency.exponentialRampToValueAtTime(280, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.18);
  }

  public playArrowShot(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.11);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playFootstep(surface: 'dirt' | 'wood' | 'stone'): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const freq = surface === 'stone' ? 1280 : surface === 'wood' ? 520 : 410;
    const bp = ctxBandpass(this.ctx, freq * (0.9 + Math.random() * 0.2), surface === 'stone' ? 3.5 : 2.0);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(surface === 'stone' ? 0.11 : 0.085, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.065);
  }

  public playShrineRest(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [293.66, 349.23, 440.0, 587.33, 698.46].forEach((f, idx) => {
      const t = now + idx * 0.095;
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 1.1);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 1.15);
    });
  }

  public playScrollPickup(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [440, 587.33, 659.25, 880].forEach((f, idx) => {
      const t = now + idx * 0.07;
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  public playBossRoar(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.85);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.45, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 1.0);
  }

  public dispose(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

function ctxBandpass(ctx: AudioContext, freq: number, q: number): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}
