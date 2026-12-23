import type { QCIssue } from '../types';

/** Opciones de fotogramas para los videos corregidos. 29.97 es lo habitual en la red. */
export const FPS_CHOICES: { value: string; label: string }[] = [
  { value: 'auto', label: 'Predeterminado: 29.97 fps · takeovers 15 fps' },
  { value: '29.97', label: '29.97 fps' },
  { value: '30', label: '30 fps' },
  { value: '25', label: '25 fps' },
  { value: '24', label: '24 fps' },
  { value: '23.976', label: '23.976 fps' },
  { value: '15', label: '15 fps' },
  { value: '59.94', label: '59.94 fps' },
  { value: '60', label: '60 fps' },
  { value: 'orig', label: 'Igual al original' },
];

/**
 * Fps que manda la regla: en "Predeterminado", los del cliente o los del takeover (15).
 * Si se eligen otros fps a mano, en los takeovers se respeta lo elegido.
 */
export function ruleFps(choice: string, required: number | undefined, takeover: boolean): number | undefined {
  return choice !== 'auto' && takeover ? undefined : required;
}

/** Fps con que sale un video: los que manda la regla (ruleFps) o los elegidos. */
export function targetFps(choice: string, original: number | undefined, required?: number): number {
  if (required) return required;
  if (choice === 'auto') return 29.97;
  if (choice === 'orig') return original && original > 0 ? Math.round(original * 1000) / 1000 : 29.97;
  return Number(choice);
}

/** Aviso cuando el video no tiene los fps elegidos (si el cliente exige fps, ese aviso ya lo da la regla del cliente). */
export function fpsChoiceIssue(id: string, actual: number | undefined, choice: string, required?: number, showRequired = false): QCIssue[] {
  if (!actual || choice === 'orig') return [];
  if (required) {
    if (!showRequired || Math.abs(actual - required) <= 0.5) return [];
    return [{ id: `fps-${id}`, severity: 'critical', category: 'video', title: `Debe ir a ${required} fps`, detail: `El video tiene ${Math.round(actual * 1000) / 1000} fps y va a ${required} fps (takeover o regla del cliente). "Corregir video" lo deja en ${required} fps; si lo necesitas con otros fps, elígelos arriba.`, fixable: true }];
  }
  const target = targetFps(choice, actual);
  if (Math.abs(actual - target) <= 0.01) return [];
  return [
    {
      id: `fps-${id}`,
      severity: 'warning',
      category: 'video',
      title: 'Fotogramas distintos a los elegidos',
      detail: `El video tiene ${Math.round(actual * 1000) / 1000} fps y elegiste ${target} fps. "Corregir video" lo deja en ${target} fps.`,
      fixable: true,
    },
  ];
}

export function FpsSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm text-slate-200">
      <span>
        Fotogramas de los videos
        <span className="block text-[11px] text-slate-400">Predeterminado: 29.97 fps y los takeovers (de cualquier cliente) a 15 fps. Si eliges otros fps, salen así todos, también los takeovers.</span>
      </span>
      <select className="input !w-auto !py-1.5 text-sm" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Fotogramas de los videos">
        {FPS_CHOICES.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
