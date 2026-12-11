import { useEffect, useMemo, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Users } from 'lucide-react';
import { runEvacuationSimulation } from '../core/evacuationEngine.ts';
import type {
  AgentProfileType,
  EvacuationAgentSnapshot,
  EvacuationConfig,
  EvacuationResult,
  FireScenarioConfig,
  TunnelGeometryConfig,
  VentilationAnalysisResult,
} from '../core/types.ts';

interface EvacuationWorkspaceProps {
  geometry: TunnelGeometryConfig;
  scenario: FireScenarioConfig;
  ventilation: VentilationAnalysisResult;
  config: EvacuationConfig;
  onChangeConfig: (updater: (prev: EvacuationConfig) => EvacuationConfig) => void;
  result: EvacuationResult;
  onTimeStepChange?: (agents: EvacuationAgentSnapshot[]) => void;
}

const PROFILE_LABELS: Record<AgentProfileType, string> = {
  adult: 'Adulto Padrão',
  elderly: 'Idoso',
  child: 'Criança / Família',
  reduced_mobility: 'Mob. Reduzida (PRM)',
  wheelchair: 'Cadeirante (Assistido)',
  staff_emergency: 'Brigada / Operador',
};

const PROFILE_COLORS: Record<AgentProfileType, string> = {
  adult: '#0A2540',
  elderly: '#6366F1',
  child: '#00B4D8',
  reduced_mobility: '#D97706',
  wheelchair: '#7C3AED',
  staff_emergency: '#059669',
};

