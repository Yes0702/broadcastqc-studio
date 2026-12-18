import type { Preset, QCThresholds } from '../types';

const base = {
  builtIn: true,
  container: 'mp4' as const,
  videoCodec: 'h264' as const,
  h264Profile: 'high' as const,
  audioBitrateKbps: 192,
  audioSampleRate: 48000,
  loudnessTarget: -23,
  fit: 'contain' as const,
  audioRequired: false,
  allowStaticFrames: true,
  allowedDurations: [] as number[],
  durationToleranceSec: 0.2,
  imageFormat: 'jpeg' as const,
  imageQuality: 90,
};

export const BUILT_IN_PRESETS: Preset[] = [
  {
    ...base,
    id: 'broadcast-tv-hd',
    name: 'Televisión HD',
    description: '1920×1080 16:9 · 30 fps CFR · 8 Mbps CBR · H.264 High · AAC 48 kHz · -23 LUFS',
    width: 1920,
    height: 1080,
    fps: 30,
    rateControl: 'cbr',
    videoBitrateKbps: 8000,
    audioRequired: true,
    allowStaticFrames: false,
    allowedDurations: [10, 15, 20, 30, 60],
  },
  {
    ...base,
    id: 'led-vertical',
    name: 'Pantalla LED vertical',
    description: '1080×1920 9:16 · 30 fps CFR · 6 Mbps · H.264 · sin audio obligatorio',
    width: 1080,
    height: 1920,
    fps: 30,
    rateControl: 'cbr',
    videoBitrateKbps: 6000,
    allowedDurations: [10, 15, 20, 30],
  },
  {
    ...base,
    id: 'signage-light',
    name: 'Pantalla digital liviana',
    description: '1280×720 16:9 · 30 fps CFR · 4 Mbps · H.264 Main · sin audio obligatorio',
    width: 1280,
    height: 720,
    fps: 30,
    rateControl: 'cbr',
    videoBitrateKbps: 4000,
    h264Profile: 'main',
    allowedDurations: [10, 15, 20, 30],
  },
  {
    ...base,
    id: 'web-client',
    name: 'Web / aprobación del cliente',
    description: '1280×720 · 30 fps · ~1.5 Mbps VBR · liviano para WhatsApp · -16 LUFS',
    width: 1280,
    height: 720,
    fps: 30,
    rateControl: 'vbr',
    videoBitrateKbps: 1500,
    h264Profile: 'main',
    audioBitrateKbps: 128,
    loudnessTarget: -16,
    imageQuality: 80,
  },
  {
    ...base,
    id: 'led-15fps',
    name: 'Pantalla LED 15 fps (takeovers)',
    description: '1920×1080 · 15 fps CFR · 4 Mbps · H.264 Main · liviano para players de pantallas LED',
    width: 1920,
    height: 1080,
    fps: 15,
    rateControl: 'vbr',
    videoBitrateKbps: 4000,
    h264Profile: 'main',
    audioRequired: false,
  },
];

/** Nombres que tenían los perfiles integrados en versiones anteriores. */
const OLD_NAMES: Record<string, string> = {
  'Broadcast TV HD': 'Televisión HD',
  'Pantalla LED Vertical': 'Pantalla LED vertical',
  'Digital Signage Ligero': 'Pantalla digital liviana',
  'Web / Aprobación Cliente': 'Web / aprobación del cliente',
};

export const DEFAULT_THRESHOLDS: QCThresholds = {
  blackMinSec: 0.3,
  blackPixelThreshold: 0.1,
  freezeMinSec: 1.5,
  freezeNoiseDb: -60,
  sceneThreshold: 12,
  flashMaxFrames: 3,
  silenceDb: -50,
  silenceMinSec: 2,
  minBitsPerPixel: 0.05,
};

const PRESETS_KEY = 'bqc.presets.v1';
const THRESHOLDS_KEY = 'bqc.thresholds.v1';

export function loadPresets(): Preset[] {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) return BUILT_IN_PRESETS;
    const saved = JSON.parse(raw) as Preset[];
    // Se fusiona con los integrados para que nuevos campos tengan valor por defecto.
    const merged = saved.map((p) => {
      const builtIn = BUILT_IN_PRESETS.find((b) => b.id === p.id);
      const merged = { ...(builtIn ?? base), ...p } as Preset;
      if (OLD_NAMES[merged.name]) merged.name = OLD_NAMES[merged.name];
      return merged;
    });
    for (const b of BUILT_IN_PRESETS) if (!merged.some((p) => p.id === b.id)) merged.push(b);
    return merged;
  } catch {
    return BUILT_IN_PRESETS;
  }
}

export function savePresets(presets: Preset[]): void {
  localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
}

export function loadThresholds(): QCThresholds {
  try {
    const raw = localStorage.getItem(THRESHOLDS_KEY);
    return raw ? { ...DEFAULT_THRESHOLDS, ...(JSON.parse(raw) as Partial<QCThresholds>) } : DEFAULT_THRESHOLDS;
  } catch {
    return DEFAULT_THRESHOLDS;
  }
}

export function saveThresholds(t: QCThresholds): void {
  localStorage.setItem(THRESHOLDS_KEY, JSON.stringify(t));
}

export function newCustomPreset(from: Preset): Preset {
  return {
    ...from,
    id: `custom-${Date.now().toString(36)}`,
    name: `${from.name} (copia)`,
    builtIn: false,
  };
}
