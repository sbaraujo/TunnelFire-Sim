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

export function SplashScreen({ ready, onDismiss }: SplashScreenProps) {
  const [progress, setProgress] = useState(18);

  useEffect(() => {
    const t1 = window.setTimeout(() => setProgress(54), 240);
    const t2 = window.setTimeout(() => setProgress(86), 620);
    const t3 = window.setTimeout(() => {
      setProgress(100);
    }, 1050);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, []);

  // Auto-enter smoothly once ready and progress reaches 100% (unless user already skipped)
  useEffect(() => {
    if (!ready || progress < 100) return;
    const autoTimer = window.setTimeout(() => {
      onDismiss();
    }, 900);
    return () => window.clearTimeout(autoTimer);
  }, [ready, progress, onDismiss]);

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
        className="absolute inset-0 w-full h-full object-cover opacity-80"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-[#050C16] via-[#050C16]/55 to-[#050C16]/75" />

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

        <div className="bg-[#091526]/90 border border-white/15 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            <span className="text-slate-200">
              {ready && progress === 100
                ? 'Motores analíticos, evacuação ABM e banco SQLite local prontos.'
                : 'Carregando repositório SQLite local e motores de engenharia...'}
            </span>
            <span className="text-[#00B4D8] font-semibold">{progress}%</span>
          </div>

          <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#00B4D8] transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-slate-400">
              Operação local offline · Banco SQLite · NFPA 502 · PIARC · ABNT NBR 15661 / 15981 · Diretiva 2004/54/CE
            </span>
            <button
              type="button"
              onClick={onDismiss}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold bg-[#00B4D8] text-[#050C16] hover:bg-[#38C9E8] transition-colors shrink-0"
            >
              Entrar na Plataforma
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
