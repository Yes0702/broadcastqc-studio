import { CheckCircle2, AlertTriangle, XCircle, Wrench } from 'lucide-react';
import type { MediaItem, QCIssue } from '../types';
import { setBarsChoice } from '../store';
import { BarsAsk } from './BarsAsk';
import { ProgressBar } from './ui';

/** Reporte del modo Estándar: qué tiene el video, qué se corrige al convertir y qué hay que revisar. */
export function StdReport({ it, withAudio, width, height, fps }: { it: MediaItem; withAudio: boolean; width: number; height: number; fps: number }) {
  const s = it.std;
  if (!s) return null;
  if (s.state === 'queued' || s.state === 'analyzing')
    return (
      <div className="mt-1">
        <ProgressBar value={s.p ?? 0} label={`Revisando: ${s.label ?? '…'}`} />
      </div>
    );
  if (s.state === 'error') return <p className="mt-1 text-[11px] text-amber-300">No se pudo revisar el video ({s.error}). Igual se puede convertir.</p>;
  // Sin audio: los avisos del audio no aplican porque la salida no lo lleva.
  const all = (s.issues ?? []).filter((i) => i.severity !== 'info' && (withAudio || i.category !== 'audio') && (i.title !== 'Franjas negras' || !s.barsChoice));
  const srcFps = it.probe?.video?.fps;
  // Los fps se llevan al objetivo al convertir (29.97, o 15 en takeovers): se muestra como corrección.
  const fpsFix: QCIssue[] =
    srcFps && Math.abs(srcFps - fps) > 0.05 && !all.some((i) => /fps|fotogramas/i.test(i.title))
      ? [{ id: `fps-${it.id}`, severity: 'warning', category: 'video', title: 'Fotogramas', detail: `viene a ${Math.round(srcFps * 100) / 100} fps y sale a ${fps} fps.`, fixable: true }]
      : [];
  const fix = [...fpsFix, ...all.filter((i) => i.fixable)];
  const look = all.filter((i) => !i.fixable && i.title !== 'Franjas negras');
  const barsIssue = all.find((i) => i.title === 'Franjas negras');
  const done = !!it.output;
  const row = (i: QCIssue, kind: 'fix' | 'look') => (
    <li key={i.id} className="flex gap-1.5 text-[11px]">
      {kind === 'fix' ? (
        done ? (
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
        ) : (
          <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
        )
      ) : i.severity === 'critical' ? (
        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
      ) : (
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
      )}
      <span className="text-slate-300">
        <strong className={kind === 'fix' ? (done ? 'text-emerald-300' : 'text-cyan-200') : i.severity === 'critical' ? 'text-red-300' : 'text-amber-200'}>{i.title}</strong>
        {kind === 'fix' ? (done ? ' · corregido al convertir' : ' · se corrige al convertir') : ''}: {i.detail.replace(/\s*"Corregir video"[^.]*\./, '')}
      </span>
    </li>
  );
  return (
    <div className="mt-1.5 space-y-1">
      {!fix.length && !all.length && !s.bars && (
        <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" /> Revisado: sin problemas.
        </p>
      )}
      {(fix.length > 0 || look.length > 0 || !!barsIssue) && (
        <ul className="space-y-1">
          {fix.map((i) => row(i, 'fix'))}
          {look.map((i) => row(i, 'look'))}
          {barsIssue && row({ ...barsIssue, detail: 'el contenido no llena la pantalla.' }, 'look')}
        </ul>
      )}
      {s.bars && <BarsAsk bars={s.bars} width={width} height={height} choice={s.barsChoice} busy={!!it.progressLabel} onChoose={(c) => setBarsChoice(it.id, c)} />}
    </div>
  );
}
