import type { MediaProbe } from '../types';
import { probeFile } from './qcVideo';
import { loadVideoElement } from './frameSampler';

export interface MediaInfo {
  kind: 'image' | 'video';
  width: number;
  height: number;
  fps?: number;
  durationSec?: number;
  thumb?: string;
  probe?: MediaProbe;
  error?: string;
}

export function isVideoName(name: string, type = ''): boolean {
  return type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|avi|wmv|mpg|mpeg|ts|mts|mxf)$/i.test(name);
}

export function isImageName(name: string, type = ''): boolean {
  return type.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(name);
}

async function imageInfo(file: Blob): Promise<MediaInfo> {
  const bmp = await createImageBitmap(file);
  const w = 160;
  const h = Math.max(1, Math.round((bmp.height / bmp.width) * w));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')?.drawImage(bmp, 0, 0, w, h);
  const info: MediaInfo = { kind: 'image', width: bmp.width, height: bmp.height, thumb: c.toDataURL('image/jpeg', 0.7) };
  bmp.close();
  return info;
}

async function videoThumb(url: string): Promise<string | undefined> {
  try {
    const v = await loadVideoElement(url);
    await new Promise<void>((resolve) => {
      v.onseeked = () => resolve();
      v.currentTime = Math.min(1, (v.duration || 2) * 0.1);
      setTimeout(resolve, 3000);
    });
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = Math.round((v.videoHeight / v.videoWidth) * 160) || 90;
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    v.removeAttribute('src');
    v.load();
    return c.toDataURL('image/jpeg', 0.7);
  } catch {
    return undefined;
  }
}

/**
 * Medidas reales del archivo. Para videos se usa FFmpeg (necesario para conocer los fps
 * y la rotación); si el motor falla, se recurre al reproductor del navegador.
 */
export async function readMediaInfo(file: File): Promise<MediaInfo> {
  if (!isVideoName(file.name, file.type)) return imageInfo(file);
  const url = URL.createObjectURL(file);
  try {
    const thumb = await videoThumb(url);
    try {
      const probe = await probeFile(file);
      const v = probe.video;
      if (!v) throw new Error('sin pista de video');
      const rotated = v.rotation === 90 || v.rotation === 270;
      return {
        kind: 'video',
        width: rotated ? v.height : v.width,
        height: rotated ? v.width : v.height,
        fps: v.fps,
        durationSec: probe.durationSec,
        thumb,
        probe,
      };
    } catch (err) {
      const v = await loadVideoElement(url);
      const info: MediaInfo = {
        kind: 'video',
        width: v.videoWidth,
        height: v.videoHeight,
        durationSec: v.duration,
        thumb,
        error: `No se pudieron leer los cuadros por segundo (${err instanceof Error ? err.message : String(err)}).`,
      };
      v.removeAttribute('src');
      v.load();
      return info;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
