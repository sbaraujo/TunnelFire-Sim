import { useState } from 'react';
import type {
  FireCurveSummary,
  VentilationAnalysisResult,
} from '../core/types.ts';

interface ScientificChartsProps {
  fireCurve: FireCurveSummary;
  ventilation: VentilationAnalysisResult;
}

export function ScientificCharts({ fireCurve, ventilation }: ScientificChartsProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [chartMode, setChartMode] = useState<'hrr' | 'thermal'>('hrr');

  const pts = fireCurve.points;
  const w = 680;
  const h = 270;
  const padL = 56;
  const padR = 24;
  const padT = 24;
  const padB = 42;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxTimeMin = Math.max(1, pts[pts.length - 1]?.timeMin ?? 60);
  const maxHrr = Math.max(5, ...pts.map((p) => p.hrrMw)) * 1.12;
  const maxTemp = 1450;

  const toX = (tMin: number) => padL + (tMin / maxTimeMin) * plotW;
  const toYHrr = (mw: number) => padT + plotH - (mw / maxHrr) * plotH;
  const toYTemp = (c: number) => padT + plotH - (c / maxTemp) * plotH;

  const hrrPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin).toFixed(1)} ${toYHrr(p.hrrMw).toFixed(1)}`)
    .join(' ');

  const convPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin).toFixed(1)} ${toYHrr(p.convectiveMw).toFixed(1)}`)
    .join(' ');

  const rwsPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin).toFixed(1)} ${toYTemp(p.rwsTempC).toFixed(1)}`)
    .join(' ');

  const hcPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timeMin).toFixed(1)} ${toYTemp(p.hcTempC).toFixed(1)}`)
    .join(' ');

  const activePoint = hoverIdx !== null ? pts[hoverIdx] : pts[Math.floor(pts.length * 0.35)] ?? pts[0];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * w;
    const clampedX = Math.max(padL, Math.min(w - padR, relX));
    const targetMin = ((clampedX - padL) / plotW) * maxTimeMin;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const diff = Math.abs(pts[i].timeMin - targetMin);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    setHoverIdx(bestIdx);
  };

  // Critical Velocity Comparison Bar Chart scale
  const maxVc = Math.max(
    4.5,
    ventilation.imposedVelocityMs * 1.15,
    ...ventilation.correlations.map((c) => c.criticalVelocityMs * 1.15)
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Time-Series Chart: HRR or RWS/HC */}
      <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0A2540]">
              {chartMode === 'hrr'
                ? 'Curva de Liberação de Calor — HRR (t² + Platô + Decaimento)'
                : 'Curvas Térmicas Estruturais de Referência (RWS vs. Eurocode HC)'}
            </h3>
            <p className="text-xs text-slate-500">
              {chartMode === 'hrr'
                ? `Energia total integrada: ${fireCurve.totalEnergyGj} GJ · Tempo ao pico: ${(fireCurve.timeToPeakS / 60).toFixed(1)} min · Calculado`
                : 'Exposição térmica nominal em túneis rodoviários conforme NFPA 502 e EN 1991-1-2'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setChartMode('hrr')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'hrr'
                  ? 'bg-white text-[#0A2540] shadow-xs'
                  : 'text-slate-600 hover:text-[#0A2540]'
              }`}
            >
              Curva HRR (MW)
            </button>
            <button
              type="button"
              onClick={() => setChartMode('thermal')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'thermal'
                  ? 'bg-white text-[#0A2540] shadow-xs'
                  : 'text-slate-600 hover:text-[#0A2540]'
              }`}
            >
              RWS / HC (°C)
            </button>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full h-auto cursor-crosshair select-none"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label="Gráfico de série temporal de incêndio"
        >
          {/* Horizontal grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padT + plotH * (1 - frac);
            const val = chartMode === 'hrr' ? maxHrr * frac : maxTemp * frac;
            return (
              <g key={frac}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#E2E8F0" strokeWidth={1} />
                <text x={padL - 8} y={y + 3} textAnchor="end" className="fill-slate-500 text-[10px] font-mono tabular-nums">
                  {val.toFixed(0)}
                </text>
              </g>
            );
          })}

          {/* Vertical time grid */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const x = padL + plotW * frac;
            const tVal = maxTimeMin * frac;
            return (
              <g key={frac}>
                <line x1={x} y1={padT} x2={x} y2={padT + plotH} stroke="#F1F5F9" strokeWidth={1} />
                <text x={x} y={h - 16} textAnchor="middle" className="fill-slate-500 text-[10px] font-mono tabular-nums">
                  {tVal.toFixed(0)} min
                </text>
              </g>
            );
          })}

          {/* Axes */}
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#64748B" strokeWidth={1.2} />
          <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#64748B" strokeWidth={1.2} />
          <text x={14} y={padT + plotH / 2} transform={`rotate(-90 14 ${padT + plotH / 2})`} textAnchor="middle" className="fill-slate-600 text-[10px] font-mono">
            {chartMode === 'hrr' ? 'HRR (MW)' : 'Temperatura (°C)'}
          </text>

          {chartMode === 'hrr' ? (
            <>
              <path d={hrrPath} fill="none" stroke="#0A2540" strokeWidth={2.2} />
              <path d={convPath} fill="none" stroke="#00B4D8" strokeWidth={1.8} strokeDasharray="5 3" />
            </>
          ) : (
            <>
              <path d={rwsPath} fill="none" stroke="#DC2626" strokeWidth={2.2} />
              <path d={hcPath} fill="none" stroke="#00B4D8" strokeWidth={2.0} strokeDasharray="5 3" />
            </>
          )}

          {/* Crosshair Marker */}
          {activePoint && (
            <>
              <line
                x1={toX(activePoint.timeMin)}
                y1={padT}
                x2={toX(activePoint.timeMin)}
                y2={padT + plotH}
                stroke="#94A3B8"
                strokeDasharray="3 3"
                strokeWidth={1}
              />
              <circle
                cx={toX(activePoint.timeMin)}
                cy={
                  chartMode === 'hrr'
                    ? toYHrr(activePoint.hrrMw)
                    : toYTemp(activePoint.rwsTempC)
                }
                r={4}
                fill={chartMode === 'hrr' ? '#0A2540' : '#DC2626'}
              />
            </>
          )}
        </svg>

        {/* Crosshair Readout Strip */}
        {activePoint && (
          <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums text-slate-600">
            {chartMode === 'hrr' ? (
              <>
                <span>t = {activePoint.timeMin.toFixed(1)} min</span>
                <span className="text-[#0A2540] font-semibold">HRR = {activePoint.hrrMw.toFixed(2)} MW</span>
                <span className="text-[#0086A8]">Q_conv = {activePoint.convectiveMw.toFixed(2)} MW</span>
                <span>CO = {activePoint.coRateKgS.toFixed(3)} kg/s</span>
                <span>Fuligem = {activePoint.sootRateKgS.toFixed(3)} kg/s</span>
              </>
            ) : (
              <>
                <span>t = {activePoint.timeMin.toFixed(1)} min</span>
                <span className="text-[#DC2626] font-semibold">RWS = {activePoint.rwsTempC.toFixed(0)} °C</span>
                <span className="text-[#0086A8] font-semibold">HC (EN 1991-1-2) = {activePoint.hcTempC.toFixed(0)} °C</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Critical Velocity Correlation Comparison */}
      <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between">
        <div>
          <div className="flex items-baseline justify-between mb-1">
            <h3 className="text-sm font-semibold text-[#0A2540]">
              Comparativo de Velocidade Crítica (Vc)
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              V_imp = {ventilation.imposedVelocityMs.toFixed(2)} m/s
            </span>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Comparação multi-método com verificação de domínio de validade e fator Kg = {ventilation.gradeFactorKg.toFixed(3)}
          </p>

          <div className="space-y-3.5">
            {ventilation.correlations.map((c) => {
              const pct = Math.min(100, (c.criticalVelocityMs / maxVc) * 100);
              const impPct = Math.min(100, (ventilation.imposedVelocityMs / maxVc) * 100);
              const barColor =
                c.validity === 'OUT_OF_DOMAIN'
                  ? 'bg-rose-500/80'
                  : c.validity === 'CAUTION'
                  ? 'bg-amber-500'
                  : 'bg-[#0A2540]';

              return (
                <div key={c.methodId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#0A2540]">{c.methodName}</span>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span
                        className={
                          c.validity === 'OUT_OF_DOMAIN'
                            ? 'text-rose-700'
                            : c.validity === 'CAUTION'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }
                      >
                        {c.validity === 'OUT_OF_DOMAIN'
                          ? '✖ Fora do Domínio'
                          : c.validity === 'CAUTION'
                          ? '▲ Cautela'
                          : '● Válido'}
                      </span>
                      <span className="font-semibold text-[#0A2540]">
                        {c.criticalVelocityMs.toFixed(2)} m/s
                      </span>
                    </div>
                  </div>
                  <div className="relative h-3 bg-slate-100 rounded overflow-hidden">
                    <div
                      className={`h-full ${barColor} transition-all duration-200`}
                      style={{ width: `${pct}%` }}
                    />
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-[#00B4D8]"
                      style={{ left: `${impPct}%` }}
                      title={`Velocidade imposta: ${ventilation.imposedVelocityMs} m/s`}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">{c.validityMessage}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-slate-500">Linha ciano vertical = V_imp ({ventilation.imposedVelocityMs.toFixed(2)} m/s)</span>
          <span className="font-mono tabular-nums font-semibold text-[#0A2540]">
            Vc Adotada = {ventilation.recommendedVcMs.toFixed(2)} m/s
          </span>
        </div>
      </div>
    </div>
  );
}
