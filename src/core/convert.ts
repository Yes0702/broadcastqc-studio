import type { ConvertOptions, MediaProbe, OutputFile, Preset, QCResult } from '../types';
import { engine } from './ffmpegEngine';
import { safeBaseName } from './format';
import { markingText } from './naming';
import { stripAudioMp4 } from './mp4Strip';
import { convertWebCodecs, fastSupports, loadEngineChoice } from './webcodecsConvert';
import { parseProbe } from './probe';

/** 29.97 → 30000/1001 (y 23.976, 59.94): la cadencia exacta de video, no 2997/100. */
function ntsc(fps: number): string {
  for (const base of [24, 30, 60]) if (Math.abs(fps - (base * 1000) / 1001) < 0.01) return `${base * 1000}/1001`;
  return String(fps);
}

export type EncodeSpeed = 'ultrafast' | 'superfast' | 'veryfast' | 'medium';

export interface ConvertJob {
  file: File;
  probe?: MediaProbe;
  qc?: QCResult;
  options: ConvertOptions;
  speed: EncodeSpeed;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Peso estimado de salida en bytes (bitrate objetivo × duración). */
export function estimateOutputBytes(preset: Preset, durationSec: number | undefined, audio: boolean): number | undefined {
  if (!durationSec) return undefined;
  const kbps = preset.videoBitrateKbps + (audio ? preset.audioBitrateKbps : 0);
  return Math.round(((kbps * 1000) / 8) * durationSec * 1.02);
}

function fitFilter(p: Preset, inLabel: string, outLabel: string): string {
  const W = even(p.width);
  const H = even(p.height);
  switch (p.fit) {
    case 'stretch':
      return `[${inLabel}]scale=${W}:${H},setsar=1[${outLabel}]`;
    case 'cover':
      return `[${inLabel}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1[${outLabel}]`;
    case 'contain-blur': {
      // Fondo difuminado calculado a baja resolución para que sea rápido en WASM.
      const bw = even(W / 8);
      const bh = even(H / 8);
      return [
        `[${inLabel}]split=2[bgsrc][fgsrc]`,
        `[bgsrc]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},boxblur=8:2,scale=${W}:${H},eq=brightness=-0.08[bg]`,
        `[fgsrc]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2[fg]`,
        `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[${outLabel}]`,
      ].join(';');
    }
    case 'contain':
    default:
      return `[${inLabel}]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[${outLabel}]`;
  }
}

/** Construye los argumentos de FFmpeg para convertir según el preset. */
export function buildConvertArgs(inputPath: string, outputPath: string, job: ConvertJob, threads: string[] = []): string[] {
  const { options, probe, qc } = job;
  const p = options.preset;
  const v = probe?.video;
  const fps = p.fps;
  const pre: string[] = [];
  const chain: string[] = [];

  // 1) Correcciones de origen
  if (v?.interlaced) chain.push('yadif=mode=send_frame');
  // Nota: no se hace mapeo de tonos HDR→SDR: zscale provoca una excepción en el núcleo WASM.
  // 2) Rotación/volteo manual (la rotación por metadatos la aplica FFmpeg automáticamente)
  if (options.rotation === 90) chain.push('transpose=1');
  if (options.rotation === 180) chain.push('hflip,vflip');
  if (options.rotation === 270) chain.push('transpose=2');
  if (options.flipH) chain.push('hflip');
  if (options.flipV) chain.push('vflip');
  // 3) Sin franjas negras: se recorta el contenido y se estira a la medida completa.
  if (options.crop) chain.push(`crop=${options.crop.w}:${options.crop.h}:${options.crop.x}:${options.crop.y}`);
  // 4) Frame rate constante
  chain.push(`fps=${ntsc(fps)}`);

  const pre0 = chain.length ? `[0:v:0]${chain.join(',')}[v0]` : `[0:v:0]null[v0]`;
  const graph = [pre0, fitFilter(options.crop ? { ...p, fit: 'stretch' } : p, 'v0', 'v1'), `[v1]format=yuv420p[vout]`];

  // Recorte temporal
  if (options.trimStart && options.trimStart > 0) pre.push('-ss', options.trimStart.toFixed(3));
  const args: string[] = ['-hide_banner', ...threads, ...pre, '-i', inputPath];

  // Audio
  const hasAudio = !!probe?.audio;
  const wantAudio = options.audioMode !== 'mute' && (hasAudio || p.audioRequired);
  let audioGraph = '';
  if (wantAudio) {
    const afilters: string[] = [];
    if (hasAudio) {
      if (options.audioMode === 'normalize') {
        const I = qc?.audio?.integratedLufs;
        const tp = qc?.audio?.truePeakDb;
        if (I !== undefined && I > -60 && tp !== undefined) {
          // Normalización estática (2 pasadas: la medición ya se hizo en el QC). Conserva la dinámica.
          const gain = p.loudnessTarget - I;
          afilters.push(`volume=${gain.toFixed(2)}dB`);
          if (tp + gain > -1.5) afilters.push('alimiter=limit=0.84:level=false');
        } else {
          afilters.push(`loudnorm=I=${p.loudnessTarget}:TP=-1.5:LRA=11`);
        }
      }
      if (options.volumeDb !== 0) afilters.push(`volume=${options.volumeDb}dB`);
      afilters.push(`aresample=${p.audioSampleRate}`);
      audioGraph = `[0:a:0]${afilters.join(',')}[aout]`;
    } else {
      // Destino exige audio y el archivo no tiene: pista silenciosa.
      args.push('-f', 'lavfi', '-i', `anullsrc=r=${p.audioSampleRate}:cl=stereo`);
      audioGraph = `[1:a]anull[aout]`;
    }
    graph.push(audioGraph);
  }

  if (threads.length) args.push('-filter_complex_threads', threads[1]);
  args.push('-filter_complex', graph.join(';'), ...threads, '-map', '[vout]');
  if (wantAudio) args.push('-map', '[aout]');

  // Duración
  if (options.trimEnd && options.trimEnd > (options.trimStart ?? 0)) {
    args.push('-t', (options.trimEnd - (options.trimStart ?? 0)).toFixed(3));
  } else if (wantAudio && !hasAudio) {
    args.push('-shortest');
  }

  // Video
  const kb = p.videoBitrateKbps;
  const gop = Math.round(fps * 2);
  if (p.videoCodec === 'h264') {
    args.push('-c:v', 'libx264', '-preset', job.speed, '-profile:v', p.h264Profile, '-pix_fmt', 'yuv420p');
    args.push('-g', String(gop), '-keyint_min', String(Math.round(fps)), '-sc_threshold', '0');
    if (p.rateControl === 'cbr') {
      args.push('-b:v', `${kb}k`, '-minrate', `${kb}k`, '-maxrate', `${kb}k`, '-bufsize', `${kb}k`, '-x264-params', 'nal-hrd=cbr:force-cfr=1');
    } else {
      // Con tope (pantallas): búfer igual al tope para que el promedio no lo pase.
      if (p.maxrateKbps) args.push('-b:v', `${Math.round(Math.min(kb, p.maxrateKbps * 0.93))}k`, '-maxrate', `${p.maxrateKbps}k`, '-bufsize', `${p.maxrateKbps}k`);
      else args.push('-b:v', `${kb}k`, '-maxrate', `${Math.round(kb * 1.5)}k`, '-bufsize', `${kb * 2}k`);
    }
  } else if (p.videoCodec === 'h265') {
    args.push('-c:v', 'libx265', '-preset', job.speed, '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1');
    const vbv = p.rateControl === 'cbr' ? `vbv-maxrate=${kb}:vbv-bufsize=${kb}` : `vbv-maxrate=${Math.round(kb * 1.5)}:vbv-bufsize=${kb * 2}`;
    args.push('-b:v', `${kb}k`, '-x265-params', `keyint=${gop}:min-keyint=${Math.round(fps)}:${vbv}:log-level=error`);
  } else {
    args.push('-c:v', 'libvpx', '-b:v', `${kb}k`, '-deadline', 'realtime', '-cpu-used', job.speed === 'medium' ? '4' : '8', '-pix_fmt', 'yuv420p', '-g', String(gop));
    if (p.rateControl === 'cbr') args.push('-minrate', `${kb}k`, '-maxrate', `${kb}k`);
  }
  args.push('-fps_mode', 'cfr', '-r', ntsc(fps));

  if (wantAudio) {
    // libvorbis: libopus provoca un fallo de memoria en el núcleo WASM al pasar de mono a estéreo.
    if (p.container === 'webm') args.push('-c:a', 'libvorbis', '-b:a', `${Math.min(p.audioBitrateKbps, 192)}k`, '-ar', String(p.audioSampleRate), '-ac', '2');
    else args.push('-c:a', 'aac', '-b:a', `${p.audioBitrateKbps}k`, '-ar', String(p.audioSampleRate), '-ac', '2');
  } else {
    args.push('-an');
  }

  if (p.container === 'mp4' || p.container === 'mov') args.push('-movflags', '+faststart');
  args.push('-map_metadata', '-1', '-y', outputPath);
  return args;
}

/**
 * Zona con contenido según cropdetect en los cuadros clave (rápido) de todo el video: el recorte es la unión
 * de lo que tiene imagen en algún momento, así no se corta nada que aparezca más adelante.
 */
async function detectCrop(ff: Parameters<Parameters<typeof engine.run>[0]>[0], path: string, probe: MediaProbe | undefined): Promise<ConvertOptions['crop']> {
  const W = probe?.video?.width;
  const H = probe?.video?.height;
  if (!W || !H) return undefined;
  const scan = async (keyOnly: boolean) => {
    const { logs } = await engine.exec(ff, ['-hide_banner', '-nostats', ...engine.threadArgs(), ...(keyOnly ? ['-skip_frame', 'nokey'] : []), '-i', path, '-an', '-vf', `${keyOnly ? '' : 'fps=2,'}cropdetect=limit=24:round=2:reset=0:skip=0`, '-f', 'null', '-']);
    let found: ConvertOptions['crop'];
    for (const l of logs) {
      const m = /crop=(\d+):(\d+):(\d+):(\d+)/.exec(l);
      if (m) found = { w: +m[1], h: +m[2], x: +m[3], y: +m[4] };
    }
    return found;
  };
  // Primero solo cuadros clave (rápido); si el video casi no tiene, se mira todo a 2 cuadros por segundo.
  const crop = (await scan(true)) ?? (await scan(false));
  // Solo si quita algo que se note (más de 8 px) y deja contenido razonable.
  if (!crop || crop.w < W * 0.3 || crop.h < H * 0.3 || (W - crop.w <= 8 && H - crop.h <= 8)) return undefined;
  return crop;
}

/**
 * Nombre del video convertido: el mismo nombre del arte con la medida al final, como se programa:
 * _(HH) para 1920x1080, _(VV) para 1080x1920 y _(1153x769) para las demás. Sin fps.
 * Si el nombre ya traía una medida al final, se cambia por la de salida.
 */
export function outputName(file: File, preset: Preset): string {
  let base = file.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  // Quita una medida que ya venga al final (con o sin paréntesis) y el sufijo viejo _1920x1080_29.97fps.
  for (let i = 0; i < 3; i++) {
    base = base
      .replace(/[_\s-]*\d+(?:\.\d+)?\s*fps\s*$/i, '')
      .replace(/[_\s-]*\(\s*(?:\d{2,5}\s*[xX×]\s*\d{2,5}|HH|VV)\s*\)\s*$/i, '')
      .replace(/[_\s-]+(?:\d{2,5}\s*[xX×]\s*\d{2,5}|HH|VV)\s*$/i, '');
  }
  const mark = markingText(preset.width, preset.height, true, 0);
  return `${base || safeBaseName(file.name) || 'video'}_(${mark}).${preset.container}`;
}

const MIME: Record<string, string> = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };

