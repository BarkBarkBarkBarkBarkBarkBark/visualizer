# Particle Visualizer

A full-screen, GPU-accelerated **flow-field particle visualizer** that reacts to your
Mac's audio in real time. Particles are advected through an audio-modulated curl-noise
field entirely on the GPU (GPGPU), so it stays smooth even on modest hardware.

Built with **Vite + TypeScript + three.js** and the Web Audio API.

---

## Quick start

```bash
npm install
npm run dev
```

This opens `http://127.0.0.1:5173` in your browser. Pick an audio input, click
**Start**, and play some audio.

- Press **F** or use the panel (top-right) to toggle fullscreen.
- The control panel auto-hides when the mouse is idle.
- Change **Particle count** in the panel to trade detail for performance.

---

## Reacting to system audio (what's playing) via BlackHole

Browsers can only capture *input* devices (like a microphone), not your system's
audio output. To visualize whatever is playing on your Mac, route the output
through **BlackHole**, a free, open-source virtual audio device.

### 1. Install BlackHole (2ch)

```bash
brew install blackhole-2ch
```

(Or download from <https://existential.audio/blackhole/>.) You may need to log out
and back in for the device to appear.

### 2. Create a Multi-Output Device (so you still hear sound)

1. Open **Audio MIDI Setup** (in `/Applications/Utilities`).
2. Click the **+** in the bottom-left → **Create Multi-Output Device**.
3. Check **both** your speakers/headphones **and** **BlackHole 2ch**.
4. (Optional) Set your real output as the "Primary/Master" device and enable
   **Drift Correction** on BlackHole.

### 3. Send system audio to it

- **System-wide:** System Settings → Sound → Output → select the **Multi-Output Device**.
- **Per-app (e.g. just your music app):** use the app's audio-output setting if it has one.

### 4. Select BlackHole in the visualizer

When you click **Start**, choose **BlackHole 2ch** in the device dropdown. The
visualizer auto-selects it if found. Now the particles react to exactly what's
playing — while you still hear it through your speakers.

> **No setup yet?** You can just pick your **microphone** instead and it'll react
> to ambient sound (including your speakers) immediately.

---

## How it works

| Piece | File | Role |
| --- | --- | --- |
| Audio capture & FFT | [src/audio.ts](src/audio.ts) | `getUserMedia` + `AnalyserNode`; smoothed bass/mid/treble/level + spectral centroid |
| GPU particles | [src/particles.ts](src/particles.ts) | `GPUComputationRenderer` position/velocity textures |
| Shaders | [src/shaders.ts](src/shaders.ts) | Simplex/curl noise flow field + point rendering |
| UI | [src/ui.ts](src/ui.ts) | Start overlay, device picker, quality, fullscreen |
| Bootstrap | [src/main.ts](src/main.ts) | Renderer, camera, render loop, resize |

**Audio → visual mapping**

- **Bass** → flow-field scale, overall speed, particle "push", camera breathing.
- **Mid** → swirl/turbulence strength.
- **Treble** → fine turbulence + point size/shimmer.
- **Level** → brightness/opacity and camera zoom.
- **Spectral centroid** → hue drift.

---

## Tips & troubleshooting

- **No reaction:** confirm the correct device is selected and audio is actually
  routed to BlackHole/Multi-Output. Check the OS output device.
- **Choppy / fans spinning:** lower **Particle count** to *Low* or *Medium*.
- **Device list shows "Audio input 1/2…":** labels only appear after granting mic
  permission once — they fill in right after you click Start.
- **Echo or feedback:** the app never plays audio back; if you hear doubling,
  make sure only the Multi-Output Device (not BlackHole alone) is your output.
- **Volume keys / menu-bar slider stop working:** this is an expected macOS
  limitation — when the output is a **Multi-Output Device**, the system can't
  expose a master volume, so the keyboard volume keys are disabled. Options:
  - Adjust volume **in the app** (Spotify, browser, etc.) — works instantly.
  - In **Audio MIDI Setup**, set your real speakers/headphones as the
    Multi-Output's **Primary** device and use that sub-device's volume slider.
  - Install a free helper that restores media-key volume control while still
    letting BlackHole tap the audio — e.g. **Background Music** (free, open
    source) or **eqMac** (free); **SoundSource** (paid) is the most polished.
  - Or route just **one app** into BlackHole and leave the system output (and
    your volume keys) on your normal speakers.

## Build

```bash
npm run build    # type-check + production build into dist/
npm run preview  # serve the built app
```
# visualizer
