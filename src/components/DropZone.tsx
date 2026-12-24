import { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { snapshotFiles } from '../core/fileSnapshot';
import { filesFromDrop } from '../core/zipInput';
import { toast } from '../store';

interface Props {
  onFiles: (files: File[]) => void;
  accept: string;
  title: string;
  subtitle: string;
  compact?: boolean;
  /** Copiar los archivos en memoria al cargarlos (por defecto sí; las imágenes en lote no lo necesitan). */
  snapshot?: boolean;
  /** Permite cargar carpetas completas (con subcarpetas). */
  folders?: boolean;
}

export function DropZone({ onFiles, accept, title, subtitle, compact = false, snapshot = true, folders = true }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const take = (list: File[]) => {
    if (!snapshot) return onFiles(list);
    void snapshotFiles(list).then(({ ok, failed }) => {
      if (failed.length) toast(`No se pudo leer ${failed.join(', ')}. Si viene de un ZIP o de la nube, extráelo o descárgalo a una carpeta del equipo y cárgalo de nuevo.`, 'error');
      if (ok.length) onFiles(ok);
    });
  };
  const [over, setOver] = useState(false);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const plain = Array.from(e.dataTransfer.files);
        // Carpetas: se entra en ellas y en sus subcarpetas (hay que pedirlo durante el evento).
        void filesFromDrop(e.dataTransfer)
          .then((fromDirs) => {
            const list = fromDirs ?? plain;
            if (list.length) take(list);
            else if (fromDirs) toast('La carpeta está vacía.', 'warn');
          })
          .catch(() => plain.length && take(plain));
      }}
      className={`group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed text-center transition ${
        over ? 'border-accent bg-accent/10' : 'border-white/10 bg-ink-900/40 hover:border-accent/50 hover:bg-ink-900/70'
      } ${compact ? 'gap-1 px-4 py-4' : 'gap-2 px-6 py-10'}`}
    >
      <div className="scanline pointer-events-none absolute inset-0 opacity-60" />
      <UploadCloud className={`${compact ? 'h-6 w-6' : 'h-10 w-10'} text-accent transition group-hover:scale-110`} />
      <p className={`${compact ? 'text-sm' : 'text-base'} font-semibold text-slate-100`}>{title}</p>
      <p className="text-xs text-slate-400">{subtitle}</p>
      {folders && (
        <button
          type="button"
          className="relative z-10 mt-0.5 rounded-md px-2 py-0.5 text-[11px] font-medium text-accent underline-offset-2 hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            dirInput.current?.click();
          }}
        >
          o elegir una carpeta completa (con sus subcarpetas)
        </button>
      )}
      {folders && (
        <input
          ref={dirInput}
          type="file"
          multiple
          className="hidden"
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            if (e.target.files?.length) take(Array.from(e.target.files));
            e.target.value = '';
          }}
        />
      )}
      <input
        ref={input}
        type="file"
        multiple
        accept={accept}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) take(Array.from(e.target.files));
          e.target.value = '';
        }}
      />
    </div>
  );
}
