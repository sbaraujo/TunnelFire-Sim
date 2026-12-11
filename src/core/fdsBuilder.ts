import { computeFireHrrCurve } from './fireEngine.ts';
import type {
  ComputationalCostEstimate,
  FdsValidationResult,
  FireScenarioConfig,
  HardwareProfile,
  TunnelGeometryConfig,
} from './types.ts';

export const HARDWARE_PROFILES: HardwareProfile[] = [
  {
    id: 'hw-asus-i7-8gb',
    label: 'Notebook ASUS i7-3517U · 2 Núcleos / 8 GB RAM',
    cpuCores: 2,
    ramGb: 8,
  },
  {
    id: 'hw-workstation-32gb',
    label: 'Workstation Engenharia · 8 Núcleos / 32 GB RAM',
    cpuCores: 8,
    ramGb: 32,
  },
  {
    id: 'hw-cluster-128gb',
    label: 'Servidor / Cluster CFD · 32 Núcleos / 128 GB RAM',
    cpuCores: 32,
    ramGb: 128,
  },
];

export function estimateComputationalCost(
  geo: TunnelGeometryConfig,
  fdsCellSizeM: number,
  simDurationS: number,
  evacAgents: number,
  hardware: HardwareProfile
): ComputationalCostEstimate {
  const dx = Math.max(0.15, Math.min(1.5, fdsCellSizeM));
  const nx = Math.ceil(geo.widthM / dx);
  const ny = Math.ceil(geo.lengthM / dx);
  const nz = Math.ceil(geo.heightM / dx);
  const estimatedFdsCells = nx * ny * nz;

  const estimatedFdsRamGb = Number((estimatedFdsCells * 1.7e-6).toFixed(2));
  const timeSteps = Math.max(200, simDurationS / Math.max(0.05, dx * 0.15));
  const coreFactor = 2 / Math.max(1, hardware.cpuCores);
  const estimatedFdsHoursOnHardware = Number(
    ((estimatedFdsCells * timeSteps * 1.1e-7 * coreFactor) / 3600).toFixed(1)
  );

  const estimatedAbmSeconds = Number(
    Math.max(0.05, evacAgents * (simDurationS / 2) * 1.2e-6).toFixed(2)
  );

  const fitsInRam = estimatedFdsRamGb <= hardware.ramGb * 0.78;
  const recommendations: string[] = [];

  if (!fitsInRam) {
    recommendations.push(
      `Malha FDS de ${(estimatedFdsCells / 1e6).toFixed(2)}M células requer ~${estimatedFdsRamGb} GB RAM (excede limite seguro de ${(hardware.ramGb * 0.78).toFixed(1)} GB em ${hardware.label}). Aumente Δx para >= ${(dx * 1.6).toFixed(2)} m ou modele apenas trecho crítico.`
    );
  } else {
    recommendations.push(
      `Malha FDS compatível com a memória disponível (${estimatedFdsRamGb} GB / ${hardware.ramGb} GB).`
    );
  }

  if (estimatedFdsHoursOnHardware > 24) {
    recommendations.push(
      `Tempo estimado de CFD (${estimatedFdsHoursOnHardware} h) inviável para notebook local; utilize malha multi-bloco (fina perto do fogo, grossa nos portais) ou estação multi-core.`
    );
  }

  recommendations.push(
    `Motor analítico + evacuação ABM local executa em ~${estimatedAbmSeconds} s sem depender de CFD.`
  );

  return {
    hardwareLabel: hardware.label,
    fdsCellSizeM: dx,
    estimatedFdsCells,
    estimatedFdsRamGb,
    estimatedFdsHoursOnHardware,
    evacuationAgents: evacAgents,
    estimatedAbmSeconds,
    fitsInRam,
    recommendations,
  };
}

/**
 * Validates .fds text structure and computes NIST FDS characteristic fire diameter D*
 * and mesh resolution ratio D* / dx (NIST FDS Validation Guide target: 4 to 16).
 */
