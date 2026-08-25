import * as THREE from 'three';
import { simplexNoise } from './shaders';

/**
 * A glowing, audio-reactive wireframe layer superimposed over the particles.
 * Vertices are displaced by simplex noise + bass; with bloom it reads as a
 * pulsing light cage. Cheap (a single wireframe mesh) but high impact.
 */

const vertexShader = /* glsl */ `
uniform float uTime;
uniform float uBass;
uniform float uTreble;
uniform float uScale;
uniform float uLayer;
uniform float uMotion;
uniform float uBeat;
uniform float uBeatPhase;
varying float vGlow;

${simplexNoise}

const float TAU = 6.28318530718;

mat3 axisRotation(vec3 axis, float angle){
  axis = normalize(axis);
  float s = sin(angle);
  float c = cos(angle);
  float oc = 1.0 - c;
  return mat3(
    oc * axis.x * axis.x + c, oc * axis.x * axis.y - axis.z * s, oc * axis.z * axis.x + axis.y * s,
    oc * axis.x * axis.y + axis.z * s, oc * axis.y * axis.y + c, oc * axis.y * axis.z - axis.x * s,
    oc * axis.z * axis.x - axis.y * s, oc * axis.y * axis.z + axis.x * s, oc * axis.z * axis.z + c
  );
}

void main(){
  vec3 dir = normalize(position + 1e-5);
  float layer = uLayer + 1.0;
  float drift = mix(0.25, 0.11, uMotion);
  float n = snoise(dir * (1.45 + uLayer * 0.2) + vec3(uLayer * 1.7, 0.0, uTime * drift));
  float echo = snoise(dir * (2.6 + uLayer * 0.36) + vec3(uTime * 0.06 * layer, -uTime * 0.04, uTime * 0.09));
  float reactive = mix(uBass * 0.22, uBass * 0.08, uMotion);
  float beatWave = exp(-uBeatPhase * 4.2) * uBeat;
  float disp = 0.9 + reactive + beatWave * (0.045 + uLayer * 0.012) + n * (0.055 + uTreble * 0.13) + echo * 0.035;
  vec3 p = position * disp * uScale * (1.0 + uLayer * 0.028 + beatWave * 0.018);
  float phase = uBeatPhase * TAU;
  float segment = smoothstep(0.35, 0.92, sin(position.y * 0.055 + length(position.xz) * 0.04 - phase + uLayer * 0.65));
  segment *= 1.0 - smoothstep(0.92, 1.0, segment);
  vec3 axis = normalize(vec3(cos(phase * 0.5 + uLayer), 0.22, sin(phase * 0.5 + uLayer)));
  float emerge = segment * (0.16 + uBeat * 0.38) * mix(1.0, 0.55, uMotion);
  p = axisRotation(axis, emerge) * p;
  vGlow = n * 0.5 + 0.5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
uniform float uHue;
uniform float uColorShift;
uniform float uOpacity;
varying float vGlow;

vec3 hsv2rgb(vec3 c){
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

void main(){
  vec3 col = hsv2rgb(vec3(uHue + uColorShift + vGlow * 0.12, 0.7, 1.0));
  gl_FragColor = vec4(col, uOpacity);
}
`;

function makeGeometry(style: number): THREE.BufferGeometry {
  switch (style) {
    case 2:
      return new THREE.TorusKnotGeometry(46, 13, 180, 20, 2, 3);
    case 3:
      return new THREE.OctahedronGeometry(70, 4);
    case 4:
      return new THREE.TorusGeometry(60, 22, 24, 80);
    case 5:
      return makeNautilusGeometry();
    case 6:
      return makeBranchGeometry();
    case 7:
      return makeTerrainGeometry();
    case 8:
      return makeSpiralRibbonGeometry();
    case 1:
    default:
      return new THREE.IcosahedronGeometry(66, 3);
  }
}

function makeNautilusGeometry(): THREE.BufferGeometry {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < 160; i++) {
    const t = i / 159;
    const a = t * Math.PI * 5.4;
    const r = 7 * Math.exp(0.18 * a);
    points.push(new THREE.Vector3(Math.cos(a) * r, (t - 0.5) * 44, Math.sin(a) * r));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 220, 4.5, 10, false);
}

function makeBranchGeometry(): THREE.BufferGeometry {
  const points: THREE.Vector3[] = [];
  const indices: number[] = [];
  const addBranch = (start: THREE.Vector3, dir: THREE.Vector3, len: number, depth: number): void => {
    const base = points.length;
    const steps = 9;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const wobble = new THREE.Vector3(
        Math.sin(f * Math.PI * 2 + depth) * len * 0.06,
        Math.sin(f * Math.PI + depth * 0.7) * len * 0.03,
        Math.cos(f * Math.PI * 2 + depth) * len * 0.06,
      );
      points.push(start.clone().addScaledVector(dir, len * f).add(wobble));
      if (i > 0) indices.push(base + i - 1, base + i);
    }
    if (depth <= 0) return;
    const end = points[base + steps];
    const axis = new THREE.Vector3(0, 1, 0);
    for (const side of [-1, 1]) {
      const nextDir = dir.clone().applyAxisAngle(axis, side * (0.55 + depth * 0.12)).normalize();
      nextDir.y += 0.12;
      nextDir.normalize();
      addBranch(end, nextDir, len * 0.62, depth - 1);
    }
  };
  addBranch(new THREE.Vector3(0, -58, 0), new THREE.Vector3(0.15, 1, 0.08).normalize(), 74, 3);
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  geo.setIndex(indices);
  return geo;
}

function makeTerrainGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(150, 110, 80, 56);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = Math.sin(x * 0.08) * 8 + Math.cos(z * 0.07) * 6 + Math.sin((x + z) * 0.045) * 5;
    pos.setY(i, y - 18);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function makeSpiralRibbonGeometry(): THREE.BufferGeometry {
  const vertices: number[] = [];
  const indices: number[] = [];
  const ribbons = 7;
  const steps = 220;
  const widthSegments = 5;
  const width = 7.5;
  const sample = (ribbon: number, f: number): THREE.Vector3 => {
    const offset = (ribbon / ribbons) * Math.PI * 2;
    const a = f * Math.PI * 8.5 + offset;
    const radius = 8 + Math.pow(f, 0.82) * 78 + Math.sin(f * Math.PI * 12 + ribbon) * 2.6;
    return new THREE.Vector3(
      Math.cos(a) * radius,
      (f - 0.5) * 48 + Math.sin(a * 0.72 + ribbon) * 12 + Math.sin(f * Math.PI * 9) * 4,
      Math.sin(a) * radius,
    );
  };

  for (let r = 0; r < ribbons; r++) {
    const base = vertices.length / 3;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const p = sample(r, f);
      const prev = sample(r, Math.max(0, f - 1 / steps));
      const next = sample(r, Math.min(1, f + 1 / steps));
      const tangent = next.clone().sub(prev).normalize();
      const normal = new THREE.Vector3(0, 1, 0).cross(tangent).normalize();
      if (normal.lengthSq() < 0.001) normal.set(1, 0, 0);
      const breathingWidth = width * (0.62 + 0.38 * Math.sin(f * Math.PI * 5 + r * 1.7));
      for (let j = 0; j <= widthSegments; j++) {
        const u = j / widthSegments - 0.5;
        const rib = Math.sin(j * Math.PI) * Math.sin(f * Math.PI * 18 + r) * 1.8;
        const v = p.clone().addScaledVector(normal, u * breathingWidth).addScaledVector(tangent, rib);
        vertices.push(v.x, v.y, v.z);
      }
    }

    const row = widthSegments + 1;
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < widthSegments; j++) {
        const a = base + i * row + j;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class ReactiveGeometry {
  readonly object = new THREE.Group();

  private meshes: THREE.Mesh[] = [];
  private materials: THREE.ShaderMaterial[] = [];
  private style = -1;
  private spin = new THREE.Vector3(0.03, 0.05, 0.0);

  constructor() {}

  private createMaterial(layer: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uTreble: { value: 0 },
        uScale: { value: 1 },
        uLayer: { value: layer },
        uMotion: { value: 1 },
        uBeat: { value: 0 },
        uBeatPhase: { value: 0 },
        uHue: { value: 0.6 },
        uColorShift: { value: 0 },
        uOpacity: { value: 0.26 },
      },
      vertexShader,
      fragmentShader,
      wireframe: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }

  /** Switches the wireframe form (0 = hidden). */
  setStyle(style: number): void {
    if (style === this.style) return;
    this.style = style;
    this.clear();
    if (style > 0) {
      const geometry = makeGeometry(style);
      for (let i = 0; i < 5; i++) {
        const material = this.createMaterial(i);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        this.materials.push(material);
        this.meshes.push(mesh);
        this.object.add(mesh);
      }
    }
  }

  update(
    delta: number,
    time: number,
    bass: number,
    treble: number,
    level: number,
    hue: number,
    colorShift: number,
    scale: number,
    smoothMotion: boolean,
    beatPulse: number,
    beatPhase: number,
  ): void {
    if (this.meshes.length === 0) return;
    const motion = smoothMotion ? 1 : 0;
    const baseOpacity = smoothMotion ? 0.13 : 0.16;
    for (let i = 0; i < this.meshes.length; i++) {
      const mesh = this.meshes[i];
      const u = this.materials[i].uniforms;
      u.uTime.value = time - i * (smoothMotion ? 0.55 : 0.28);
      u.uBass.value = bass;
      u.uTreble.value = treble;
      u.uScale.value = scale;
      u.uMotion.value = motion;
      u.uBeat.value = beatPulse;
      u.uBeatPhase.value = beatPhase;
      u.uHue.value = hue + i * 0.025;
      u.uColorShift.value = colorShift;
      u.uOpacity.value = (baseOpacity + level * 0.16 + treble * 0.08) * Math.pow(0.72, i);

      const spinLag = smoothMotion ? 0.7 + i * 0.16 : 1 + i * 0.28;
      const beatStep = beatPulse * (smoothMotion ? 0.018 : 0.035) * (1 + i * 0.22);
      mesh.rotation.x += delta * this.spin.x * spinLag;
      mesh.rotation.y += delta * this.spin.y * (spinLag + 0.12) + beatStep;
      mesh.rotation.z += delta * 0.012 * (i % 2 === 0 ? 1 : -1);
    }

    // Slow rotation, accelerated subtly by bass.
    const speed = smoothMotion ? 0.65 + bass * 0.35 : 1 + bass * 2.0;
    this.object.rotation.x += delta * this.spin.x * speed;
    this.object.rotation.y += delta * this.spin.y * speed;
  }

  private clear(): void {
    const geometry = this.meshes[0]?.geometry;
    for (const mesh of this.meshes) this.object.remove(mesh);
    for (const material of this.materials) material.dispose();
    if (geometry) geometry.dispose();
    this.meshes = [];
    this.materials = [];
  }
}
