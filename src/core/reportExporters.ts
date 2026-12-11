import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import * as XLSX from 'xlsx';
import type {
  EngineeringProject,
  EvacuationResult,
  FireCurveSummary,
  FireScenarioConfig,
  GeometryDerivedMetrics,
  ProtectionAndRiskResult,
  VentilationAnalysisResult,
} from './types.ts';

export interface EngineeringReportBundle {
  project: EngineeringProject;
  metrics: GeometryDerivedMetrics;
  scenario: FireScenarioConfig;
  fireCurve: FireCurveSummary;
  ventilation: VentilationAnalysisResult;
  evacuation?: EvacuationResult;
  protection?: ProtectionAndRiskResult;
}

function makeTableRow(cells: string[], isHeader = false): TableRow {
  return new TableRow({
    children: cells.map(
      (text) =>
        new TableCell({
          shading: isHeader ? { fill: '0A2540' } : undefined,
          borders: {
            top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
          },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text,
                  bold: isHeader,
                  color: isHeader ? 'FFFFFF' : '0A2540',
                  size: 18,
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        })
    ),
  });
}

function buildSectionTitle(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 260, after: 120 },
    children: [
      new TextRun({
        text,
        bold: true,
        color: '0A2540',
        size: 26,
        font: 'Calibri',
      }),
    ],
  });
}

