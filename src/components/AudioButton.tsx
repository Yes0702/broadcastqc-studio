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
        on
          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.6)]'
          : 'border-accent/70 bg-accent/15 text-cyan-100 shadow-[0_0_10px_rgba(6,182,212,0.25)] hover:bg-accent/25'
      }`}
    >
      {on ? <Volume2 className="h-6 w-6 shrink-0 text-emerald-400" /> : <VolumeX className="h-6 w-6 shrink-0 text-accent" />}
      <span>
        <span className="block text-sm font-semibold">{on ? 'Con audio' : 'Sin audio'}</span>
        <span className={`block text-[11px] ${on ? 'text-emerald-200' : 'text-cyan-200/70'}`}>
          {on ? `Los ${count} video(s) salen con su audio. Toca para quitarlo.` : `Los ${count} video(s) salen sin audio (por defecto). Toca para dejarles el audio.`}
        </span>
      </span>
    </button>
  );
}
