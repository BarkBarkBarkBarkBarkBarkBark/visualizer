import * as THREE from 'three';
import { GPUComputationRenderer, type Variable } from 'three/examples/jsm/misc/GPUComputationRenderer.js';
import {
  velocityShader,
  positionShader,
  renderVertex,
  renderFragment,
} from './shaders';
import type { AudioBands } from './audio';
import type { CameraData } from './camera';
import type { VisualConfig } from './config';

const BOUNDS = 80;

/**
 * GPGPU flow-field particle system. Particle positions and velocities live in
 * floating-point textures updated each frame on the GPU; a Points mesh reads
 * the position texture in its vertex shader.
 */
export class ParticleSystem {
  readonly object = new THREE.Group();

  private renderer: THREE.WebGLRenderer;
  private gpu!: GPUComputationRenderer;
  private positionVar!: Variable;
  private velocityVar!: Variable;
  private points!: THREE.Points;
  private renderUniforms!: Record<string, THREE.IUniform>;
  private width: number;
  private config: VisualConfig;
  private hue = 0.6;
  /** Slowly accumulating phase that drives the "living" evolution of the field. */
  private evoPhase = 0;
  private evolve = new THREE.Vector3();
  private edge = new THREE.Vector2(170, 102);
  private shapeScale = 1;

  constructor(renderer: THREE.WebGLRenderer, config: VisualConfig, textureWidth = 256) {
    this.renderer = renderer;
    this.config = config;
    this.width = textureWidth;
    this.build();
  }

  get particleCount(): number {
    return this.width * this.width;
  }

  /** Current audio-driven hue (0..1), so other layers can color-match. */
  get currentHue(): number {
    return this.hue;
  }

  /** Smoothed volume/motion-aware scale shared with geometry overlays. */
  get currentShapeScale(): number {
    return this.shapeScale;
  }

  /** Rebuilds the simulation at a new texture resolution (particle count = w²). */
  setResolution(textureWidth: number): void {
    if (textureWidth === this.width) return;
    this.dispose();
    this.width = textureWidth;
    this.build();
  }

  private build(): void {
    const w = this.width;
    this.gpu = new GPUComputationRenderer(w, w, this.renderer);

    const posTex = this.gpu.createTexture();
    const velTex = this.gpu.createTexture();
    this.fillTextures(posTex, velTex);

    this.velocityVar = this.gpu.addVariable('textureVelocity', velocityShader, velTex);
    this.positionVar = this.gpu.addVariable('texturePosition', positionShader, posTex);

    this.gpu.setVariableDependencies(this.velocityVar, [this.positionVar, this.velocityVar]);
    this.gpu.setVariableDependencies(this.positionVar, [this.positionVar, this.velocityVar]);

    Object.assign(this.velocityVar.material.uniforms, {
      uDelta: { value: 0.016 },
      uTime: { value: 0 },
      uBass: { value: 0 },
      uMid: { value: 0 },
      uTreble: { value: 0 },
      uLoudness: { value: 0 },
      uBeat: { value: 0 },
      uBeatPhase: { value: 0 },
      uCamMotion: { value: 0 },
      uCamBrightness: { value: 0 },
      uCamVector: { value: new THREE.Vector2() },
      uFlowScale: { value: 0.018 },
      uFlowSpeed: { value: this.config.flowSpeed },
      uBounds: { value: BOUNDS },
      uFormula: { value: this.config.formula },
      uShape: { value: this.config.shape },
      uFractal: { value: this.config.fractal },
      uShapeStrength: { value: this.config.shapeStrength },
      uShapeScale: { value: 1 },
      uEdge: { value: this.edge.clone() },
      uEvolve: { value: new THREE.Vector3() },
    });
    Object.assign(this.positionVar.material.uniforms, {
      uDelta: { value: 0.016 },
      uTime: { value: 0 },
      uBounds: { value: BOUNDS },
      uBass: { value: 0 },
      uEdge: { value: this.edge.clone() },
    });

    const error = this.gpu.init();
    if (error !== null) console.error('GPUComputationRenderer init error:', error);

    this.buildPoints();
  }

  private fillTextures(posTex: THREE.DataTexture, velTex: THREE.DataTexture): void {
    const pos = posTex.image.data as unknown as Float32Array;
    const vel = velTex.image.data as unknown as Float32Array;
    for (let i = 0; i < pos.length; i += 4) {
      // Random point in a sphere of radius BOUNDS.
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const r = Math.cbrt(Math.random()) * BOUNDS;
      const s = Math.sqrt(1 - u * u);
      pos[i] = s * Math.cos(t) * r;
      pos[i + 1] = s * Math.sin(t) * r;
      pos[i + 2] = u * r;
      pos[i + 3] = Math.random(); // life
      vel[i] = vel[i + 1] = vel[i + 2] = 0;
      vel[i + 3] = 1;
    }
  }

