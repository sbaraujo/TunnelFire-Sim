import type {
  EvacuationResult,
  FireScenarioConfig,
  ProtectionAndRiskConfig,
  ProtectionAndRiskResult,
  StructuralDesignCurve,
  TunnelGeometryConfig,
  VentilationAnalysisResult,
} from './types.ts';

export const DEFAULT_PROTECTION_AND_RISK_CONFIG: ProtectionAndRiskConfig = {
  fffs: {
    systemType: 'deluge_sprinkler',
    designDensityMmMin: 10.0,
    zoneLengthM: 30,
    activationTimeS: 120,
    durationMin: 60,
    pumpRedundancyNPlusOne: true,
  },
  detection: {
    systemType: 'linear_heat_fiber',
    sensorSpacingM: 25,
    alarmThresholdC: 58,
    verificationDelayS: 15,
  },
  structural: {
    liningType: 'pp_fiber_concrete',
    designCurve: 'RWS',
    exposureDurationMin: 120,
    rebarCoverMm: 50,
    slabThicknessMm: 300,
    ppFiberDosageKgM3: 2.0,
  },
  redundancy: {
    totalJetFansInstalled: 10,
    fansRequiredNormal: 8,
    dualPowerSupply: true,
    upsGeneratorBackup: true,
    pressurizedCrossPassages: true,
  },
  qra: {
    aadtVehiclesDay: 24000,
    hgvSharePct: 16,
    dangerousGoodsAllowed: false,
    congestionHoursDay: 2.0,
    peakOccupancyPerBus: 42,
  },
};

function designGasTempC(curve: StructuralDesignCurve, timeMin: number, ambientC: number): number {
  const t = Math.max(0, timeMin);
  if (curve === 'RWS') {
    // TNO / Rijkswaterstaat curve approximated up to 1350 C peak (NFPA 502)
    if (t <= 3) return ambientC + (1140 - ambientC) * (t / 3);
    if (t <= 10) return 1140 + (1200 - 1140) * ((t - 3) / 7);
    if (t <= 30) return 1200 + (1300 - 1200) * ((t - 10) / 20);
    if (t <= 60) return 1300 + (1350 - 1300) * ((t - 30) / 30);
    if (t <= 120) return 1350 - (1350 - 1200) * ((t - 60) / 60);
    return 1200;
  }
  if (curve === 'HC') {
    return ambientC + 1080 * (1 - 0.325 * Math.exp(-0.167 * t) - 0.675 * Math.exp(-2.5 * t));
  }
  if (curve === 'HC_INC') {
    return ambientC + 1280 * (1 - 0.325 * Math.exp(-0.167 * t) - 0.675 * Math.exp(-2.5 * t));
  }
  // ISO 834 standard cellulosic curve
  return ambientC + 345 * Math.log10(8 * t + 1);
}

/**
 * Computes Phase 7 engineering models:
 * 1) Fixed Fire Fighting System (FFFS) hydraulics & literature-calibrated HRR suppression estimate
 * 2) Alpert ceiling-jet fire detection latency
 * 3) 1D Explicit Finite-Difference transient concrete/rebar heat conduction + Eurocode 2 spalling check
 * 4) Series-parallel reliability / k-out-of-n redundancy & SPOF audit
 * 5) PIARC/OECD Event Tree Quantitative Risk Assessment (QRA), PLL & cumulative F-N curve
 */
