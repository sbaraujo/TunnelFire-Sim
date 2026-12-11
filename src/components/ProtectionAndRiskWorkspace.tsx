import { AlertTriangle, Droplets, Flame, ShieldCheck, Activity } from 'lucide-react';
import type {
  DetectionSystemType,
  FffsSystemType,
  LiningType,
  ProtectionAndRiskConfig,
  ProtectionAndRiskResult,
  StructuralDesignCurve,
} from '../core/types.ts';

interface ProtectionAndRiskWorkspaceProps {
  config: ProtectionAndRiskConfig;
  onChangeConfig: (updater: (prev: ProtectionAndRiskConfig) => ProtectionAndRiskConfig) => void;
  result: ProtectionAndRiskResult;
}

export function ProtectionAndRiskWorkspace({
  config,
  onChangeConfig,
  result,
}: ProtectionAndRiskWorkspaceProps) {
  // Structural 1D thermal time-series SVG chart
  const renderStructuralChart = () => {
    const w = 520;
    const h = 210;
    const padL = 48;
    const padR = 18;
    const padT = 18;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const pts = result.structural.timeSeries;
    const maxMin = Math.max(30, pts[pts.length - 1]?.timeMin ?? 120);
    const maxTemp = Math.max(600, ...(pts.map((p) => p.gasTempC)));

    const toX = (m: number) => padL + (m / maxMin) * plotW;
    const toY = (t: number) => padT + plotH - (t / maxTemp) * plotH;

    const gasPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin)} ${toY(p.gasTempC)}`).join(' ');
    const surfPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin)} ${toY(p.surfaceTempC)}`).join(' ');
    const rebarPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin)} ${toY(p.rebarTempC)}`).join(' ');

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto border border-slate-100 rounded bg-white">
        <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#CBD5E1" />
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />
        {/* 500 C Eurocode Rebar Threshold */}
        <line
          x1={padL}
          y1={toY(500)}
          x2={w - padR}
          y2={toY(500)}
          stroke="#DC2626"
          strokeDasharray="4 4"
          strokeWidth={1}
        />
        <text x={w - padR - 4} y={toY(500) - 4} textAnchor="end" className="fill-rose-700 text-[9px] font-mono">
          500 °C Armadura (EN 1992-1-2)
        </text>
        <path d={gasPath} fill="none" stroke="#EA580C" strokeWidth={1.6} strokeDasharray="3 3" />
        <path d={surfPath} fill="none" stroke="#0A2540" strokeWidth={2} />
        <path d={rebarPath} fill="none" stroke="#0086A8" strokeWidth={2.2} />
        <text x={padL + 6} y={padT + 12} className="fill-[#0A2540] text-[10px] font-mono">
          Gás ({config.structural.designCurve}) · Superfície · Armadura ({config.structural.rebarCoverMm} mm)
        </text>
        <text x={padL} y={h - 6} className="fill-slate-500 text-[9px] font-mono">0 min</text>
        <text x={w - padR} y={h - 6} textAnchor="end" className="fill-slate-500 text-[9px] font-mono">
          {maxMin} min
        </text>
      </svg>
    );
  };

  // QRA Log-Log F-N Curve SVG Chart
  const renderFnCurve = () => {
    const w = 520;
    const h = 230;
    const padL = 56;
    const padR = 20;
    const padT = 20;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const minLogN = 0; // 10^0 = 1
    const maxLogN = 2; // 10^2 = 100
    const minLogF = -7; // 10^-7 / yr
    const maxLogF = -1; // 10^-1 / yr

    const toX = (n: number) => {
      const logN = Math.log10(Math.max(1, n));
      return padL + ((logN - minLogN) / (maxLogN - minLogN)) * plotW;
    };
    const toY = (f: number) => {
      const clamped = Math.max(1e-7, Math.min(1e-1, f));
      const logF = Math.log10(clamped);
      return padT + plotH - ((logF - minLogF) / (maxLogF - minLogF)) * plotH;
    };

    const pts = result.qra.fnCurve;
    const upperPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.nFatalities)} ${toY(p.alarpUpperLimit)}`)
      .join(' ');
    const lowerPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.nFatalities)} ${toY(p.alarpLowerLimit)}`)
      .join(' ');
    const tunnelPath = pts
      .filter((p) => p.cumulativeFrequency > 0)
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.nFatalities)} ${toY(p.cumulativeFrequency)}`)
      .join(' ');

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto border border-slate-100 rounded bg-white">
        <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#CBD5E1" />
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />

        {/* Log grid lines for F */}
        {[-2, -4, -6].map((exp) => (
          <g key={exp}>
            <line
              x1={padL}
              y1={toY(Math.pow(10, exp))}
              x2={w - padR}
              y2={toY(Math.pow(10, exp))}
              stroke="#F1F5F9"
            />
            <text x={padL - 5} y={toY(Math.pow(10, exp)) + 3} textAnchor="end" className="fill-slate-500 text-[9px] font-mono">
              10^{exp}
            </text>
          </g>
        ))}

        <path d={upperPath} fill="none" stroke="#DC2626" strokeWidth={1.6} strokeDasharray="4 4" />
        <path d={lowerPath} fill="none" stroke="#10B981" strokeWidth={1.6} strokeDasharray="4 4" />
        {tunnelPath && <path d={tunnelPath} fill="none" stroke="#0A2540" strokeWidth={2.5} />}

        {pts.map((p) =>
          p.cumulativeFrequency > 0 ? (
            <circle
              key={p.nFatalities}
              cx={toX(p.nFatalities)}
              cy={toY(p.cumulativeFrequency)}
              r={3.5}
              fill="#00B4D8"
              stroke="#0A2540"
              strokeWidth={1}
            />
          ) : null
        )}

        <text x={padL + 6} y={padT + 12} className="fill-[#0A2540] text-[10px] font-mono">
          Curva F-N (Log-Log): Projeto (azul-marinho) vs. Limite Superior/Inferior ALARP
        </text>
        <text x={toX(1)} y={h - 6} textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">N=1</text>
        <text x={toX(10)} y={h - 6} textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">N=10</text>
        <text x={toX(50)} y={h - 6} textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">N=50</text>
      </svg>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">FFFS · Demanda / HRR Efetivo</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.fffs.waterFlowLMin.toLocaleString('pt-BR')} <span className="text-xs font-normal text-slate-500">L/min</span>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 mt-1">
            HRR est. pós-supressão: {result.fffs.effectiveSuppressedHrrMw} MW ({result.fffs.provenance})
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Detecção / Alarme (Alpert)</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.detection.estimatedDetectionTimeS} <span className="text-xs font-normal text-slate-500">s</span>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 mt-1">
            HRR no alarme: {result.detection.hrrAtDetectionMw} MW · Calculado
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Estrutural · Armadura / Spalling</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.structural.maxRebarTempC} <span className="text-xs font-normal text-slate-500">°C</span>
          </div>
          <div
            className={`text-xs font-semibold mt-1 ${
              result.structural.spallingRisk === 'HIGH'
                ? 'text-rose-700'
                : result.structural.spallingRisk === 'MODERATE'
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          >
            Risco Spalling: {result.structural.spallingRisk}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">QRA · Risco Social (PLL / F-N)</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.qra.potentialLossOfLifeYear.toExponential(2)} <span className="text-xs font-normal text-slate-500">fat/ano</span>
          </div>
          <div
            className={`text-xs font-semibold mt-1 ${
              result.qra.riskClassification === 'UNACCEPTABLE'
                ? 'text-rose-700'
                : result.qra.riskClassification === 'ALARP'
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          >
            Classe: {result.qra.riskClassification} ({result.qra.provenance})
          </div>
        </div>
      </div>

      {/* Row 1: FFFS + Detection + Redundancy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex items-center gap-2">
            <Droplets className="w-4 h-4 text-[#0086A8]" />
            <h2 className="text-sm font-semibold text-[#0A2540]">Supressão Fixa (FFFS) e Detecção</h2>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="block text-slate-600 mb-1">Sistema FFFS</label>
              <select
                value={config.fffs.systemType}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    fffs: { ...p.fffs, systemType: e.target.value as FffsSystemType },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2.5 py-1.5"
              >
                <option value="none">Sem FFFS (Apenas Hidrantes)</option>
                <option value="deluge_sprinkler">Dilúvio Aberto (Deluge Sprinkler)</option>
                <option value="high_pressure_water_mist">Water Mist Alta Pressão</option>
                <option value="cafs_foam">Espuma / CAFS</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-slate-600 mb-1">Densidade (mm/min)</label>
                <input
                  type="number"
                  min={2}
                  max={25}
                  step={0.5}
                  value={config.fffs.designDensityMmMin}
                  onChange={(e) =>
                    onChangeConfig((p) => ({
                      ...p,
                      fffs: { ...p.fffs, designDensityMmMin: Number(e.target.value) || 10 },
                    }))
                  }
                  className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Ativação (s)</label>
                <input
                  type="number"
                  min={30}
                  max={600}
                  step={15}
                  value={config.fffs.activationTimeS}
                  onChange={(e) =>
                    onChangeConfig((p) => ({
                      ...p,
                      fffs: { ...p.fffs, activationTimeS: Number(e.target.value) || 120 },
                    }))
                  }
                  className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded space-y-1">
              <div className="font-mono tabular-nums font-semibold text-[#0A2540]">
                Reservatório ({config.fffs.durationMin} min): {result.fffs.reservoirVolumeM3} m³ · Redução HRR est.: {result.fffs.estimatedHrrReductionPct}%
              </div>
              <div className="text-[11px] text-slate-600">{result.fffs.destratificationRiskNote}</div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <label className="block text-slate-600 mb-1">Tecnologia de Detecção</label>
              <select
                value={config.detection.systemType}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    detection: { ...p.detection, systemType: e.target.value as DetectionSystemType },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2.5 py-1.5"
              >
                <option value="linear_heat_fiber">Cabo Sensor Térmico Linear (Fibra Óptica)</option>
                <option value="video_flame_smoke">Detecção por Vídeo (CCTV IA Local)</option>
                <option value="aspirating_smoke">Aspiração de Fumaça (ASD)</option>
                <option value="spot_heat_beam">Detectores Pontuais / Feixe Óptico</option>
              </select>
            </div>
          </div>
        </div>

        {/* Structural Fire 1D Finite-Difference Conduction */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-orange-600" />
              <h2 className="text-sm font-semibold text-[#0A2540]">
                Resistência Estrutural ao Fogo (Condução Térmica 1D · EN 1992-1-2)
              </h2>
            </div>
            <span className="font-mono tabular-nums text-slate-500">
              Máx. Superfície: {result.structural.maxSurfaceTempC} °C · Máx. Armadura: {result.structural.maxRebarTempC} °C
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-slate-600 mb-1">Revestimento</label>
              <select
                value={config.structural.liningType}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    structural: { ...p.structural, liningType: e.target.value as LiningType },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2 py-1"
              >
                <option value="reinforced_concrete_standard">Concreto Armado Comum</option>
                <option value="pp_fiber_concrete">Concreto com Fibras PP</option>
                <option value="fire_protection_board">Placa Passiva Corta-Fogo</option>
                <option value="cast_iron_segment">Aduela Ferro Fundido</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Curva Térmica</label>
              <select
                value={config.structural.designCurve}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    structural: { ...p.structural, designCurve: e.target.value as StructuralDesignCurve },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2 py-1"
              >
                <option value="RWS">RWS (1350 °C)</option>
                <option value="HC_INC">HC_inc (1300 °C)</option>
                <option value="HC">HC (1100 °C)</option>
                <option value="ISO_834">ISO 834</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Cobrimento (mm)</label>
              <input
                type="number"
                min={20}
                max={120}
                step={5}
                value={config.structural.rebarCoverMm}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    structural: { ...p.structural, rebarCoverMm: Number(e.target.value) || 50 },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Exposição (min)</label>
              <input
                type="number"
                min={30}
                max={240}
                step={15}
                value={config.structural.exposureDurationMin}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    structural: { ...p.structural, exposureDurationMin: Number(e.target.value) || 120 },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
              />
            </div>
          </div>

          {renderStructuralChart()}

          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-700">
            <strong>Diagnóstico de Spalling:</strong> {result.structural.spallingReason}
          </div>
        </div>
      </div>

      {/* Row 2: Redundancy & QRA F-N Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0086A8]" />
            <h2 className="text-sm font-semibold text-[#0A2540]">
              Redundância, Falhas (SPOF) e Tráfego QRA
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-slate-600 mb-1">Ventiladores Instalados</label>
              <input
                type="number"
                min={1}
                max={60}
                value={config.redundancy.totalJetFansInstalled}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    redundancy: { ...p.redundancy, totalJetFansInstalled: Number(e.target.value) || 8 },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Requeridos p/ Vc</label>
              <input
                type="number"
                min={1}
                max={60}
                value={config.redundancy.fansRequiredNormal}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    redundancy: { ...p.redundancy, fansRequiredNormal: Number(e.target.value) || 6 },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">TMDA (veíc/dia)</label>
              <input
                type="number"
                min={500}
                max={150000}
                step={1000}
                value={config.qra.aadtVehiclesDay}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    qra: { ...p.qra, aadtVehiclesDay: Number(e.target.value) || 20000 },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">% Pesados (HGV)</label>
              <input
                type="number"
                min={0}
                max={60}
                value={config.qra.hgvSharePct}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    qra: { ...p.qra, hgvSharePct: Number(e.target.value) || 15 },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.redundancy.dualPowerSupply}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    redundancy: { ...p.redundancy, dualPowerSupply: e.target.checked },
                  }))
                }
              />
              <span>Dupla alimentação elétrica (Subestações independentes)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.redundancy.upsGeneratorBackup}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    redundancy: { ...p.redundancy, upsGeneratorBackup: e.target.checked },
                  }))
                }
              />
              <span>Gerador / UPS dedicado à segurança</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.redundancy.pressurizedCrossPassages}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    redundancy: { ...p.redundancy, pressurizedCrossPassages: e.target.checked },
                  }))
                }
              />
              <span>Pressurização diferencial em saídas</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.qra.dangerousGoodsAllowed}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    qra: { ...p.qra, dangerousGoodsAllowed: e.target.checked },
                  }))
                }
              />
              <span>Permite tráfego de cargas perigosas (ADR/MOPP)</span>
            </label>
          </div>

          <div className="border border-slate-200 rounded p-2.5 space-y-1">
            <div className="font-mono tabular-nums font-semibold text-[#0A2540]">
              Disponib. Ventilação: {result.redundancy.ventilationAvailabilityPct}% ({result.redundancy.kOutOfNStatus})
            </div>
            {result.redundancy.singlePointsOfFailure.length === 0 ? (
              <div className="text-emerald-700">● Nenhum ponto único de falha (SPOF) identificado.</div>
            ) : (
              result.redundancy.singlePointsOfFailure.map((spof, idx) => (
                <div key={idx} className="flex items-start gap-1 text-amber-700">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{spof}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#0086A8]" />
              <h2 className="text-sm font-semibold text-[#0A2540]">
                Análise Quantitativa de Risco (QRA · Árvore de Eventos &amp; Curva F-N)
              </h2>
            </div>
            <span className="font-mono tabular-nums text-slate-500">
              Frequência Base: {result.qra.baseAnnualFireFrequency} inc./ano · PLL: {result.qra.potentialLossOfLifeYear.toExponential(2)} fat/ano
            </span>
          </div>

          {renderFnCurve()}

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 text-left font-sans text-slate-500">
                  <th className="py-1.5 pr-2">Ramo da Árvore de Eventos</th>
                  <th className="py-1.5 pr-2 text-right">Frequência (1/ano)</th>
                  <th className="py-1.5 text-right">Fatalidades Est. (N)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.qra.eventTreeBranches.map((b) => (
                  <tr key={b.id}>
                    <td className="py-1.5 pr-2 font-sans text-[#0A2540]">{b.label}</td>
                    <td className="py-1.5 pr-2 text-right">{b.annualFrequency.toExponential(2)}</td>
                    <td className="py-1.5 text-right font-semibold">{b.estimatedFatalitiesN}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
