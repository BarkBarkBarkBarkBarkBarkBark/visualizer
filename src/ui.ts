import type { AudioEngine } from './audio';
import {
  type VisualConfig,
  SHAPES,
  FORMULAS,
  GEOMETRIES,
  MOTION_PREFS,
  PRESETS,
  applyPreset,
  randomizeConfig,
  type Labeled,
} from './config';

export interface QualityOption {
  label: string;
  width: number;
}

export const QUALITY_OPTIONS: QualityOption[] = [
  { label: 'Low (~16k)', width: 128 },
  { label: 'Medium (~65k)', width: 256 },
  { label: 'High (~147k)', width: 384 },
  { label: 'Ultra (~262k)', width: 512 },
  { label: 'Insane (~590k)', width: 768 },
];

export interface UICallbacks {
  onStart: (deviceId: string | undefined) => Promise<void>;
  onDeviceChange: (deviceId: string) => Promise<void>;
  onQualityChange: (width: number) => void;
  onToggleFullscreen: () => void;
  onCameraToggle: (enabled: boolean) => Promise<void>;
}

/**
 * Wires up the start overlay and the in-session control panel. The panel
 * mutates the shared VisualConfig object in place; the particle system reads
 * it live each frame, so changes apply instantly.
 */
export class UI {
  private overlay = document.getElementById('overlay') as HTMLDivElement;
  private overlayDevice = document.getElementById('overlay-device') as HTMLSelectElement;
  private overlayError = document.getElementById('overlay-error') as HTMLParagraphElement;
  private startBtn = document.getElementById('start') as HTMLButtonElement;
  private panel = document.getElementById('panel') as HTMLDivElement;
  private panelDevice = document.getElementById('panel-device') as HTMLSelectElement;
  private panelQuality = document.getElementById('panel-quality') as HTMLSelectElement;
  private fullscreenBtn = document.getElementById('fullscreen') as HTMLButtonElement;
  private randomizeBtn = document.getElementById('randomize') as HTMLButtonElement;
  private hint = document.getElementById('hint') as HTMLDivElement;

  // Camera controls are intentionally outside preset/randomize behavior.
  private cCamera = document.getElementById('cfg-camera') as HTMLInputElement;
  private cCamMotion = document.getElementById('cfg-cam-motion') as HTMLInputElement;
  private cCamBright = document.getElementById('cfg-cam-bright') as HTMLInputElement;
  private cameraStatus = document.getElementById('camera-status') as HTMLSpanElement;
  private cameraReadout = document.getElementById('camera-readout') as HTMLSpanElement;
  private cameraMeter = document.getElementById('camera-meter') as HTMLInputElement;

  // Config controls.
  private cPreset = document.getElementById('cfg-preset') as HTMLSelectElement;
  private cShape = document.getElementById('cfg-shape') as HTMLSelectElement;
  private cFormula = document.getElementById('cfg-formula') as HTMLSelectElement;
  private cGeometry = document.getElementById('cfg-geometry') as HTMLSelectElement;
  private cMotion = document.getElementById('cfg-motion') as HTMLSelectElement;
  private cFractal = document.getElementById('cfg-fractal') as HTMLInputElement;
  private cBloom = document.getElementById('cfg-bloom') as HTMLInputElement;
  private cTrails = document.getElementById('cfg-trails') as HTMLInputElement;
  private tempoReadout = document.getElementById('tempo-readout') as HTMLSpanElement;
  private tempoPhase = document.getElementById('tempo-phase') as HTMLInputElement;
  private cBass = document.getElementById('cfg-bass') as HTMLInputElement;
  private cMid = document.getElementById('cfg-mid') as HTMLInputElement;
  private cTreble = document.getElementById('cfg-treble') as HTMLInputElement;
  private cCling = document.getElementById('cfg-cling') as HTMLInputElement;
  private cEvo = document.getElementById('cfg-evo') as HTMLInputElement;
  private cVolSize = document.getElementById('cfg-volsize') as HTMLInputElement;
  private cColor = document.getElementById('cfg-color') as HTMLInputElement;

  private hideTimer = 0;

  constructor(
    private audio: AudioEngine,
    private cb: UICallbacks,
    private config: VisualConfig,
    defaultWidth: number,
  ) {
    this.fillSelect(this.cPreset, PRESETS);
    this.fillSelect(this.cShape, SHAPES);
    this.fillSelect(this.cFormula, FORMULAS);
    this.fillSelect(this.cGeometry, GEOMETRIES);
    this.fillSelect(this.cMotion, MOTION_PREFS);
    this.populateQuality(defaultWidth);
    this.bindEvents();
    this.syncFromConfig();
  }

