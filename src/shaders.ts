/**
 * GLSL shader sources for the GPGPU flow-field particle system.
 * Inlined as strings so no extra Vite plugin is required.
 */

/** Ashima 3D simplex noise — used to build a divergence-free curl field. */
export const simplexNoise = /* glsl */ `
vec3 mod289(vec3 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x){ return mod289(((x*34.0)+1.0)*x); }
vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
          + i.y + vec4(0.0, i1.y, i2.y, 1.0))
          + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}

vec3 snoiseVec3(vec3 x){
  float s  = snoise(x);
  float s1 = snoise(vec3(x.y - 19.1, x.z + 33.4, x.x + 47.2));
  float s2 = snoise(vec3(x.z + 74.2, x.x - 124.5, x.y + 99.4));
  return vec3(s, s1, s2);
}

vec3 curlNoise(vec3 p){
  const float e = 0.1;
  vec3 dx = vec3(e, 0.0, 0.0);
  vec3 dy = vec3(0.0, e, 0.0);
  vec3 dz = vec3(0.0, 0.0, e);
  vec3 px0 = snoiseVec3(p - dx); vec3 px1 = snoiseVec3(p + dx);
  vec3 py0 = snoiseVec3(p - dy); vec3 py1 = snoiseVec3(p + dy);
  vec3 pz0 = snoiseVec3(p - dz); vec3 pz1 = snoiseVec3(p + dz);
  float x = py1.z - py0.z - pz1.y + pz0.y;
  float y = pz1.x - pz0.x - px1.z + px0.z;
  float z = px1.y - px0.y - py1.x + py0.x;
  return normalize(vec3(x, y, z) * (1.0 / (2.0 * e)));
}

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
`;

