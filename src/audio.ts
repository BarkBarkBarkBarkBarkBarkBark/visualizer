/**
 * AudioEngine
 * Captures audio from a selected input device and exposes smoothed
 * frequency-band energies (bass / mid / treble) plus an overall level.
 *
 * To capture *system* audio (what's playing) on macOS, route the system
 * output through BlackHole and select the BlackHole device here. See README.
 */

export interface AudioBands {
  bass: number;
  mid: number;
  treble: number;
  level: number;
  /** Perceptual loudness from time-domain RMS in dB, normalized 0..1. */
  loudness: number;
  /** Estimated tempo in beats per minute. */
  bpm: number;
  /** 0..1 ramp between detected/predicted beats. */
  beatPhase: number;
  /** Fast-decay trigger pulse, useful for visual hits. */
  beatPulse: number;
  /** 0..1 confidence based on recent stable beat intervals. */
  beatConfidence: number;
  /** Rough spectral centroid in 0..1, useful for color. */
  centroid: number;
}

const FFT_SIZE = 2048;
const MIN_BEAT_INTERVAL = 0.32; // 187 BPM max
const MAX_BEAT_INTERVAL = 1.05; // 57 BPM min

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private stream: MediaStream | null = null;
  private freq = new Uint8Array(0);
  private timeBuf = new Float32Array(0);
  private lastBeatTime = 0;
  private lastUpdateTime = 0;
  private beatIntervals: number[] = [];
  private bassEnergy = 0;
  private bassFlux = 0;
  private beatPulse = 0;
  private beatInterval = 0.5;

  /** Smoothed output values (envelope follower on top of analyser smoothing). */
  private bands: AudioBands = {
    bass: 0,
    mid: 0,
    treble: 0,
    level: 0,
    loudness: 0,
    bpm: 120,
    beatPhase: 0,
    beatPulse: 0,
    beatConfidence: 0,
    centroid: 0.5,
  };

  get currentDeviceId(): string | null {
    return this.stream?.getAudioTracks()[0]?.getSettings().deviceId ?? null;
  }

  /**
   * Lists available audio input devices. Labels are only populated after the
   * user has granted microphone permission at least once.
   */
  async listInputDevices(): Promise<MediaDeviceInfo[]> {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audioinput');
  }

  /** Starts (or restarts) capture from the given device. Must follow a user gesture. */
  async start(deviceId?: string): Promise<void> {
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();

    // Tear down any previous stream/source.
    this.stop(false);

    // Disable browser audio processing so we get the raw signal from BlackHole.
    const constraints: MediaStreamConstraints = {
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression: false,
      } as MediaTrackConstraints,
      video: false,
    };

    this.stream = await navigator.mediaDevices.getUserMedia(constraints);

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = FFT_SIZE;
    this.analyser.smoothingTimeConstant = 0.8;
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeBuf = new Float32Array(this.analyser.fftSize);

    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.source.connect(this.analyser);
    // Note: intentionally NOT connected to destination to avoid feedback —
    // the user already hears audio via the Multi-Output Device.
  }

  /** Samples the analyser and returns smoothed bands. Call once per frame. */
  update(): AudioBands {
    if (!this.analyser || !this.ctx) return this.bands;

    this.analyser.getByteFrequencyData(this.freq);

    const sampleRate = this.ctx.sampleRate;
    const binHz = sampleRate / FFT_SIZE;

    const bass = this.bandAverage(20, 250, binHz);
    const mid = this.bandAverage(250, 2000, binHz);
    const treble = this.bandAverage(2000, 8000, binHz);
    const level = this.bandAverage(20, 12000, binHz);
    const centroid = this.spectralCentroid(binHz);

    // True volume: time-domain RMS converted to dB, mapped -60..0 dB -> 0..1.
    this.analyser.getFloatTimeDomainData(this.timeBuf);
    let sumSq = 0;
    for (let i = 0; i < this.timeBuf.length; i++) sumSq += this.timeBuf[i] * this.timeBuf[i];
    const rms = Math.sqrt(sumSq / this.timeBuf.length);
    const db = 20 * Math.log10(rms + 1e-7);
    const loudness = Math.min(1, Math.max(0, (db + 60) / 60));
    this.updateBeatTracking(bass, loudness);

    // Envelope follower: fast attack, slow release for a lively-but-stable feel.
    this.bands.bass = this.smooth(this.bands.bass, bass, 0.5, 0.12);
    this.bands.mid = this.smooth(this.bands.mid, mid, 0.5, 0.12);
    this.bands.treble = this.smooth(this.bands.treble, treble, 0.6, 0.18);
    this.bands.level = this.smooth(this.bands.level, level, 0.4, 0.1);
    this.bands.loudness = this.smooth(this.bands.loudness, loudness, 0.5, 0.12);
    this.bands.bpm = 60 / this.beatInterval;
    this.bands.beatPulse = this.beatPulse;
    this.bands.beatPhase = this.currentBeatPhase();
    this.bands.beatConfidence = Math.min(1, this.beatIntervals.length / 6);
    this.bands.centroid = this.smooth(this.bands.centroid, centroid, 0.05, 0.05);

    return this.bands;
  }

  stop(closeContext = true): void {
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.analyser = null;
    if (closeContext && this.ctx) {
      this.ctx.close();
      this.ctx = null;
    }
  }

  private smooth(prev: number, next: number, attack: number, release: number): number {
    const k = next > prev ? attack : release;
    return prev + (next - prev) * k;
  }

  private bandAverage(lowHz: number, highHz: number, binHz: number): number {
    const lo = Math.max(0, Math.floor(lowHz / binHz));
    const hi = Math.min(this.freq.length - 1, Math.ceil(highHz / binHz));
    let sum = 0;
    for (let i = lo; i <= hi; i++) sum += this.freq[i];
    const count = Math.max(1, hi - lo + 1);
    return sum / count / 255; // normalize 0..1
  }

  private spectralCentroid(binHz: number): number {
    let weighted = 0;
    let total = 0;
    for (let i = 0; i < this.freq.length; i++) {
      const a = this.freq[i];
      weighted += a * (i * binHz);
      total += a;
    }
    if (total === 0) return this.bands.centroid;
    const hz = weighted / total;
    // Map ~0..6kHz onto 0..1 for hue use.
    return Math.min(1, hz / 6000);
  }

  private updateBeatTracking(rawBass: number, loudness: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const delta = Math.max(1 / 120, now - (this.lastUpdateTime || now));
    this.lastUpdateTime = now;

    // Bass onset detector: track a local bass envelope, then look for positive flux.
    const prevEnergy = this.bassEnergy;
    this.bassEnergy = this.smooth(this.bassEnergy, rawBass, 0.35, 0.04);
    const flux = Math.max(0, rawBass - prevEnergy);
    this.bassFlux = this.smooth(this.bassFlux, flux, 0.45, 0.12);

    const intervalSince = now - this.lastBeatTime;
    const adaptiveThreshold = 0.035 + loudness * 0.035 + this.bassEnergy * 0.08;
    const onset = flux > adaptiveThreshold && rawBass > 0.08 && intervalSince > MIN_BEAT_INTERVAL;
    if (onset) {
      if (this.lastBeatTime > 0 && intervalSince < MAX_BEAT_INTERVAL) {
        this.beatIntervals.push(intervalSince);
        if (this.beatIntervals.length > 8) this.beatIntervals.shift();
        const sorted = [...this.beatIntervals].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        this.beatInterval += (median - this.beatInterval) * 0.28;
      }
      this.lastBeatTime = now;
      this.beatPulse = 1;
    }

    // When confidence exists, keep a predicted pulse clock between strong onsets.
    if (this.beatIntervals.length >= 3 && intervalSince > this.beatInterval * 1.18) {
      this.lastBeatTime = now;
      this.beatPulse = Math.max(this.beatPulse, 0.55);
    }

    this.beatPulse *= Math.exp(-delta * 9.5);
  }

  private currentBeatPhase(): number {
    if (!this.ctx || this.lastBeatTime === 0) return 0;
    return ((this.ctx.currentTime - this.lastBeatTime) / this.beatInterval) % 1;
  }
}
