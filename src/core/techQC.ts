/**
 * Revisión técnica de un archivo suelto (sin la cola de Control de calidad):
 * negros, congelados, códec, formato de píxel, HDR, tasa de bits, exposición…
 * Se compara contra la propia medida y fps de la pieza: el nombre y la medida marcada se revisan aparte.
 */
import type { MediaProbe, Preset, QCIssue, QCThresholds } from '../types';
import { runFullVideoQC } from './qcVideo';
import { evaluateImage } from './qcRules';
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