export function validateFdsInput(
  fdsText: string,
  scenario: FireScenarioConfig,
  cellSizeM: number
): FdsValidationResult {
  const checks: FdsValidationResult['checks'] = [];
  const hasHead = /&HEAD\b/i.test(fdsText);
  const hasTime = /&TIME\b/i.test(fdsText);
  const hasReac = /&REAC\b/i.test(fdsText);
  const hasTail = /&TAIL\b/i.test(fdsText);
  const meshMatches = fdsText.match(/&MESH\b/gi) ?? [];
  const devcMatches = fdsText.match(/&DEVC\b/gi) ?? [];

  if (!hasHead) checks.push({ id: 'fds-head', severity: 'error', message: 'Bloco &HEAD ausente.' });
  if (!hasTime) checks.push({ id: 'fds-time', severity: 'error', message: 'Bloco &TIME ausente.' });
  if (!hasReac) checks.push({ id: 'fds-reac', severity: 'warning', message: 'Bloco &REAC ausente.' });
  if (meshMatches.length === 0) {
    checks.push({ id: 'fds-mesh', severity: 'error', message: 'Nenhuma malha &MESH declarada.' });
  }
  if (!hasTail) checks.push({ id: 'fds-tail', severity: 'error', message: 'Terminador &TAIL ausente.' });

  // D* = (Q_kW / (rho * cp * T_inf * sqrt(g)))^(2/5)
  const qKw = Math.max(500, scenario.peakHrrMw * 1000);
  const tInfK = scenario.ambientTempC + 273.15;
  const rho = 1.204 * (293.15 / tInfK);
  const cp = 1.005;
  const dStar = Math.pow(qKw / (rho * cp * tInfK * Math.sqrt(9.81)), 0.4);
  const dx = Math.max(0.15, cellSizeM);
  const ratio = dStar / dx;

  let resolutionQuality: FdsValidationResult['resolutionQuality'] = 'MODERATE';
  if (ratio < 4) {
    resolutionQuality = 'COARSE';
    checks.push({
      id: 'fds-res-coarse',
      severity: 'warning',
      message: `Razão D*/Δx = ${ratio.toFixed(1)} (< 4). Malha grossa para pluma do foco; recomenda-se refinamento local perto do incêndio.`,
    });
  } else if (ratio >= 10) {
    resolutionQuality = 'FINE';
    checks.push({
      id: 'fds-res-fine',
      severity: 'ok',
      message: `Razão D*/Δx = ${ratio.toFixed(1)} (faixa fina recomendada pelo Guia de Validação NIST FDS).`,
    });
  } else {
    checks.push({
      id: 'fds-res-mod',
      severity: 'ok',
      message: `Razão D*/Δx = ${ratio.toFixed(1)} (faixa moderada 4–10 aceitável para engenharia).`,
    });
  }

  const validSyntax = hasHead && hasTime && meshMatches.length > 0 && hasTail;
  if (validSyntax) {
    checks.unshift({
      id: 'fds-syntax',
      severity: 'ok',
      message: `Sintaxe NIST FDS 6.x verificada (${meshMatches.length} malha(s), ${devcMatches.length} sensores &DEVC).`,
    });
  }

  return {
    validSyntax,
    characteristicFireDiameterM: Number(dStar.toFixed(2)),
    resolutionRatioDStarDx: Number(ratio.toFixed(2)),
    resolutionQuality,
    meshCount: meshMatches.length,
    deviceCount: devcMatches.length,
    checks,
  };
}

/**
 * Generates a syntactically valid NIST FDS 6.x input file (.fds)
 * matching tunnel geometry, HRR ramp (including secondary fires), ventilation mode, and tenability devices.
 * Does NOT fabricate CFD results; intended strictly for local NIST FDS execution.
 */
