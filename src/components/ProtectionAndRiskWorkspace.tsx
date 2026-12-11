import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Droplets,
  FileText,
  Flame,
  ShieldCheck,
} from 'lucide-react';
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
  onExportDocx?: () => Promise<void> | void;
}

export function ProtectionAndRiskWorkspace({
  config,
  onChangeConfig,
  result,
  onExportDocx,
}: ProtectionAndRiskWorkspaceProps) {
  const [exportingDocx, setExportingDocx] = useState(false);

  const handleDocxClick = async () => {
    if (!onExportDocx) return;
    setExportingDocx(true);
    try {
      await onExportDocx();
    } finally {
      setExportingDocx(false);
    }
  };

  const handleExportQraCsv = () => {
    const fnHeader = 'N_Fatalities,F_Mitigated_Yr,F_Baseline_Yr,ALARP_Upper_Yr,ALARP_Lower_Yr';
    const fnRows = result.qra.fnCurve.map((pt) =>
      [
        pt.nFatalities,
        pt.cumulativeFrequency,
        pt.baselineFrequency,
        pt.alarpUpperLimit,
        pt.alarpLowerLimit,
      ].join(',')
    );
    const csv = [fnHeader, ...fnRows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `QRA_Curva_FN_NFPA502.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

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
    const maxTemp = Math.max(600, ...pts.map((p) => p.gasTempC));

    const toX = (m: number) => padL + (m / maxMin) * plotW;
    const toY = (t: number) => padT + plotH - (t / maxTemp) * plotH;

    const gasPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin)} ${toY(p.gasTempC)}`).join(' ');
    const surfPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin)} ${toY(p.surfaceTempC)}`).join(' ');
    const rebarPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin)} ${toY(p.rebarTempC)}`).join(' ');

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto border border-slate-100 rounded bg-white">
        <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#CBD5E1" />
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />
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

  // Detailed QRA Log-Log F-N Curve SVG Chart (Mitigated vs Unmitigated Baseline + ALARP zones)
  const renderDetailedFnCurve = () => {
    const w = 640;
    const h = 290;
    const padL = 62;
    const padR = 24;
    const padT = 26;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const minLogN = 0; // N = 1
    const maxLogN = 2; // N = 100
    const minLogF = -8; // 10^-8 / yr
    const maxLogF = -1; // 10^-1 / yr

    const toX = (n: number) => {
      const logN = Math.log10(Math.max(1, Math.min(100, n)));
      return padL + ((logN - minLogN) / (maxLogN - minLogN)) * plotW;
    };
    const toY = (f: number) => {
      const clamped = Math.max(1e-8, Math.min(1e-1, f));
      const logF = Math.log10(clamped);
      return padT + plotH - ((logF - minLogF) / (maxLogF - minLogF)) * plotH;
    };

    const pts = result.qra.fnCurve;
    const upperPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.nFatalities).toFixed(1)} ${toY(p.alarpUpperLimit).toFixed(1)}`)
      .join(' ');
    const lowerPath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.nFatalities).toFixed(1)} ${toY(p.alarpLowerLimit).toFixed(1)}`)
      .join(' ');

    // Shaded ALARP band polygon between upper and lower lines
    const alarpBandPoints = [
      ...pts.map((p) => `${toX(p.nFatalities).toFixed(1)},${toY(p.alarpUpperLimit).toFixed(1)}`),
      ...[...pts].reverse().map((p) => `${toX(p.nFatalities).toFixed(1)},${toY(p.alarpLowerLimit).toFixed(1)}`),
    ].join(' ');

    // Shaded Unacceptable zone polygon above ALARP upper line
    const unaccBandPoints = [
      `${toX(1).toFixed(1)},${padT}`,
      `${toX(100).toFixed(1)},${padT}`,
      ...[...pts].reverse().map((p) => `${toX(p.nFatalities).toFixed(1)},${toY(p.alarpUpperLimit).toFixed(1)}`),
    ].join(' ');

    const baselinePath = pts
      .filter((p) => p.baselineFrequency > 0)
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.nFatalities).toFixed(1)} ${toY(p.baselineFrequency).toFixed(1)}`)
      .join(' ');

    const mitigatedPath = pts
      .filter((p) => p.cumulativeFrequency > 0)
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.nFatalities).toFixed(1)} ${toY(p.cumulativeFrequency).toFixed(1)}`)
      .join(' ');

    const xTicks = [1, 2, 5, 10, 20, 50, 100];
    const yExps = [-2, -3, -4, -5, -6, -7];

    return (
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto border border-slate-100 rounded bg-white"
        role="img"
        aria-label="Curva F-N detalhada em escala log-log comparando cenário mitigado, referência sem mitigação e faixas ALARP"
      >
        {/* Risk Zone Fills */}
        <polygon points={unaccBandPoints} fill="#DC2626" opacity={0.07} />
        <polygon points={alarpBandPoints} fill="#F59E0B" opacity={0.09} />

        {/* Log Grid X & Y */}
        {yExps.map((exp) => (
          <g key={exp}>
            <line
              x1={padL}
              y1={toY(Math.pow(10, exp))}
              x2={w - padR}
              y2={toY(Math.pow(10, exp))}
              stroke="#E2E8F0"
              strokeWidth={0.8}
            />
            <text
              x={padL - 6}
              y={toY(Math.pow(10, exp)) + 3}
              textAnchor="end"
              className="fill-slate-500 text-[9px] font-mono"
            >
              10^{exp}
            </text>
          </g>
        ))}

        {xTicks.map((n) => (
          <g key={n}>
            <line
              x1={toX(n)}
              y1={padT}
              x2={toX(n)}
              y2={padT + plotH}
              stroke="#E2E8F0"
              strokeWidth={0.8}
            />
            <text
              x={toX(n)}
              y={padT + plotH + 14}
              textAnchor="middle"
              className="fill-slate-500 text-[9px] font-mono"
            >
              {n}
            </text>
          </g>
        ))}

        {/* Axes */}
        <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#94A3B8" strokeWidth={1.2} />
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#94A3B8" strokeWidth={1.2} />

        {/* ALARP Boundary Curves */}
        <path d={upperPath} fill="none" stroke="#DC2626" strokeWidth={1.6} strokeDasharray="5 4" />
        <path d={lowerPath} fill="none" stroke="#10B981" strokeWidth={1.6} strokeDasharray="5 4" />

        {/* Baseline Unmitigated vs Mitigated Curves */}
        {baselinePath && (
          <path d={baselinePath} fill="none" stroke="#64748B" strokeWidth={1.8} strokeDasharray="3 3" />
        )}
        {mitigatedPath && (
          <path d={mitigatedPath} fill="none" stroke="#0A2540" strokeWidth={2.6} />
        )}

        {pts.map((p) =>
          p.cumulativeFrequency > 0 ? (
            <circle
              key={p.nFatalities}
              cx={toX(p.nFatalities)}
              cy={toY(p.cumulativeFrequency)}
              r={3.5}
              fill="#00B4D8"
              stroke="#0A2540"
              strokeWidth={1.1}
            />
          ) : null
        )}

        <text x={padL + 6} y={padT - 8} className="fill-[#0A2540] text-[10px] font-mono font-semibold">
          Curva F-N Log-Log: Projeto Mitigado (sólido) · Sem Mitigação (cinza) · Faixa ALARP (vermelho/verde)
        </text>
        <text x={w - padR - 4} y={padT + 14} textAnchor="end" className="fill-rose-700 text-[9px] font-mono font-semibold">
          INACEITÁVEL
        </text>
        <text x={w - padR - 4} y={padT + plotH - 8} textAnchor="end" className="fill-emerald-700 text-[9px] font-mono font-semibold">
          AMPLAMENTE ACEITÁVEL
        </text>
        <text x={padL + plotW / 2} y={h - 4} textAnchor="middle" className="fill-slate-600 text-[9.5px] font-mono">
          Número de Fatalidades (N ≥ n)
        </text>
      </svg>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">FFFS · Demanda / HRR Efetivo</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.fffs.waterFlowLMin.toLocaleString('pt-BR')}{' '}
            <span className="text-xs font-normal text-slate-500">L/min</span>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 mt-1">
            HRR pós-FFFS: {result.fffs.effectiveSuppressedHrrMw} MW ({result.fffs.provenance})
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Detecção / Alarme (Alpert)</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.detection.estimatedDetectionTimeS}{' '}
            <span className="text-xs font-normal text-slate-500">s</span>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 mt-1">
            HRR no alarme: {result.detection.hrrAtDetectionMw} MW · Calculado
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Estrutural · Armadura / Spalling</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.structural.maxRebarTempC}{' '}
            <span className="text-xs font-normal text-slate-500">°C</span>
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
          <div className="text-xs text-slate-500">QRA · PLL &amp; Redução de Risco</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            {result.qra.potentialLossOfLifeYear.toExponential(2)}{' '}
            <span className="text-xs font-normal text-slate-500">fat/ano</span>
          </div>
          <div className="text-xs font-mono tabular-nums text-emerald-700 font-semibold mt-1">
            -{result.qra.riskReductionPct}% vs. base · {result.qra.riskClassification}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Conformidade NFPA 502</div>
          <div className="text-xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
            Categoria {result.qra.nfpa502Category}
          </div>
          <div
            className={`text-xs font-semibold mt-1 ${
              result.qra.nfpa502ComplianceStatus === 'NON_COMPLIANT'
                ? 'text-rose-700'
                : result.qra.nfpa502ComplianceStatus === 'CONDITIONAL_ALARP'
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          >
            {result.qra.nfpa502ComplianceStatus === 'COMPLIANT'
              ? '● Conforme NFPA 502'
              : result.qra.nfpa502ComplianceStatus === 'CONDITIONAL_ALARP'
              ? '▲ Condicional / ALARP'
              : '✖ Não Conforme'}
          </div>
        </div>
      </div>

      {/* Row 1: FFFS + Detection + Structural 1D */}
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

      {/* Row 2: Redundancy & Detailed QRA F-N Curve */}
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
            <div>
              <label className="block text-slate-600 mb-1">Congestionamento (h/dia)</label>
              <input
                type="number"
                min={0.5}
                max={12}
                step={0.5}
                value={config.qra.congestionHoursDay}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    qra: { ...p.qra, congestionHoursDay: Number(e.target.value) || 2 },
                  }))
                }
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Ocupação Ônibus (pax)</label>
              <input
                type="number"
                min={10}
                max={80}
                value={config.qra.peakOccupancyPerBus}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    qra: { ...p.qra, peakOccupancyPerBus: Number(e.target.value) || 40 },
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

        {/* Detailed QRA F-N Curve + Metrics */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#0086A8]" />
                <h2 className="text-sm font-semibold text-[#0A2540]">
                  Risco Quantitativo Detalhado (QRA · Curva F-N Mitigada vs. Base)
                </h2>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                Freq. Base: {result.qra.baseAnnualFireFrequency} inc./ano · PLL: {result.qra.potentialLossOfLifeYear.toExponential(2)} fat/ano · Risco Ind.: {result.qra.individualRiskPer100MVehKm} fat / 10⁸ veíc·km
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportQraCsv}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV F-N
              </button>
              {onExportDocx && (
                <button
                  type="button"
                  onClick={handleDocxClick}
                  disabled={exportingDocx}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0086A8] text-white rounded hover:bg-[#007391] disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {exportingDocx ? 'Gerando...' : 'Exportar Relatório DOCX'}
                </button>
              )}
            </div>
          </div>

          {renderDetailedFnCurve()}

          {/* Detailed 12-Bin F-N Numeric Table */}
          <div className="overflow-x-auto max-h-48">
            <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 text-left font-sans text-slate-500">
                  <th className="py-1.5 pr-2">N ≥</th>
                  <th className="py-1.5 pr-2 text-right">F Mitigada (1/ano)</th>
                  <th className="py-1.5 pr-2 text-right">F Sem Mitigação (1/ano)</th>
                  <th className="py-1.5 pr-2 text-right">ALARP Sup.</th>
                  <th className="py-1.5 text-right">ALARP Inf.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.qra.fnCurve.map((pt) => (
                  <tr key={pt.nFatalities} className="hover:bg-slate-50">
                    <td className="py-1 pr-2 font-semibold text-[#0A2540]">N ≥ {pt.nFatalities}</td>
                    <td className="py-1 pr-2 text-right font-semibold">
                      {pt.cumulativeFrequency.toExponential(2)}
                    </td>
                    <td className="py-1 pr-2 text-right text-slate-500">
                      {pt.baselineFrequency.toExponential(2)}
                    </td>
                    <td className="py-1 pr-2 text-right text-rose-700">
                      {pt.alarpUpperLimit.toExponential(2)}
                    </td>
                    <td className="py-1 text-right text-emerald-700">
                      {pt.alarpLowerLimit.toExponential(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Row 3: 10-Branch Event Tree & NFPA 502 Compliance Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <h3 className="text-sm font-semibold text-[#0A2540]">
            Árvore de Eventos Completa (10 Ramos · Contribuição de Fatalidades / PLL)
          </h3>
          <div className="overflow-x-auto max-h-72">
            <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 text-left font-sans text-slate-500">
                  <th className="py-1.5 pr-2">Cenário / Ramo</th>
                  <th className="py-1.5 pr-2 text-right">Freq. (1/ano)</th>
                  <th className="py-1.5 pr-2 text-right">N Est.</th>
                  <th className="py-1.5 text-right">% PLL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.qra.eventTreeBranches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-1.5 pr-2 font-sans">
                      <div className="font-medium text-[#0A2540]">{b.label}</div>
                      <div className="text-[10px] text-slate-500">{b.vehicleClass} · {b.mitigationState}</div>
                    </td>
                    <td className="py-1.5 pr-2 text-right">{b.annualFrequency.toExponential(2)}</td>
                    <td className="py-1.5 pr-2 text-right font-semibold">{b.estimatedFatalitiesN}</td>
                    <td className="py-1.5 text-right font-semibold text-[#0086A8]">{b.pllSharePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#0086A8]" />
              <h3 className="text-sm font-semibold text-[#0A2540]">
                Auditoria de Conformidade NFPA 502 (Categoria {result.qra.nfpa502Category})
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">{result.qra.nfpa502CategoryRationale}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-1.5 pr-2 font-medium">Requisito / Cláusula</th>
                  <th className="py-1.5 pr-2 font-medium">Medido vs. Critério</th>
                  <th className="py-1.5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.qra.nfpa502Checks.map((chk) => (
                  <tr key={chk.id} className="hover:bg-slate-50">
                    <td className="py-1.5 pr-2">
                      <div className="font-semibold text-[#0A2540]">{chk.clause}</div>
                      <div className="text-slate-600">{chk.requirement}</div>
                      <div className="text-[10px] text-slate-500">{chk.mitigation}</div>
                    </td>
                    <td className="py-1.5 pr-2 font-mono tabular-nums text-slate-700">
                      <div>{chk.measuredValue}</div>
                      <div className="text-[10px] text-slate-500">Alvo: {chk.targetCriterion}</div>
                    </td>
                    <td className="py-1.5 text-right font-semibold whitespace-nowrap">
                      <span
                        className={
                          chk.status === 'PASS'
                            ? 'text-emerald-700'
                            : chk.status === 'WARNING'
                            ? 'text-amber-700'
                            : 'text-rose-700'
                        }
                      >
                        {chk.status === 'PASS' ? '● CONFORME' : chk.status === 'WARNING' ? '▲ ALERTA' : '✖ NÃO CONF.'}
                      </span>
                    </td>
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