  /** Populate both device dropdowns. Call again after permission is granted to get labels. */
  async refreshDevices(): Promise<void> {
    const devices = await this.audio.listInputDevices();
    const current = this.audio.currentDeviceId;
    for (const select of [this.overlayDevice, this.panelDevice]) {
      const prev = select.value;
      select.innerHTML = '';
      devices.forEach((d, i) => {
        const opt = document.createElement('option');
        opt.value = d.deviceId;
        opt.textContent = d.label || `Audio input ${i + 1}`;
        select.appendChild(opt);
      });
      // Prefer a BlackHole device by default if present.
      const blackhole = devices.find((d) => /blackhole/i.test(d.label));
      if (current && devices.some((d) => d.deviceId === current)) select.value = current;
      else if (prev && devices.some((d) => d.deviceId === prev)) select.value = prev;
      else if (blackhole) select.value = blackhole.deviceId;
    }
  }

  showError(message: string): void {
    this.overlayError.textContent = message;
    this.overlayError.style.display = 'block';
  }

  updateTempo(bpm: number, phase: number, confidence: number): void {
    const locked = confidence > 0.45;
    this.tempoReadout.textContent = locked ? `${Math.round(bpm)} BPM` : `${Math.round(bpm)} BPM?`;
    this.tempoReadout.style.color = locked ? '#cfd0e0' : '#77798c';
    this.tempoPhase.value = String(phase);
  }

  private fillSelect(select: HTMLSelectElement, items: Labeled[]): void {
    items.forEach((it) => {
      const opt = document.createElement('option');
      opt.value = String(it.value);
      opt.textContent = it.label;
      select.appendChild(opt);
    });
  }

  /** Pushes the current config values into every control + its readout. */
  private syncFromConfig(): void {
    const c = this.config;
    this.cPreset.value = String(c.preset);
    this.cShape.value = String(c.shape);
    this.cFormula.value = String(c.formula);
    this.cGeometry.value = String(c.geometry);
    this.cMotion.value = String(c.motion);
    this.cFractal.value = String(c.fractal);
    this.cBloom.value = String(c.bloom);
    this.cTrails.value = String(c.trails);
    this.cBass.value = String(c.bassReactivity);
    this.cMid.value = String(c.midReactivity);
    this.cTreble.value = String(c.trebleReactivity);
    this.cCling.value = String(c.shapeStrength);
    this.cEvo.value = String(c.evolution);
    this.cVolSize.value = String(c.volumeSize);
    this.cColor.value = String(c.colorShift);
    this.cCamera.checked = c.cameraEnabled;
    this.cCamMotion.value = String(c.cameraMotionStrength);
    this.cCamBright.checked = c.cameraBrightnessReact;
    this.updateReadouts();
  }

