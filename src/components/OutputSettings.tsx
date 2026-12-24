import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { Container, FitMode, RateControl, VideoCodec } from '../types';
import type { ManualSettings } from '../core/autoPreset';
import { setConvertManual, useEngine, useStore } from '../store';
import { Card, Field } from './ui';
import { FIT_OPTIONS } from './PresetForm';

const AUTO = '';
const RES: [number, number][] = [
  [1920, 1080],
  [1080, 1920],
  [3840, 2160],
  [2160, 3840],
  [1280, 720],
  [720, 1280],
  [1080, 1080],
];

/** Ajustes de salida de Convertir. Cada campo arranca en "Automático"; solo se aplica lo que se cambie. */
export function OutputSettings() {
  const m = useStore((s) => s.convertManual);
  const eng = useEngine();
  const set = (patch: ManualSettings) => setConvertManual({ ...m, ...patch });
  const num = (v: string) => (v === AUTO ? undefined : Number(v));
  const changed = Object.entries(m).filter(([k, v]) => v !== undefined && k !== 'height').length;
  const resValue = m.width && m.height ? `${m.width}x${m.height}` : AUTO;
  const isPreset = !resValue || RES.some(([w, h]) => `${w}x${h}` === resValue);

  return (
    <Card
      title="Ajustes de salida"
      icon={<SlidersHorizontal className="h-4 w-4 text-accent" />}
      actions={
        changed > 0 && (
          <button type="button" className="btn-ghost !px-2 !py-1 text-[11px]" onClick={() => setConvertManual({})} title="Volver todo a automático">
            <RotateCcw className="h-3.5 w-3.5" /> Todo automático
          </button>
        )
      }
    >
      <p className="mb-3 text-[11px] text-slate-400">
        {changed ? `${changed} ajuste(s) manual(es): se aplican a todos los videos de la cola. Lo que está en "Automático" sigue saliendo según el nombre de cada video.` : 'Todo en automático: cada video sale con la medida de su nombre, los fps de su cliente y 5000 kbps (6000 en takeovers y piezas de más de 1920×1080). Cambia solo lo que necesites.'}
      </p>
      <div className="space-y-3">
        <Field label="Medida de salida">
          <div className="grid grid-cols-[1fr_auto_auto] gap-2">
            <select
              className="input"
              value={isPreset ? resValue : 'otra'}
              onChange={(e) => {
                const v = e.target.value;
                if (v === AUTO) set({ width: undefined, height: undefined });
                else if (v === 'otra') set({ width: m.width ?? 1920, height: m.height ?? 1080 });
                else {
                  const [w, h] = v.split('x').map(Number);
                  set({ width: w, height: h });
                }
              }}
            >
              <option value={AUTO}>Automático (la del nombre)</option>
              {RES.map(([w, h]) => (
                <option key={`${w}x${h}`} value={`${w}x${h}`}>
                  {w}×{h}
                  {w === 1920 && h === 1080 ? ' (HH)' : w === 1080 && h === 1920 ? ' (VV)' : ''}
                </option>
              ))}
              <option value="otra">Otra medida…</option>
            </select>
            {m.width !== undefined && (
              <>
                <input className="input w-20 font-mono" type="number" min={16} step={2} value={m.width} onChange={(e) => set({ width: Math.max(16, Math.round(+e.target.value || 16)) })} aria-label="Ancho" />
                <input className="input w-20 font-mono" type="number" min={16} step={2} value={m.height} onChange={(e) => set({ height: Math.max(16, Math.round(+e.target.value || 16)) })} aria-label="Alto" />
              </>
            )}
          </div>
        </Field>

        <Field label="Encuadre (si la medida no coincide)">
          <select className="input" value={m.fit ?? AUTO} onChange={(e) => set({ fit: (e.target.value || undefined) as FitMode | undefined })}>
            <option value={AUTO}>Automático (encajar)</option>
            {FIT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Fotogramas (fps)">
            <select className="input" value={m.fps ?? AUTO} onChange={(e) => set({ fps: num(e.target.value) })}>
              <option value={AUTO}>Automático</option>
              {[15, 23.976, 24, 25, 29.97, 30, 50, 59.94, 60].map((f) => (
                <option key={f} value={f}>
                  {f} fps
                </option>
              ))}
            </select>
          </Field>
          <Field label="Contenedor">
            <select className="input" value={m.container ?? AUTO} onChange={(e) => set({ container: (e.target.value || undefined) as Container | undefined })}>
              <option value={AUTO}>Automático (MP4)</option>
              <option value="mp4">MP4</option>
              <option value="mov">MOV</option>
              <option value="webm">WEBM</option>
            </select>
          </Field>
          <Field label="Códec de video" hint={m.videoCodec === 'h265' ? (eng.multiThread ? 'Experimental: lento en el navegador.' : 'Necesita el motor multihilo; en este equipo no se puede: usa H.264.') : undefined}>
            <select className="input" value={m.videoCodec ?? AUTO} onChange={(e) => set({ videoCodec: (e.target.value || undefined) as VideoCodec | undefined })} disabled={m.container === 'webm'}>
              <option value={AUTO}>{m.container === 'webm' ? 'VP8 (WEBM)' : 'Automático (H.264)'}</option>
              <option value="h264">H.264 / AVC</option>
              <option value="h265">H.265 / HEVC (experimental)</option>
            </select>
          </Field>
          <Field label="Perfil H.264">
            <select className="input" value={m.h264Profile ?? AUTO} onChange={(e) => set({ h264Profile: (e.target.value || undefined) as ManualSettings['h264Profile'] })} disabled={m.videoCodec === 'h265' || m.container === 'webm'}>
              <option value={AUTO}>Automático (Main)</option>
              <option value="baseline">Básico (Baseline)</option>
              <option value="main">Principal (Main)</option>
              <option value="high">Alto (High)</option>
            </select>
          </Field>
          <Field label="Control de tasa">
            <select className="input" value={m.rateControl ?? AUTO} onChange={(e) => set({ rateControl: (e.target.value || undefined) as RateControl | undefined })}>
              <option value={AUTO}>Automático (VBR)</option>
              <option value="vbr">Variable (VBR)</option>
              <option value="cbr">Constante (CBR)</option>
            </select>
          </Field>
          <Field label="Tasa de bits de video">
            <select className="input" value={m.videoBitrateKbps ?? AUTO} onChange={(e) => set({ videoBitrateKbps: num(e.target.value) })}>
              <option value={AUTO}>Automático (5000 · 6000 en takeovers y grandes)</option>
              {[1500, 2500, 3000, 4000, 5000, 6000, 8000, 10000, 12000, 15000, 20000].map((b) => (
                <option key={b} value={b}>
                  {b} kbps
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tope de tasa (máx.)">
            <select className="input" value={m.maxrateKbps ?? AUTO} onChange={(e) => set({ maxrateKbps: num(e.target.value) })}>
              <option value={AUTO}>Igual a la tasa</option>
              {[3000, 4000, 5000, 6000, 8000, 10000, 12000, 15000, 20000, 25000].map((b) => (
                <option key={b} value={b}>
                  {b} kbps
                </option>
              ))}
            </select>
          </Field>
          <Field label="Calidad de audio">
            <select className="input" value={m.audioBitrateKbps ?? AUTO} onChange={(e) => set({ audioBitrateKbps: num(e.target.value) })}>
              <option value={AUTO}>Automático</option>
              {[96, 128, 160, 192, 256, 320].map((b) => (
                <option key={b} value={b}>
                  {b} kbps
                </option>
              ))}
            </select>
          </Field>
          <Field label="Frecuencia de audio">
            <select className="input" value={m.audioSampleRate ?? AUTO} onChange={(e) => set({ audioSampleRate: num(e.target.value) })}>
              <option value={AUTO}>Automático (48 kHz)</option>
              <option value={48000}>48 kHz (broadcast)</option>
              <option value={44100}>44.1 kHz</option>
            </select>
          </Field>
          <Field label="Sonoridad (al normalizar)">
            <select className="input" value={m.loudnessTarget ?? AUTO} onChange={(e) => set({ loudnessTarget: num(e.target.value) })}>
              <option value={AUTO}>Automático</option>
              <option value={-23}>-23 LUFS (EBU R128 TV)</option>
              <option value={-24}>-24 LKFS (ATSC A/85)</option>
              <option value={-16}>-16 LUFS (web / redes)</option>
              <option value={-14}>-14 LUFS (streaming)</option>
            </select>
          </Field>
        </div>
        <p className="text-[11px] text-slate-400">La calidad y la sonoridad del audio solo aplican si en Audio eliges "Conservar" o "Normalizar".</p>
      </div>
    </Card>
  );
}
