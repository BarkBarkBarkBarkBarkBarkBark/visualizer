/**
 * Central, mutable visual configuration. The UI mutates this object in place
 * and the particle system reads it live each frame, so changes are instant
 * and no rebuild is required (except particle count).
 */

export interface Labeled {
  label: string;
  value: number;
}

/** Spatial form particles are drawn toward (0 = free flow, no attractor). */
export const SHAPES: Labeled[] = [
  { label: 'Free flow', value: 0 },
  { label: 'Sphere', value: 1 },
  { label: 'Torus', value: 2 },
  { label: 'Cube', value: 3 },
  { label: 'Disk / galaxy', value: 4 },
  { label: 'Seashell', value: 5 },
  { label: 'Landscape', value: 6 },
  { label: 'Leaf', value: 7 },
  { label: 'Branch / vine', value: 8 },
];

/** Underlying vector field that drives motion. */
export const FORMULAS: Labeled[] = [
  { label: 'Curl noise', value: 0 },
  { label: 'Vortex', value: 1 },
  { label: 'Lorenz attractor', value: 2 },
  { label: 'Sine interference', value: 3 },
  { label: 'Spiral galaxy', value: 4 },
  { label: 'Phyllotaxis', value: 5 },
  { label: 'Flowing water', value: 6 },
  { label: 'Strange attractor', value: 7 },
  { label: 'Shell current', value: 8 },
];

/** Superimposed reactive wireframe form (0 = none). */
export const GEOMETRIES: Labeled[] = [
  { label: 'None', value: 0 },
  { label: 'Icosahedron', value: 1 },
  { label: 'Torus knot', value: 2 },
  { label: 'Octahedron', value: 3 },
  { label: 'Halo torus', value: 4 },
  { label: 'Nautilus', value: 5 },
  { label: 'Branch network', value: 6 },
  { label: 'Terrain mesh', value: 7 },
  { label: 'Spiral ribbons', value: 8 },
];

/** Overall motion character. Smooth trails dampens random volume pumping. */
export const MOTION_PREFS: Labeled[] = [
  { label: 'Reactive / wild', value: 0 },
  { label: 'Smooth trails', value: 1 },
];

export const PRESETS: Labeled[] = [
  { label: 'Custom', value: 0 },
  { label: 'Woods', value: 1 },
  { label: 'Ocean', value: 2 },
  { label: 'Shell', value: 3 },
  { label: 'Galaxy', value: 4 },
  { label: 'Mycelium', value: 5 },
  { label: 'Storm', value: 6 },
];

export interface VisualConfig {
  preset: number;
  shape: number;
  /** How strongly particles cling to the shape surface (0..2). */
  shapeStrength: number;
  formula: number;
  /** Fractal octaves layered onto the field (0 = off .. 4). */
  fractal: number;
  /** Per-band reactivity gains (0 = off .. ~3 = wild). */
  bassReactivity: number;
  midReactivity: number;
  trebleReactivity: number;
  /** Speed of the continuous "living" drift of the field (0..1). */
  evolution: number;
  /** How much volume (dB loudness) grows the shape. 1 = doubles at full volume. */
  volumeSize: number;
  /** Superimposed wireframe geometry style (0 = off). */
  geometry: number;
  /** Motion preference: 0 = reactive, 1 = smooth uniform motion with trails. */
  motion: number;
  /** Bloom glow intensity (0 = off .. ~2). */
  bloom: number;
  /** Light-trail persistence (0 = off .. ~0.92). */
  trails: number;
  /** Base flow speed multiplier. */
  flowSpeed: number;
  /** User color/hue offset (0..1). */
  colorShift: number;
  /** Optional front-camera side-channel; never enabled by presets/randomize. */
  cameraEnabled: boolean;
  /** How strongly camera motion drives turbulence and flow. */
  cameraMotionStrength: number;
  /** Whether average camera brightness gently influences the field. */
  cameraBrightnessReact: boolean;
}

export const defaultConfig: VisualConfig = {
  preset: 0,
  shape: 1,
  shapeStrength: 0.8,
  formula: 0,
  fractal: 2,
  bassReactivity: 1.4,
  midReactivity: 1.0,
  trebleReactivity: 1.2,
  evolution: 0.4,
  volumeSize: 0.65,
  geometry: 1,
  motion: 1,
  bloom: 0.55,
  trails: 0.68,
  flowSpeed: 0.15,
  colorShift: 0.0,
  cameraEnabled: false,
  cameraMotionStrength: 0.85,
  cameraBrightnessReact: true,
};