  private updateReadouts(): void {
    const c = this.config;
    const set = (id: string, text: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    set('val-fractal', c.fractal === 0 ? 'off' : `${c.fractal}`);
    set('val-bloom', c.bloom === 0 ? 'off' : c.bloom.toFixed(2));
    set('val-trails', c.trails === 0 ? 'off' : c.trails.toFixed(2));
    set('val-bass', c.bassReactivity.toFixed(2));
    set('val-mid', c.midReactivity.toFixed(2));
    set('val-treble', c.trebleReactivity.toFixed(2));
    set('val-cling', c.shapeStrength.toFixed(2));
    set('val-evo', c.evolution.toFixed(2));
    set('val-volsize', c.volumeSize.toFixed(2));
    set('val-color', c.colorShift.toFixed(2));
    set('val-cam-motion', c.cameraMotionStrength.toFixed(2));
    set('val-cam-bright', c.cameraBrightnessReact ? 'on' : 'off');
    this.cameraStatus.textContent = c.cameraEnabled ? 'on' : 'off';
    this.cameraStatus.style.color = c.cameraEnabled ? '#cfd0e0' : '#77798c';
  }

  private populateQuality(defaultWidth: number): void {
    QUALITY_OPTIONS.forEach((q) => {
      const opt = document.createElement('option');
      opt.value = String(q.width);
      opt.textContent = q.label;
      this.panelQuality.appendChild(opt);
    });
    this.panelQuality.value = String(defaultWidth);
  }

  private bindEvents(): void {
    this.startBtn.addEventListener('click', async () => {
      this.startBtn.disabled = true;
      this.startBtn.textContent = 'Starting…';
      try {
        await this.cb.onStart(this.overlayDevice.value || undefined);
        await this.refreshDevices(); // labels now available
        this.dismissOverlay();
      } catch (err) {
        this.showError((err as Error).message || 'Could not access audio input.');
        this.startBtn.disabled = false;
        this.startBtn.textContent = 'Start';
      }
    });

    this.panelDevice.addEventListener('change', () => {
      this.cb.onDeviceChange(this.panelDevice.value).catch((err) =>
        console.error('Device switch failed:', err),
      );
    });

    this.panelQuality.addEventListener('change', () => {
      this.cb.onQualityChange(Number(this.panelQuality.value));
    });

    this.fullscreenBtn.addEventListener('click', () => this.cb.onToggleFullscreen());

    this.randomizeBtn.addEventListener('click', () => {
      const cameraEnabled = this.config.cameraEnabled;
      const cameraMotionStrength = this.config.cameraMotionStrength;
      const cameraBrightnessReact = this.config.cameraBrightnessReact;
      randomizeConfig(this.config);
      this.config.cameraEnabled = cameraEnabled;
      this.config.cameraMotionStrength = cameraMotionStrength;
      this.config.cameraBrightnessReact = cameraBrightnessReact;
      this.syncFromConfig();
    });

    this.cCamera.addEventListener('change', async () => {
      const enabled = this.cCamera.checked;
      this.config.cameraEnabled = enabled;
      this.cameraStatus.textContent = enabled ? 'starting…' : 'off';
      try {
        await this.cb.onCameraToggle(enabled);
      } catch (err) {
        console.error('Camera toggle failed:', err);
        this.config.cameraEnabled = false;
        this.cCamera.checked = false;
        this.cameraStatus.textContent = 'blocked';
      }
      this.updateReadouts();
    });
    this.cCamMotion.addEventListener('input', () => {
      this.config.cameraMotionStrength = Number(this.cCamMotion.value);
      this.updateReadouts();
    });
    this.cCamBright.addEventListener('change', () => {
      this.config.cameraBrightnessReact = this.cCamBright.checked;
      this.updateReadouts();
    });

    // Bind every config control to the shared config object (read live by the sim).
    this.cPreset.addEventListener('change', () => {
      applyPreset(this.config, Number(this.cPreset.value));
      this.syncFromConfig();
    });
    this.cShape.addEventListener('change', () => this.setCustom(() => (this.config.shape = Number(this.cShape.value))));
    this.cFormula.addEventListener('change', () => this.setCustom(() => (this.config.formula = Number(this.cFormula.value))));
    this.cGeometry.addEventListener('change', () => this.setCustom(() => (this.config.geometry = Number(this.cGeometry.value))));
    this.cMotion.addEventListener('change', () => this.setCustom(() => (this.config.motion = Number(this.cMotion.value))));
    this.bindRange(this.cFractal, (v) => (this.config.fractal = v));
    this.bindRange(this.cBloom, (v) => (this.config.bloom = v));
    this.bindRange(this.cTrails, (v) => (this.config.trails = v));
    this.bindRange(this.cBass, (v) => (this.config.bassReactivity = v));
    this.bindRange(this.cMid, (v) => (this.config.midReactivity = v));
    this.bindRange(this.cTreble, (v) => (this.config.trebleReactivity = v));
    this.bindRange(this.cCling, (v) => (this.config.shapeStrength = v));
    this.bindRange(this.cEvo, (v) => (this.config.evolution = v));
    this.bindRange(this.cVolSize, (v) => (this.config.volumeSize = v));
    this.bindRange(this.cColor, (v) => (this.config.colorShift = v));

    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) return;
      if (e.key === 'f' || e.key === 'F') this.cb.onToggleFullscreen();
      if (e.key === 'r' || e.key === 'R') {
        randomizeConfig(this.config);
        this.syncFromConfig();
      }
    });

    // Auto-hide the control panel when the mouse is idle.
    window.addEventListener('mousemove', () => this.revealControls());
  }

  private bindRange(input: HTMLInputElement, set: (v: number) => void): void {
    input.addEventListener('input', () => {
      this.setCustom(() => set(Number(input.value)));
      this.updateReadouts();
    });
  }

  updateCamera(motion: number, brightness: number, enabled: boolean): void {
    this.cameraMeter.value = String(enabled ? motion : 0);
    this.cameraReadout.textContent = enabled
      ? `m ${motion.toFixed(2)} / luma ${brightness.toFixed(2)}`
      : '--';
  }

  private setCustom(change: () => void): void {
    change();
    this.config.preset = 0;
    this.cPreset.value = '0';
  }

  private dismissOverlay(): void {
    this.overlay.classList.add('hidden');
    this.panel.classList.add('visible');
    this.revealControls();
    setTimeout(() => this.hint.classList.add('fade'), 6000);
  }

  private revealControls(): void {
    if (this.overlay.classList.contains('hidden')) {
      this.panel.classList.add('visible');
      document.body.style.cursor = 'default';
      window.clearTimeout(this.hideTimer);
      this.hideTimer = window.setTimeout(() => {
        this.panel.classList.remove('visible');
        document.body.style.cursor = 'none';
      }, 2500);
    }
  }
}