/** Filtros de audio de la salida (mismos que en el motor clásico). */
function audioFilters(job: ConvertJob): string[] {
  const { options, qc } = job;
  const p = options.preset;
  const af: string[] = [];
  if (options.audioMode === 'normalize') {
    const I = qc?.audio?.integratedLufs;
    const tp = qc?.audio?.truePeakDb;
    if (I !== undefined && I > -60 && tp !== undefined) {
      const gain = p.loudnessTarget - I;
      af.push(`volume=${gain.toFixed(2)}dB`);
      if (tp + gain > -1.5) af.push('alimiter=limit=0.84:level=false');
    } else af.push(`loudnorm=I=${p.loudnessTarget}:TP=-1.5:LRA=11`);
  }
  if (options.volumeDb !== 0) af.push(`volume=${options.volumeDb}dB`);
  af.push(`aresample=${p.audioSampleRate}`);
  return af;
}

/**
 * Audio para el motor rápido: recibe solo la pista de audio (m4a chico) o null si hay que poner silencio.
 * Si ya sirve tal cual (AAC, sin cambios de volumen ni recorte), se copia sin tocar; si no, FFmpeg la prepara.
 */
export async function prepareAudioOnly(audioOnly: Blob | null, job: ConvertJob, trimStart: number, durOut: number, p: Preset): Promise<Blob | null> {
  const a = job.probe?.audio;
  const o = job.options;
  const untouched = audioOnly && o.audioMode === 'keep' && o.volumeDb === 0 && trimStart === 0 && !(o.trimEnd && o.trimEnd > 0) && /aac/i.test(a?.codec ?? '') && (a?.sampleRate ?? 0) === p.audioSampleRate;
  if (untouched) return audioOnly;
  await engine.load();
  return engine.run(async (ff) => {
    const tag = Math.random().toString(36).slice(2, 8);
    const out = `/aud_${tag}.m4a`;
    const args = ['-hide_banner'];
    if (audioOnly) {
      await ff.writeFile(`/ain_${tag}.m4a`, new Uint8Array(await audioOnly.arrayBuffer()));
      if (trimStart > 0) args.push('-ss', trimStart.toFixed(3));
      args.push('-i', `/ain_${tag}.m4a`, '-t', durOut.toFixed(3), '-af', audioFilters(job).join(','));
    } else {
      args.push('-f', 'lavfi', '-i', `anullsrc=r=${p.audioSampleRate}:cl=stereo`, '-t', durOut.toFixed(3));
    }
    args.push('-vn', '-c:a', 'aac', '-b:a', `${p.audioBitrateKbps}k`, '-ar', String(p.audioSampleRate), '-ac', '2', '-y', out);
    try {
      const res = await engine.exec(ff, args);
      if (res.code !== 0) throw new Error('No se pudo preparar el audio.');
      return new Blob([(await engine.readAndDelete(ff, out)) as BlobPart], { type: 'audio/mp4' });
    } finally {
      if (audioOnly) await ff.deleteFile(`/ain_${tag}.m4a`).catch(() => undefined);
    }
  });
}

