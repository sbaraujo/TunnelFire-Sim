import type {
  FireScenarioConfig,
  GeometryDerivedMetrics,
  TunnelGeometryConfig,
  VentilationAnalysisResult,
} from '../core/types.ts';

interface Tunnel2DCadViewProps {
  geometry: TunnelGeometryConfig;
  metrics: GeometryDerivedMetrics;
  scenario: FireScenarioConfig;
  ventilation: VentilationAnalysisResult;
}

export function Tunnel2DCadView({
  geometry,
  metrics,
  scenario,
  ventilation,
}: Tunnel2DCadViewProps) {
  // Cross-section SVG coordinate transform
  const csW = 460;
  const csH = 310;
  const scale = Math.min(280 / geometry.widthM, 190 / geometry.heightM);
  const cx = csW / 2;
  const baseY = csH - 52;

  const halfWpx = (geometry.widthM / 2) * scale;
  const hPx = geometry.heightM * scale;

  const renderSectionOutline = () => {
    if (geometry.sectionShape === 'rectangular') {
      return (
        <rect
          x={cx - halfWpx}
          y={baseY - hPx}
          width={halfWpx * 2}
          height={hPx}
          fill="#F1F5F9"
          stroke="#0A2540"
          strokeWidth={2.2}
        />
      );
    }

    if (geometry.sectionShape === 'horseshoe') {
      const rM = Math.min(geometry.archRadiusM || geometry.widthM / 2, geometry.heightM * 0.9);
      const wallHM = Math.max(0.2, geometry.heightM - rM);
      const wallHPx = wallHM * scale;
      const rPx = rM * scale;
      const d = `M ${cx - halfWpx} ${baseY} L ${cx + halfWpx} ${baseY} L ${cx + halfWpx} ${
        baseY - wallHPx
      } A ${halfWpx} ${rPx} 0 0 0 ${cx - halfWpx} ${baseY - wallHPx} Z`;
      return <path d={d} fill="#F1F5F9" stroke="#0A2540" strokeWidth={2.2} />;
    }

    // Circular TBM
    const R = Math.max(geometry.widthM, geometry.heightM) / 2;
    const rPx = R * scale;
    const cy = baseY - (geometry.heightM - R) * scale;
    const dCenter = geometry.heightM - R;
    const chordHalf =
      Math.abs(dCenter) < R ? Math.sqrt(R * R - dCenter * dCenter) * scale : halfWpx;

    return (
      <g>
        <clipPath id="tunnel-floor-clip">
          <rect x={0} y={0} width={csW} height={baseY} />
        </clipPath>
        <circle
          cx={cx}
          cy={cy}
          r={rPx}
          fill="#F1F5F9"
          stroke="#0A2540"
          strokeWidth={2.2}
          clipPath="url(#tunnel-floor-clip)"
        />
        <line
          x1={cx - chordHalf}
          y1={baseY}
          x2={cx + chordHalf}
          y2={baseY}
          stroke="#0A2540"
          strokeWidth={2.4}
        />
      </g>
    );
  };

  const swLPx = geometry.sidewalkLeftWidthM * scale;
  const swRPx = geometry.sidewalkRightWidthM * scale;
  const swHPx = geometry.sidewalkHeightM * scale;

  // Longitudinal Profile coordinates
  const lpW = 720;
  const lpH = 220;
  const padX = 56;
  const spanX = lpW - padX * 2;
  const toX = (m: number) => padX + (m / Math.max(10, geometry.lengthM)) * spanX;
  const slopeDy = Math.max(-28, Math.min(28, -(geometry.gradientPct / 100) * 260));
  const roadYAt = (m: number) => {
    const frac = m / Math.max(10, geometry.lengthM);
    return 135 - slopeDy * 0.5 + frac * slopeDy;
  };
  const crownOffset = 46;

  const fireX = toX(scenario.fireChainageM);
  const fireY = roadYAt(scenario.fireChainageM);
  const backLenM = ventilation.backlayeringControlled
    ? 0
    : Math.min(scenario.fireChainageM, ventilation.estimatedBacklayeringLengthM);
  const backStartX = toX(Math.max(0, scenario.fireChainageM - backLenM));

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Cross Section CAD */}
      <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex items-baseline justify-between mb-2">
          <h3 className="text-sm font-semibold text-[#0A2540]">
            Seção Transversal CAD 2D
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            A = {metrics.crossSectionAreaM2.toFixed(2)} m² · Dh = {metrics.hydraulicDiameterM.toFixed(2)} m
          </span>
        </div>

        <svg
          viewBox={`0 0 ${csW} ${csH}`}
          className="w-full h-auto border border-slate-100 bg-white rounded"
          role="img"
          aria-label="Desenho CAD 2D da seção transversal do túnel"
        >
          <defs>
            <pattern id="cad-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#F1F5F9" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width={csW} height={csH} fill="url(#cad-grid)" />

          {renderSectionOutline()}

          {/* Left & Right Sidewalks */}
          {swLPx > 1 && (
            <rect
              x={cx - halfWpx}
              y={baseY - swHPx}
              width={swLPx}
              height={swHPx}
              fill="#CBD5E1"
              stroke="#475569"
              strokeWidth={1.2}
            />
          )}
          {swRPx > 1 && (
            <rect
              x={cx + halfWpx - swRPx}
              y={baseY - swHPx}
              width={swRPx}
              height={swHPx}
              fill="#CBD5E1"
              stroke="#475569"
              strokeWidth={1.2}
            />
          )}

          {/* Roadway clearance envelope (4.5 m height reference) */}
          {geometry.category === 'road' && (
            <rect
              x={cx - halfWpx + swLPx + 6}
              y={baseY - Math.min(geometry.heightM - 0.5, 4.5) * scale}
              width={Math.max(10, halfWpx * 2 - swLPx - swRPx - 12)}
              height={Math.min(geometry.heightM - 0.5, 4.5) * scale}
              fill="none"
              stroke="#00B4D8"
              strokeDasharray="4 4"
              strokeWidth={1.2}
            />
          )}

          {/* Jet Fan silhouettes at crown */}
          <circle cx={cx - halfWpx * 0.35} cy={baseY - hPx + 0.9 * scale} r={0.55 * scale} fill="#0A2540" opacity={0.85} />
          <circle cx={cx + halfWpx * 0.35} cy={baseY - hPx + 0.9 * scale} r={0.55 * scale} fill="#0A2540" opacity={0.85} />

          {/* Width Dimension Line */}
          <line x1={cx - halfWpx} y1={baseY + 22} x2={cx + halfWpx} y2={baseY + 22} stroke="#0A2540" strokeWidth={1} />
          <line x1={cx - halfWpx} y1={baseY + 14} x2={cx - halfWpx} y2={baseY + 28} stroke="#0A2540" strokeWidth={1} />
          <line x1={cx + halfWpx} y1={baseY + 14} x2={cx + halfWpx} y2={baseY + 28} stroke="#0A2540" strokeWidth={1} />
          <text x={cx} y={baseY + 37} textAnchor="middle" className="fill-[#0A2540] text-[11px] font-mono">
            W = {geometry.widthM.toFixed(2)} m (Pista: {metrics.effectiveRoadwayWidthM.toFixed(2)} m)
          </text>

          {/* Height Dimension Line */}
          <line x1={cx + halfWpx + 20} y1={baseY} x2={cx + halfWpx + 20} y2={baseY - hPx} stroke="#0A2540" strokeWidth={1} />
          <line x1={cx + halfWpx + 14} y1={baseY} x2={cx + halfWpx + 26} y2={baseY} stroke="#0A2540" strokeWidth={1} />
          <line x1={cx + halfWpx + 14} y1={baseY - hPx} x2={cx + halfWpx + 26} y2={baseY - hPx} stroke="#0A2540" strokeWidth={1} />
          <text
            x={cx + halfWpx + 30}
            y={baseY - hPx / 2}
            dominantBaseline="middle"
            className="fill-[#0A2540] text-[11px] font-mono"
          >
            H={geometry.heightM.toFixed(2)}m
          </text>
        </svg>
      </div>

      {/* Longitudinal Profile CAD */}
      <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex items-baseline justify-between mb-2">
          <h3 className="text-sm font-semibold text-[#0A2540]">
            Perfil Longitudinal e Controle de Back-Layering
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            L = {geometry.lengthM} m · Inclinação = {geometry.gradientPct.toFixed(1)}% · Kg = {metrics.gradeFactorKg.toFixed(3)}
          </span>
        </div>

        <svg
          viewBox={`0 0 ${lpW} ${lpH}`}
          className="w-full h-auto border border-slate-100 bg-white rounded"
          role="img"
          aria-label="Perfil longitudinal do túnel com saídas, ventiladores e extensão estimada de back-layering"
        >
          {/* Tunnel Bore Polygon */}
          <polygon
            points={`${padX},${roadYAt(0)} ${padX + spanX},${roadYAt(geometry.lengthM)} ${
              padX + spanX
            },${roadYAt(geometry.lengthM) - crownOffset} ${padX},${roadYAt(0) - crownOffset}`}
            fill="#F8FAFC"
            stroke="#0A2540"
            strokeWidth={2}
          />

          {/* Airflow Arrow */}
          <line x1={padX + 16} y1={28} x2={padX + 115} y2={28} stroke="#00B4D8" strokeWidth={2} />
          <polygon points={`${padX + 115},23 ${padX + 127},28 ${padX + 115},33`} fill="#00B4D8" />
          <text x={padX + 135} y={32} className="fill-[#0A2540] text-[11px] font-mono">
            Ventilação V = {ventilation.imposedVelocityMs.toFixed(2)} m/s (Vc = {ventilation.recommendedVcMs.toFixed(2)} m/s)
          </text>

          {/* Smoke Downstream */}
          <polygon
            points={`${fireX},${fireY - crownOffset + 2} ${padX + spanX},${
              roadYAt(geometry.lengthM) - crownOffset + 2
            } ${padX + spanX},${roadYAt(geometry.lengthM) - crownOffset + 15} ${fireX},${
              fireY - crownOffset + 15
            }`}
            fill="#475569"
            opacity={0.38}
          />

          {/* Back-layering Upstream Warning Zone */}
          {backLenM > 0 && (
            <polygon
              points={`${backStartX},${roadYAt(Math.max(0, scenario.fireChainageM - backLenM)) - crownOffset + 2} ${fireX},${
                fireY - crownOffset + 2
              } ${fireX},${fireY - crownOffset + 15} ${backStartX},${
                roadYAt(Math.max(0, scenario.fireChainageM - backLenM)) - crownOffset + 15
              }`}
              fill="#DC2626"
              opacity={0.48}
            />
          )}

          {/* Cross-Passages & Jet Fans */}
          {geometry.elements.map((el) => {
            const x = toX(el.chainageM);
            const y = roadYAt(el.chainageM);
            if (el.type === 'cross_passage' || el.type === 'emergency_exit') {
              return (
                <g key={el.id}>
                  <rect x={x - 3} y={y - 16} width={6} height={16} fill="#10B981" />
                  <text x={x} y={y + 14} textAnchor="middle" className="fill-slate-600 text-[9px] font-mono">
                    {el.chainageM}m
                  </text>
                </g>
              );
            }
            if (el.type === 'jet_fan') {
              return (
                <rect
                  key={el.id}
                  x={x - 6}
                  y={y - crownOffset + 3}
                  width={12}
                  height={5}
                  fill="#0A2540"
                />
              );
            }
            if (el.type === 'refuge_area') {
              return (
                <g key={el.id}>
                  <rect x={x - 6} y={y - 14} width={12} height={14} fill="#0EA5E9" opacity={0.85} />
                  <text x={x} y={y + 14} textAnchor="middle" className="fill-sky-700 text-[9px] font-mono">
                    REF {el.chainageM}m
                  </text>
                </g>
              );
            }
            if (el.type === 'shaft') {
              return (
                <g key={el.id}>
                  <rect x={x - 5} y={y - crownOffset - 12} width={10} height={14} fill="#64748B" />
                  <text x={x} y={y - crownOffset - 15} textAnchor="middle" className="fill-slate-600 text-[8px] font-mono">
                    Poço
                  </text>
                </g>
              );
            }
            if (el.type === 'obstacle') {
              return (
                <rect
                  key={el.id}
                  x={x - 5}
                  y={y - 10}
                  width={10}
                  height={10}
                  fill="#475569"
                />
              );
            }
            return null;
          })}

          {/* Secondary Fires */}
          {(scenario.secondaryFires ?? []).map((sf) => {
            const sx = toX(sf.chainageM);
            const sy = roadYAt(sf.chainageM);
            return (
              <g key={sf.id}>
                <polygon
                  points={`${sx - 5},${sy - 2} ${sx + 5},${sy - 2} ${sx},${sy - 17}`}
                  fill="#F59E0B"
                />
                <text x={sx} y={sy + 14} textAnchor="middle" className="fill-amber-700 text-[8px] font-mono">
                  +{sf.peakHrrMw}MW@{sf.ignitionDelayS}s
                </text>
              </g>
            );
          })}

          {/* Fire Location Marker */}
          <polygon
            points={`${fireX - 7},${fireY - 2} ${fireX + 7},${fireY - 2} ${fireX},${fireY - 24}`}
            fill="#EA580C"
          />
          <text x={fireX} y={fireY + 26} textAnchor="middle" className="fill-[#EA580C] text-[10px] font-mono font-semibold">
            Foco {scenario.fireChainageM} m ({scenario.peakHrrMw} MW)
          </text>

          {/* Portal Labels */}
          <text x={padX} y={lpH - 10} textAnchor="middle" className="fill-slate-600 text-[10px] font-mono">
            0 m (Portal W)
          </text>
          <text x={padX + spanX} y={lpH - 10} textAnchor="middle" className="fill-slate-600 text-[10px] font-mono">
            {geometry.lengthM} m (Portal E)
          </text>
        </svg>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            Legenda: Saídas (verde) · Refúgios (azul) · Poços/Obstáculos (cinza) · Jato-ventiladores (marinho) · Foco(s) (laranja/âmbar) · Back-layering (vermelho)
          </span>
          <span className="font-mono tabular-nums font-medium text-[#0A2540]">
            {ventilation.backlayeringControlled
              ? 'Back-layering: 0,0 m (Controlado)'
              : `Back-layering estimado: ${ventilation.estimatedBacklayeringLengthM} m`}
          </span>
        </div>
      </div>
    </div>
  );
}