/** Velocity compute shader: advect particles along an audio-modulated field. */
export const velocityShader = /* glsl */ `
uniform float uDelta;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uTreble;
uniform float uLoudness;
uniform float uBeat;
uniform float uBeatPhase;
uniform float uCamMotion;
uniform float uCamBrightness;
uniform vec2  uCamVector;
uniform float uFlowScale;
uniform float uFlowSpeed;
uniform float uBounds;
uniform int   uFormula;       // 0 curl, 1 vortex, 2 lorenz, 3 sine
uniform int   uShape;         // 0 free, 1 sphere, 2 torus, 3 cube, 4 disk
uniform int   uFractal;       // extra curl octaves 0..4
uniform float uShapeStrength; // how hard particles cling to the shape
uniform float uShapeScale;    // volume-driven uniform scale of the shape
uniform vec2  uEdge;          // soft screen-space-ish world bounds for x/y
uniform vec3  uEvolve;        // slow drifting offset for a "living" field

${simplexNoise}

const float TAU = 6.28318530718;

mat2 rot2(float a){
  float s = sin(a);
  float c = cos(a);
  return mat2(c, -s, s, c);
}

vec3 rotateAroundAxis(vec3 p, vec3 axis, float angle){
  float s = sin(angle);
  float c = cos(angle);
  return p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
}

// --- Vector fields --------------------------------------------------------
vec3 vortexField(vec3 p){
  vec3 axis = normalize(vec3(0.15 + uBeat * 0.25, 1.0, 0.08 + uLoudness * 0.18));
  vec3 swirl = cross(axis, p);
  return normalize(swirl + 1e-4) + curlNoise(p * 0.6) * 0.45;
}

vec3 lorenzField(vec3 p){
  // Classic Lorenz derivatives (scaled to our world units).
  vec3 q = p * 0.07;
  vec3 d = vec3(10.0 * (q.y - q.x), q.x * (28.0 - q.z) - q.y, q.x * q.y - 2.6667 * q.z);
  return d * 0.07;
}

vec3 sineField(vec3 p, float t){
  return vec3(
    sin(p.y * 0.08 + t) + cos(p.z * 0.06 - t * 0.7),
    sin(p.z * 0.08 + t * 1.1) + cos(p.x * 0.06 + t),
    sin(p.x * 0.08 - t) + cos(p.y * 0.06 + t * 0.9)
  );
}

vec3 spiralGalaxyField(vec3 p, float t){
  vec2 q = p.xz;
  float r = max(length(q), 0.01);
  vec2 radial = q / r;
  vec2 tangent = vec2(-radial.y, radial.x);
  float beatPhase = uBeatPhase * TAU;
  float arm = sin(log(r + 1.0) * (5.0 + uBeat * 0.9) - atan(q.y, q.x) * 3.0 + t * 2.0 + beatPhase * 0.45);
  vec2 planar = tangent * (1.6 + arm * 0.45 + uBeat * 0.28) - radial * (0.22 + 0.18 * sin(t + r * 0.04 + beatPhase));
  return vec3(planar.x, sin(r * 0.055 + t) * 0.45 - p.y * 0.014, planar.y);
}

vec3 phyllotaxisField(vec3 p, float t){
  float golden = 2.39996323;
  float r = max(length(p.xz), 0.001);
  float ring = floor(r * 0.42 + 0.5);
  float theta = ring * golden + t * 0.35 + uBeatPhase * golden + uBeat * 0.45;
  vec2 target = vec2(cos(theta), sin(theta)) * sqrt(ring + 1.0) * 6.2;
  vec2 toTarget = (target - p.xz) * 0.035;
  vec2 swirl = vec2(-p.z, p.x) / (r + 12.0);
  return vec3(toTarget.x + swirl.x, -p.y * 0.018 + sin(r * 0.07 + t + uBeatPhase * TAU) * (0.18 + uBeat * 0.18), toTarget.y + swirl.y);
}

vec3 flowingWaterField(vec3 p, float t){
  vec3 stream = vec3(1.25 + uBeat * 0.22 + uCamVector.x * 0.28, 0.0, 0.18 + uCamVector.y * 0.22);
  float phase = uBeatPhase * TAU;
  float waveA = sin(p.x * 0.08 + t * 2.1 + phase * 0.35) + sin((p.x + p.z) * 0.045 - t * 1.4);
  float waveB = cos(p.z * 0.09 - t * 1.7);
  vec3 eddy = curlNoise(p * 0.045 + vec3(t * 0.15, 0.0, -t * 0.08));
  return stream + vec3(eddy.x * 1.1, waveA * 0.34 - p.y * 0.012, waveB * 0.42 + eddy.z * 0.8);
}

vec3 strangeField(vec3 p, float t){
  // Thomas-style cyclic attractor: dense organic strands without explosive scale.
  vec3 q = p * 0.055;
  float b = 0.19 + 0.03 * sin(t * 0.4 + uBeatPhase * TAU) - uBeat * 0.018;
  vec3 d = vec3(sin(q.y) - b * q.x, sin(q.z) - b * q.y, sin(q.x) - b * q.z);
  return d * 2.0;
}

vec3 shellCurrentField(vec3 p, float t){
  float a = atan(p.z, p.x);
  float r = length(p.xz);
  vec2 radial = normalize(p.xz + vec2(1e-4));
  vec2 tangent = vec2(-radial.y, radial.x);
  float lift = 0.5 + 0.35 * sin(a * 3.0 + r * 0.05 - t + uBeatPhase * TAU) + uBeat * 0.2;
  vec2 spiral = tangent * (1.35 + r * 0.004 + uBeat * 0.18) + radial * (0.12 + uBeat * 0.05);
  return vec3(spiral.x, lift - p.y * 0.018, spiral.y);
}

vec3 baseField(vec3 p, float t){
  if (uFormula == 1) return vortexField(p);
  if (uFormula == 2) return lorenzField(p);
  if (uFormula == 3) return sineField(p, t);
  if (uFormula == 4) return spiralGalaxyField(p, t);
  if (uFormula == 5) return phyllotaxisField(p, t);
  if (uFormula == 6) return flowingWaterField(p, t);
  if (uFormula == 7) return strangeField(p, t);
  if (uFormula == 8) return shellCurrentField(p, t);
  return curlNoise(p + vec3(0.0, 0.0, t));
}

// --- Shape signed-distance functions --------------------------------------
float shapeSDF(vec3 p){
  if (uShape == 1) return length(p) - uBounds * 0.62;
  if (uShape == 2){ vec2 q = vec2(length(p.xz) - uBounds * 0.5, p.y); return length(q) - uBounds * 0.18; }
  if (uShape == 3){ vec3 d = abs(p) - vec3(uBounds * 0.5); return length(max(d, 0.0)) + min(max(d.x, max(d.y, d.z)), 0.0); }
  if (uShape == 4){ vec2 d = vec2(length(p.xz) - uBounds * 0.62, abs(p.y) - uBounds * 0.05); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
  if (uShape == 5){
    float a = atan(p.z, p.x);
    float r = length(p.xz);
    float spiral = 8.0 * exp(0.17 * (a + 3.14159265));
    float rib = sin(a * 8.0 + p.y * 0.06) * 2.2;
    vec2 q = vec2(r - spiral - rib, p.y - (a + 3.14159265) * 5.2 + 16.0);
    return length(q) - (7.0 + spiral * 0.13);
  }
  if (uShape == 6){
    float h = snoise(vec3(p.xz * 0.035, 0.0)) * 18.0 + snoise(vec3(p.xz * 0.085, 3.7)) * 6.0;
    return abs(p.y - h) - 2.5;
  }
  if (uShape == 7){
    vec2 q = p.xz / vec2(42.0, 72.0);
    float leaf = length(q) - (0.72 - 0.34 * abs(q.y));
    float vein = abs(p.x) - 1.7;
    return max(leaf * 42.0, abs(p.y) - 5.0) - min(0.0, -vein) * 0.2;
  }
  if (uShape == 8){
    float y = clamp(p.y, -58.0, 58.0);
    vec2 c = vec2(sin(y * 0.08) * 18.0 + sin(y * 0.19) * 7.0, cos(y * 0.07) * 14.0);
    float trunk = length(p.xz - c) - (6.0 + 2.5 * sin(y * 0.13));
    float branch = 999.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float yy = y - (-28.0 + fi * 28.0);
      vec2 dir = normalize(vec2(cos(fi * 2.1 + 0.4), sin(fi * 1.7 + 1.0)));
      vec2 bp = p.xz - c - dir * max(0.0, yy) * 0.8;
      branch = min(branch, length(bp) - (3.0 - fi * 0.45));
    }
    return min(trunk, branch);
  }
  return 0.0;
}

vec3 shapeGrad(vec3 p){
  float e = 0.6;
  vec2 h = vec2(e, 0.0);
  return normalize(vec3(
    shapeSDF(p + h.xyy) - shapeSDF(p - h.xyy),
    shapeSDF(p + h.yxy) - shapeSDF(p - h.yxy),
    shapeSDF(p + h.yyx) - shapeSDF(p - h.yyx)
  ) + 1e-6);
}

void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec3 pos = texture2D(texturePosition, uv).xyz;
  vec3 vel = texture2D(textureVelocity, uv).xyz;

  // Bass widens the field scale; the evolve offset keeps it from ever repeating.
  float scale = uFlowScale * (1.0 + uBass * 0.6);
  vec3 pe = pos * scale + uEvolve + vec3(uCamVector.x, uCamBrightness - 0.5, uCamVector.y) * (0.6 + uCamMotion * 1.4);
  float beatAngle = uBeatPhase * TAU;
  pe.xz = rot2(beatAngle * (0.06 + uLoudness * 0.05) + uBeat * 0.16) * pe.xz;
  pe.yz = rot2(sin(beatAngle) * (0.025 + uBeat * 0.04)) * pe.yz;
  float t = uTime * uFlowSpeed + uBeatPhase * (0.35 + uBeat * 0.25);

  vec3 field = baseField(pe, t);

  // Fractal detail: layered curl octaves (fixed loop, early-out by uFractal).
  if (uFractal > 0) {
    float amp = 0.5;
    float freq = 2.0;
    for (int i = 0; i < 4; i++) {
      if (i >= uFractal) break;
      field += curlNoise(pe * freq - uEvolve) * amp;
      freq *= 2.0;
      amp *= 0.5;
    }
  }

  // Spatial echo: a small weighted sum of nearby flow samples. This creates
  // ghosted momentum so particles feel like they remember neighboring space.
  vec3 echo = vec3(0.0);
  echo += baseField(pe + vec3(0.93, -0.37, 0.21), t - 0.7) * 0.38;
  echo += baseField(pe + vec3(-0.52, 0.84, -0.44), t - 1.3) * 0.27;
  echo += curlNoise(pe * 1.7 + vec3(0.17, 0.61, -0.79) - uEvolve) * 0.22;
  field += echo * (0.35 + uMid * 0.45);
  field += curlNoise(pe * 2.3 + vec3(uCamVector, uCamBrightness) * 3.0) * uCamMotion * 0.85;

  // Treble shimmer.
  vec3 turb = curlNoise(pos * scale * (4.0 + uCamMotion * 1.2) - t * 2.0) * (uTreble * 0.6 + uCamMotion * 0.5);

  float energy = 0.6 + uBass * 2.4 + uMid * 1.2 + uCamMotion * 1.25 + uCamBrightness * 0.28;
  vec3 flowForce = (field + turb) * energy;

  // Shape attractor: pull toward the SDF surface so a living form persists.
  // uShapeScale (driven by loudness) uniformly grows/shrinks the whole shape.
  vec3 shapeForce = vec3(0.0);
  if (uShapeStrength > 0.001) {
    vec3 ps = pos / uShapeScale;
    float d = shapeSDF(ps) * uShapeScale;
    shapeForce = -shapeGrad(ps) * d * uShapeStrength;
  }

  // Gentle pull toward origin so free-flow particles stay on screen.
  vec3 center = -pos * 0.015 * length(pos) / uBounds;

  // Tempo-locked emergence bands. Local substructures rotate around an axis
  // perpendicular to the main orbit, like pieces rising through a surface.
  float band = sin(pos.y * 0.055 + length(pos.xz) * 0.035 - beatAngle);
  float segment = smoothstep(0.32, 0.88, band) * (1.0 - smoothstep(0.88, 1.0, band));
  vec3 emergeAxis = normalize(vec3(cos(beatAngle * 0.5) + uCamVector.x * 0.7, 0.16 + uLoudness * 0.35, sin(beatAngle * 0.5) + uCamVector.y * 0.7));
  vec3 emerged = rotateAroundAxis(pos, emergeAxis, (0.22 + uLoudness * 0.18 + uCamMotion * 0.22) * segment * (0.35 + uBeat + uCamMotion * 0.45));
  vec3 emergenceForce = (emerged - pos) * (0.09 + uBeat * 0.12 + uCamMotion * 0.08);

  // Logarithmic edge slow-down. As particles approach the visible x/y boundary,
  // velocity decays smoothly and a soft inward pressure keeps the form contained.
  vec2 screen = abs(pos.xy) / uEdge;
  float edge = max(screen.x, screen.y);
  float pressure = smoothstep(0.70, 1.0, edge);
  float logSlow = 1.0 - log(1.0 + pressure * 6.0) / log(7.0);
  logSlow = clamp(logSlow, 0.08, 1.0);
  vec3 edgeForce = vec3(-sign(pos.x) * screen.x, -sign(pos.y) * screen.y, 0.0) * pressure * 18.0;

  vec3 target = flowForce + shapeForce + center + edgeForce + emergenceForce;
  vel += (target - vel) * 0.12;
  vel *= 0.965 * logSlow;        // damping + edge slow-down
  vel = clamp(vel, -45.0, 45.0); // stability for the Lorenz field
  gl_FragColor = vec4(vel, 1.0);
}
`;