export function generateFdsInputFile(
  projectCode: string,
  geo: TunnelGeometryConfig,
  scenario: FireScenarioConfig,
  cellSizeM = 0.5,
  simTimeS = 900
): string {
  const dx = Math.max(0.2, Math.min(1.0, cellSizeM));
  const halfW = Number((geo.widthM / 2).toFixed(2));
  const len = Number(geo.lengthM.toFixed(1));
  const h = Number(geo.heightM.toFixed(2));

  const iBar = Math.max(8, Math.round(geo.widthM / dx));
  const jBar = Math.max(20, Math.round(len / dx));
  const kBar = Math.max(8, Math.round(h / dx));

  const fireCurve = computeFireHrrCurve(scenario, 30);
  const maxSamples = fireCurve.points.filter((_, idx) => idx % 2 === 0 || idx === fireCurve.points.length - 1);
  const burnerAreaM2 = 10.0;
  const hrrpuaKwM2 = Math.round((scenario.peakHrrMw * 1000) / burnerAreaM2);

  const rampLines = maxSamples.slice(0, 24).map((pt) => {
    const frac = scenario.peakHrrMw > 0 ? Math.min(1.5, pt.hrrMw / scenario.peakHrrMw) : 0;
    return `&RAMP ID='HRR_RAMP', T=${pt.timeS.toFixed(1)}, F=${frac.toFixed(4)} /`;
  });

  const fireY0 = Math.max(5, scenario.fireChainageM - 2.0);
  const fireY1 = Math.min(len - 5, scenario.fireChainageM + 2.0);

  const secondaryLines: string[] = [];
  (scenario.secondaryFires ?? []).forEach((sf, idx) => {
    const sfY0 = Math.max(5, sf.chainageM - 1.8);
    const sfY1 = Math.min(len - 5, sf.chainageM + 1.8);
    const sfHrrpua = Math.round((sf.peakHrrMw * 1000) / 8.0);
    secondaryLines.push(
      `! Foco Secundário ${idx + 1}: ${sf.name} (Estaca ${sf.chainageM} m, atraso ${sf.ignitionDelayS} s)`,
      `&SURF ID='SEC_FIRE_${idx + 1}', HRRPUA=${sfHrrpua}, RAMP_Q='SEC_RAMP_${idx + 1}', COLOR='YELLOW' /`,
      `&RAMP ID='SEC_RAMP_${idx + 1}', T=0.0, F=0.0 /`,
      `&RAMP ID='SEC_RAMP_${idx + 1}', T=${sf.ignitionDelayS.toFixed(1)}, F=0.0 /`,
      `&RAMP ID='SEC_RAMP_${idx + 1}', T=${(sf.ignitionDelayS + 180).toFixed(1)}, F=1.0 /`,
      `&OBST XB=-1.1,1.1,${sfY0.toFixed(1)},${sfY1.toFixed(1)},0.0,0.7, SURF_ID='INERT' /`,
      `&VENT XB=-1.1,1.1,${sfY0.toFixed(1)},${sfY1.toFixed(1)},0.7,0.7, SURF_ID='SEC_FIRE_${idx + 1}' /`
    );
  });

  const ventSystemLines: string[] = [];
  const ventMode = scenario.ventilationSystem ?? 'longitudinal_jetfan';
  if (ventMode === 'point_extraction' || ventMode === 'transverse') {
    const extFlow = scenario.extractionFlowM3s ?? 140;
    const dampY0 = Math.max(10, scenario.fireChainageM - 15);
    const dampY1 = Math.min(len - 10, scenario.fireChainageM + 15);
    ventSystemLines.push(
      `! Extração Pontual / Damper de Teto (Vazão = ${extFlow} m³/s)`,
      `&SURF ID='EXHAUST_DAMPER', VOLUME_FLOW=${extFlow.toFixed(1)}, COLOR='MAGENTA' /`,
      `&VENT XB=-1.5,1.5,${dampY0.toFixed(1)},${dampY1.toFixed(1)},${h.toFixed(2)},${h.toFixed(2)}, SURF_ID='EXHAUST_DAMPER' /`
    );
  } else if (ventMode === 'saccardo') {
    const sacVel = scenario.saccardoVelocityMs ?? 28;
    ventSystemLines.push(
      `! Injetor Saccardo próximo ao Portal W (V_bocal = ${sacVel.toFixed(1)} m/s)`,
      `&SURF ID='SACCARDO_NOZZLE', VEL=-${sacVel.toFixed(1)}, COLOR='BLUE' /`,
      `&VENT XB=-1.8,1.8,15.0,19.0,${(h - 0.8).toFixed(2)},${h.toFixed(2)}, SURF_ID='SACCARDO_NOZZLE' /`
    );
  }

  const lines: string[] = [
    `! ============================================================================`,
    `! SYGMA TUNNEL FIRE & EVACUATION AI — NIST FDS 6.x Input File`,
    `! Desenvolvedor: SYGMA SMS AIS | Projeto: ${projectCode}`,
    `! AVISO: Arquivo de entrada para execução externa no FDS local. Não constitui resultado CFD.`,
    `! ============================================================================`,
    `&HEAD CHID='${projectCode.replace(/[^A-Za-z0-9_-]/g, '_')}', TITLE='${scenario.name}' /`,
    `&TIME T_END=${simTimeS.toFixed(1)} /`,
    `&MISC TMPA=${scenario.ambientTempC.toFixed(1)}, P_INF=${(scenario.ambientPressureKpa * 1000).toFixed(0)} /`,
    ``,
    `! Malha Computacional (${iBar} x ${jBar} x ${kBar} = ${(iBar * jBar * kBar).toLocaleString('en-US')} células)`,
    `&MESH IJK=${iBar},${jBar},${kBar}, XB=${(-halfW).toFixed(2)},${halfW.toFixed(2)},0.0,${len.toFixed(1)},0.0,${h.toFixed(2)} /`,
    ``,
    `! Reação Química e Rendimentos de Espécies`,
    `&REAC FUEL='TUNNEL_VEHICLE_FUEL',`,
    `      HEAT_OF_COMBUSTION=${(scenario.heatOfCombustionMjKg * 1000).toFixed(0)},`,
    `      CO_YIELD=${scenario.coYieldKgKg.toFixed(4)},`,
    `      SOOT_YIELD=${scenario.sootYieldKgKg.toFixed(4)},`,
    `      RADIATIVE_FRACTION=${scenario.radiativeFraction.toFixed(2)} /`,
    ``,
    `! Superfície do Incêndio Principal (${scenario.peakHrrMw.toFixed(1)} MW sobre ${burnerAreaM2.toFixed(1)} m²)`,
    `&SURF ID='FIRE_SURFACE', HRRPUA=${hrrpuaKwM2}, RAMP_Q='HRR_RAMP', COLOR='ORANGE' /`,
    ...rampLines,
    ``,
    `! Fonte de Ignição em Estaca ${scenario.fireChainageM} m`,
    `&OBST XB=-1.25,1.25,${fireY0.toFixed(1)},${fireY1.toFixed(1)},0.0,0.8, SURF_ID='INERT' /`,
    `&VENT XB=-1.25,1.25,${fireY0.toFixed(1)},${fireY1.toFixed(1)},0.8,0.8, SURF_ID='FIRE_SURFACE' /`,
    ...(secondaryLines.length > 0 ? ['', ...secondaryLines] : []),
    ``,
    `! Condições de Contorno dos Portais e Ventilação (${ventMode} · V = ${scenario.imposedVelocityMs.toFixed(2)} m/s)`,
    `&SURF ID='INFLOW_PORTAL', VEL=-${scenario.imposedVelocityMs.toFixed(2)}, COLOR='CYAN' /`,
    `&VENT MB='YMIN', SURF_ID='INFLOW_PORTAL' /`,
    `&VENT MB='YMAX', SURF_ID='OPEN' /`,
    ...(ventSystemLines.length > 0 ? ['', ...ventSystemLines] : []),
    ``,
    `! Planos de Visualização (Smokeview) e Sensores de Tenabilidade (z = 2.0 m)`,
    `&SLCF PBX=0.0, QUANTITY='TEMPERATURE' /`,
    `&SLCF PBX=0.0, QUANTITY='VISIBILITY' /`,
    `&SLCF PBX=0.0, QUANTITY='VELOCITY' /`,
    `&SLCF PBZ=2.0, QUANTITY='TEMPERATURE' /`,
    `&SLCF PBZ=2.0, QUANTITY='VOLUME FRACTION', SPEC_ID='CARBON MONOXIDE' /`,
    `&DEVC ID='TEMP_FIRE_CROWN', XYZ=0.0,${scenario.fireChainageM.toFixed(1)},${(h - 0.3).toFixed(2)}, QUANTITY='TEMPERATURE' /`,
    `&DEVC ID='VIS_UP_50M', XYZ=0.0,${Math.max(5, scenario.fireChainageM - 50).toFixed(1)},2.0, QUANTITY='VISIBILITY' /`,
    `&DEVC ID='VIS_DOWN_100M', XYZ=0.0,${Math.min(len - 5, scenario.fireChainageM + 100).toFixed(1)},2.0, QUANTITY='VISIBILITY' /`,
    `&DEVC ID='CO_DOWN_100M', XYZ=0.0,${Math.min(len - 5, scenario.fireChainageM + 100).toFixed(1)},2.0, QUANTITY='VOLUME FRACTION', SPEC_ID='CARBON MONOXIDE' /`,
    `&DEVC ID='TEMP_DOWN_100M', XYZ=0.0,${Math.min(len - 5, scenario.fireChainageM + 100).toFixed(1)},2.0, QUANTITY='TEMPERATURE' /`,
    `&TAIL /`,
  ];

  return lines.join('\n');
}
