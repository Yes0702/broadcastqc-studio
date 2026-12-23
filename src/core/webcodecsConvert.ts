/**
 * Motor rápido de conversión: usa WebCodecs (el chip de video del equipo cuando lo hay) para decodificar y
 * codificar el video, como hacen los programas instalados. El audio, cuando va, se prepara con FFmpeg (es
 * rápido: solo audio) y se une al MP4. Si algo de la pieza no lo cubre este motor, o falla, se usa el clásico.
 */
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  Input,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSample,
  VideoSampleSink,
  VideoSampleSource,
  type InputAudioTrack,
  type Rotation,
} from 'mediabunny';
import type { ConvertJob } from './convert';
import type { Preset } from '../types';

export type EngineChoice = 'rapido' | 'clasico';
const ENGINE_KEY = 'bqc.engine.v1';

export function loadEngineChoice(): EngineChoice {
  return localStorage.getItem(ENGINE_KEY) === 'clasico' ? 'clasico' : 'rapido';
}
export function saveEngineChoice(c: EngineChoice): void {
  localStorage.setItem(ENGINE_KEY, c);
}

export const webCodecsAvailable = (): boolean => typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

/** Cadena de códec H.264 con el perfil pedido y el nivel que alcanza para la medida y los fps. */
export function avcCodecString(profile: Preset['h264Profile'], w: number, h: number, fps: number): string {
  const mbs = Math.ceil(w / 16) * Math.ceil(h / 16);
  const mbps = mbs * fps;
  const levels: [number, number, number][] = [
    [3600, 108000, 0x1f],
    [5120, 216000, 0x20],
    [8192, 245760, 0x28],
    [8704, 522240, 0x2a],
    [22080, 589824, 0x32],
    [36864, 983040, 0x33],
    [36864, 2073600, 0x34],
    [139264, 4177920, 0x3c],
  ];
  const level = levels.find(([m, r]) => mbs <= m && mbps <= r)?.[2] ?? 0x3c;
  const [p, c] = profile === 'baseline' ? [0x42, 0x40] : profile === 'high' ? [0x64, 0x00] : [0x4d, 0x40];
  const hex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  return `avc1.${hex(p)}${hex(c)}${hex(level)}`;
}

/**
 * RGBA (lienzo) → I420 BT.709 en rango de TV (16–235), igual que el motor clásico. Así el color no depende de
 * cómo convierta cada codificador (algunos usan otra fórmula o marcan el video como rango completo).
 */
function rgbaToI420(rgba: Uint8ClampedArray, w: number, h: number, out: Uint8Array): void {
  const ySize = w * h;
  const cw = w >> 1;
  const uOff = ySize;
  const vOff = ySize + cw * (h >> 1);
  for (let y = 0; y < h; y += 2) {
    const r0 = y * w * 4;
    const r1 = r0 + w * 4;
    const yRow0 = y * w;
    const yRow1 = yRow0 + w;
    const cRow = (y >> 1) * cw;
    for (let x = 0; x < w; x += 2) {
      const i00 = r0 + x * 4;
      const i01 = i00 + 4;
      const i10 = r1 + x * 4;
      const i11 = i10 + 4;
      const R00 = rgba[i00], G00 = rgba[i00 + 1], B00 = rgba[i00 + 2];
      const R01 = rgba[i01], G01 = rgba[i01 + 1], B01 = rgba[i01 + 2];
      const R10 = rgba[i10], G10 = rgba[i10 + 1], B10 = rgba[i10 + 2];
      const R11 = rgba[i11], G11 = rgba[i11 + 1], B11 = rgba[i11 + 2];
      out[yRow0 + x] = ((47 * R00 + 157 * G00 + 16 * B00 + 128) >> 8) + 16;
      out[yRow0 + x + 1] = ((47 * R01 + 157 * G01 + 16 * B01 + 128) >> 8) + 16;
      out[yRow1 + x] = ((47 * R10 + 157 * G10 + 16 * B10 + 128) >> 8) + 16;
      out[yRow1 + x + 1] = ((47 * R11 + 157 * G11 + 16 * B11 + 128) >> 8) + 16;
      const R = R00 + R01 + R10 + R11;
      const G = G00 + G01 + G10 + G11;
      const B = B00 + B01 + B10 + B11;
      out[uOff + cRow + (x >> 1)] = ((-26 * R - 87 * G + 112 * B + 512) >> 10) + 128;
      out[vOff + cRow + (x >> 1)] = ((112 * R - 102 * G - 10 * B + 512) >> 10) + 128;
    }
  }
}

