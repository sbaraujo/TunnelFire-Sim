import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';

interface SplashScreenProps {
  ready: boolean;
  onDismiss: () => void;
}

export const APP_ICON_PATH =
  '/assets/aistudio/homeworkdirartifactsimagine_images513514f1-e200-493e-818b-c92b8a-2_3dde8eb8.jpg';
export const SPLASH_IMAGE_PATH =
  '/assets/aistudio/professional-dark-themed-splash-screen_e8b75b3b.jpg';

const SPLASH_DURATION_MS = 10_000;

const LOADING_STAGES = [
  { minPct: 0, label: 'Inicializando banco de dados SQLite local' },
  { minPct: 20, label: 'Carregando geometria 2D/3D e catálogos normativos' },
  { minPct: 40, label: 'Ativando motores de incêndio HRR e ventilação crítica' },
  { minPct: 60, label: 'Preparando simulador de evacuação ABM e Purser FED' },
  { minPct: 80, label: 'Calibrando integração NIST FDS, FFFS e QRA F-N (NFPA 502)' },
  { minPct: 100, label: 'Sistema carregado e pronto para operação offline' },
];

export function SplashScreen({ ready, onDismiss }: SplashScreenProps) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      const next = Math.min(SPLASH_DURATION_MS, Date.now() - start);
      setElapsedMs(next);
    }, 100);

    return () => window.clearInterval(timer);
  }, []);

  const progress = Math.min(100, Math.round((elapsedMs / SPLASH_DURATION_MS) * 100));
  const remainingSec = Math.max(0, Math.ceil((SPLASH_DURATION_MS - elapsedMs) / 1000));
  const dots = '.'.repeat((Math.floor(elapsedMs / 400) % 3) + 1);

  const stageLabel =
    [...LOADING_STAGES].reverse().find((s) => progress >= s.minPct)?.label ??
    LOADING_STAGES[0].label;

  // Auto-enter once full 10 seconds have elapsed and data is ready
  useEffect(() => {
    if (!ready || elapsedMs < SPLASH_DURATION_MS) return;
    const doneTimer = window.setTimeout(() => {
      onDismiss();
    }, 150);
    return () => window.clearTimeout(doneTimer);
  }, [ready, elapsedMs, onDismiss]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050C16] text-white flex flex-col justify-between overflow-hidden"
      role="dialog"
      aria-label="Tela de abertura SYGMA TUNNEL FIRE & EVACUATION AI"
    >
      {/* Full-bleed user-supplied dark tunnel splash background */}
      <img
        src={SPLASH_IMAGE_PATH}
        alt="SYGMA Tunnel Fire & Evacuation Splash"
        className="absolute inset-0 w-full h-full object-cover opacity-85"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-[#050C16] via-[#050C16]/50 to-[#050C16]/70" />

      {/* Top Brand Header */}
      <div className="relative z-10 flex items-center justify-between px-8 py-6">
        <div className="flex items-center gap-3.5">
          <img
            src={APP_ICON_PATH}
            alt="Ícone SYGMA Tunnel Fire"
            className="w-11 h-11 rounded-xl border border-white/20 object-cover"
          />
          <div>
            <div className="text-xs font-semibold tracking-widest text-[#00B4D8]">
              SYGMA SMS AIS
            </div>
            <div className="text-sm font-bold tracking-tight text-white">
              SYGMA TUNNEL FIRE &amp; EVACUATION AI
            </div>
          </div>
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-300">
          v1.0 · OFFLINE DESKTOP EDITION
        </div>
      </div>

      {/* Center / Bottom Engineering Initialization Bar */}
      <div className="relative z-10 px-8 pb-10 max-w-4xl w-full mx-auto space-y-5">
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white">
            Plataforma Integrada de Incêndio, Fumaça, Ventilação e Evacuação em Túneis
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            Geometria CAD 2D/3D · Dinâmica HRR &amp; Propagação · Controle de Fumaça &amp; Velocidade Crítica ·
            Evacuação por Agentes (SFM/CA + Purser FED) · Integração NIST FDS · FFFS, Estrutural 1D &amp; QRA F-N
          </p>
        </div>

        <div className="bg-[#091526]/92 border border-white/15 rounded-lg p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <span className="inline-block w-2 h-2 rounded-full bg-[#00B4D8] animate-ping" />
                <span>
                  {ready && progress === 100
                    ? 'Sistema carregado — iniciando estação de engenharia...'
                    : `Sistema sendo carregado${dots}`}
                </span>
              </div>
              <div className="text-xs font-mono text-slate-300">{stageLabel}</div>
            </div>

            <div className="text-right font-mono tabular-nums">
              <div className="text-sm font-bold text-[#00B4D8]">{progress}%</div>
              <div className="text-[11px] text-slate-400">
                {remainingSec > 0 ? `Abertura em ${remainingSec}s` : 'Pronto'}
              </div>
            </div>
          </div>

          <div
            className="relative w-full h-3 bg-white/10 rounded-full overflow-hidden border border-white/10"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Sistema sendo carregado"
          >
            <div
              className="relative h-full rounded-full bg-gradient-to-r from-[#0086A8] via-[#00B4D8] to-[#5CE1E6] transition-all duration-150 overflow-hidden"
              style={{ width: `${progress}%` }}
            >
              <div className="absolute inset-0 bg-white/25 animate-pulse" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-400">
              Operação local offline · Banco SQLite · NFPA 502 · PIARC · ABNT NBR 15661 / 15981 · Diretiva 2004/54/CE
            </span>
            <button
              type="button"
              onClick={onDismiss}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold bg-[#00B4D8] text-[#050C16] hover:bg-[#38C9E8] transition-colors shrink-0"
            >
              Entrar Agora
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

