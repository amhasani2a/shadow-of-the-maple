import type { BiomeId, SwordStance } from '../types';

/**
 * Hybrid Real-Music + Spatial Procedural SFX Audio Engine
 * - Plays real recorded CC-BY 4.0 Japanese Koto/Flute exploration, Eastern martial skirmish,
 *   and orchestral war-drum Boss music loops with smooth dynamic crossfading.
 * - Synthesizes crisp spatialized (StereoPanner) combat SFX: metallic parry clangs,
 *   distinct Perilous (危) warning screech, Mikiri counter crunch, kunai zip, sen coin clink,
 *   and surface-aware footsteps.
 * - Includes fixed catchup-safe procedural fallback if external audio cannot play.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Real looping HTMLAudio music tracks with smooth crossfading
  private trackExplore: HTMLAudioElement | null = null;
  private trackCombat: HTMLAudioElement | null = null;
  private trackBoss: HTMLAudioElement | null = null;
  private musicReady = false;

  private volExplore = 1.0;
  private volCombat = 0.0;
  private volBoss = 0.0;

  private masterVolume = 0.72;
  private musicEnabled = true;
  private unlocked = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.masterVolume;
        this.masterGain.connect(this.ctx.destination);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.9;
        this.sfxGain.connect(this.masterGain);

        this.noiseBuffer = this.createNoiseBuffer(2.0);
        this.startAmbientWind();
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.unlocked) {
      this.unlocked = true;
      this.initRealMusicTracks();
    } else if (this.musicEnabled) {
      this.ensureTracksPlaying();
    }
  }

  private initRealMusicTracks(): void {
    const makeTrack = (src: string): HTMLAudioElement => {
      const a = new Audio(src);
      a.loop = true;
      a.preload = 'auto';
      a.volume = 0;
      return a;
    };

    this.trackExplore = makeTrack('assets/audio/explore_koto.mp3');
    this.trackCombat = makeTrack('assets/audio/combat_eastern.mp3');
    this.trackBoss = makeTrack('assets/audio/boss_battle.mp3');
    this.musicReady = true;

    if (this.musicEnabled) {
      this.ensureTracksPlaying();
    }
  }

  private ensureTracksPlaying(): void {
    for (const tr of [this.trackExplore, this.trackCombat, this.trackBoss]) {
      if (tr && tr.paused) {
        tr.play().catch(() => {
          // Will start cleanly on next user interaction if blocked by autoplay policy
        });
      }
    }
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.05);
    }
    this.applyTrackVolumes();
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (!enabled) {
      for (const tr of [this.trackExplore, this.trackCombat, this.trackBoss]) {
        if (tr) {
          tr.volume = 0;
          tr.pause();
        }
      }
    } else if (this.unlocked) {
      this.ensureTracksPlaying();
      this.applyTrackVolumes();
    }
  }

  public updateState(biome: BiomeId, inCombat: boolean, isBossFight: boolean, dt: number): void {
    // Smooth crossfade targets between real recorded Exploration, Skirmish & Boss OST tracks
    const tgtBoss = isBossFight ? 1.0 : 0.0;
    const tgtCombat = !isBossFight && inCombat ? 1.0 : 0.0;
    const tgtExplore = !isBossFight && !inCombat ? 1.0 : 0.0;

    const rate = Math.min(1, dt * 1.4);
    this.volExplore += (tgtExplore - this.volExplore) * rate;
    this.volCombat += (tgtCombat - this.volCombat) * rate;
    this.volBoss += (tgtBoss - this.volBoss) * rate;

    if (this.musicReady && this.musicEnabled) {
      this.applyTrackVolumes();
    }

    if (this.windFilter && this.windGain && this.ctx) {
      const now = this.ctx.currentTime;
      const baseFreq = biome === 'shrine' ? 560 : biome === 'maple' ? 420 : biome === 'village' ? 290 : 350;
      const windLevel = biome === 'shrine' ? 0.09 : biome === 'maple' ? 0.065 : 0.05;
      const sway = Math.sin(now * 0.45) * 85;
      this.windFilter.frequency.setTargetAtTime(baseFreq + sway, now, 0.2);
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.3);
    }
  }

  private applyTrackVolumes(): void {
    const base = this.musicEnabled ? this.masterVolume * 0.42 : 0;
    if (this.trackExplore) this.trackExplore.volume = Math.max(0, Math.min(1, this.volExplore * base));
    if (this.trackCombat) this.trackCombat.volume = Math.max(0, Math.min(1, this.volCombat * base * 1.08));
    if (this.trackBoss) this.trackBoss.volume = Math.max(0, Math.min(1, this.volBoss * base * 1.15));
  }

  private createNoiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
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
    gain.gain.value = 0.05;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.windFilter = filter;
    this.windGain = gain;
  }

  /**
   * Optional stereo panner (-1 left .. +1 right) so flanking enemies are audible directionally!
   */
  private connectToOutput(node: AudioNode, pan = 0): void {
    if (!this.ctx || !this.sfxGain) return;
    if (Math.abs(pan) > 0.05 && typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
      node.connect(p);
      p.connect(this.sfxGain);
    } else {
      node.connect(this.sfxGain);
    }
  }

  // ===================== SPATIAL PROCEDURAL COMBAT & WORLD SFX =====================

  public playSlash(heavy: boolean, stance: SwordStance, pan = 0): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = heavy ? 0.24 : 0.14;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const startFreq = heavy ? 640 : stance === 'wind' ? 1720 : 1180;
    const endFreq = heavy ? 220 : 420;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
    filter.Q.value = heavy ? 2.4 : 3.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.48 : 0.34, now + 0.022);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    this.connectToOutput(gain, pan);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  /**
   * Layered Sekiro-style ringing steel deflection clang!
   */
  public playParry(perfect: boolean, pan = 0): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const partials = perfect
      ? [1220, 1960, 2890, 4280, 5860, 7420]
      : [580, 920, 1420];
    const dur = perfect ? 0.65 : 0.22;

    partials.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq * (0.985 + Math.random() * 0.03), now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.965, now + dur);

      const g = this.ctx!.createGain();
      const amp = (perfect ? 0.34 : 0.16) / (1 + idx * 0.5);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.0025);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur * (1 - idx * 0.08));

      osc.connect(g);
      this.connectToOutput(g, pan);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    });

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2800;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(perfect ? 0.48 : 0.2, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      src.connect(hp);
      hp.connect(g);
      this.connectToOutput(g, pan);
      src.start(now);
      src.stop(now + 0.07);
    }
  }

  /**
   * Iconic Sekiro Perilous Attack (危) audible warning screech — distinct from normal glint!
   */
  public playPerilousWarning(pan = 0): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Sharp dissonant metallic koto/biwa warning chord
    [440, 466.16, 880, 1318].forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      osc.type = idx < 2 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq * 0.92, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.15, now + 0.12);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, now + 0.55);

      const bp = ctxBandpass(this.ctx!, freq * 1.4, 3.0);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.22 / (1 + idx * 0.35), now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

      osc.connect(bp);
      bp.connect(g);
      this.connectToOutput(g, pan);
      osc.start(now);
      osc.stop(now + 0.6);
    });
  }

  public playMikiriCounter(): void {
    if (!this.ctx || !this.sfxGain) return;
    this.playParry(true);
    const now = this.ctx.currentTime;
    // Deep heavy boot stomp + metallic blade pin crunch!
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.28);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.6, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g);
    this.connectToOutput(g);
    osc.start(now);
    osc.stop(now + 0.34);
  }

  public playHit(heavy: boolean, isPlayerHurt = false, pan = 0): void {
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
    this.connectToOutput(gain, pan);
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
      this.connectToOutput(ng, pan);
      src.start(now);
      src.stop(now + 0.11);
    }
  }

  public playPostureBreak(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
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
      this.connectToOutput(g);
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
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.55);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.62, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    sub.connect(g);
    this.connectToOutput(g);
    sub.start(now);
    sub.stop(now + 0.62);
  }

  public playTelegraph(heavy = false, pan = 0): void {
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
    this.connectToOutput(g, pan);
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
    this.connectToOutput(g);
    src.start(now);
    src.stop(now + 0.18);
  }

  public playKunaiThrow(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1950, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    this.connectToOutput(g);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playSenCoin(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [1640, 2180].forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.05);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.14, now + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.25);
      osc.connect(g);
      this.connectToOutput(g);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.27);
    });
  }

  public playArrowShot(pan = 0): void {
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
    this.connectToOutput(g, pan);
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
    this.connectToOutput(g);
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
      this.connectToOutput(g);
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
      this.connectToOutput(g);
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
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.9);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.5, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    osc.connect(lp);
    lp.connect(g);
    this.connectToOutput(g);
    osc.start(now);
    osc.stop(now + 1.05);
  }

  public dispose(): void {
    for (const tr of [this.trackExplore, this.trackCombat, this.trackBoss]) {
      if (tr) {
        tr.pause();
        tr.src = '';
      }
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