export async function buildEngineeringDocxBuffer(
  bundle: EngineeringReportBundle
): Promise<Uint8Array> {
  const { project, metrics, scenario, fireCurve, ventilation, evacuation, protection } = bundle;

  const doc = new Document({
    creator: 'SYGMA SMS AIS',
    title: `Relatório Técnico — ${project.code}`,
    description: 'SYGMA TUNNEL FIRE & EVACUATION AI — Dossiê de Engenharia',
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.LEFT,
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: 'SYGMA SMS AIS · SYGMA TUNNEL FIRE & EVACUATION AI',
                bold: true,
                color: '0086A8',
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: `Dossiê Técnico de Segurança contra Incêndio — ${project.name}`,
                bold: true,
                color: '0A2540',
                size: 32,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: `Código: ${project.code} | Cliente: ${project.client} | Local: ${project.location} | Base Normativa: ${project.normativeFramework} | Emissão: ${new Date().toLocaleDateString('pt-BR')}`,
                color: '475569',
                size: 20,
              }),
            ],
          }),

          // Section 1: Geometry
          buildSectionTitle('1. Parâmetros Geométricos e Hidráulicos (CALCULADO)'),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              makeTableRow(['Parâmetro', 'Valor', 'Unidade', 'Origem / Norma'], true),
              makeTableRow(['Comprimento do Túnel (L)', String(project.geometry.lengthM), 'm', 'Entrada de Projeto']),
              makeTableRow(['Seção Transversal', project.geometry.sectionShape, '-', 'Entrada de Projeto']),
              makeTableRow(['Área Livre (A)', metrics.crossSectionAreaM2.toFixed(2), 'm²', 'CALCULADO (Geometria Analítica)']),
              makeTableRow(['Perímetro Molhado (P)', metrics.wettedPerimeterM.toFixed(2), 'm', 'CALCULADO']),
              makeTableRow(['Diâmetro Hidráulico (Dh)', metrics.hydraulicDiameterM.toFixed(3), 'm', 'CALCULADO (4A/P)']),
              makeTableRow(['Inclinação / Fator Kg', `${project.geometry.gradientPct.toFixed(1)}% / ${metrics.gradeFactorKg.toFixed(3)}`, '-', 'CALCULADO (NFPA 502)']),
            ],
          }),

          // Section 2: Fire Dynamics
          buildSectionTitle(`2. Dinâmica do Incêndio — ${scenario.name} (CALCULADO)`),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              makeTableRow(['Parâmetro', 'Valor', 'Unidade', 'Origem / Referência'], true),
              makeTableRow(['HRR Principal / Combinado', `${scenario.peakHrrMw.toFixed(1)} / ${fireCurve.combinedPeakHrrMw.toFixed(1)}`, 'MW', scenario.standardRef]),
              makeTableRow(['Tempo até Pico (t²)', `${fireCurve.timeToPeakS.toFixed(1)}`, 's', `CALCULADO (α = ${scenario.growthAlphaKwS2} kW/s²)`]),
              makeTableRow(['Energia Térmica Total', fireCurve.totalEnergyGj.toFixed(2), 'GJ', 'CALCULADO (Integração Trapezoidal)']),
              makeTableRow(['Taxa Máx. de CO / Fuligem', `${fireCurve.peakCoRateKgS.toFixed(4)} / ${fireCurve.peakSootRateKgS.toFixed(4)}`, 'kg/s', 'CALCULADO']),
            ],
          }),

          // Section 3: Ventilation & Smoke Control
          buildSectionTitle('3. Controle de Fumaça e Velocidade Crítica (CALCULADO / ESTIMADO)'),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              makeTableRow(['Correlação', 'Vc (m/s)', 'Domínio', 'Referência'], true),
              ...ventilation.correlations.map((c) =>
                makeTableRow([c.methodName, c.criticalVelocityMs.toFixed(3), c.validity, c.standardRef])
              ),
            ],
          }),
          new Paragraph({
            spacing: { before: 120, after: 120 },
            children: [
              new TextRun({
                text: `Conclusão Ventilação (${ventilation.ventilationSystem}): Vc adotada = ${ventilation.recommendedVcMs.toFixed(2)} m/s · Velocidade imposta = ${ventilation.imposedVelocityMs.toFixed(2)} m/s · ${
                  ventilation.backlayeringControlled
                    ? 'Back-layering controlado (0,0 m).'
                    : `Recuo estimado de fumaça = ${ventilation.estimatedBacklayeringLengthM} m (ESTIMADO — Li et al. 2010).`
                } Perda de carga total = ${ventilation.pressureLossesPa.totalRequiredPa.toFixed(1)} Pa.`,
                size: 20,
              }),
            ],
          }),

          // Section 4: Evacuation
          ...(evacuation
            ? [
                buildSectionTitle(`4. Evacuação Humana por Agentes — ASET/RSET & FED (${evacuation.provenance})`),
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: [
                    makeTableRow(['Métrica de Evacuação', 'Resultado', 'Observação / Regra de Segurança'], true),
                    makeTableRow([
                      'Modelo / População Total',
                      `${evacuation.modelType === 'social_force' ? 'Social Force (SFM)' : 'Cellular Automata (CA)'} · ${evacuation.totalAgents} agentes`,
                      'Semente determinística reproduzível',
                    ]),
                    makeTableRow(['RSET 95% / RSET 100%', `${evacuation.rset95PctS.toFixed(0)} s / ${evacuation.rset100PctS.toFixed(0)} s`, 'Inclui pré-movimento + gargalos SFPE']),
                    makeTableRow(['ASET Mínimo / Margem (ASET - RSET₉₅)', `${evacuation.asetMinMZoneS.toFixed(0)} s / ${evacuation.safetyMarginS.toFixed(0)} s`, evacuation.tenableForAll ? 'Tenabilidade mantida' : 'Perda de tenabilidade detectada']),
                    makeTableRow(['FED Máximo (Purser) / Cadeirantes Assistidos', `${evacuation.maxFedObserved.toFixed(3)} / ${evacuation.assistedWheelchairCount}`, 'Cadeirantes proibidos em escadas sem assistência']),
                  ],
                }),
              ]
            : []),

          // Section 5: Protection & Structural 1D
          ...(protection
            ? [
                buildSectionTitle('5. Proteção (FFFS), Detecção e Resistência Estrutural 1D'),
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: [
                    makeTableRow(['Subsistema', 'Resultado Principal', 'Origem / Classificação'], true),
                    makeTableRow(['FFFS — Demanda / Reserva / Atenuação Est.', `${protection.fffs.waterFlowLMin} L/min · ${protection.fffs.reservoirVolumeM3} m³ · -${protection.fffs.estimatedHrrReductionPct}% HRR`, protection.fffs.provenance]),
                    makeTableRow(['Detecção (Alpert Ceiling Jet)', `${protection.detection.estimatedDetectionTimeS} s (${protection.detection.hrrAtDetectionMw} MW)`, protection.detection.provenance]),
                    makeTableRow(['Estrutural 1D — Armadura Máx. / Spalling', `${protection.structural.maxRebarTempC} °C (Superfície ${protection.structural.maxSurfaceTempC} °C) · Spalling ${protection.structural.spallingRisk}`, protection.structural.provenance]),
                    makeTableRow(['Disponibilidade / Redundância', `${protection.redundancy.ventilationAvailabilityPct}% (${protection.redundancy.kOutOfNStatus})`, protection.redundancy.provenance]),
                  ],
                }),

                buildSectionTitle(
                  `6. Risco Quantitativo (QRA · Curva F-N) e Conformidade NFPA 502 (Categoria ${protection.qra.nfpa502Category})`
                ),
                new Paragraph({
                  spacing: { after: 120 },
                  children: [
                    new TextRun({
                      text: `Frequência Base: ${protection.qra.baseAnnualFireFrequency} inc./ano | PLL Mitigado: ${protection.qra.potentialLossOfLifeYear.toExponential(2)} fat/ano (Redução de ${protection.qra.riskReductionPct}% vs. base ${protection.qra.baselinePllYear.toExponential(2)}) | Classe F-N: ${protection.qra.riskClassification} | Status NFPA 502: ${protection.qra.nfpa502ComplianceStatus}.`,
                      size: 20,
                    }),
                  ],
                }),
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: [
                    makeTableRow(['N ≥ Fatalidades', 'F Mitigada (1/ano)', 'F Base Sem Mitigação', 'Limite Sup. ALARP', 'Limite Inf. ALARP'], true),
                    ...protection.qra.fnCurve.map((pt) =>
                      makeTableRow([
                        `N ≥ ${pt.nFatalities}`,
                        pt.cumulativeFrequency.toExponential(2),
                        pt.baselineFrequency.toExponential(2),
                        pt.alarpUpperLimit.toExponential(2),
                        pt.alarpLowerLimit.toExponential(2),
                      ])
                    ),
                  ],
                }),
                new Paragraph({
                  spacing: { before: 140, after: 80 },
                  children: [
                    new TextRun({
                      text: 'Matriz de Auditoria Normativa NFPA 502:',
                      bold: true,
                      color: '0A2540',
                      size: 22,
                    }),
                  ],
                }),
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: [
                    makeTableRow(['Cláusula / Requisito', 'Valor Medido', 'Critério Alvo', 'Status'], true),
                    ...protection.qra.nfpa502Checks.map((chk) =>
                      makeTableRow([
                        `${chk.clause} — ${chk.requirement}`,
                        chk.measuredValue,
                        chk.targetCriterion,
                        chk.status,
                      ])
                    ),
                  ],
                }),
              ]
            : []),

          new Paragraph({
            spacing: { before: 240 },
            children: [
              new TextRun({
                text: 'Nota de Rastreabilidade (SYGMA SMS AIS): Resultados marcados como CALCULADO provêm de equações analíticas, diferenças finitas ou simulação ABM determinística. Resultados ESTIMADO refletem calibrações empíricas/probabilísticas de literatura (PIARC/OECD/UPTUN). Simulações CFD 3D requerem execução externa do arquivo .fds no NIST FDS.',
                italics: true,
                color: '64748B',
                size: 18,
              }),
            ],
          }),
        ],
      },
    ],
  });

  const arrayBuffer = await Packer.toArrayBuffer(doc);
  return new Uint8Array(arrayBuffer);
}