/** Position compute shader: integrate velocity, age particles, respawn. */
export const positionShader = /* glsl */ `
uniform float uDelta;
uniform float uTime;
uniform float uBounds;
uniform float uBass;
uniform vec2  uEdge;

${simplexNoise}

vec3 randSphere(vec2 seed){
  float u = hash(seed) * 2.0 - 1.0;
  float t = hash(seed + 1.37) * 6.28318530718;
  float r = pow(hash(seed + 2.71), 0.3333);
  float s = sqrt(max(0.0, 1.0 - u * u));
  return vec3(s * cos(t), s * sin(t), u) * r * uBounds;
}

void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 pos = texture2D(texturePosition, uv);
  vec3 vel = texture2D(textureVelocity, uv).xyz;

  pos.xyz += vel * uDelta * 60.0;

  // Hard safety rail after integration: preserve the soft physics feel, but
  // guarantee particles cannot drift outside the visible x/y envelope.
  float edge = max(abs(pos.x) / uEdge.x, abs(pos.y) / uEdge.y);
  if (edge > 1.0) {
    pos.xy /= edge;
  }

  // Life stored in pos.w (1 -> 0). Lifespan shortens slightly with energy.
  pos.w -= uDelta * (0.12 + uBass * 0.08);

  bool dead = pos.w <= 0.0 || length(pos.xyz) > uBounds * 2.4;
  if (dead) {
    vec2 seed = uv + fract(uTime) * 0.123;
    pos.xyz = randSphere(seed);
    pos.w = 0.6 + hash(seed + 5.1) * 0.4;
  }

  gl_FragColor = pos;
}
`;