export function computeProtectionAndRiskAnalysis(
  geometry: TunnelGeometryConfig,
  scenario: FireScenarioConfig,
  ventilation: VentilationAnalysisResult,
  evacuation: EvacuationResult,
  config: ProtectionAndRiskConfig
): ProtectionAndRiskResult {
  // 1. FFFS Hydraulics & Suppression Estimate
  const fffsActive = config.fffs.systemType !== 'none';
  const protectedWidthM = Math.max(4, geometry.widthM - geometry.sidewalkLeftWidthM - geometry.sidewalkRightWidthM);
  const protectedAreaM2 = protectedWidthM * config.fffs.zoneLengthM;
  // Simultaneous activation of 2 adjacent zones is standard per NFPA 502
  const simultaneousZones = 2;
  const rawWaterFlowLMin = fffsActive
    ? protectedAreaM2 * config.fffs.designDensityMmMin * simultaneousZones
    : 0;
  const reservoirVolumeM3 = (rawWaterFlowLMin / 1000) * config.fffs.durationMin;

  // Literature-bounded HRR attenuation (Ingason & Li, UPTUN, SOLIT) — explicitly marked ESTIMATED
  const baseEfficiencyMap: Record<ProtectionAndRiskConfig['fffs']['systemType'], number> = {
    none: 0,
    deluge_sprinkler: 0.42,
    high_pressure_water_mist: 0.38,
    cafs_foam: 0.55,
  };
  const baseEff = baseEfficiencyMap[config.fffs.systemType];
  // Early activation yields higher attenuation before full flashover
  const timingFactor = config.fffs.activationTimeS <= 120 ? 1.0 : config.fffs.activationTimeS <= 240 ? 0.8 : 0.6;
  const estimatedHrrReductionPct = fffsActive ? Math.round(baseEff * timingFactor * 100) : 0;
  const effectiveSuppressedHrrMw = Number(
    (scenario.peakHrrMw * (1 - estimatedHrrReductionPct / 100)).toFixed(2)
  );
  const destratificationRiskNote = fffsActive
    ? 'Atenção (NFPA 502 / PIARC): gotículas de água reduzem estratificação da fumaça por resfriamento e arrasto; manter evacuação ou ativar somente após confirmação/extração compatível.'
    : 'Sem sistema FFFS ativo: fumaça mantém estratificação térmica inicial antes da perda de flutuabilidade.';

  // 2. Fire Detection Latency (Alpert Ceiling Jet + t² growth)
  const hCrown = Math.max(2.5, geometry.heightM);
  const halfSpacing = Math.max(2.0, config.detection.sensorSpacingM / 2);
  let estimatedDetectionTimeS = 300;
  let hrrAtDetectionMw = 0.5;
  let ceilingJetTempAtAlarmC = scenario.ambientTempC;

  // Step through t = 5..600s with alpha * t^2 fire growth
  const velocityPenalty = 1 + 0.08 * Math.max(0, ventilation.imposedVelocityMs - 1.5);
  for (let t = 5; t <= 600; t += 5) {
    const qKw = Math.min(scenario.peakHrrMw * 1000, scenario.growthAlphaKwS2 * t * t);
    // Alpert ceiling jet temperature rise under tunnel confinement (~1.35x unconfined ceiling factor)
    const rEff = Math.max(0.18 * hCrown, halfSpacing * 0.6);
    const deltaT =
      (rEff / hCrown <= 0.18
        ? (16.9 * Math.pow(qKw, 2 / 3)) / Math.pow(hCrown, 5 / 3)
        : (5.38 * Math.pow(qKw / rEff, 2 / 3)) / hCrown) *
      (1.35 / velocityPenalty);

    const jetTemp = scenario.ambientTempC + deltaT;
    const opticalTrigger =
      config.detection.systemType === 'video_flame_smoke' ||
      config.detection.systemType === 'aspirating_smoke'
        ? qKw >= 250
        : false;

    if (jetTemp >= config.detection.alarmThresholdC || opticalTrigger) {
      estimatedDetectionTimeS = t + config.detection.verificationDelayS;
      hrrAtDetectionMw = Number((qKw / 1000).toFixed(2));
      ceilingJetTempAtAlarmC = Number(jetTemp.toFixed(1));
      break;
    }
  }

  // 3. 1D Finite-Difference Structural Concrete Heat Transfer (CALCULATED)
  const totalThicknessM = Math.max(0.15, config.structural.slabThicknessMm / 1000);
  const dx = 0.01; // 10 mm spatial step
  const nNodes = Math.max(15, Math.round(totalThicknessM / dx) + 1);
  const rebarIdx = Math.min(nNodes - 2, Math.max(1, Math.round(config.structural.rebarCoverMm / 1000 / dx)));

  // Thermal diffusivity alpha (m^2/s): fire protection board insulates outer nodes
  const alphaConcrete =
    config.structural.liningType === 'fire_protection_board'
      ? 2.2e-7
      : config.structural.liningType === 'cast_iron_segment'
      ? 1.1e-6
      : 5.2e-7; // Standard Eurocode concrete average ~0.52 mm^2/s

  // Convective + linearized radiative surface film coefficient h_eff (W/m²K)
  const kEff = config.structural.liningType === 'fire_protection_board' ? 0.35 : 1.35;
  const dt = 10; // 10 s stable explicit step (Fo = alpha*dt/dx^2 <= 0.11 < 0.5)
  const fo = (alphaConcrete * dt) / (dx * dx);
  const totalSec = Math.max(1800, config.structural.exposureDurationMin * 60);

  let temps = Array.from({ length: nNodes }, () => scenario.ambientTempC);
  const peakTemps = [...temps];
  const timeSeries: ProtectionAndRiskResult['structural']['timeSeries'] = [];
  let timeToRebar300CS: number | null = null;
  let timeToRebar500CS: number | null = null;

  for (let sec = 0; sec <= totalSec; sec += dt) {
    const tMin = sec / 60;
    const tGas = designGasTempC(config.structural.designCurve, tMin, scenario.ambientTempC);
    const tSurf = temps[0];
    // Stefan-Boltzmann radiative + convective transfer at exposed lining face
    const hRad =
      0.8 * 5.67e-8 * (Math.pow(tGas + 273.15, 2) + Math.pow(tSurf + 273.15, 2)) * (tGas + tSurf + 546.3);
    const hTotal = 25 + hRad;
    const biotFo = (hTotal * dx) / kEff;

    const next = [...temps];
    next[0] = (temps[0] + 2 * fo * (temps[1] + biotFo * tGas)) / (1 + 2 * fo * (1 + biotFo));
    for (let i = 1; i < nNodes - 1; i++) {
      next[i] = temps[i] + fo * (temps[i - 1] - 2 * temps[i] + temps[i + 1]);
    }
    // Adiabatic / soil-backed outer face
    next[nNodes - 1] = temps[nNodes - 1] + 2 * fo * (temps[nNodes - 2] - temps[nNodes - 1]);
    temps = next;

    for (let i = 0; i < nNodes; i++) {
      if (temps[i] > peakTemps[i]) peakTemps[i] = temps[i];
    }

    const rebarT = temps[rebarIdx];
    if (timeToRebar300CS === null && rebarT >= 300) timeToRebar300CS = sec;
    if (timeToRebar500CS === null && rebarT >= 500) timeToRebar500CS = sec;

    if (sec % 300 === 0) {
      timeSeries.push({
        timeMin: Number(tMin.toFixed(0)),
        gasTempC: Number(tGas.toFixed(1)),
        surfaceTempC: Number(temps[0].toFixed(1)),
        rebarTempC: Number(rebarT.toFixed(1)),
      });
    }
  }

  const maxSurfaceTempC = Number(peakTemps[0].toFixed(1));
  const maxRebarTempC = Number(peakTemps[rebarIdx].toFixed(1));

  let spallingRisk: ProtectionAndRiskResult['structural']['spallingRisk'] = 'LOW';
  let spallingReason =
    'Revestimento protegido termicamente ou dosagem adequada de fibras de polipropileno (>= 2 kg/m³).';

  if (config.structural.liningType === 'reinforced_concrete_standard' && maxSurfaceTempC > 380) {
    spallingRisk = 'HIGH';
    spallingReason =
      'Concreto convencional sem fibras PP sob curva térmica severa (> 380 °C na superfície): risco elevado de lascamento explosivo (spalling) segundo EN 1992-1-2.';
  } else if (
    config.structural.liningType === 'pp_fiber_concrete' &&
    config.structural.ppFiberDosageKgM3 < 1.5 &&
    maxSurfaceTempC > 450
  ) {
    spallingRisk = 'MODERATE';
    spallingReason =
      'Dosagem de fibra PP abaixo de 1,5–2,0 kg/m³ pode reduzir eficácia anti-spalling em curvas RWS/HC_inc.';
  } else if (maxRebarTempC > 500) {
    spallingRisk = 'MODERATE';
    spallingReason = 'Temperatura na armadura excede 500 °C; verificar perda de resistência do aço.';
  }

  const depthProfileMm = temps
    .filter((_, idx) => idx % 2 === 0 || idx === rebarIdx)
    .map((tVal, i, arr) => {
      const nodeIndex = Math.min(nNodes - 1, i * 2);
      return {
        depthMm: Math.round(nodeIndex * dx * 1000),
        finalTempC: Number(tVal.toFixed(1)),
        peakTempC: Number(peakTemps[nodeIndex].toFixed(1)),
      };
    });

  // 4. Redundancy & Reliability Model (k-out-of-n + SPOF audit)
  const nTotal = Math.max(1, config.redundancy.totalJetFansInstalled);
  const kReq = Math.min(nTotal, Math.max(1, config.redundancy.fansRequiredNormal));
  const singleFanAvail = 0.96; // Typical tunnel jet fan availability per PIARC reliability studies

  // Binomial sum P(X >= k)
  const comb = (n: number, k: number): number => {
    let res = 1;
    for (let i = 0; i < k; i++) res = (res * (n - i)) / (i + 1);
    return res;
  };
  let fanGroupAvail = 0;
  for (let i = kReq; i <= nTotal; i++) {
    fanGroupAvail +=
      comb(nTotal, i) * Math.pow(singleFanAvail, i) * Math.pow(1 - singleFanAvail, nTotal - i);
  }
  const powerAvail =
    (config.redundancy.dualPowerSupply ? 0.998 : 0.965) *
    (config.redundancy.upsGeneratorBackup ? 0.996 : 0.94);

  const ventilationAvailabilityPct = Number((fanGroupAvail * powerAvail * 100).toFixed(2));
  const fffsAvailabilityPct = fffsActive
    ? Number(((config.fffs.pumpRedundancyNPlusOne ? 0.992 : 0.945) * powerAvail * 100).toFixed(2))
    : 0;
  const exitAvail = config.redundancy.pressurizedCrossPassages ? 0.995 : 0.92;
  const overallSafetyAvailabilityPct = Number(
    ((ventilationAvailabilityPct / 100) * exitAvail * 100).toFixed(2)
  );

  const singlePointsOfFailure: string[] = [];
  if (nTotal <= kReq) {
    singlePointsOfFailure.push('Ventilação sem reserva N+1 (qualquer falha em ventilador compromete Vc).');
  }
  if (!config.redundancy.dualPowerSupply) {
    singlePointsOfFailure.push('Alimentação elétrica simples (sem dupla subestação/alimentador independente).');
  }
  if (!config.redundancy.upsGeneratorBackup) {
    singlePointsOfFailure.push('Ausência de gerador/no-break dedicado para ventilação e sinalização de emergência.');
  }
  if (fffsActive && !config.fffs.pumpRedundancyNPlusOne) {
    singlePointsOfFailure.push('Bomba FFFS sem redundância N+1.');
  }
  if (!config.redundancy.pressurizedCrossPassages) {
    singlePointsOfFailure.push('Saídas transversais sem pressurização diferencial para contenção de fumaça.');
  }

  // 5. QRA — Event Tree & F-N Curve (PIARC / OECD Reference Rates — ESTIMATED)
  const lenKm = Math.max(0.1, geometry.lengthM / 1000);
  const annualVehKm = config.qra.aadtVehiclesDay * 365 * lenKm;
  const hgvFrac = Math.min(0.6, Math.max(0, config.qra.hgvSharePct / 100));
  const pcVehKm = annualVehKm * (1 - hgvFrac);
  const hgvVehKm = annualVehKm * hgvFrac;

  // PIARC / OECD base tunnel fire frequencies per 10^8 veh-km:
  // Passenger cars ~1.5e-8 / veh-km; HGVs ~6.0e-8 / veh-km; DG tanker uplift if permitted
  const fPc = pcVehKm * 1.5e-8;
  const fHgv = hgvVehKm * 6.0e-8;
  const fDg = config.qra.dangerousGoodsAllowed ? hgvVehKm * 0.04 * 8.0e-8 : 0;
  const baseAnnualFireFrequency = fPc + fHgv + fDg;

  const pCongestion = Math.min(0.45, Math.max(0.03, config.qra.congestionHoursDay / 24));
  const pVentFail = Math.max(0.005, 1 - ventilationAvailabilityPct / 100);
  const pSupFail = fffsActive ? Math.max(0.02, 1 - fffsAvailabilityPct / 100) : 1.0;

  const baseIncap = Math.max(0, evacuation.incapacitatedCount);
  const busScale = Math.max(1, config.qra.peakOccupancyPerBus / 35);

  const eventTreeBranches = [
    {
      id: 'b1-pc-controlled',
      label: 'Incêndio Leve (Passeio) · Fluxo Livre + Ventilação OK',
      annualFrequency: fPc * (1 - pCongestion) * (1 - pVentFail),
      estimatedFatalitiesN: Math.max(0, Math.round(baseIncap * 0.1)),
    },
    {
      id: 'b2-pc-congested-fail',
      label: 'Incêndio Passeio/Ônibus · Congestionamento + Falha Ventilação',
      annualFrequency: fPc * pCongestion * pVentFail,
      estimatedFatalitiesN: Math.max(1, Math.round((baseIncap + 3) * busScale)),
    },
    {
      id: 'b3-hgv-controlled',
      label: 'Incêndio HGV · Ventilação & Rotas Operacionais',
      annualFrequency: fHgv * (1 - pVentFail) * (1 - pSupFail * 0.4),
      estimatedFatalitiesN: Math.max(1, Math.round(baseIncap * 0.7 + 1)),
    },
    {
      id: 'b4-hgv-congested-ventfail',
      label: 'Incêndio HGV Severo · Congestionamento + Falha Ventilação/FFFS',
      annualFrequency: fHgv * pCongestion * pVentFail * pSupFail,
      estimatedFatalitiesN: Math.max(8, Math.round((baseIncap + 14) * busScale)),
    },
    {
      id: 'b5-dg-catastrophic',
      label: config.qra.dangerousGoodsAllowed
        ? 'Carga Perigosa (BLEVE / Pool Fire) · Congestionamento'
        : 'Incêndio Múltiplo / Propagação Extrema · Falha Múltipla',
      annualFrequency: config.qra.dangerousGoodsAllowed
        ? fDg * pCongestion
        : fHgv * pCongestion * 0.05 * pVentFail,
      estimatedFatalitiesN: config.qra.dangerousGoodsAllowed ? Math.round(35 * busScale) : Math.round(22 * busScale),
    },
  ].filter((b) => b.annualFrequency > 0);

  const potentialLossOfLifeYear = eventTreeBranches.reduce(
    (sum, b) => sum + b.annualFrequency * b.estimatedFatalitiesN,
    0
  );

  // Build cumulative F(>= N) at standard N bins
  const nBins = [1, 2, 5, 10, 20, 50];
  const fnCurve = nBins.map((nVal) => {
    const cumFreq = eventTreeBranches
      .filter((b) => b.estimatedFatalitiesN >= nVal)
      .reduce((acc, b) => acc + b.annualFrequency, 0);
    // PIARC / European ALARP reference per tunnel-year (slope -1 to -2)
    const alarpUpperLimit = 1e-2 / Math.pow(nVal, 1.5);
    const alarpLowerLimit = 1e-4 / Math.pow(nVal, 1.5);
    return {
      nFatalities: nVal,
      cumulativeFrequency: Number(cumFreq.toExponential(3)),
      alarpUpperLimit: Number(alarpUpperLimit.toExponential(3)),
      alarpLowerLimit: Number(alarpLowerLimit.toExponential(3)),
    };
  });

  const exceedsUpper = fnCurve.some((pt) => pt.cumulativeFrequency > pt.alarpUpperLimit);
  const aboveLower = fnCurve.some((pt) => pt.cumulativeFrequency > pt.alarpLowerLimit);
  const riskClassification: ProtectionAndRiskResult['qra']['riskClassification'] = exceedsUpper
    ? 'UNACCEPTABLE'
    : aboveLower
    ? 'ALARP'
    : 'ACCEPTABLE';

  return {
    fffs: {
      active: fffsActive,
      waterFlowLMin: Number(rawWaterFlowLMin.toFixed(0)),
      reservoirVolumeM3: Number(reservoirVolumeM3.toFixed(1)),
      estimatedHrrReductionPct,
      effectiveSuppressedHrrMw,
      destratificationRiskNote,
      provenance: 'ESTIMATED',
    },
    detection: {
      estimatedDetectionTimeS,
      hrrAtDetectionMw,
      ceilingJetTempAtAlarmC,
      provenance: 'CALCULATED',
    },
    structural: {
      maxSurfaceTempC,
      maxRebarTempC,
      timeToRebar300CS,
      timeToRebar500CS,
      spallingRisk,
      spallingReason,
      depthProfileMm,
      timeSeries,
      provenance: 'CALCULATED',
    },
    redundancy: {
      ventilationAvailabilityPct,
      fffsAvailabilityPct,
      overallSafetyAvailabilityPct,
      kOutOfNStatus: `${kReq}-de-${nTotal} ventiladores requeridos`,
      singlePointsOfFailure,
      provenance: 'CALCULATED',
    },
    qra: {
      baseAnnualFireFrequency: Number(baseAnnualFireFrequency.toFixed(5)),
      potentialLossOfLifeYear: Number(potentialLossOfLifeYear.toFixed(5)),
      riskClassification,
      eventTreeBranches: eventTreeBranches.map((b) => ({
        ...b,
        annualFrequency: Number(b.annualFrequency.toExponential(3)),
      })),
      fnCurve,
      provenance: 'ESTIMATED',
      assumptions: [
        'Taxas base de incêndio por veículos·km calibradas por faixa PIARC/OECD (1,5×10⁻⁸ passeio; 6,0×10⁻⁸ HGV por veíc·km).',
        'Consequências N acopladas à saída de incapacitação/ASET-RSET da simulação ABM do cenário ativo.',
        'Limites ALARP exibidos como critério de referência social anual por túnel (inclinação -1,5 em gráfico log-log).',
      ],
    },
  };
}
