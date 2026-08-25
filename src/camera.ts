import * as THREE from 'three';

export interface CameraData {
  motionLevel: number;
  brightness: number;
  motionX: number;
  motionY: number;
  texture: THREE.VideoTexture | null;
}

const SAMPLE_SIZE = 16;
const SAMPLE_COUNT = SAMPLE_SIZE * SAMPLE_SIZE;

const EMPTY_CAMERA_DATA: CameraData = {
  motionLevel: 0,
  brightness: 0,
  motionX: 0,
  motionY: 0,
  texture: null,
};

/**
 * Optional front-camera sensor. It samples a tiny 16x16 frame for motion and
 * brightness, so the CPU path stays negligible while the video texture remains
 * available for future GPU render effects.
 */
export class CameraEngine {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private prevLuma = new Float32Array(SAMPLE_COUNT);
  private luma = new Float32Array(SAMPLE_COUNT);
  private texture: THREE.VideoTexture | null = null;
  private data: CameraData = { ...EMPTY_CAMERA_DATA };
  private hasPrevious = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = SAMPLE_SIZE;
    this.canvas.height = SAMPLE_SIZE;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not create camera sampling canvas.');
    this.ctx = ctx;
  }

  get enabled(): boolean {
    return this.stream !== null;
  }

  async start(): Promise<void> {
    if (this.stream) return;

    this.video = document.createElement('video');
    this.video.autoplay = true;
    this.video.muted = true;
    this.video.playsInline = true;

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    });

    this.video.srcObject = this.stream;
    await this.video.play();

    this.texture = new THREE.VideoTexture(this.video);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.hasPrevious = false;
  }

  stop(): void {
    if (this.texture) {
      this.texture.dispose();
      this.texture = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    this.prevLuma.fill(0);
    this.luma.fill(0);
    this.hasPrevious = false;
    this.data = { ...EMPTY_CAMERA_DATA };
  }

  update(): CameraData {
    if (!this.video || !this.stream || this.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return this.data;
    }

    this.ctx.save();
    this.ctx.scale(-1, 1);
    this.ctx.drawImage(this.video, -SAMPLE_SIZE, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    this.ctx.restore();

    const pixels = this.ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
    let brightness = 0;
    let motion = 0;
    let motionX = 0;
    let motionY = 0;

    for (let y = 0; y < SAMPLE_SIZE; y++) {
      for (let x = 0; x < SAMPLE_SIZE; x++) {
        const i = y * SAMPLE_SIZE + x;
        const p = i * 4;
        const lum = (pixels[p] * 0.2126 + pixels[p + 1] * 0.7152 + pixels[p + 2] * 0.0722) / 255;
        this.luma[i] = lum;
        brightness += lum;

        if (this.hasPrevious) {
          const diff = Math.abs(lum - this.prevLuma[i]);
          motion += diff;
          motionX += diff * ((x / (SAMPLE_SIZE - 1)) * 2 - 1);
          motionY += diff * ((y / (SAMPLE_SIZE - 1)) * -2 + 1);
        }
      }
    }

    brightness /= SAMPLE_COUNT;
    const normalizedMotion = this.hasPrevious ? Math.min(1, motion / SAMPLE_COUNT * 4.5) : 0;
    const invMotion = motion > 1e-5 ? 1 / motion : 0;

    this.prevLuma.set(this.luma);
    this.hasPrevious = true;

    this.data = {
      motionLevel: this.smooth(this.data.motionLevel, normalizedMotion, 0.45, 0.12),
      brightness: this.smooth(this.data.brightness, brightness, 0.28, 0.08),
      motionX: this.smooth(this.data.motionX, motionX * invMotion, 0.32, 0.18),
      motionY: this.smooth(this.data.motionY, motionY * invMotion, 0.32, 0.18),
      texture: this.texture,
    };

    return this.data;
  }

  private smooth(prev: number, next: number, attack: number, release: number): number {
    const k = Math.abs(next) > Math.abs(prev) ? attack : release;
    return prev + (next - prev) * k;
  }
}