/** ¿Este motor puede hacer la pieza? Si no, se usa el clásico (sin aviso: el resultado es el mismo). */
export function fastSupports(job: ConvertJob): string | null {
  const p = job.options.preset;
  if (!webCodecsAvailable()) return 'este navegador no tiene el motor rápido';
  if (p.videoCodec !== 'h264') return 'H.265/VP8 van por el clásico';
  if (p.container !== 'mp4' && p.container !== 'mov') return 'WebM va por el clásico';
  if (p.fit === 'contain-blur') return 'fondo difuminado';
  if (p.rateControl === 'cbr') return 'tasa constante (CBR): solo el clásico la garantiza exacta';
  if (job.probe?.video?.interlaced) return 'video entrelazado';
  return null;
}

async function encoderSupports(codec: string, w: number, h: number, fps: number, bitrate: number): Promise<boolean> {
  try {
    const r = await VideoEncoder.isConfigSupported({ codec, width: w, height: h, framerate: fps, bitrate });
    return !!r.supported;
  } catch {
    return false;
  }
}

/** Audio de salida: se copia tal cual si ya sirve; si no, lo prepara FFmpeg (volumen, normalización, 48 kHz AAC). */
async function audioFile(job: ConvertJob, srcAudio: InputAudioTrack | null, trimStart: number, durOut: number): Promise<Blob | null> {
  const { prepareAudioOnly } = await import('./convert');
  const o = job.options;
  const p = o.preset;
  // Solo la pista de audio en un m4a chico (rápido, sin decodificar).
  let audioOnly: Blob | null = null;
  if (srcAudio) {
    const input = new Input({ source: new BlobSource(job.file), formats: ALL_FORMATS });
    const out = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const conv = await Conversion.init({ input, output: out, video: { discard: true }, showWarnings: false });
    if (!conv.isValid) return null;
    await conv.execute();
    audioOnly = new Blob([(out.target as BufferTarget).buffer!], { type: 'audio/mp4' });
  }
  return prepareAudioOnly(audioOnly, job, trimStart, durOut, p);
}