export function buildEngineeringXlsxBuffer(bundle: EngineeringReportBundle): Uint8Array {
  const { project, metrics, scenario, fireCurve, ventilation, evacuation, protection } = bundle;
  const wb = XLSX.utils.book_new();

  // Sheet 1: Project Summary
  const summaryRows: Array<Array<string | number>> = [
    ['SYGMA TUNNEL FIRE & EVACUATION AI — SYGMA SMS AIS'],
    ['Projeto', project.name, 'Código', project.code],
    ['Cliente', project.client, 'Local', project.location],
    ['Base Normativa', project.normativeFramework, 'Cenário Ativo', scenario.name],
    [],
    ['Parâmetro', 'Valor', 'Unidade', 'Origem'],
    ['Comprimento', project.geometry.lengthM, 'm', 'Entrada'],
    ['Área Livre (A)', Number(metrics.crossSectionAreaM2.toFixed(2)), 'm²', 'CALCULADO'],
    ['Diâmetro Hidráulico (Dh)', Number(metrics.hydraulicDiameterM.toFixed(3)), 'm', 'CALCULADO'],
    ['Fator de Inclinação (Kg)', Number(metrics.gradeFactorKg.toFixed(3)), '-', 'CALCULADO'],
    ['HRR Combinado de Pico', Number(fireCurve.combinedPeakHrrMw.toFixed(2)), 'MW', 'CALCULADO'],
    ['Energia Térmica Total', Number(fireCurve.totalEnergyGj.toFixed(2)), 'GJ', 'CALCULADO'],
    ['Velocidade Crítica Recomendada (Vc)', Number(ventilation.recommendedVcMs.toFixed(3)), 'm/s', 'CALCULADO'],
    ['Velocidade Imposta', Number(ventilation.imposedVelocityMs.toFixed(2)), 'm/s', 'Entrada'],
    ['Perda de Pressão Total 1D', Number(ventilation.pressureLossesPa.totalRequiredPa.toFixed(1)), 'Pa', 'CALCULADO'],
  ];

  if (evacuation) {
    summaryRows.push(
      ['Evacuação — Modelo', evacuation.modelType, '-', 'ABM'],
      ['Evacuação — RSET 95%', Number(evacuation.rset95PctS.toFixed(1)), 's', evacuation.provenance],
      ['Evacuação — RSET 100%', Number(evacuation.rset100PctS.toFixed(1)), 's', evacuation.provenance],
      ['Evacuação — ASET Mínimo', Number(evacuation.asetMinMZoneS.toFixed(1)), 's', evacuation.provenance],
      ['Evacuação — FED Máximo (Purser)', Number(evacuation.maxFedObserved.toFixed(4)), '-', evacuation.provenance]
    );
  }
  if (protection) {
    summaryRows.push(
      ['FFFS — Demanda Hidráulica', protection.fffs.waterFlowLMin, 'L/min', protection.fffs.provenance],
      ['Detecção — Tempo Estimado', protection.detection.estimatedDetectionTimeS, 's', protection.detection.provenance],
      ['Estrutural — Temp. Máx. Armadura', protection.structural.maxRebarTempC, '°C', protection.structural.provenance],
      ['QRA — PLL', protection.qra.potentialLossOfLifeYear, 'fat/ano', protection.qra.provenance],
      ['QRA — Classificação F-N', protection.qra.riskClassification, '-', protection.qra.provenance]
    );
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Resumo_Projeto');

  // Sheet 2: HRR & Thermal Curves
  const fireRows = fireCurve.points.map((p) => ({
    Tempo_s: p.timeS,
    Tempo_min: p.timeMin,
    HRR_MW: p.hrrMw,
    Convectivo_MW: p.convectiveMw,
    Radiativo_MW: p.radiativeMw,
    Taxa_Combustivel_kg_s: p.fuelMassRateKgS,
    Taxa_CO_kg_s: p.coRateKgS,
    Taxa_Fuligem_kg_s: p.sootRateKgS,
    Curva_RWS_C: p.rwsTempC,
    Curva_HC_C: p.hcTempC,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(fireRows), 'Curva_HRR_RWS');

  // Sheet 3: Ventilation Correlations
  const ventRows = ventilation.correlations.map((c) => ({
    Correlacao: c.methodName,
    Vc_m_s: c.criticalVelocityMs,
    T_Gas_C: c.hotGasTempC ?? '',
    Froude: c.froudeNumber ?? '',
    Q_Star: c.qStar ?? '',
    Dominio: c.validity,
    Norma: c.standardRef,
    Origem: c.provenance,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ventRows), 'Ventilacao_Correlacoes');

  // Sheet 4: Individual Evacuation Agents
  if (evacuation) {
    const agentRows = evacuation.outcomes.map((o) => ({
      Agente_ID: o.id,
      Perfil: o.profile,
      Estaca_Inicial_m: o.startChainageM,
      Pre_Movimento_s: o.preMovementS,
      Tempo_Evacuacao_s: o.evacuationTimeS ?? 'N/A',
      Saida_Utilizada: o.exitUsed,
      FED_Maximo: o.maxFed,
      Visibilidade_Min_m: o.minVisibilityM,
      Assistido: o.assisted ? 'SIM' : 'NAO',
      Incapacitado: o.incapacitated ? 'SIM' : 'NAO',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(agentRows), 'Evacuacao_Agentes');
  }

  // Sheet 5: QRA F-N Curve, NFPA 502 & Structural Profile
  if (protection) {
    const qraRows: Array<Array<string | number>> = [
      ['Curva F-N Detalhada (Frequência Acumulada Anual vs. Fatalidades N)'],
      [
        'Categoria_NFPA_502',
        protection.qra.nfpa502Category,
        'Status_NFPA_502',
        protection.qra.nfpa502ComplianceStatus,
        'Reducao_Risco_%',
        protection.qra.riskReductionPct,
      ],
      [
        'N_Fatalidades',
        'F_Mitigada_Projeto',
        'F_Base_Sem_Mitigacao',
        'Limite_Superior_ALARP',
        'Limite_Inferior_ALARP',
      ],
      ...protection.qra.fnCurve.map((pt) => [
        pt.nFatalities,
        pt.cumulativeFrequency,
        pt.baselineFrequency,
        pt.alarpUpperLimit,
        pt.alarpLowerLimit,
      ]),
      [],
      ['Auditoria Normativa NFPA 502'],
      ['Clausula', 'Requisito', 'Valor_Medido', 'Criterio_Alvo', 'Status'],
      ...protection.qra.nfpa502Checks.map((chk) => [
        chk.clause,
        chk.requirement,
        chk.measuredValue,
        chk.targetCriterion,
        chk.status,
      ]),
      [],
      ['Perfil Térmico Estrutural 1D (Profundidade no Concreto)'],
      ['Profundidade_mm', 'Temp_Final_C', 'Temp_Pico_C'],
      ...protection.structural.depthProfileMm.map((d) => [d.depthMm, d.finalTempC, d.peakTempC]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(qraRows), 'QRA_FN_Estrutural');
  }

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}
