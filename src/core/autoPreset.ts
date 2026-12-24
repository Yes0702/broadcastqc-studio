/**
 * Objetivo de cada pieza sin elegir perfiles: se deduce del nombre (cliente + medida marcada)
 * y de la pieza misma. Pantallas: sin audio obligatorio y tasa de bits acorde a la medida.
 */
import type { Preset } from '../types';
import { BUILT_IN_PRESETS } from '../presets/presets';
import { isTakeover, parseName, requiredFpsFor, withinTolerance, type Client } from './naming';
import { findClient } from './clients';

/** Tasa de bits total de los videos para pantallas (kbps): 5000, como pide el equipo de programación. */
export const SCREEN_KBPS = 5000;
/** Takeovers y piezas más grandes que 1920×1080: hasta 6000 kbps para que no se pixelen. */
export const BIG_KBPS = 6000;

/** Tasa de bits recomendada (kbps): 5000; 6000 en takeovers o piezas de más de 1920×1080 píxeles. */
export function recommendedKbps(w?: number, h?: number, _fps?: number, takeover = false): number {
  return takeover || (!!w && !!h && w * h > 1920 * 1080) ? BIG_KBPS : SCREEN_KBPS;
}

/**
 * Ajusta el objetivo de una corrección: SCREEN_KBPS en total (si se conserva el audio, el video
 * toma ese total menos el audio) y nunca más que el archivo original, para no inflar el peso.
 */
export function fixBitrate(preset: Preset, sourceKbps: number | undefined, keepAudio: boolean): Preset {
  const target = recommendedKbps(preset.width, preset.height, preset.fps, preset.takeover);
  const total = sourceKbps && sourceKbps > 0 ? Math.min(target, Math.round(sourceKbps)) : target;
  const video = Math.max(500, total - (keepAudio ? preset.audioBitrateKbps : 0));
  return { ...preset, videoBitrateKbps: video, maxrateKbps: video };
}

function screenPreset(id: string, name: string, w: number, h: number, fps: number, extra: Partial<Preset> = {}): Preset {
  const base = BUILT_IN_PRESETS.find((p) => p.id === 'signage-light') ?? BUILT_IN_PRESETS[0];
  const kbps = recommendedKbps(w, h, fps, extra.takeover);
  return {
    ...base,
    id,
    name,
    description: `${w}×${h} · ${fps} fps · ${(kbps / 1000).toFixed(1)} Mbps · H.264 · sin audio obligatorio`,
    builtIn: false,
    width: w,
    height: h,
    fps,
    rateControl: 'vbr',
    videoBitrateKbps: kbps,
    maxrateKbps: kbps,
    audioRequired: false,
    allowStaticFrames: true,
    allowedDurations: [],
    ...extra,
  };
}

/** Pieza de un cliente: medida marcada en el nombre; fps del cliente si los exige, si no los de la pieza. */
export function deliveryPreset(client: Client, w: number, h: number, fps: number | undefined, takeover = false): Preset {
  const f = client.requiredFps ?? (fps && fps > 0 ? Math.round(fps * 100) / 100 : 30);
  return screenPreset(`entrega-${client.code}-${w}x${h}`, `${client.code} ${w}×${h}`, w, h, f, {
    takeover,
    fpsRequired: !!client.requiredFps,
    allowedDurations: client.durations,
    description: `Medida marcada ${w}×${h} · ${f} fps${client.requiredFps ? ' (obligatorio del cliente)' : ''} · ${(recommendedKbps(w, h, f, takeover) / 1000).toFixed(1)} Mbps · sin audio obligatorio`,
  });
}

