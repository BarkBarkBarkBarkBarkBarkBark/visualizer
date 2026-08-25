import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { AfterimagePass } from 'three/examples/jsm/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { AudioEngine } from './audio';
import { CameraEngine } from './camera';
import { ParticleSystem } from './particles';
import { ReactiveGeometry } from './geometry';
import { UI } from './ui';
import { defaultConfig } from './config';

const DEFAULT_WIDTH = 384;
const config = { ...defaultConfig };

const app = document.getElementById('app') as HTMLDivElement;

// --- Renderer / scene / camera -------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 1);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x000000, 0.0016);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 1, 2000);
camera.position.set(0, 0, 220);

const particles = new ParticleSystem(renderer, config, DEFAULT_WIDTH);
scene.add(particles.object);

const geometry = new ReactiveGeometry();
scene.add(geometry.object);

// --- Post-processing: bloom glow + light-trail afterimage -----------------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

const afterimagePass = new AfterimagePass(0.0);
composer.addPass(afterimagePass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.55, // strength (driven by audio each frame)
  0.55, // radius
  0.12, // threshold: keeps the particle core from washing out
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// --- Audio + UI -----------------------------------------------------------
const audio = new AudioEngine();
const cameraInput = new CameraEngine();
let running = false;

const ui = new UI(
  audio,
  {
    onStart: async (deviceId) => {
      await audio.start(deviceId);
      running = true;
    },
    onDeviceChange: async (deviceId) => {
      await audio.start(deviceId);
    },
    onQualityChange: (width) => {
      particles.setResolution(width);
    },
    onToggleFullscreen: toggleFullscreen,
    onCameraToggle: async (enabled) => {
      if (enabled) {
        await cameraInput.start();
        config.cameraEnabled = true;
      } else {
        cameraInput.stop();
        config.cameraEnabled = false;
      }
    },
  },
  config,
  DEFAULT_WIDTH,
);

// Populate the device list up front (labels fill in after permission is granted).
ui.refreshDevices().catch(() => {
  /* enumerateDevices may be blocked until permission; ignored. */
});

function toggleFullscreen(): void {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

// --- Render loop ----------------------------------------------------------
const clock = new THREE.Clock();
let slowCamera = 0;

function animate(): void {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 1 / 30);
  const time = clock.elapsedTime;

  const bands = running
    ? audio.update()
    : {
      bass: 0,
      mid: 0.05,
      treble: 0.03,
      level: 0.05,
      loudness: 0,
      bpm: 120,
      beatPhase: 0,
      beatPulse: 0,
      beatConfidence: 0,
      centroid: 0.6,
    };

  const cameraData = config.cameraEnabled ? cameraInput.update() : null;

  particles.update(delta, time, bands, cameraData);
  ui.updateTempo(bands.bpm, bands.beatPhase, bands.beatConfidence);
  ui.updateCamera(cameraData?.motionLevel ?? 0, cameraData?.brightness ?? 0, config.cameraEnabled);

  // Shared shape scale (matches the particle system) so layers move together.
  const smoothMotion = config.motion === 1;
  const geometryScale = smoothMotion
    ? 1 + Math.log1p((particles.currentShapeScale - 1) * 2.2) * 0.24 + (cameraData?.motionLevel ?? 0) * 0.04
    : 1 + Math.log1p((particles.currentShapeScale - 1) * 2.4) * 0.32 + (cameraData?.motionLevel ?? 0) * 0.08;
  geometry.setStyle(config.geometry);
  geometry.update(
    delta,
    time,
    bands.bass * config.bassReactivity,
    bands.treble * config.trebleReactivity,
    bands.level,
    particles.currentHue,
    config.colorShift,
    geometryScale,
    smoothMotion,
    bands.beatPulse,
    bands.beatPhase,
  );

  // Audio-reactive post-processing.
  bloomPass.enabled = config.bloom > 0.001;
  bloomPass.strength = config.bloom * (smoothMotion
    ? (0.34 + bands.loudness * 0.18 + bands.bass * 0.12 + bands.beatPulse * 0.12 + (cameraData?.motionLevel ?? 0) * 0.08)
    : (0.42 + bands.loudness * 0.38 + bands.bass * 0.26 + bands.beatPulse * 0.24 + (cameraData?.motionLevel ?? 0) * 0.16));
  bloomPass.radius = smoothMotion ? 0.46 + bands.treble * 0.08 : 0.35 + bands.treble * 0.18;
  bloomPass.threshold = 0.12 + bands.loudness * 0.08;
  afterimagePass.enabled = config.trails > 0.001;
  (afterimagePass.uniforms as any).damp.value = smoothMotion ? Math.max(config.trails, 0.62) : config.trails;

  // Slow drifting orbit, nudged by bass for a subtle "breathing" camera.
  slowCamera += delta * (smoothMotion ? 0.035 : (0.05 + bands.bass * 0.1));
  const radius = smoothMotion ? 218 - bands.beatPulse * 3 : 220 - bands.level * 30 - bands.beatPulse * 8;
  camera.position.x = Math.sin(slowCamera) * radius;
  camera.position.z = Math.cos(slowCamera) * radius;
  camera.position.y = Math.sin(slowCamera * 0.5) * 30;
  camera.lookAt(0, 0, 0);

  composer.render();
}
animate();

// --- Resize ---------------------------------------------------------------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
});