export async function convertWebCodecs(job: ConvertJob, onProgress: (fraction: number, label: string) => void, crop?: { w: number; h: number; x: number; y: number }): Promise<Blob> {
  const o = job.options;
  const p = o.preset;
  const W = p.width - (p.width % 2);
  const H = p.height - (p.height % 2);
  // 29.97 → 30000/1001 (NTSC exacto), igual que el motor clásico.
  const ntscFps: Record<string, number> = { '29.97': 30000 / 1001, '23.976': 24000 / 1001, '59.94': 60000 / 1001 };
  const fps = ntscFps[String(p.fps)] ?? p.fps;
  const kb = p.rateControl === 'cbr' ? p.videoBitrateKbps : p.maxrateKbps ? Math.round(Math.min(p.videoBitrateKbps, p.maxrateKbps * 0.93)) : p.videoBitrateKbps;
  const codec = avcCodecString(p.h264Profile, W, H, fps);
  if (!(await encoderSupports(codec, W, H, fps, kb * 1000))) throw new Error(`El codificador del equipo no acepta ${codec} ${W}×${H}.`);

  const input = new Input({ source: new BlobSource(job.file), formats: ALL_FORMATS });
  const vt = await input.getPrimaryVideoTrack();
  if (!vt) throw new Error('El archivo no tiene video.');
  if (!(await vt.canDecode())) throw new Error('El navegador no puede decodificar este video.');
  const at = await input.getPrimaryAudioTrack();
  const total = await input.computeDuration();
  const trimStart = Math.max(0, o.trimStart ?? 0);
  const trimEnd = o.trimEnd && o.trimEnd > trimStart ? Math.min(o.trimEnd, total) : total;
  const durOut = Math.max(0, trimEnd - trimStart);
  const n = Math.max(1, Math.round(durOut * fps));

  const wantAudio = o.audioMode !== 'mute' && (!!at || p.audioRequired);
  onProgress(0.01, 'Preparando…');
  const audioBlob = wantAudio ? await audioFile(job, at, trimStart, durOut) : null;

  const output = new Output({
    format: p.container === 'mov' ? new MovOutputFormat({ fastStart: 'in-memory' }) : new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target: new BufferTarget(),
  });
  const vsrc = new VideoSampleSource({
    codec: 'avc',
    quality: new Quality({ bitrate: kb * 1000, bitrateMode: p.rateControl === 'cbr' ? 'constant' : 'variable' }),
    fullCodecString: codec,
    keyFrameInterval: 2,
    latencyMode: 'quality',
  });
  output.addVideoTrack(vsrc, { frameRate: fps });

  let audioFeed: (() => Promise<void>) | null = null;
  if (audioBlob) {
    const ain = new Input({ source: new BlobSource(audioBlob), formats: ALL_FORMATS });
    const atrack = await ain.getPrimaryAudioTrack();
    if (atrack) {
      const asrc = new EncodedAudioPacketSource('aac');
      output.addAudioTrack(asrc);
      const decoderConfig = await atrack.getDecoderConfig();
      audioFeed = async () => {
        const sink = new EncodedPacketSink(atrack);
        let first = true;
        for await (const pk of sink.packets()) {
          await asrc.add(pk, first && decoderConfig ? { decoderConfig } : undefined);
          first = false;
        }
        asrc.close();
      };
    }
  }
  await output.start();

  // Rotación manual (se suma a la del celular) y volteos: vertical = 180° + horizontal.
  let extra = (o.rotation ?? 0) as number;
  let flip = !!o.flipH;
  if (o.flipV) {
    extra += 180;
    flip = !flip;
  }
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
  const i420 = new Uint8Array(W * H + 2 * (W >> 1) * (H >> 1));
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  const fit = crop || p.fit === 'stretch' ? 'fill' : p.fit === 'cover' ? 'cover' : 'contain';

  const sink = new VideoSampleSink(vt);
  const times = function* () {
    for (let k = 0; k < n; k++) yield trimStart + (k + 0.5) / fps;
  };
  let lastProg = 0;
  const videoFeed = async () => {
    let k = 0;
    for await (const s of sink.samplesAtTimestamps(times())) {
      const rot = s ? (((s.rotation + extra) % 360) + 360) % 360 : 0;
      // Misma medida, sin girar ni recortar: el cuadro pasa directo al codificador (color exacto, más rápido).
      if (s && rot === 0 && s.flip === flip && !crop && s.displayWidth === W && s.displayHeight === H && s.codedWidth === W && s.codedHeight === H) {
        s.setTimestamp(k / fps);
        s.setDuration(1 / fps);
        await vsrc.add(s, { keyFrame: k % Math.round(fps * 2) === 0 });
        s.close();
        k++;
        if (performance.now() - lastProg > 330 && (lastProg = performance.now())) onProgress(Math.min(0.98, 0.03 + (k / n) * 0.95), `Convirtiendo (chip de video)… ${Math.round((k / n) * 100)}%`);
        continue;
      }
      if (s) {
        ctx.fillRect(0, 0, W, H);
        s.drawWithFit(ctx, {
          fit,
          rotation: rot as Rotation,
          flip: s.flip !== flip,
          crop: crop ? { left: crop.x, top: crop.y, width: crop.w, height: crop.h } : undefined,
        });
        s.close();
      }
      rgbaToI420(ctx.getImageData(0, 0, W, H).data, W, H, i420);
      const vf = new VideoFrame(i420, {
        format: 'I420',
        codedWidth: W,
        codedHeight: H,
        timestamp: Math.round((k / fps) * 1e6),
        duration: Math.round(1e6 / fps),
        colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false },
      });
      const frame = new VideoSample(vf);
      await vsrc.add(frame, { keyFrame: k % Math.round(fps * 2) === 0 });
      frame.close();
      k++;
      if (performance.now() - lastProg > 330 && (lastProg = performance.now())) onProgress(Math.min(0.98, 0.03 + (k / n) * 0.95), `Convirtiendo (chip de video)… ${Math.round((k / n) * 100)}%`);
    }
    vsrc.close();
  };
  await Promise.all([videoFeed(), audioFeed?.()]);
  await output.finalize();
  const buf = (output.target as BufferTarget).buffer;
  if (!buf) throw new Error('No se generó el archivo.');
  return new Blob([buf], { type: p.container === 'mov' ? 'video/quicktime' : 'video/mp4' });
}