type PresetConfig = Omit<VisualConfig, 'preset' | 'cameraEnabled' | 'cameraMotionStrength' | 'cameraBrightnessReact'>;

export const scenePresets: Record<number, PresetConfig> = {
  1: {
    shape: 7,
    shapeStrength: 1.1,
    formula: 5,
    fractal: 3,
    bassReactivity: 1.0,
    midReactivity: 1.35,
    trebleReactivity: 1.1,
    evolution: 0.55,
    volumeSize: 0.28,
    geometry: 6,
    motion: 1,
    bloom: 0.5,
    trails: 0.78,
    flowSpeed: 0.12,
    colorShift: 0.25,
  },
  2: {
    shape: 6,
    shapeStrength: 0.95,
    formula: 6,
    fractal: 3,
    bassReactivity: 0.8,
    midReactivity: 1.2,
    trebleReactivity: 1.8,
    evolution: 0.72,
    volumeSize: 0.22,
    geometry: 7,
    motion: 1,
    bloom: 0.62,
    trails: 0.82,
    flowSpeed: 0.16,
    colorShift: 0.55,
  },
  3: {
    shape: 5,
    shapeStrength: 1.35,
    formula: 8,
    fractal: 2,
    bassReactivity: 1.1,
    midReactivity: 1.15,
    trebleReactivity: 1.35,
    evolution: 0.48,
    volumeSize: 0.45,
    geometry: 5,
    motion: 1,
    bloom: 0.58,
    trails: 0.76,
    flowSpeed: 0.1,
    colorShift: 0.1,
  },
  4: {
    shape: 4,
    shapeStrength: 0.9,
    formula: 4,
    fractal: 4,
    bassReactivity: 1.7,
    midReactivity: 1.0,
    trebleReactivity: 1.4,
    evolution: 0.58,
    volumeSize: 0.55,
    geometry: 8,
    motion: 0,
    bloom: 0.7,
    trails: 0.7,
    flowSpeed: 0.19,
    colorShift: 0.68,
  },
  5: {
    shape: 8,
    shapeStrength: 1.2,
    formula: 7,
    fractal: 4,
    bassReactivity: 0.9,
    midReactivity: 1.55,
    trebleReactivity: 0.9,
    evolution: 0.62,
    volumeSize: 0.2,
    geometry: 6,
    motion: 1,
    bloom: 0.42,
    trails: 0.84,
    flowSpeed: 0.13,
    colorShift: 0.32,
  },
  6: {
    shape: 6,
    shapeStrength: 0.75,
    formula: 1,
    fractal: 4,
    bassReactivity: 2.2,
    midReactivity: 1.2,
    trebleReactivity: 2.0,
    evolution: 0.9,
    volumeSize: 0.75,
    geometry: 3,
    motion: 0,
    bloom: 0.9,
    trails: 0.5,
    flowSpeed: 0.24,
    colorShift: 0.78,
  },
};

export function applyPreset(cfg: VisualConfig, preset: number): void {
  const next = scenePresets[preset];
  if (!next) {
    cfg.preset = 0;
    return;
  }
  Object.assign(cfg, next, { preset });
}

/** Produces a fresh random "vibe" — full creativity mode. */
export function randomizeConfig(cfg: VisualConfig): void {
  const pick = (arr: Labeled[]) => arr[Math.floor(Math.random() * arr.length)].value;
  const rng = (min: number, max: number) => min + Math.random() * (max - min);
  cfg.preset = 0;
  cfg.shape = pick(SHAPES);
  cfg.formula = pick(FORMULAS);
  cfg.shapeStrength = cfg.shape === 0 ? 0 : rng(0.5, 1.4);
  cfg.fractal = Math.floor(rng(0, 4.99));
  cfg.bassReactivity = rng(0.8, 2.6);
  cfg.midReactivity = rng(0.4, 1.8);
  cfg.trebleReactivity = rng(0.6, 2.2);
  cfg.evolution = rng(0.2, 0.85);
  cfg.volumeSize = rng(0.25, 1.05);
  cfg.geometry = pick(GEOMETRIES);
  cfg.motion = Math.random() < 0.8 ? 1 : 0;
  cfg.bloom = rng(0.25, 0.95);
  cfg.trails = cfg.motion === 1 ? rng(0.58, 0.88) : (Math.random() < 0.5 ? 0 : rng(0.3, 0.8));
  cfg.flowSpeed = rng(0.08, 0.3);
  cfg.colorShift = Math.random();
}
