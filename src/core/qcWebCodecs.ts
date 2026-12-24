/**
 * Análisis de video con WebCodecs (chip de video del equipo): recorre el video una vez y saca lo mismo que el
 * análisis clásico con FFmpeg —tramos en negro, congelados, ritmo variable, brillo cuadro a cuadro (cuadros
 * colados), 12 muestras y capturas de evidencia— para que las reglas y los reportes no cambien. El audio, si se
 * revisa, lo mide FFmpeg sobre la pista de audio sola (es rápido). Si algo falla, se usa el análisis clásico.
 */
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, VideoSampleSink, type VideoSample } from 'mediabunny';
import type { FrameStats, MediaProbe, QCThresholds } from '../types';
import { engine } from './ffmpegEngine';
import { analyzeLuma, parseQCLog, type Interval, type LumaAnalysis, type ParsedQCLog } from './qcAnalysis';
import { blobToDataURL, statsFromBlob } from './frameSampler';

export interface FastVideoScan {
  log: ParsedQCLog;
  luma?: LumaAnalysis;
  frames: FrameStats[];
  /** Cuadros a resolución completa al 30 % y 70 % (para leer los textos del arte sin otra pasada). */
  ocrFrames: Blob[];
  /** Captura (480 px) del instante t, para evidencias. */
  capture: (t: number) => Promise<string | undefined>;
  close: () => void;
}

/** Parte del cuadro que debe estar en negro para contarlo como negro (casi el 100 %, deja margen al ruido de compresión). */
const BLACK_RATIO = 0.998;
const lumaOf = (d: Uint8ClampedArray, out: Uint8Array) => {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (54 * d[i] + 183 * d[i + 1] + 19 * d[i + 2]) >> 8;
};

function canvas(w: number, h: number) {
  const c = new OffscreenCanvas(Math.max(2, w), Math.max(2, h));
  const ctx = c.getContext('2d', { alpha: false, willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
}

/** Dibuja el cuadro (ya girado si el celular lo grabó de lado) llenando el lienzo. */
const draw = (s: VideoSample, ctx: OffscreenCanvasRenderingContext2D) => s.drawWithFit(ctx, { fit: 'fill' });

/**
 * Plano de brillo (Y) del cuadro tal como sale del decodificador, sin dibujarlo (mucho más rápido). Los valores
 * quedan en rango de TV (16–235), igual que en el análisis clásico. Devuelve null si el formato no es YUV.
 */
interface YPlane {
  data: Uint8Array;
  offset: number;
  stride: number;
  w: number;
  h: number;
}
let yBuf: Uint8Array | null = null;
async function yPlaneOf(s: VideoSample): Promise<YPlane | null> {
  const vf = s.toVideoFrame();
  try {
    const f = vf.format;
    if (!f || !/^(I420|I420A|I422|I444|NV12)/.test(f)) return null;
    const size = vf.allocationSize();
    if (!yBuf || yBuf.length < size) yBuf = new Uint8Array(size);
    const layout = await vf.copyTo(yBuf);
    return { data: yBuf, offset: layout[0].offset, stride: layout[0].stride, w: vf.visibleRect?.width ?? vf.codedWidth, h: vf.visibleRect?.height ?? vf.codedHeight };
  } finally {
    vf.close();
  }
}

/** Promedio por bloques (para la señal de brillo de tw×th). */
function blockMeans(y: YPlane, tw: number, th: number, out: Uint8Array): void {
  const bw = y.w / tw;
  const bh = y.h / th;
  const sx = Math.max(1, Math.floor(bw / 6));
  const sy = Math.max(1, Math.floor(bh / 6));
  for (let by = 0; by < th; by++) {
    const y0 = Math.floor(by * bh);
    const y1 = Math.min(y.h, Math.floor((by + 1) * bh));
    for (let bx = 0; bx < tw; bx++) {
      const x0 = Math.floor(bx * bw);
      const x1 = Math.min(y.w, Math.floor((bx + 1) * bw));
      let sum = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy += sy) {
        const row = y.offset + yy * y.stride;
        for (let xx = x0; xx < x1; xx += sx) {
          sum += y.data[row + xx];
          n++;
        }
      }
      out[by * tw + bx] = n ? Math.round(sum / n) : 0;
    }
  }
}

/** Muestreo en rejilla de qw×qh puntos (negros y congelados). */
function gridSample(y: YPlane, qw: number, qh: number, out: Uint8Array): void {
  for (let j = 0; j < qh; j++) {
    const row = y.offset + Math.min(y.h - 1, Math.floor(((j + 0.5) * y.h) / qh)) * y.stride;
    for (let i = 0; i < qw; i++) out[j * qw + i] = y.data[row + Math.min(y.w - 1, Math.floor(((i + 0.5) * y.w) / qw))];
  }
}

/** Medición de audio con FFmpeg sobre la pista de audio sola (silencios, sonoridad, picos). */
async function audioScan(file: File, t: QCThresholds): Promise<Partial<ParsedQCLog>> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const out = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const conv = await Conversion.init({ input, output: out, video: { discard: true }, showWarnings: false });
  if (!conv.isValid) return {};
  await conv.execute();
  const buf = (out.target as BufferTarget).buffer;
  if (!buf) return {};
  await engine.load();
  return engine.run(async (ff) => {
    const tag = Math.random().toString(36).slice(2, 8);
    const path = `/qa_${tag}.m4a`;
    await ff.writeFile(path, new Uint8Array(buf));
    try {
      const { logs } = await engine.exec(ff, [
        '-hide_banner',
        '-i',
        path,
        '-af',
        `silencedetect=n=${t.silenceDb}dB:d=${t.silenceMinSec},ebur128=peak=true:framelog=verbose,astats=measure_perchannel=none`,
        '-f',
        'null',
        '-',
      ]);
      const p = parseQCLog(logs);
      return { silence: p.silence, loudness: p.loudness, astats: p.astats };
    } finally {
      await ff.deleteFile(path).catch(() => undefined);
    }
  });
}

