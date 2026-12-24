import { Download, FlipHorizontal2, FlipVertical2, RotateCw, Target, Volume2, VolumeX, Wand2, XOctagon, Film, Trash2 } from 'lucide-react';
import type { AudioMode, MediaItem, Preset, Rotation } from '../types';
import { useEffect, useState } from 'react';
import { loadEngineChoice, saveEngineChoice, webCodecsAvailable, type EngineChoice } from '../core/webcodecsConvert';
import { StdReport } from './StdReport';
import { addFiles, analyzeStandard, recheckAudio, clearItems, removeItem, cancelEngineWork, convertAll, convertItem, setConvertMode, setState, standardTarget, toast, useEngine, useStore, type ConvertMode } from '../store';
import { AudioButton } from './AudioButton';
import { applyManual, autoPreset, type ManualSettings } from '../core/autoPreset';
import { OutputSettings } from './OutputSettings';
import type { Client } from '../core/naming';
import { estimateOutputBytes, type EncodeSpeed } from '../core/convert';
import { downloadBlob, formatBytes, formatTime } from '../core/format';
import { buildZip } from '../core/imageBatch';
import { expandInputs } from '../core/zipInput';
import { campaignTitle, parseName } from '../core/naming';
import { DropZone } from './DropZone';
import { Card, Empty, Field, ProgressBar, Segmented, StatusIcon } from './ui';

/** Objetivo de conversión de cada video: su propia medida (la marcada solo si difiere dentro de la tolerancia; otra medida solo si se elige a mano), los fps del cliente y la tasa de bits para pantallas. */
const targetOf = (it: MediaItem, clients: Client[], manual: ManualSettings, mode: ConvertMode, tol: number): Preset =>
  mode === 'estandar'
    ? standardTarget(it, clients, tol)
    : applyManual(
        it.preset ??
          autoPreset(it.file.name, clients, {
            width: it.width ?? it.probe?.video?.width,
            height: it.height ?? it.probe?.video?.height,
            fps: it.probe?.video?.fps,
          }, { sizeTol: tol }),
        manual,
      );