/** Objetivo automático de un archivo: por su nombre si sigue la nomenclatura; si no, por su propia medida. */
export function autoPreset(
  fileName: string,
  clients: Client[],
  own: { width?: number; height?: number; fps?: number },
  /**
   * Al corregir o convertir: la pieza conserva sus píxeles y solo se lleva a la medida marcada si la
   * diferencia está dentro de esta tolerancia (0 = nunca se cambia la medida). Sin esto (revisión), se usa la marcada.
   */
  opts?: { sizeTol?: number },
): Preset {
  const parsed = parseName(fileName);
  const client = parsed ? findClient(clients, parsed.clientCode) : undefined;
  let mw = parsed?.marked.width ?? 0;
  let mh = parsed?.marked.height ?? 0;
  let keptOwn = false;
  const takeover = isTakeover(fileName, own.width, own.height, opts?.sizeTol ?? 5, client?.code ?? parsed?.clientCode);
  // Takeover marcado (HH)/(VV): la marcación es la orientación; la pieza conserva su medida.
  if (parsed?.marked.tag && takeover && own.width && own.height && (own.width >= own.height) === (parsed.marked.tag === 'HH')) {
    mw = own.width - (own.width % 2);
    mh = own.height - (own.height % 2);
  } else if (parsed && opts?.sizeTol !== undefined && own.width && own.height && !withinTolerance(own.width, own.height, mw, mh, opts.sizeTol)) {
    mw = own.width - (own.width % 2);
    mh = own.height - (own.height % 2);
    keptOwn = true;
  }
  if (parsed && client) {
    const p = deliveryPreset({ ...client, requiredFps: requiredFpsFor(client, fileName, own.width, own.height) }, mw, mh, own.fps, takeover);
    return keptOwn ? { ...p, name: `${client.code} ${mw}×${mh} (su medida)`, description: p.description.replace('Medida marcada', 'Su propia medida') } : p;
  }
  if (parsed) return screenPreset(`marcada-${mw}x${mh}`, keptOwn ? `Su medida ${mw}×${mh}` : `Medida marcada ${mw}×${mh}`, mw, mh, takeover ? 15 : own.fps && own.fps > 0 ? Math.round(own.fps * 100) / 100 : 30, { takeover, fpsRequired: takeover });
  const w = own.width || 1920;
  const h = own.height || 1080;
  return screenPreset(`propia-${w}x${h}`, `Medida de la pieza ${w}×${h}`, w, h, own.fps && own.fps > 0 ? Math.round(own.fps * 100) / 100 : 30, { takeover });
}

/** Ajustes manuales de Convertir: lo que no se toca queda en automático (medida del nombre, fps del cliente, 5000 kbps…). */
export type ManualSettings = Partial<
  Pick<Preset, 'width' | 'height' | 'fit' | 'fps' | 'container' | 'videoCodec' | 'h264Profile' | 'rateControl' | 'videoBitrateKbps' | 'maxrateKbps' | 'audioBitrateKbps' | 'audioSampleRate' | 'loudnessTarget'>
>;

export function applyManual(preset: Preset, m: ManualSettings): Preset {
  const out: Preset = { ...preset };
  for (const [k, v] of Object.entries(m) as [keyof ManualSettings, unknown][]) if (v !== undefined && v !== null && v !== '') (out as unknown as Record<string, unknown>)[k] = v;
  // Si se cambia la tasa de bits y no el tope, el tope la sigue (VBR nunca por encima de lo pedido).
  if (m.videoBitrateKbps && !m.maxrateKbps) out.maxrateKbps = m.videoBitrateKbps;
  if (out.container === 'webm') out.videoCodec = 'vp8';
  else if (out.videoCodec === 'vp8') out.videoCodec = 'h264';
  if (m.fps) out.fpsRequired = false;
  return out;
}

/** Fotogramas del modo Estándar de Convertir (los takeovers van a 15). */
export const STANDARD_FPS = 29.97;

/**
 * Convertir · Estándar: el video conserva su medida y orientación (la rotación del celular ya aplicada),
 * 29.97 fps (takeovers 15), 5000 kbps, H.264 Main en MP4.
 */
export function standardPreset(own: { width?: number; height?: number; rotation?: number }, takeover: boolean): Preset {
  let w = own.width || 1920;
  let h = own.height || 1080;
  if (own.rotation === 90 || own.rotation === 270) [w, h] = [h, w];
  w -= w % 2;
  h -= h % 2;
  const fps = takeover ? 15 : STANDARD_FPS;
  const kbps = recommendedKbps(w, h, fps, takeover);
  return screenPreset(`estandar-${w}x${h}`, `Estándar ${w}×${h}`, w, h, fps, {
    takeover,
    fit: 'stretch',
    videoCodec: 'h264',
    container: 'mp4',
    h264Profile: 'main',
    fpsRequired: takeover,
    description: `Estándar: su medida ${w}×${h} · ${fps} fps${takeover ? ' (takeover)' : ''} · ${kbps} kbps · H.264 · MP4`,
  });
}