/** Franjas negras para el motor rápido (la detección sigue siendo con FFmpeg, solo cuadros clave). */
async function cropFor(job: ConvertJob): Promise<ConvertOptions['crop']> {
  await engine.load();
  return engine.run(async (ff) => {
    const input = await engine.mountInput(ff, job.file);
    try {
      return await detectCrop(ff, input.path, job.probe);
    } finally {
      await input.unmount();
    }
  });
}

export type EngineUsed = 'rapido' | 'clasico';
/** Qué motor usó la última conversión y por qué no el rápido (para mostrarlo). */
export const lastEngine: { used?: EngineUsed; reason?: string } = {};

export async function convertVideo(
  job: ConvertJob,
  onProgress: (fraction: number, label: string) => void,
): Promise<OutputFile> {
  if (loadEngineChoice() === 'rapido') {
    const why = fastSupports(job);
    if (!why) {
      try {
        let crop = job.options.crop;
        if (job.options.removeBars && !crop) {
          onProgress(0, 'Buscando franjas negras…');
          crop = await cropFor(job);
        }
        const blob = await convertWebCodecs(job, onProgress, crop);
        lastEngine.used = 'rapido';
        lastEngine.reason = undefined;
        onProgress(1, 'Listo');
        return { name: outputName(job.file, job.options.preset), blob, url: URL.createObjectURL(blob), engine: 'rapido' };
      } catch (err) {
        console.warn('[Motor rápido] No se pudo; se usa el clásico.', err);
        lastEngine.reason = err instanceof Error ? err.message : String(err);
      }
    } else lastEngine.reason = why;
  } else lastEngine.reason = 'Elegiste el motor clásico.';
  lastEngine.used = 'clasico';
  const res = await convertClassic(job, onProgress);
  return { ...res, engine: 'clasico', engineNote: loadEngineChoice() === 'rapido' ? lastEngine.reason : undefined };
}

