/**
 * Revisión técnica de un archivo suelto (sin la cola de Control de calidad):
 * negros, congelados, códec, formato de píxel, HDR, tasa de bits, exposición…
 * Se compara contra la propia medida y fps de la pieza: el nombre y la medida marcada se revisan aparte.
 */
import type { MediaProbe, Preset, QCIssue, QCThresholds } from '../types';
import { probeFile, runFullVideoQC } from './qcVideo';
import { engine, isWasmCrash } from './ffmpegEngine';
import { evaluateImage, technicalRules } from './qcRules';
import { statsFromBlob } from './frameSampler';

export async function techQC(
  file: File,
  kind: 'image' | 'video',
  preset: Preset,
  thresholds: QCThresholds,
  onProgress: (p: number, label: string) => void,
  probe?: MediaProbe,
  skipAudio = false,
): Promise<{ issues: QCIssue[]; probe?: MediaProbe; ocrFrames?: Blob[] }> {
  if (kind === 'image') {
    onProgress(0.3, 'Revisando la imagen…');
    const stats = await statsFromBlob(file, 0);
    return { issues: evaluateImage(preset.width, preset.height, file.size, { ...stats, lumaStd: stats.lumaStd ?? 20 }, preset) };
  }
  try {
    const { result, probe: p, ocrFrames } = await runFullVideoQC(file, preset, thresholds, onProgress, probe, false, skipAudio);
    return { issues: result.issues, probe: p, ocrFrames };
  } catch (err) {
    if (!isWasmCrash(err)) throw err;
    console.warn('[QC] El motor se quedó sin memoria; se reintenta con la revisión liviana.', err);
  }
  // 2.º intento: motor reiniciado y revisión liviana (menos resolución, sin sonoridad detallada).
  engine.terminate();
  onProgress(0.05, 'Reintentando con una revisión más liviana…');
  try {
    const { result, probe: p } = await runFullVideoQC(file, preset, thresholds, onProgress, probe, true, skipAudio);
    return {
      issues: [
        ...result.issues,
        { id: 'qc-light', severity: 'info', category: 'tecnico', title: 'Revisión liviana', detail: 'El equipo se quedó sin memoria con la revisión completa; se revisó con menos detalle (negros, congelados y audio básicos, sin sonoridad detallada).' },
      ],
      probe: p,
    };
  } catch (err) {
    if (!isWasmCrash(err)) throw err;
    console.warn('[QC] Tampoco alcanzó la memoria para la revisión liviana; solo datos técnicos.', err);
  }
  // 3.º: solo los datos técnicos (medida, fps, tasa de bits, códec), sin decodificar el video.
  engine.terminate();
  onProgress(0.5, 'Revisando solo los datos técnicos…');
  const p = probe ?? (await probeFile(file));
  return {
    issues: [
      ...technicalRules(p, preset, thresholds),
      { id: 'qc-probe-only', severity: 'warning', category: 'tecnico', title: 'Contenido sin revisar', detail: 'Este equipo no tuvo memoria suficiente para decodificar el video: se revisaron medida, fps, tasa de bits y códec, pero no negros, congelados ni audio. Ciérralo y vuelve a cargarlo, o revísalo en un PC con más memoria.' },
    ],
    probe: p,
  };
}

/** Hallazgos de contenido (negros, congelados, exposición…): no cambian al recodificar. */
const CONTENT = /congelad|desenfoque|clipping|Sobreexpos|oscuro|colado|negro|Lapso|Cortes muy/i;

/**
 * Verificación rápida de un video recién corregido: solo sus datos técnicos (medida, fps, tasa
 * de bits, códec), que es lo que cambia la corrección. Lo del contenido se conserva de la
 * revisión del original, sin volver a decodificar todo el video (eso tardaba minutos).
 */
export async function verifyFixed(file: File, preset: Preset, thresholds: QCThresholds, previous: QCIssue[]): Promise<QCIssue[]> {
  const probe = await probeFile(file);
  const fresh = technicalRules(probe, preset, thresholds);
  const titles = new Set(fresh.map((i) => i.title));
  const kept = previous.filter((i) => !titles.has(i.title) && (CONTENT.test(i.title) || (i.category === 'audio' && !!probe.audio)));
  return [...fresh, ...kept];
}
