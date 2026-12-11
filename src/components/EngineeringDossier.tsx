import { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import {
  buildEngineeringDocxBuffer,
  buildEngineeringXlsxBuffer,
} from '../core/reportExporters.ts';
import type {
  EngineeringProject,
  EvacuationResult,
  FireCurveSummary,
  FireScenarioConfig,
  GeometryDerivedMetrics,
  ProtectionAndRiskResult,
  VentilationAnalysisResult,
} from '../core/types.ts';

interface EngineeringDossierProps {
  project: EngineeringProject;
  metrics: GeometryDerivedMetrics;
  scenario: FireScenarioConfig;
  fireCurve: FireCurveSummary;
  ventilation: VentilationAnalysisResult;
  evacuation?: EvacuationResult;
  protection?: ProtectionAndRiskResult;
}

export function EngineeringDossier({
  project,
  metrics,
  scenario,
  fireCurve,
  ventilation,
  evacuation,
  protection,
}: EngineeringDossierProps) {
  const [exportingDocx, setExportingDocx] = useState(false);

  const handleExportDocx = async () => {
    setExportingDocx(true);
    try {
      const bytes = await buildEngineeringDocxBuffer({
        project,
        metrics,
        scenario,
        fireCurve,
        ventilation,
        evacuation,
        protection,
      });
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.code}_Relatorio_Engenharia.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExportingDocx(false);
    }
  };

  const handleExportXlsx = () => {
    const bytes = buildEngineeringXlsxBuffer({
      project,
      metrics,
      scenario,
      fireCurve,
      ventilation,
      evacuation,
      protection,
    });
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.code}_Planilha_Calculos.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const header = [
      'time_s',
      'time_min',
      'hrr_mw',
      'convective_mw',
      'radiative_mw',
      'fuel_burn_rate_kg_s',
      'co_rate_kg_s',
      'soot_rate_kg_s',
      'rws_temp_c',
      'hc_temp_c',
    ].join(',');

    const rows = fireCurve.points.map((p) =>
      [
        p.timeS,
        p.timeMin,
        p.hrrMw,
        p.convectiveMw,
        p.radiativeMw,
        p.fuelMassRateKgS,
        p.coRateKgS,
        p.sootRateKgS,
        p.rwsTempC,
        p.hcTempC,
      ].join(',')
    );

    const blob = new Blob([header + '\n' + rows.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.code}_${scenario.id}_HRR_RWS.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const reportBundle = {
      generator: 'SYGMA TUNNEL FIRE & EVACUATION AI — SYGMA SMS AIS',
      phase: 1,
      exportedAt: new Date().toISOString(),
      project,
      derivedGeometry: metrics,
      activeScenario: scenario,
      fireCurveSummary: {
        timeToPeakS: fireCurve.timeToPeakS,
        totalDurationS: fireCurve.totalDurationS,
        totalEnergyGj: fireCurve.totalEnergyGj,
        peakFuelBurnRateKgS: fireCurve.peakFuelBurnRateKgS,
        peakCoRateKgS: fireCurve.peakCoRateKgS,
        peakSootRateKgS: fireCurve.peakSootRateKgS,
        provenance: fireCurve.provenance,
      },
      ventilationAnalysis: ventilation,
      evacuationSummary: evacuation
        ? {
            modelType: evacuation.modelType,
            rset95PctS: evacuation.rset95PctS,
            rset100PctS: evacuation.rset100PctS,
            asetMinMZoneS: evacuation.asetMinMZoneS,
            maxFedObserved: evacuation.maxFedObserved,
          }
        : undefined,
      protectionAndRisk: protection,
    };
    const blob = new Blob([JSON.stringify(reportBundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.code}_engineering_bundle.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <div>
          <h2 className="text-base font-semibold text-[#0A2540]">
            Dossiê Técnico de Engenharia — Fases 1–7
          </h2>
          <p className="text-xs text-slate-500">
            Relatório rastreável com origem explícita dos resultados (Calculado vs. Estimado vs. Referência Experimental)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportDocx}
            disabled={exportingDocx}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#0086A8] text-white rounded-md hover:bg-[#007391] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            {exportingDocx ? 'Gerando DOCX...' : 'Exportar DOCX (Word)'}
          </button>
          <button
            type="button"
            onClick={handleExportXlsx}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Exportar XLSX (Excel)
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-[#0A2540] rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            CSV (HRR / RWS)
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-[#0A2540] rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0A2540] text-white rounded-md hover:bg-[#12365c] transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir / PDF
          </button>
        </div>
      </div>

      {/* Printable Engineering Report Sheet */}
      <div className="bg-white border border-slate-200 rounded-lg p-8 space-y-6">
        <div className="border-b-2 border-[#0A2540] pb-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-semibold tracking-wider text-[#0086A8]">
              SYGMA SMS AIS · SYGMA TUNNEL FIRE &amp; EVACUATION AI
            </div>
            <h1 className="text-xl font-bold text-[#0A2540] mt-1">{project.name}</h1>
            <div className="text-xs text-slate-600 mt-1">
              Código: {project.code} · Cliente: {project.client} · Local: {project.location}
            </div>
          </div>
          <div className="text-right text-xs font-mono tabular-nums text-slate-600">
            <div>Base Normativa: {project.normativeFramework}</div>
            <div>Responsável: {project.engineer}</div>
            <div>Emissão: {new Date().toLocaleDateString('pt-BR')}</div>
          </div>
        </div>

        {/* Section 1: Geometry Summary */}
        <div>
          <h3 className="text-sm font-semibold text-[#0A2540] mb-2">
            1. Parâmetros Geométricos e Hidráulicos (CALCULADO)
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="border border-slate-200 rounded p-2.5">
              <div className="text-slate-500">Extensão / Seção</div>
              <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                {project.geometry.lengthM} m · {project.geometry.sectionShape}
              </div>
            </div>
            <div className="border border-slate-200 rounded p-2.5">
              <div className="text-slate-500">Área Livre (A)</div>
              <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                {metrics.crossSectionAreaM2.toFixed(2)} m²
              </div>
            </div>
            <div className="border border-slate-200 rounded p-2.5">
              <div className="text-slate-500">Diâmetro Hidráulico (Dh)</div>
              <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                {metrics.hydraulicDiameterM.toFixed(3)} m
              </div>
            </div>
            <div className="border border-slate-200 rounded p-2.5">
              <div className="text-slate-500">Inclinação / Fator Kg</div>
              <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                {project.geometry.gradientPct.toFixed(1)}% · Kg = {metrics.gradeFactorKg.toFixed(3)}
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Fire Scenario */}
        <div>
          <h3 className="text-sm font-semibold text-[#0A2540] mb-2">
            2. Cenário de Incêndio de Projeto: {scenario.name} (CALCULADO)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 pr-3 font-medium">Parâmetro</th>
                  <th className="py-2 pr-3 font-medium text-right">Valor</th>
                  <th className="py-2 pr-3 font-medium">Origem</th>
                  <th className="py-2 font-medium">Referência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                <tr>
                  <td className="py-2 pr-3 font-sans text-[#0A2540]">HRR Máximo</td>
                  <td className="py-2 pr-3 text-right">{scenario.peakHrrMw.toFixed(1)} MW</td>
                  <td className="py-2 pr-3 font-sans text-slate-600">Entrada de Projeto</td>
                  <td className="py-2 font-sans text-slate-600">{scenario.standardRef}</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-sans text-[#0A2540]">Tempo até Pico (t²)</td>
                  <td className="py-2 pr-3 text-right">{fireCurve.timeToPeakS.toFixed(1)} s ({(fireCurve.timeToPeakS / 60).toFixed(1)} min)</td>
                  <td className="py-2 pr-3 font-sans text-emerald-700">CALCULADO</td>
                  <td className="py-2 font-sans text-slate-600">α = {scenario.growthAlphaKwS2} kW/s²</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-sans text-[#0A2540]">Energia Térmica Total</td>
                  <td className="py-2 pr-3 text-right">{fireCurve.totalEnergyGj.toFixed(2)} GJ</td>
                  <td className="py-2 pr-3 font-sans text-emerald-700">CALCULADO</td>
                  <td className="py-2 font-sans text-slate-600">Integração trapezoidal da curva HRR</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-sans text-[#0A2540]">Taxa Máxima de CO / Fuligem</td>
                  <td className="py-2 pr-3 text-right">{fireCurve.peakCoRateKgS.toFixed(4)} / {fireCurve.peakSootRateKgS.toFixed(4)} kg/s</td>
                  <td className="py-2 pr-3 font-sans text-emerald-700">CALCULADO</td>
                  <td className="py-2 font-sans text-slate-600">ΔHc = {scenario.heatOfCombustionMjKg} MJ/kg</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 3: Critical Velocity & Pressure Balance */}
        <div>
          <h3 className="text-sm font-semibold text-[#0A2540] mb-2">
            3. Análise de Velocidade Crítica e Controle de Back-Layering
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 pr-3 font-medium">Correlação</th>
                  <th className="py-2 pr-3 font-medium text-right">Vc (m/s)</th>
                  <th className="py-2 pr-3 font-medium">Domínio</th>
                  <th className="py-2 font-medium">Referência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ventilation.correlations.map((c) => (
                  <tr key={c.methodId}>
                    <td className="py-2 pr-3 font-medium text-[#0A2540]">{c.methodName}</td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums font-semibold">
                      {c.criticalVelocityMs.toFixed(3)}
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      {c.validity === 'IN_DOMAIN'
                        ? '● Válido'
                        : c.validity === 'CAUTION'
                        ? '▲ Cautela'
                        : '✖ Fora do Domínio'}
                    </td>
                    <td className="py-2 text-slate-600">{c.standardRef}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded text-xs text-slate-700 space-y-1">
            <div>
              <strong>Conclusão de Controle de Fumaça:</strong> Velocidade crítica adotada ={' '}
              <span className="font-mono tabular-nums font-semibold">
                {ventilation.recommendedVcMs.toFixed(2)} m/s
              </span>{' '}
              · Velocidade imposta ={' '}
              <span className="font-mono tabular-nums font-semibold">
                {ventilation.imposedVelocityMs.toFixed(2)} m/s
              </span>{' '}
              · Situação:{' '}
              <span className="font-semibold">
                {ventilation.backlayeringControlled
                  ? '● Back-layering controlado (0,0 m)'
                  : `▲ Back-layering estimado de ${ventilation.estimatedBacklayeringLengthM} m (ESTIMADO — Li et al. 2010)`}
              </span>
            </div>
            <div>
              <strong>Dimensionamento Preliminar 1D de Jato-Ventiladores:</strong> Perda total de pressão ={' '}
              <span className="font-mono tabular-nums">
                {ventilation.pressureLossesPa.totalRequiredPa.toFixed(1)} Pa
              </span>{' '}
              · Mínimo requerido ={' '}
              <span className="font-mono tabular-nums font-semibold">
                {ventilation.jetFanSizing.requiredFansN} unidades
              </span>{' '}
              (Configurados: {ventilation.jetFanSizing.configuredFansN} unidades, margem {ventilation.jetFanSizing.safetyMarginPct}%).
            </div>
            <div className="text-[11px] text-slate-500 pt-1">
              Nota Técnica: Cálculos de geometria, HRR, velocidade crítica e evacuação por agentes representam modelagem analítica/ABM determinística; simulações CFD 3D exigem execução externa do arquivo .fds no NIST FDS.
            </div>
          </div>
        </div>

        {evacuation && (
          <div>
            <h3 className="text-sm font-semibold text-[#0A2540] mb-2">
              4. Evacuação Humana por Agentes — ASET / RSET &amp; FED ({evacuation.provenance})
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">Modelo / População</div>
                <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                  {evacuation.modelType === 'social_force' ? 'Social Force' : 'Cellular Automata'} · {evacuation.totalAgents} ag.
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">RSET 95% / 100%</div>
                <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                  {evacuation.rset95PctS.toFixed(0)} s / {evacuation.rset100PctS.toFixed(0)} s
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">ASET Zona Fumaça / Margem</div>
                <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                  {evacuation.asetMinMZoneS.toFixed(0)} s · ({evacuation.safetyMarginS >= 0 ? '+' : ''}{evacuation.safetyMarginS.toFixed(0)} s)
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">FED Máximo / Cadeirantes</div>
                <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                  {evacuation.maxFedObserved.toFixed(3)} · {evacuation.assistedWheelchairCount} assist.
                </div>
              </div>
            </div>
          </div>
        )}
        {protection && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[#0A2540]">
              5. Proteção Ativa (FFFS), Detecção, Estrutural, QRA (F-N) e NFPA 502
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">FFFS / Redução HRR Est.</div>
                <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                  {protection.fffs.waterFlowLMin} L/min (-{protection.fffs.estimatedHrrReductionPct}%)
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">Detecção / Alarme</div>
                <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                  {protection.detection.estimatedDetectionTimeS} s ({protection.detection.hrrAtDetectionMw} MW)
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">Armadura Máx. / Spalling</div>
                <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                  {protection.structural.maxRebarTempC} °C · {protection.structural.spallingRisk}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">QRA · PLL / Redução</div>
                <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                  {protection.qra.potentialLossOfLifeYear.toExponential(2)} (-{protection.qra.riskReductionPct}%)
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2.5">
                <div className="text-slate-500">NFPA 502 · Classe F-N</div>
                <div className="font-mono tabular-nums font-semibold text-[#0A2540] mt-0.5">
                  Cat. {protection.qra.nfpa502Category} · {protection.qra.nfpa502ComplianceStatus}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-1.5 pr-3 font-medium">Cláusula NFPA 502</th>
                    <th className="py-1.5 pr-3 font-medium">Medido</th>
                    <th className="py-1.5 pr-3 font-medium">Critério</th>
                    <th className="py-1.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {protection.qra.nfpa502Checks.map((chk) => (
                    <tr key={chk.id}>
                      <td className="py-1.5 pr-3 font-medium text-[#0A2540]">
                        {chk.clause} — {chk.requirement}
                      </td>
                      <td className="py-1.5 pr-3 font-mono tabular-nums text-slate-700">{chk.measuredValue}</td>
                      <td className="py-1.5 pr-3 text-slate-600">{chk.targetCriterion}</td>
                      <td className="py-1.5 font-mono font-semibold">{chk.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
