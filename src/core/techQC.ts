/**
 * Revisión técnica de un archivo suelto (sin la cola de Control de calidad):
 * negros, congelados, códec, formato de píxel, HDR, tasa de bits, exposición…
 * Se compara contra la propia medida y fps de la pieza: el nombre y la medida marcada se revisan aparte.
 */
import type { MediaProbe, Preset, QCIssue, QCThresholds } from '../types';
import { probeFile, runFullVideoQC } from './qcVideo';
import { evaluateImage, technicalRules } from './qcRules';
import { statsFromBlob } from './frameSampler';

export async function techQC(
  file: File,
  kind: 'image' | 'video',
  preset: Preset,
  thresholds: QCThresholds,
  onProgress: (p: number, label: string) => void,
  probe?: MediaProbe,
): Promise<{ issues: QCIssue[]; probe?: MediaProbe }> {
  if (kind === 'image') {
    onProgress(0.3, 'Revisando la imagen…');
    const stats = await statsFromBlob(file, 0);
    return { issues: evaluateImage(preset.width, preset.height, file.size, { ...stats, lumaStd: stats.lumaStd ?? 20 }, preset) };
  }
  const { result, probe: p } = await runFullVideoQC(file, preset, thresholds, onProgress, probe);
  return { issues: result.issues, probe: p };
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