  private buildPoints(): void {
    const w = this.width;
    const count = w * w;
    const geometry = new THREE.BufferGeometry();

    // Dummy positions (real positions come from the texture in the vertex shader).
    const positions = new Float32Array(count * 3);
    const refs = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      refs[i * 2] = (i % w) / w;
      refs[i * 2 + 1] = Math.floor(i / w) / w;
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('ref', new THREE.BufferAttribute(refs, 2));

    this.renderUniforms = {
      texturePosition: { value: null },
      uPointSize: { value: 1.55 },
      uTreble: { value: 0 },
      uHue: { value: this.hue },
      uLevel: { value: 0 },
      uColorShift: { value: this.config.colorShift },
      uPixelRatio: { value: this.renderer.getPixelRatio() },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.renderUniforms,
      vertexShader: renderVertex,
      fragmentShader: renderFragment,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.object.add(this.points);
  }

  /** Advances the simulation and updates audio-driven uniforms. */
  update(delta: number, time: number, bands: AudioBands, camera?: CameraData | null): void {
    const cfg = this.config;

    // Apply per-band reactivity gains so each band can be dialed independently.
    const smoothMode = cfg.motion === 1;
    const bandDamp = smoothMode ? 0.58 : 1;
    const bass = bands.bass * cfg.bassReactivity * bandDamp;
    const mid = bands.mid * cfg.midReactivity * (smoothMode ? 0.72 : 1);
    const treble = bands.treble * cfg.trebleReactivity * (smoothMode ? 0.65 : 1);
    const camMotion = camera ? camera.motionLevel * cfg.cameraMotionStrength : 0;
    const camBrightness = camera && cfg.cameraBrightnessReact ? camera.brightness : 0;

    // Living evolution: a slow, never-repeating drift through noise space built
    // from layered sinusoids (cheap, branch-free vector math).
    this.evoPhase += delta * (smoothMode ? (0.035 + cfg.evolution * 0.24) : (0.05 + cfg.evolution * 0.55));
    const p = this.evoPhase;
    this.evolve.set(
      Math.sin(p * 0.7) + Math.sin(p * 0.23 + 1.7) * 0.5,
      Math.cos(p * 0.9) + Math.sin(p * 0.31 + 0.4) * 0.5,
      Math.sin(p * 0.5 + 1.3) + Math.cos(p * 0.17) * 0.5,
    ).multiplyScalar(1.5);
    // Breathing flow speed keeps even quiet passages feeling alive.
    const beatNudge = smoothMode ? bands.beatPulse * 0.08 : bands.beatPulse * 0.22;
    const livingSpeed = cfg.flowSpeed * (smoothMode
      ? (0.82 + 0.08 * Math.sin(p * 0.18) + beatNudge)
      : (1 + 0.3 * Math.sin(p * 0.27) + beatNudge));
    const effShapeStrength = cfg.shape === 0 ? 0 : cfg.shapeStrength;
    // Volume grows the shape, but Smooth Trails compresses/smooths the response
    // so it breathes uniformly instead of flubber-pumping at random transients.
    const targetShapeScale = smoothMode
      ? 1 + Math.log1p((bands.loudness + bands.beatPulse * 0.18 + camMotion * 0.2) * cfg.volumeSize * 1.8) * 0.24
      : 1 + (bands.loudness + bands.beatPulse * 0.28 + camMotion * 0.24) * cfg.volumeSize;
    const scaleFollow = 1 - Math.exp(-delta * (smoothMode ? 0.9 : 7.0));
    this.shapeScale += (targetShapeScale - this.shapeScale) * scaleFollow;
    this.updateEdgeBounds();

    const vu = this.velocityVar.material.uniforms;
    vu.uDelta.value = delta;
    vu.uTime.value = time;
    vu.uBass.value = bass;
    vu.uMid.value = mid;
    vu.uTreble.value = treble;
    vu.uLoudness.value = bands.loudness;
    vu.uBeat.value = bands.beatPulse;
    vu.uBeatPhase.value = bands.beatPhase;
    vu.uCamMotion.value = camMotion;
    vu.uCamBrightness.value = camBrightness;
    (vu.uCamVector.value as THREE.Vector2).set(camera?.motionX ?? 0, camera?.motionY ?? 0);
    vu.uFlowSpeed.value = livingSpeed;
    vu.uFormula.value = cfg.formula;
    vu.uShape.value = cfg.shape;
    vu.uFractal.value = cfg.fractal;
    vu.uShapeStrength.value = effShapeStrength;
    vu.uShapeScale.value = this.shapeScale;
    (vu.uEdge.value as THREE.Vector2).copy(this.edge);
    (vu.uEvolve.value as THREE.Vector3).copy(this.evolve);

    const pu = this.positionVar.material.uniforms;
    pu.uDelta.value = delta;
    pu.uTime.value = time;
    pu.uBass.value = bass;
    (pu.uEdge.value as THREE.Vector2).copy(this.edge);

    this.gpu.compute();

    // Audio-driven hue drift, biased by spectral centroid + bass kicks.
    this.hue += (bands.centroid - this.hue) * 0.02 + bass * 0.004 + bands.beatPulse * 0.002 + camBrightness * 0.0007;
    this.hue %= 1;

    this.renderUniforms.texturePosition.value =
      this.gpu.getCurrentRenderTarget(this.positionVar).texture;
    this.renderUniforms.uTreble.value = treble;
    this.renderUniforms.uLevel.value = bands.level;
    this.renderUniforms.uHue.value = this.hue;
    this.renderUniforms.uColorShift.value = cfg.colorShift;
    this.renderUniforms.uPixelRatio.value = this.renderer.getPixelRatio();
  }

  private updateEdgeBounds(): void {
    const canvas = this.renderer.domElement;
    const aspect = Math.max(1, canvas.clientWidth / Math.max(1, canvas.clientHeight));
    const halfY = 102;
    this.edge.set(halfY * aspect, halfY);
  }

  dispose(): void {
    this.object.remove(this.points);
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    this.gpu.dispose();
  }
}