export async function scanVideoFast(
  file: File,
  probe: MediaProbe,
  thresholds: QCThresholds,
  opts: { skipAudio: boolean; sampleCount: number },
  onProgress: (p: number, label: string) => void,
): Promise<FastVideoScan> {
  if (typeof VideoDecoder === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('Sin WebCodecs');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const vt = await input.getPrimaryVideoTrack();
  if (!vt || !(await vt.canDecode())) throw new Error('No se puede decodificar con WebCodecs');
  const dur = probe.durationSec ?? (await input.computeDuration());
  const rot = vt.rotation === 90 || vt.rotation === 270;
  const dw = rot ? vt.displayHeight : vt.displayWidth;
  const dh = rot ? vt.displayWidth : vt.displayHeight;

  const audioP = probe.audio && !opts.skipAudio ? audioScan(file, thresholds).catch(() => ({})) : Promise.resolve({});

  // Señal de brillo cuadro a cuadro (como el clásico: 64×36, o 32×18 en videos largos).
  const long = dur > 600;
  const tw = long ? 32 : 64;
  const th = long ? 18 : 36;
  const L = canvas(tw, th);
  const lumaFrames: Uint8Array[] = [];
  // Negros y congelados a 10 cuadros por segundo, a 640 px de ancho (como el clásico).
  const qw = 640;
  const qh = Math.max(2, Math.round((qw * dh) / Math.max(1, dw) / 2) * 2);
  const Q = canvas(qw, qh);
  const qLuma = new Uint8Array(qw * qh);
  let ref: Uint8Array | null = null;
  let refT = 0;
  let frozenSince: number | null = null;
  const pixTh = Math.max(0.15, thresholds.blackPixelThreshold) * 255;
  const noise = Math.pow(10, thresholds.freezeNoiseDb / 20);
  const black: Interval[] = [];
  const freeze: Interval[] = [];
  let blackStart: number | null = null;
  let nextQ = 0;

  // Muestras y cuadros para leer textos.
  const step = dur > 0 ? dur / opts.sampleCount : 1;
  const offset = step / 2;
  const sampleTimes = Array.from({ length: opts.sampleCount }, (_, i) => Math.min(offset + i * step, Math.max(0, dur - 0.05)));
  const ocrTimes = [0.3, 0.7].map((f) => Math.max(0, (dur > 0 ? dur : 2) * f));
  const sw = 480;
  const sh = Math.max(2, Math.round((sw * dh) / Math.max(1, dw) / 2) * 2);
  const S = canvas(sw, sh);
  const sampleBlobs: { t: number; blob: Blob }[] = [];
  const ocrFrames: Blob[] = [];
  let si = 0;
  let oi = 0;
  const F = canvas(dw, dh);

  const deltas: number[] = [];
  let lastTs: number | null = null;
  const sink = new VideoSampleSink(vt);
  let count = 0;
  let useY = true;
  let lastProg = 0;
  for await (const s of sink.samples()) {
    const t = s.timestamp;
    if (lastTs !== null) deltas.push(t - lastTs);
    lastTs = t;
    // Brillo (directo del cuadro; si el decodificador no entrega YUV, se dibuja en un lienzo)
    const yp = useY ? await yPlaneOf(s).catch(() => null) : null;
    if (!yp) useY = false;
    const lf = new Uint8Array(tw * th);
    if (yp) blockMeans(yp, tw, th, lf);
    else {
      draw(s, L.ctx);
      lumaOf(L.ctx.getImageData(0, 0, tw, th).data, lf);
    }
    lumaFrames.push(lf);
    // Negros y congelados
    if (t + 1e-6 >= nextQ) {
      nextQ = t + 0.1;
      if (yp) gridSample(yp, qw, qh, qLuma);
      else {
        draw(s, Q.ctx);
        lumaOf(Q.ctx.getImageData(0, 0, qw, qh).data, qLuma);
      }
      const th8 = yp ? 16 + (pixTh / 255) * 219 : pixTh;
      let dark = 0;
      for (let i = 0; i < qLuma.length; i++) if (qLuma[i] <= th8) dark++;
      // Negro total: prácticamente todo el cuadro (99.8 %). Un logo, letras o líneas sobre fondo negro no es negro.
      const isBlack = dark / qLuma.length >= BLACK_RATIO;
      if (isBlack && blackStart === null) blackStart = t;
      if (!isBlack && blackStart !== null) {
        if (t - blackStart >= thresholds.blackMinSec) black.push({ start: blackStart, end: t, duration: t - blackStart });
        blackStart = null;
      }
      if (!ref) {
        ref = qLuma.slice();
        refT = t;
      } else {
        let sad = 0;
        for (let i = 0; i < qLuma.length; i++) sad += Math.abs(qLuma[i] - ref[i]);
        const mafd = sad / (qLuma.length * (yp ? 219 : 255));
        if (mafd < noise) {
          if (frozenSince === null && t - refT >= thresholds.freezeMinSec) frozenSince = refT;
        } else {
          if (frozenSince !== null) freeze.push({ start: frozenSince, end: t, duration: t - frozenSince });
          frozenSince = null;
          ref = qLuma.slice();
          refT = t;
        }
      }
    }
    // Muestras
    while (si < sampleTimes.length && t + 1e-6 >= sampleTimes[si]) {
      draw(s, S.ctx);
      sampleBlobs.push({ t: sampleTimes[si], blob: await S.c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }) });
      si++;
    }
    while (oi < ocrTimes.length && t + 1e-6 >= ocrTimes[oi]) {
      draw(s, F.ctx);
      ocrFrames.push(await F.c.convertToBlob({ type: 'image/png' }));
      oi++;
    }
    s.close();
    count++;
    // Avance a lo sumo 3 veces por segundo: cada aviso redibuja la lista y frena al decodificador.
    if (dur > 0 && performance.now() - lastProg > 330) {
      lastProg = performance.now();
      onProgress(0.06 + Math.min(0.8, (t / dur) * 0.8), `Analizando (chip de video)… ${Math.min(100, Math.round((t / dur) * 100))}%`);
    }
  }
  if (!count) throw new Error('El video no entregó cuadros');
  const endT = dur || (lastTs ?? 0);
  if (blackStart !== null && endT - blackStart >= thresholds.blackMinSec) black.push({ start: blackStart, end: endT, duration: endT - blackStart });
  if (frozenSince !== null) freeze.push({ start: frozenSince, end: endT, duration: endT - frozenSince });

  // Ritmo variable: cuadros cuya duración cambia respecto de la anterior (como vfrdet).
  let changes = 0;
  for (let i = 1; i < deltas.length; i++) if (Math.abs(deltas[i] - deltas[i - 1]) > Math.max(1e-4, deltas[i - 1] * 0.005)) changes++;
  const vfrRatio = deltas.length ? changes / deltas.length : 0;

  onProgress(0.88, 'Detectando cuadros colados…');
  const raw = new Uint8Array(lumaFrames.length * tw * th);
  lumaFrames.forEach((f, i) => raw.set(f, i * tw * th));
  const measured = dur > 0 ? lumaFrames.length / dur : undefined;
  const nominal = probe.video?.fps;
  const effFps = nominal && (!measured || Math.abs(measured - nominal) < 0.5) ? nominal : measured ?? 30;
  const luma = analyzeLuma(raw, tw, th, effFps, thresholds.flashMaxFrames);

  onProgress(0.9, 'Midiendo exposición y nitidez…');
  const frames: FrameStats[] = [];
  for (const sb of sampleBlobs) frames.push(await statsFromBlob(sb.blob, sb.t));

  if (probe.audio && !opts.skipAudio) onProgress(0.91, 'Midiendo el audio…');
  const audio = await audioP;
  const log: ParsedQCLog = { black, freeze, silence: [], vfr: { vfrRatio, detected: vfrRatio > 0.02 }, ...audio };

  const capSink = new VideoSampleSink(vt);
  return {
    log,
    luma,
    frames,
    ocrFrames,
    capture: async (t: number) => {
      const s = await capSink.getSample(Math.max(0, t));
      if (!s) return undefined;
      try {
        draw(s, S.ctx);
        return await blobToDataURL(await S.c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }));
      } finally {
        s.close();
      }
    },
    close: () => input.dispose?.(),
  };
}