export function EvacuationWorkspace({
  geometry,
  scenario,
  ventilation,
  config,
  onChangeConfig,
  result,
  onTimeStepChange,
}: EvacuationWorkspaceProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 2 | 5>(2);
  const [showComparison, setShowComparison] = useState(false);

  // Keep stepIdx bounded when timeline changes
  useEffect(() => {
    setStepIdx(0);
    setPlaying(false);
  }, [result]);

  useEffect(() => {
    if (!playing) return;
    const intervalMs = Math.round(250 / playbackSpeed);
    const id = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= result.timeline.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [playing, playbackSpeed, result.timeline.length]);

  const currentStep = result.timeline[Math.min(stepIdx, Math.max(0, result.timeline.length - 1))];

  useEffect(() => {
    if (currentStep && onTimeStepChange) {
      onTimeStepChange(currentStep.agents);
    }
  }, [currentStep, onTimeStepChange]);

  // Alternate model comparison (SFM vs CA)
  const comparisonResult = useMemo(() => {
    if (!showComparison) return null;
    const altModel = config.modelType === 'social_force' ? 'cellular_automata' : 'social_force';
    return runEvacuationSimulation(geometry, scenario, ventilation, {
      ...config,
      modelType: altModel,
    });
  }, [showComparison, geometry, scenario, ventilation, config]);

  const handleExportEvacCsv = () => {
    const header = [
      'agent_id',
      'profile',
      'start_chainage_m',
      'pre_movement_s',
      'evacuation_time_s',
      'exit_used',
      'max_fed',
      'min_visibility_m',
      'assisted',
      'incapacitated',
    ].join(',');
    const rows = result.outcomes.map((o) =>
      [
        o.id,
        o.profile,
        o.startChainageM,
        o.preMovementS,
        o.evacuationTimeS ?? '',
        `"${o.exitUsed}"`,
        o.maxFed,
        o.minVisibilityM,
        o.assisted,
        o.incapacitated,
      ].join(',')
    );
    const blob = new Blob([header + '\n' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `evacuation_rset_fed_${config.modelType}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Plan view SVG geometry
  const planW = 860;
  const planH = 170;
  const padX = 46;
  const spanX = planW - padX * 2;
  const toX = (m: number) => padX + (m / Math.max(10, geometry.lengthM)) * spanX;
  const toY = (latM: number) => {
    const halfW = Math.max(2, geometry.widthM / 2);
    return 85 + (latM / halfW) * 34;
  };

  // Cumulative evacuation curve SVG
  const chartW = 540;
  const chartH = 210;
  const cPadL = 48;
  const cPadR = 16;
  const cPadT = 18;
  const cPadB = 34;
  const cPlotW = chartW - cPadL - cPadR;
  const cPlotH = chartH - cPadT - cPadB;
  const maxT = Math.max(60, result.timeline[result.timeline.length - 1]?.timeS ?? 600);
  const toCX = (t: number) => cPadL + (t / maxT) * cPlotW;
  const toCY = (n: number) => cPadT + cPlotH - (n / Math.max(1, result.totalAgents)) * cPlotH;

  const evacPath = result.timeline
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${toCX(pt.timeS).toFixed(1)} ${toCY(pt.evacuatedCount).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-6">
      {/* Top KPI Row: ASET / RSET / FED / Assisted */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">RSET 95% / 100% (Calculado)</div>
          <div className="text-2xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.rset95PctS.toFixed(0)} / {result.rset100PctS.toFixed(0)}{' '}
            <span className="text-xs font-normal text-slate-500">s</span>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 mt-1">
            50% em {result.rset50PctS.toFixed(0)} s ({(result.rset95PctS / 60).toFixed(1)} min)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">ASET Zona de Fumaça / Margem</div>
          <div className="text-2xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.asetMinMZoneS.toFixed(0)}{' '}
            <span className="text-xs font-normal text-slate-500">s</span>
          </div>
          <div
            className={`text-xs font-mono tabular-nums font-semibold mt-1 ${
              result.safetyMarginS >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            Margem (ASET − RSET₉₅): {result.safetyMarginS >= 0 ? '+' : ''}
            {result.safetyMarginS.toFixed(0)} s
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">FED Máximo (Purser CO + Calor)</div>
          <div className="text-2xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.maxFedObserved.toFixed(3)}
          </div>
          <div
            className={`text-xs font-semibold mt-1 ${
              result.tenableForAll ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {result.tenableForAll
              ? '● Tenabilidade Preservada (FED < 0,30)'
              : `✖ ${result.incapacitatedCount} incapacitado(s) / FED ≥ 0,30`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Densidade Máx. / Cadeirantes Assistidos</div>
          <div className="text-2xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.maxQueueDensityPm2.toFixed(2)}{' '}
            <span className="text-xs font-normal text-slate-500">p/m²</span>
          </div>
          <div className="text-xs text-slate-600 mt-1">
            {result.assistedWheelchairCount} cadeirante(s) com assistência · Sem escadas
          </div>
        </div>
      </div>

      {/* Configurator + Model Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0A2540] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0086A8]" />
              Motor de Agentes e Comportamento Humano
            </h2>
            <button
              type="button"
              onClick={() => setShowComparison((v) => !v)}
              className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {showComparison ? 'Ocultar SFM vs CA' : 'Comparar SFM vs CA'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">Modelo de Locomoção</label>
              <select
                value={config.modelType}
                onChange={(e) =>
                  onChangeConfig((c) => ({
                    ...c,
                    modelType: e.target.value as EvacuationConfig['modelType'],
                  }))
                }
                className="w-full border border-slate-300 rounded px-2.5 py-1.5"
              >
                <option value="social_force">Social Force Model (SFM)</option>
                <option value="cellular_automata">Cellular Automata (CA 0,5 m)</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-600 mb-1">População no Túnel (agentes)</label>
              <input
                type="number"
                min={20}
                max={1200}
                step={10}
                value={config.totalAgents}
                onChange={(e) =>
                  onChangeConfig((c) => ({
                    ...c,
                    totalAgents: Math.max(20, Math.min(1200, Number(e.target.value) || 100)),
                  }))
                }
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Detecção + Alarme (s)</label>
              <input
                type="number"
                min={10}
                max={300}
                step={5}
                value={config.detectionTimeS + config.alarmDelayS}
                onChange={(e) => {
                  const total = Math.max(10, Number(e.target.value) || 60);
                  onChangeConfig((c) => ({
                    ...c,
                    detectionTimeS: Math.round(total * 0.6),
                    alarmDelayS: Math.round(total * 0.4),
                  }));
                }}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Pré-movimento Médio (s)</label>
              <input
                type="number"
                min={15}
                max={240}
                step={5}
                value={config.preMovementMeanS}
                onChange={(e) =>
                  onChangeConfig((c) => ({
                    ...c,
                    preMovementMeanS: Number(e.target.value) || 60,
                  }))
                }
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Familiaridade c/ Saídas (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                step={5}
                value={Math.round(config.familiarityRatio * 100)}
                onChange={(e) =>
                  onChangeConfig((c) => ({
                    ...c,
                    familiarityRatio: Math.max(0, Math.min(1, (Number(e.target.value) || 0) / 100)),
                  }))
                }
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Cooperação / Assistência (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                step={5}
                value={Math.round(config.cooperationLevel * 100)}
                onChange={(e) =>
                  onChangeConfig((c) => ({
                    ...c,
                    cooperationLevel: Math.max(0, Math.min(1, (Number(e.target.value) || 0) / 100)),
                  }))
                }
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
            <div className="font-semibold text-[#0A2540]">Distribuição Heterogênea de Perfis (%)</div>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(config.profileShares) as AgentProfileType[]).map((prof) => (
                <div key={prof}>
                  <label className="block text-[11px] text-slate-500 truncate" title={PROFILE_LABELS[prof]}>
                    {PROFILE_LABELS[prof]}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(config.profileShares[prof] * 100)}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(100, Number(e.target.value) || 0)) / 100;
                      onChangeConfig((c) => ({
                        ...c,
                        profileShares: { ...c.profileShares, [prof]: val },
                      }));
                    }}
                    className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
                  />
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 pt-1">
              Regra de segurança ativa: cadeiras de rodas utilizam apenas passagens niveladas/portais ou assistência dedicada (proibido uso autônomo de escadas).
            </p>
          </div>
        </div>

        {/* RSET Curve + Optional SFM vs CA Comparison */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h2 className="text-sm font-semibold text-[#0A2540]">
                  Curva de Evacuação Acumulada (RSET) vs. Limite ASET
                </h2>
                <p className="text-xs text-slate-500">
                  Evacuados: {result.evacuatedCount}/{result.totalAgents} · Incapacitados (FED ≥ 1,0): {result.incapacitatedCount}
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportEvacCsv}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar Agentes CSV
              </button>
            </div>

            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-auto" role="img" aria-label="Curva de evacuação acumulada ASET e RSET">
              {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                const y = cPadT + cPlotH * (1 - f);
                return (
                  <g key={f}>
                    <line x1={cPadL} y1={y} x2={chartW - cPadR} y2={y} stroke="#E2E8F0" strokeWidth={1} />
                    <text x={cPadL - 6} y={y + 3} textAnchor="end" className="fill-slate-500 text-[10px] font-mono tabular-nums">
                      {Math.round(result.totalAgents * f)}
                    </text>
                  </g>
                );
              })}

              {/* ASET vertical marker */}
              {result.asetMinMZoneS <= maxT && (
                <g>
                  <line
                    x1={toCX(result.asetMinMZoneS)}
                    y1={cPadT}
                    x2={toCX(result.asetMinMZoneS)}
                    y2={cPadT + cPlotH}
                    stroke="#DC2626"
                    strokeDasharray="4 3"
                    strokeWidth={1.6}
                  />
                  <text
                    x={Math.min(chartW - 60, toCX(result.asetMinMZoneS) + 4)}
                    y={cPadT + 12}
                    className="fill-[#DC2626] text-[10px] font-mono font-semibold"
                  >
                    ASET={result.asetMinMZoneS.toFixed(0)}s
                  </text>
                </g>
              )}

              {/* Current playback scrubber time line */}
              {currentStep && (
                <line
                  x1={toCX(currentStep.timeS)}
                  y1={cPadT}
                  x2={toCX(currentStep.timeS)}
                  y2={cPadT + cPlotH}
                  stroke="#00B4D8"
                  strokeWidth={1.5}
                />
              )}

              <path d={evacPath} fill="none" stroke="#0A2540" strokeWidth={2.2} />
              <line x1={cPadL} y1={cPadT + cPlotH} x2={chartW - cPadR} y2={cPadT + cPlotH} stroke="#64748B" strokeWidth={1.2} />
              <line x1={cPadL} y1={cPadT} x2={cPadL} y2={cPadT + cPlotH} stroke="#64748B" strokeWidth={1.2} />

              {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                <text
                  key={f}
                  x={cPadL + cPlotW * f}
                  y={chartH - 10}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-mono tabular-nums"
                >
                  {Math.round(maxT * f)} s
                </text>
              ))}
            </svg>
          </div>

          {/* Model Comparison Box (SFM vs Cellular Automata) */}
          {comparisonResult && (
            <div className="border border-slate-200 bg-slate-50 rounded p-3 text-xs space-y-1.5">
              <div className="font-semibold text-[#0A2540]">
                Comparação Direta: Social Force vs. Cellular Automata
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 block font-sans">Ativo ({result.modelType === 'social_force' ? 'SFM' : 'CA'})</span>
                  RSET₉₅ = {result.rset95PctS} s · FED = {result.maxFedObserved.toFixed(3)}
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Alternativo ({comparisonResult.modelType === 'social_force' ? 'SFM' : 'CA'})</span>
                  RSET₉₅ = {comparisonResult.rset95PctS} s · FED = {comparisonResult.maxFedObserved.toFixed(3)}
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Diferença Δ RSET₉₅</span>
                  {(result.rset95PctS - comparisonResult.rset95PctS).toFixed(1)} s
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2D Animated Evacuation Plan View */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0A2540]">
              Animação 2D de Evacuação por Agentes, Rotas, Filas e Avanço de Fumaça
            </h3>
            <p className="text-xs font-mono tabular-nums text-slate-600">
              t = {currentStep?.timeS ?? 0} s ({((currentStep?.timeS ?? 0) / 60).toFixed(1)} min) · Evacuados: {currentStep?.evacuatedCount ?? 0} · Em fila: {currentStep?.queuedCount ?? 0} · Ativos: {currentStep?.activeCount ?? 0}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (stepIdx >= result.timeline.length - 1) setStepIdx(0);
                setPlaying((p) => !p);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0A2540] text-white rounded hover:bg-[#12365c]"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? 'Pausar' : 'Reproduzir'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setStepIdx(0);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Início
            </button>
            {([1, 2, 5] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setPlaybackSpeed(spd)}
                className={`px-2 py-1 text-xs font-mono rounded ${
                  playbackSpeed === spd
                    ? 'bg-[#00B4D8] text-[#0A2540] font-semibold'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>

        {/* Time Slider */}
        <input
          type="range"
          min={0}
          max={Math.max(0, result.timeline.length - 1)}
          value={stepIdx}
          onChange={(e) => {
            setPlaying(false);
            setStepIdx(Number(e.target.value));
          }}
          className="w-full accent-[#00B4D8]"
          aria-label="Linha do tempo da evacuação"
        />

        <svg viewBox={`0 0 ${planW} ${planH}`} className="w-full h-auto border border-slate-100 rounded bg-[#F8FAFC]">
          {/* Tunnel Bore Plan */}
          <rect x={padX} y={42} width={spanX} height={86} fill="#FFFFFF" stroke="#0A2540" strokeWidth={2} />

          {/* Smoke Front Overlay */}
          {currentStep && (
            <rect
              x={toX(currentStep.smokeFrontUpstreamM)}
              y={44}
              width={Math.max(0, toX(currentStep.smokeFrontDownstreamM) - toX(currentStep.smokeFrontUpstreamM))}
              height={82}
              fill="#64748B"
              opacity={0.28}
            />
          )}

          {/* Cross-Passages & Exits */}
          {geometry.elements
            .filter((el) => el.type === 'cross_passage' || el.type === 'emergency_exit' || el.type === 'refuge_area')
            .map((el) => (
              <g key={el.id}>
                <rect x={toX(el.chainageM) - 4} y={32} width={8} height={14} fill="#10B981" />
                <text x={toX(el.chainageM)} y={24} textAnchor="middle" className="fill-emerald-700 text-[9px] font-mono">
                  {el.chainageM}m
                </text>
              </g>
            ))}

          {/* Fire Core */}
          <circle cx={toX(scenario.fireChainageM)} cy={85} r={7} fill="#EA580C" />

          {/* Live Agents */}
          {currentStep?.agents.map((ag) => {
            if (ag.status === 'evacuated') return null;
            const cx = toX(ag.xM);
            const cy = toY(ag.yM);
            const fill =
              ag.status === 'incapacitated'
                ? '#DC2626'
                : ag.status === 'queued'
                ? '#F59E0B'
                : PROFILE_COLORS[ag.profile];
            return (
              <circle
                key={ag.id}
                cx={cx}
                cy={cy}
                r={ag.profile === 'wheelchair' ? 4.2 : 3.1}
                fill={fill}
                stroke="#FFFFFF"
                strokeWidth={0.7}
              />
            );
          })}

          <text x={padX} y={148} className="fill-slate-600 text-[10px] font-mono">0 m (Portal W)</text>
          <text x={padX + spanX} y={148} textAnchor="end" className="fill-slate-600 text-[10px] font-mono">
            {geometry.lengthM} m (Portal E)
          </text>
        </svg>

        <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <span>Adulto (#0A2540)</span>
            <span>Idoso (#6366F1)</span>
            <span>Criança (#00B4D8)</span>
            <span>PRM (#D97706)</span>
            <span>Cadeirante (#7C3AED)</span>
            <span>Brigada (#059669)</span>
            <span>Em Fila (#F59E0B)</span>
          </div>
          <div className="font-mono tabular-nums">
            Uso das saídas: {Object.entries(result.exitUsageCounts).filter(([, c]) => c > 0).map(([n, c]) => `${n}: ${c}`).join(' · ')}
          </div>
        </div>
      </div>
    </div>
  );
}
