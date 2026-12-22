import { Volume2, VolumeX } from 'lucide-react';

/** Botón de audio de la entrega: apagado por defecto (los videos salen sin audio); el ejecutivo lo enciende si lo necesita. */
export function AudioButton({ on, onChange, count }: { on: boolean; onChange: (v: boolean) => void; count: number }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      title={on ? 'Toca para quitar el audio de los videos' : 'Toca para que los videos salgan con su audio'}
      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition sm:w-auto ${
        on ? 'border-accent/60 bg-accent/15 text-cyan-100' : 'border-white/10 bg-white/[0.03] text-slate-200 hover:border-accent/40'
      }`}
    >
      {on ? <Volume2 className="h-6 w-6 shrink-0 text-accent" /> : <VolumeX className="h-6 w-6 shrink-0 text-slate-400" />}
      <span>
        <span className="block text-sm font-semibold">{on ? 'Con audio' : 'Sin audio'}</span>
        <span className="block text-[11px] text-slate-400">
          {on ? `Los ${count} video(s) salen con su audio. Toca para quitarlo.` : `Los ${count} video(s) salen sin audio (por defecto). Toca para dejarles el audio.`}
        </span>
      </span>
    </button>
  );
}