async function convertClassic(
  job: ConvertJob,
  onProgress: (fraction: number, label: string) => void,
): Promise<OutputFile> {
  await engine.load();
  if (job.options.preset.videoCodec === 'h265' && !engine.multiThread) {
    throw new Error('H.265 solo está disponible con el motor multihilo (PC con Chrome/Edge/Firefox). En este dispositivo usa H.264.');
  }
  return engine.run(async (ff) => {
    const input = await engine.mountInput(ff, job.file);
    const outPath = `/out.${job.options.preset.container}`;
    try {
      if (!job.probe) {
        // Sin metadatos no sabríamos si hay audio, HDR o entrelazado: se leen antes de convertir.
        onProgress(0, 'Leyendo metadatos…');
        const { logs } = await engine.exec(ff, ['-hide_banner', '-i', input.path]);
        job = { ...job, probe: parseProbe(logs.join('\n')) };
      }
      if (job.options.removeBars && !job.options.crop) {
        onProgress(0, 'Buscando franjas negras…');
        const crop = await detectCrop(ff, input.path, job.probe);
        if (crop) job = { ...job, options: { ...job.options, crop } };
      }
      const totalDur =
        job.options.trimEnd && job.options.trimEnd > (job.options.trimStart ?? 0)
          ? job.options.trimEnd - (job.options.trimStart ?? 0)
          : (job.probe?.durationSec ?? 0) - (job.options.trimStart ?? 0);
      const args = buildConvertArgs(input.path, outPath, job, engine.threadArgs());
      const { code, logs } = await engine.exec(ff, args, (t) => {
        if (totalDur > 0) onProgress(Math.min(0.99, t / totalDur), `Convirtiendo… ${Math.min(99, Math.round((t / totalDur) * 100))}%`);
      });
      if (code !== 0) {
        const tail = logs.filter((l) => /error|invalid|failed/i.test(l)).slice(-3).join(' · ');
        throw new Error(`La conversión falló (código ${code}). ${tail}`);
      }
      const data = await engine.readAndDelete(ff, outPath);
      const name = outputName(job.file, job.options.preset);
      const blob = new Blob([data], { type: MIME[job.options.preset.container] ?? 'video/mp4' });
      onProgress(1, 'Listo');
      return { name, blob, url: URL.createObjectURL(blob) };
    } finally {
      await input.unmount();
    }
  });
}