export function ConvertView() {
  const allItems = useStore((s) => s.items);
  const items = allItems.filter((i) => i.kind === 'video');
  const clients = useStore((s) => s.clients);
  const overrides = useStore((s) => s.convertOverrides);
  const speed = useStore((s) => s.convertSpeed);
  const manual = useStore((s) => s.convertManual);
  const [zipPct, setZipPct] = useState<number | null>(null);

  /** Todos los convertidos en un ZIP con el nombre de la campaña; los videos van sueltos (una sola carpeta al descomprimir). */
  const downloadAllZip = async () => {
    const done = items.filter((i) => i.output);
    if (!done.length) return;
    setZipPct(0);
    try {
      const used = new Set<string>();
      const files = done.map((i) => {
        let n = i.output!.name;
        while (used.has(n.toLowerCase())) n = n.replace(/(\.[^.]+)$/, ' B$1');
        used.add(n.toLowerCase());
        return { name: n, blob: i.output!.blob };
      });
      const title = campaignTitle(
        done.map((i) => {
          const p = parseName(i.output!.name) ?? parseName(i.file.name);
          return { dateCode: p?.dateCode, clientCode: p?.clientCode, campaign: p?.description };
        }),
      );
      const zip = await buildZip(files, setZipPct);
      downloadBlob(zip, `${title}.zip`);
      toast(`ZIP listo con ${files.length} videos.`, 'ok');
    } catch (err) {
      toast(`No se pudo crear el ZIP: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setZipPct(null);
    }
  };
  const mode = useStore((s) => s.convertMode);
  const [engineChoice, setEngineChoice] = useState<EngineChoice>(loadEngineChoice);
  const tol = useStore((s) => s.tolerancePx);
  // Estándar: cada video se revisa apenas entra a la cola (uno a la vez).
  useEffect(() => {
    if (mode !== 'estandar') return;
    for (const it of items) if (!it.std) analyzeStandard(it.id);
  }, [mode, items]);
  useEffect(() => {
    if (mode === 'estandar' && overrides.audioMode !== 'mute') recheckAudio();
  }, [mode, overrides.audioMode]);
  const std = mode === 'estandar';
  const withAudio = overrides.audioMode !== 'mute';
  const eng = useEngine();

  const setOv = (patch: Partial<typeof overrides>) =>
    setState((s) => ({
      convertOverrides: { ...s.convertOverrides, ...patch },
    }));

  const totalIn = items.reduce((a, i) => a + i.file.size, 0);
  const totalOut = items.reduce((a, i) => {
    const d = i.probe?.durationSec ?? i.durationSec;
    const eff = !std && overrides.trimEnd && overrides.trimEnd > (overrides.trimStart ?? 0) ? overrides.trimEnd - (overrides.trimStart ?? 0) : d;
    return a + (estimateOutputBytes(targetOf(i, clients, manual, mode, tol), eff, withAudio) ?? 0);
  }, 0);
  const busy = items.some((i) => !!i.progressLabel);

  return (
    <div className="grid gap-4 lg:grid-cols-[420px_minmax(0,1fr)]">
      <div className="space-y-4">
        <Card title="Modo de conversión" icon={<Wand2 className="h-4 w-4 text-accent" />}>
          <Segmented<ConvertMode>
            value={mode}
            options={[
              { value: 'estandar', label: 'Estándar' },
              { value: 'pro', label: 'Pro' },
            ]}
            onChange={setConvertMode}
          />
          <p className="mt-3 text-[12px] leading-relaxed text-slate-300">
            {std ? (
              <>
                Cada video <strong>conserva su medida y su orientación</strong> (vertical sigue vertical) y sale a <strong>29.97 fps</strong> (los takeovers a <strong>15 fps</strong>),{' '}
                <strong>5000 kbps</strong> (6000 en takeovers y piezas de más de 1920×1080), H.264 en MP4. Cada video <strong>se revisa al cargarlo</strong> (fps, tasa, franjas negras, cuadros negros o congelados, audio) y al convertir se corrige lo que se puede. Solo eliges si sale con audio o sin audio.
              </>
            ) : (
              <>Todos los ajustes: medida, encuadre, fps, códec, tasa de bits, audio, rotar, voltear y recortar.</>
            )}
          </p>
          <div className="mt-4 border-t border-white/5 pt-3">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Motor</p>
            <Segmented<EngineChoice>
              value={engineChoice}
              options={[
                { value: 'rapido', label: 'Rápido (chip de video)' },
                { value: 'clasico', label: 'Clásico' },
              ]}
              onChange={(c) => {
                saveEngineChoice(c);
                setEngineChoice(c);
              }}
            />
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
              {engineChoice === 'rapido'
                ? webCodecsAvailable()
                  ? 'Usa el chip de video del equipo (Chrome o Edge). Si una pieza no se puede así, se hace sola con el clásico.'
                  : 'Este navegador no tiene el motor rápido: se usa el clásico (funciona igual, más lento).'
                : 'El motor de siempre: más lento, pero sirve en cualquier navegador.'}
            </p>
          </div>
        </Card>

        {std && <AudioButton on={overrides.audioMode !== 'mute'} onChange={(on) => setOv({ audioMode: on ? 'keep' : 'mute' })} count={items.length} />}

        {!std && (
          <>
            <Card title="Objetivo automático" icon={<Target className="h-4 w-4 text-accent" />}>
              <p className="text-[12px] leading-relaxed text-slate-300">
                Por defecto no hay que elegir nada. Cada video se convierte a la <strong>medida marcada en su nombre</strong> (p. ej. <span className="font-mono">_(HH)</span> = 1920×1080), a los{' '}
                <strong>fps del cliente</strong> si los exige (KFC a 15) o a los suyos, en H.264 con la <strong>tasa de bits justa para pantallas</strong>. Si el nombre no sigue la nomenclatura, se
                conserva su medida. Si necesitas otra cosa, cámbiala en <strong>Ajustes de salida</strong>.
              </p>
            </Card>

            <OutputSettings />

            <Card title="Herramientas rápidas" icon={<Wand2 className="h-4 w-4 text-accent" />}>
              <div className="space-y-4">
                <Field label="Rotar">
                  <Segmented<Rotation>
                    value={overrides.rotation}
                    options={[
                      { value: 0, label: '0°' },
                      { value: 90, label: '90°' },
                      { value: 180, label: '180°' },
                      { value: 270, label: '270°' },
                    ]}
                    onChange={(v) => setOv({ rotation: v })}
                  />
                </Field>
                <div className="flex gap-2">
                  <button type="button" className={`btn-ghost flex-1 ${overrides.flipH ? '!border-accent/60 text-cyan-200' : ''}`} onClick={() => setOv({ flipH: !overrides.flipH })}>
                    <FlipHorizontal2 className="h-4 w-4" /> Voltear H
                  </button>
                  <button type="button" className={`btn-ghost flex-1 ${overrides.flipV ? '!border-accent/60 text-cyan-200' : ''}`} onClick={() => setOv({ flipV: !overrides.flipV })}>
                    <FlipVertical2 className="h-4 w-4" /> Voltear V
                  </button>
                </div>
                <Field label="Audio">
                  <Segmented<AudioMode>
                    value={overrides.audioMode}
                    options={[
                      { value: 'mute', label: 'Sin audio' },
                      { value: 'keep', label: 'Conservar' },
                      { value: 'normalize', label: 'Normalizar' },
                    ]}
                    onChange={(v) => setOv({ audioMode: v })}
                  />
                </Field>
                <Field label={`Ganancia adicional: ${overrides.volumeDb > 0 ? '+' : ''}${overrides.volumeDb} dB`}>
                  <div className="flex items-center gap-2">
                    <VolumeX className="h-4 w-4 text-slate-500" />
                    <input
                      type="range"
                      min={-20}
                      max={20}
                      step={1}
                      value={overrides.volumeDb}
                      onChange={(e) => setOv({ volumeDb: +e.target.value })}
                      className="flex-1"
                      disabled={overrides.audioMode === 'mute'}
                    />
                    <Volume2 className="h-4 w-4 text-slate-500" />
                  </div>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Recortar desde (s)">
                    <input
                      className="input font-mono"
                      type="number"
                      min={0}
                      step={0.1}
                      value={overrides.trimStart ?? ''}
                      placeholder="0"
                      onChange={(e) =>
                        setOv({
                          trimStart: e.target.value ? +e.target.value : undefined,
                        })
                      }
                    />
                  </Field>
                  <Field label="Hasta (s)">
                    <input
                      className="input font-mono"
                      type="number"
                      min={0}
                      step={0.1}
                      value={overrides.trimEnd ?? ''}
                      placeholder="fin"
                      onChange={(e) =>
                        setOv({
                          trimEnd: e.target.value ? +e.target.value : undefined,
                        })
                      }
                    />
                  </Field>
                </div>
                <Field label="Velocidad de codificación" hint="En el navegador codificar es 5–20× más lento que en software de escritorio. 'Rápida' es suficiente para la mayoría de spots.">
                  <Segmented<EncodeSpeed>
                    value={speed}
                    options={[
                      { value: 'ultrafast', label: 'Máxima' },
                      { value: 'veryfast', label: 'Rápida' },
                      { value: 'medium', label: 'Calidad' },
                    ]}
                    onChange={(v) => setState({ convertSpeed: v })}
                  />
                </Field>
              </div>
            </Card>
          </>
        )}
      </div>

      <div className="min-w-0 space-y-4">
        <DropZone
          onFiles={async (f) => {
            const { items: got, messages } = await expandInputs(f, { image: false, video: true });
            for (const m of messages) toast(m.text, m.kind);
            if (got.length) void addFiles(got.map((x) => x.file));
          }}
          accept="video/*,.mov,.mkv,.mxf,.avi,.zip,application/zip,application/x-zip-compressed"
          title="Agregar videos a la cola"
          subtitle={std ? 'Cada uno conserva su medida y orientación · 29.97 fps (takeovers 15) · 5000 kbps (6000 en takeovers y piezas grandes)' : 'Cada uno conserva sus píxeles (la medida se cambia solo si la eliges) · fps de su cliente · takeovers 15 fps'}
          compact
        />
        <Card
          title={`Cola de conversión (${items.length})`}
          icon={<Film className="h-4 w-4 text-accent" />}
          actions={
            <div className="flex items-center gap-2">
              {eng.busy && (
                <button type="button" className="btn-danger !py-1 text-xs" onClick={cancelEngineWork}>
                  <XOctagon className="h-3.5 w-3.5" /> Detener
                </button>
              )}
              {!busy && items.filter((i) => i.output).length > 1 && (
                <button type="button" className="btn-ghost !py-1.5 text-xs" disabled={zipPct !== null} onClick={() => void downloadAllZip()} title="Todos los videos convertidos en un ZIP con el nombre de la campaña">
                  <Download className="h-3.5 w-3.5" /> {zipPct !== null ? `ZIP ${Math.round(zipPct)}%` : 'Descargar todo (ZIP)'}
                </button>
              )}
              {!busy && items.length > 1 && (
                <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => clearItems()}>
                  <Trash2 className="h-3.5 w-3.5" /> Quitar todos
                </button>
              )}
              <button type="button" className="btn-primary !py-1.5 text-xs" disabled={!items.length || busy} onClick={() => void convertAll()}>
                <Wand2 className="h-3.5 w-3.5" /> Convertir todo
              </button>
            </div>
          }
        >
          {items.length ? (
            <>
              <div className="mb-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-ink-950/60 p-2">
                  <p className="text-[10px] uppercase text-slate-500">Entrada</p>
                  <p className="font-mono text-sm text-slate-100">{formatBytes(totalIn)}</p>
                </div>
                <div className="rounded-lg bg-ink-950/60 p-2">
                  <p className="text-[10px] uppercase text-slate-500">Salida estimada</p>
                  <p className="font-mono text-sm text-cyan-200">{totalOut ? `≈ ${formatBytes(totalOut)}` : '—'}</p>
                </div>
                <div className="rounded-lg bg-ink-950/60 p-2">
                  <p className="text-[10px] uppercase text-slate-500">Videos</p>
                  <p className="font-mono text-sm text-slate-100">{items.length}</p>
                </div>
              </div>
              <div className="space-y-2">
                {items.map((it) => {
                  const t = targetOf(it, clients, manual, mode, tol);
                  const est = estimateOutputBytes(t, it.probe?.durationSec ?? it.durationSec, withAudio);
                  return (
                    <div key={it.id} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-ink-950/40 p-2.5">
                      <div className="h-12 w-20 shrink-0 overflow-hidden rounded-md bg-black">{it.thumb && <img src={it.thumb} alt="" className="h-full w-full object-contain" />}</div>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate text-[13px] text-slate-100">
                          <StatusIcon status={it.status} className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{it.file.name}</span>
                        </p>
                        <p className="font-mono text-[10px] text-slate-400">
                          {formatTime(it.probe?.durationSec ?? it.durationSec, false)} · {formatBytes(it.file.size)} → {est ? `≈ ${formatBytes(est)}` : '—'}
                          {it.output && <span className="text-emerald-300"> · real {formatBytes(it.output.blob.size)}</span>}
                        </p>
                        <p className="font-mono text-[10px] text-cyan-200">
                          → {t.width}×{t.height} · {t.fps} fps
                          {t.fpsRequired ? (std ? ' (takeover)' : ' (cliente)') : ''} · {(t.videoBitrateKbps / 1000).toFixed(1)} Mbps
                          {t.rateControl === 'cbr' ? ' CBR' : ''} · {t.videoCodec === 'h265' ? 'H.265' : t.videoCodec === 'vp8' ? 'VP8' : `H.264 ${t.h264Profile}`} · {t.container.toUpperCase()} ·{' '}
                          {withAudio ? 'con audio' : 'sin audio'}
                        </p>
                        {it.progressLabel && (
                          <div className="mt-1">
                            <ProgressBar value={it.progress} label={it.progressLabel} />
                          </div>
                        )}
                        {std && <StdReport it={it} withAudio={withAudio} width={t.width} height={t.height} fps={t.fps} />}
                        {it.output?.engine && (
                          <p className={`mt-1 text-[10px] ${it.output.engine === 'rapido' ? 'text-emerald-300' : 'text-slate-400'}`}>
                            {it.output.engine === 'rapido' ? '⚡ Convertido con el motor rápido' : `Convertido con el motor clásico${it.output.engineNote ? ` (${it.output.engineNote})` : ''}`}
                          </p>
                        )}
                        {it.error && !it.progressLabel && <p className="mt-1 line-clamp-2 text-[10px] text-red-300">{it.error}</p>}
                      </div>
                      {it.output ? (
                        <button type="button" className="btn-primary !px-3 !py-1.5 text-xs" onClick={() => downloadBlob(it.output!.blob, it.output!.name)}>
                          <Download className="h-3.5 w-3.5" /> Descargar
                        </button>
                      ) : (
                        <button type="button" className="btn-ghost !px-3 !py-1.5 text-xs" disabled={!!it.progressLabel} onClick={() => void convertItem(it.id)}>
                          <RotateCw className="h-3.5 w-3.5" /> Convertir
                        </button>
                      )}
                      <button
                        type="button"
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-500/15 hover:text-red-300 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                        disabled={!!it.progressLabel}
                        title={it.progressLabel ? 'Se está convirtiendo: detén la conversión para quitarlo' : 'Quitar de la cola'}
                        aria-label={`Quitar ${it.file.name} de la cola`}
                        onClick={() => removeItem(it.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <Empty
              icon={<Film className="h-10 w-10" />}
              title="Sin videos en cola"
              text="Agrega videos aquí o desde la pestaña Control de calidad. Cada video se convierte a la medida de su nombre, los fps de su cliente y la tasa de bits para pantallas."
            />
          )}
        </Card>
      </div>
    </div>
  );
}
