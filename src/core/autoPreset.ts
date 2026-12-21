/**
 * Objetivo de cada pieza sin elegir perfiles: se deduce del nombre (cliente + medida marcada)
 * y de la pieza misma. Pantallas: sin audio obligatorio y tasa de bits acorde a la medida.
 */
import type { Preset } from '../types';
import { BUILT_IN_PRESETS } from '../presets/presets';
import { parseName, requiredFpsFor, type Client } from './naming';
import { findClient } from './clients';

/** Tasa de bits recomendada (kbps) para una pantalla de esa medida y fps en H.264. */
export function recommendedKbps(w: number, h: number, fps: number): number {
  return Math.round(Math.min(12000, Math.max(1500, (w * h * fps * 0.07) / 1000)));
}

function screenPreset(id: string, name: string, w: number, h: number, fps: number, extra: Partial<Preset> = {}): Preset {
  const base = BUILT_IN_PRESETS.find((p) => p.id === 'signage-light') ?? BUILT_IN_PRESETS[0];
  return {
    ...base,
    id,
    name,
    description: `${w}×${h} · ${fps} fps · ${(recommendedKbps(w, h, fps) / 1000).toFixed(1)} Mbps · H.264 · sin audio obligatorio`,
    builtIn: false,
    width: w,
    height: h,
    fps,
    rateControl: 'vbr',
    videoBitrateKbps: recommendedKbps(w, h, fps),
    audioRequired: false,
    allowStaticFrames: true,
    allowedDurations: [],
    ...extra,
  };
}

/** Pieza de un cliente: medida marcada en el nombre; fps del cliente si los exige, si no los de la pieza. */
export function deliveryPreset(client: Client, w: number, h: number, fps: number | undefined): Preset {
  const f = client.requiredFps ?? (fps && fps > 0 ? Math.round(fps * 100) / 100 : 30);
  return screenPreset(`entrega-${client.code}-${w}x${h}`, `${client.code} ${w}×${h}`, w, h, f, {
    fpsRequired: !!client.requiredFps,
    allowedDurations: client.durations,
    description: `Medida marcada ${w}×${h} · ${f} fps${client.requiredFps ? ' (obligatorio del cliente)' : ''} · ${(recommendedKbps(w, h, f) / 1000).toFixed(1)} Mbps · sin audio obligatorio`,
  });
}

/** Objetivo automático de un archivo: por su nombre si sigue la nomenclatura; si no, por su propia medida. */
export function autoPreset(fileName: string, clients: Client[], own: { width?: number; height?: number; fps?: number }): Preset {
  const parsed = parseName(fileName);
  const client = parsed ? findClient(clients, parsed.clientCode) : undefined;
  if (parsed && client) return deliveryPreset({ ...client, requiredFps: requiredFpsFor(client, fileName) }, parsed.marked.width, parsed.marked.height, own.fps);
  if (parsed) return screenPreset(`marcada-${parsed.marked.width}x${parsed.marked.height}`, `Medida marcada ${parsed.marked.width}×${parsed.marked.height}`, parsed.marked.width, parsed.marked.height, own.fps && own.fps > 0 ? Math.round(own.fps * 100) / 100 : 30);
  const w = own.width || 1920;
  const h = own.height || 1080;
  return screenPreset(`propia-${w}x${h}`, `Medida de la pieza ${w}×${h}`, w, h, own.fps && own.fps > 0 ? Math.round(own.fps * 100) / 100 : 30);
}