/** Extrae un frame a resolución completa en PNG (herramienta "captura"). */
export async function extractFrame(file: File, timeSec: number): Promise<Blob> {
  await engine.load();
  return engine.run(async (ff) => {
    const input = await engine.mountInput(ff, file);
    try {
      const th = engine.threadArgs();
      const { code } = await engine.exec(ff, ['-hide_banner', '-nostats', ...th, '-ss', timeSec.toFixed(3), '-i', input.path, ...th, '-frames:v', '1', '-y', '/frame.png']);
      if (code !== 0) throw new Error('No se pudo extraer el cuadro');
      const data = await engine.readAndDelete(ff, '/frame.png');
      return new Blob([data], { type: 'image/png' });
    } finally {
      await input.unmount();
    }
  });
}

/**
 * Convierte un video manteniendo sus medidas a los fps que exige el cliente (p. ej. 15 fps KFC).
 * H.264 necesita medidas pares: se redondea (diferencia de 1 px, dentro de la tolerancia).
 */
export async function convertForClientFps(
  file: File,
  probe: MediaProbe | undefined,
  size: { width: number; height: number },
  fps: number,
  onProgress: (fraction: number, label: string) => void,
  withAudio = true,
): Promise<OutputFile> {
  const w = even(size.width);
  const h = even(size.height);
  const kbps = Math.round(Math.min(12000, Math.max(1500, (w * h * fps * 0.12) / 1000)));
  const preset: Preset = {
    id: 'client-fps',
    name: `Cliente ${fps} fps`,
    description: '',
    builtIn: false,
    width: w,
    height: h,
    fps,
    videoCodec: 'h264',
    container: 'mp4',
    rateControl: 'vbr',
    videoBitrateKbps: kbps,
    h264Profile: 'main',
    audioBitrateKbps: 192,
    audioSampleRate: 48000,
    loudnessTarget: -23,
    fit: 'contain',
    audioRequired: false,
    allowStaticFrames: true,
    allowedDurations: [],
    durationToleranceSec: 0.2,
    imageFormat: 'jpeg',
    imageQuality: 90,
  };
  const out = await convertVideo(
    { file, probe, options: { preset, rotation: 0, flipH: false, flipV: false, volumeDb: 0, audioMode: withAudio ? 'keep' : 'mute' }, speed: 'superfast' },
    onProgress,
  );
  return out;
}

/**
 * Quita la pista de audio sin recomprimir el video (copia directa del video, muy rápido).
 * La mayoría de las pantallas no tienen sonido: es la salida por defecto.
 */
export async function stripAudio(file: Blob, name: string): Promise<Blob> {
  const ext = (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? 'mp4').toLowerCase();
  // MP4/MOV: se quita la pista de audio del índice, sin pasar por FFmpeg (instantáneo).
  if (/^(mp4|mov|m4v)$/.test(ext)) {
    const fast = await stripAudioMp4(file);
    if (fast) return fast.blob;
  }
  const input = file instanceof File ? file : new File([file], `input.${ext}`, { type: file.type });
  return engine.run(async (ff) => {
    const { path, unmount } = await engine.mountInput(ff, input);
    const out = `/sin_audio_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    try {
      const res = await engine.exec(ff, ['-i', path, '-map', '0:v:0', '-c', 'copy', '-an', '-sn', '-dn', '-map_metadata', '0', ...(/^(mp4|mov|m4v)$/.test(ext) ? ['-movflags', '+faststart'] : []), out]);
      if (res.code !== 0) throw new Error(`No se pudo quitar el audio de ${name}.`);
      const data = await engine.readAndDelete(ff, out);
      return new Blob([data as BlobPart], { type: file.type || 'video/mp4' });
    } finally {
      await unmount();
    }
  });
}
