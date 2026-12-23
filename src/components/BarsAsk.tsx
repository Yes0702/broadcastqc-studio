import type { BlackBars } from '../core/takeoverCheck';

/** Pregunta si se quitan las franjas negras: al quitarlas, el contenido se estira para llenar la medida. */
export function BarsAsk({ bars, width, height, choice, onChoose, busy }: { bars: BlackBars; width: number; height: number; choice?: 'remove' | 'keep'; onChoose: (c: 'remove' | 'keep') => void; busy?: boolean }) {
  const where = [bars.top && `arriba ~${bars.top} px`, bars.bottom && `abajo ~${bars.bottom} px`, bars.left && `izquierda ~${bars.left} px`, bars.right && `derecha ~${bars.right} px`].filter(Boolean).join(', ');
  const cw = width - bars.left - bars.right;
  const ch = height - bars.top - bars.bottom;
  const stretch = Math.round(Math.max(width / Math.max(1, cw), height / Math.max(1, ch)) * 100 - 100);
  if (choice === 'keep') {
    return (
      <p className="mt-1.5 text-[11px] text-slate-400">
        Franjas negras ({where}): se dejan como vienen.{' '}
        <button type="button" className="text-accent hover:underline" onClick={() => onChoose('remove')}>
          Quitarlas
        </button>
      </p>
    );
  }
  if (choice === 'remove') {
    return (
      <p className="mt-1.5 text-[11px] text-sky-200">
        Se quitan las franjas negras ({where}) y el contenido se estira a {width}×{height}.{' '}
        <button type="button" className="text-accent hover:underline" disabled={busy} onClick={() => onChoose('keep')}>
          Mejor dejarlas
        </button>
      </p>
    );
  }
  return (
    <div className="mt-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-2 text-[11px] text-amber-100" role="alert">
      <p>
        <b>¿Quitar las franjas negras?</b> Tiene franja negra {where}. Si se quitan, el contenido se estira para llenar {width}×{height}
        {stretch > 0 ? ` (queda ~${stretch} % estirado)` : ''}; si son parte del diseño, déjalas.
      </p>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <button type="button" className="btn-primary !px-2 !py-1 text-[11px]" disabled={busy} onClick={() => onChoose('remove')}>
          Quitar franjas (queda estirado)
        </button>
        <button type="button" className="btn-ghost !px-2 !py-1 text-[11px]" disabled={busy} onClick={() => onChoose('keep')}>
          Dejarlas
        </button>
      </div>
    </div>
  );
}
