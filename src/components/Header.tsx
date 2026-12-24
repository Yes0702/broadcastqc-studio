import { useEffect, useState } from 'react';
import { Download, MonitorPlay, Loader2, AlertCircle, Moon, Sun } from 'lucide-react';
import { useEngine, useStore, setRole } from '../store';
import { Segmented } from './ui';
import { isIOS } from '../core/device';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const THEME_KEY = 'bqc.theme.v1';

function ThemeButton() {
  const [light, setLight] = useState(() => document.documentElement.classList.contains('light'));
  useEffect(() => {
    document.documentElement.classList.toggle('light', light);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#EEF2F7' : '#090D16');
    try {
      localStorage.setItem(THEME_KEY, light ? 'light' : 'dark');
    } catch {
      /* sin almacenamiento */
    }
  }, [light]);
  return (
    <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => setLight(!light)} title={light ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'} aria-label={light ? 'Modo oscuro' : 'Modo claro'}>
      {light ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
      <span className="hidden md:inline">{light ? 'Oscuro' : 'Claro'}</span>
    </button>
  );
}

export function Header() {
  const eng = useEngine();
  const role = useStore((s) => s.role);
  const [installEvt, setInstallEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const standalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const engineChip = eng.loading ? (
    <span className="chip text-cyan-300">
      <Loader2 className="h-3 w-3 animate-spin" /> Cargando motor…
    </span>
  ) : eng.error ? (
    <span className="chip border-bad/40 text-red-300" title={eng.error}>
      <AlertCircle className="h-3 w-3" /> Motor con error
    </span>
  ) : null;

  return (
    <header className="pt-safe border-b border-white/[0.06] bg-ink-950/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-accent/30 to-ok/20 ring-1 ring-accent/40">
            <MonitorPlay className="h-5 w-5 text-accent" />
          </div>
          <div className="leading-tight">
            <h1 className="whitespace-nowrap text-[15px] font-bold tracking-tight text-white">
              Programación <span className="text-accent">Studio</span>
            </h1>
            <p className="hidden text-[12px] font-semibold tracking-tight text-slate-300 sm:block">Control de calidad · 100% local</p>
          </div>
        </div>

        <div className="hidden sm:block">
          <Segmented
            value={role}
            onChange={setRole}
            options={[
              { value: 'ejecutivo', label: 'Ejecutivos de cuenta' },
              { value: 'programador', label: 'Programadores' },
            ]}
          />
        </div>

        <div className="ml-auto flex items-center gap-2">
          {engineChip}
          <ThemeButton />
          {!standalone && installEvt && (
            <button
              type="button"
              className="btn-ghost !px-2.5 !py-1.5 text-xs"
              onClick={async () => {
                await installEvt.prompt();
                setInstallEvt(null);
              }}
            >
              <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Instalar</span>
            </button>
          )}
          {!standalone && !installEvt && isIOS() && (
            <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => setShowIosHint((v) => !v)}>
              <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Instalar</span>
            </button>
          )}
        </div>
      </div>
      <div className="px-4 pb-2 sm:hidden">
        <Segmented
          value={role}
          onChange={setRole}
          options={[
            { value: 'ejecutivo', label: 'Ejecutivos' },
            { value: 'programador', label: 'Programadores' },
          ]}
        />
      </div>
      {showIosHint && (
        <div className="border-t border-white/5 bg-ink-900/90 px-4 py-2 text-xs text-slate-300">
          En iPhone/iPad: toca <strong>Compartir</strong> en Safari y luego <strong>“Agregar a pantalla de inicio”</strong>.
        </div>
      )}
    </header>
  );
}