/** Render vertex shader: read position from the compute texture. */
export const renderVertex = /* glsl */ `
uniform sampler2D texturePosition;
uniform float uPointSize;
uniform float uTreble;
uniform float uPixelRatio;
attribute vec2 ref;
varying float vLife;
varying float vDepth;

void main(){
  vec4 pos = texture2D(texturePosition, ref);
  vLife = pos.w;
  vec4 mvPosition = modelViewMatrix * vec4(pos.xyz, 1.0);
  vDepth = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  float size = uPointSize * (1.0 + uTreble * 2.0) * uPixelRatio;
  gl_PointSize = size * (300.0 / max(1.0, -mvPosition.z));
}
`;

/** Render fragment shader: soft round sprites, audio-driven hue. */
export const renderFragment = /* glsl */ `
precision highp float;
uniform float uHue;
uniform float uLevel;
uniform float uColorShift;
varying float vLife;
varying float vDepth;

vec3 hsv2rgb(vec3 c){
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float alpha = smoothstep(0.5, 0.0, d);

  float hue = uHue + uColorShift + vLife * 0.12;
  float sat = 0.78 - vLife * 0.18;
  float val = 0.34 + uLevel * 0.28;
  vec3 color = hsv2rgb(vec3(hue, sat, val));

  // Fade with life and a touch of depth for atmosphere.
  float fade = smoothstep(0.0, 0.25, vLife) * (1.0 - smoothstep(400.0, 900.0, vDepth));
  float core = smoothstep(0.5, 0.0, d);
  float falloff = pow(core, 1.7);
  gl_FragColor = vec4(color, falloff * fade * (0.14 + uLevel * 0.34));
}
`;
