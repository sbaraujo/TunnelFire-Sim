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

  // 5. QRA — Detailed 10-Branch Event Tree, Fatality Assessment, F-N Curve & NFPA 502 Audit
  const lenKm = Math.max(0.1, geometry.lengthM / 1000);
  const annualVehKm = config.qra.aadtVehiclesDay * 365 * lenKm;
  const hgvFrac = Math.min(0.6, Math.max(0, config.qra.hgvSharePct / 100));
  const busFrac = 0.04; // Standard intercity/urban bus share of fleet
  const pcFrac = Math.max(0.3, 1 - hgvFrac - busFrac);

  const pcVehKm = annualVehKm * pcFrac;
  const busVehKm = annualVehKm * busFrac;
  const hgvVehKm = annualVehKm * hgvFrac;

  // PIARC / OECD base tunnel fire frequencies per 10^8 veh-km (ESTIMATED)
  const fPc = pcVehKm * 1.5e-8;
  const fBus = busVehKm * 3.8e-8;
  const fHgv = hgvVehKm * 6.0e-8;
  const fDg = config.qra.dangerousGoodsAllowed ? hgvVehKm * 0.04 * 8.0e-8 : 0;
  const baseAnnualFireFrequency = fPc + fBus + fHgv + fDg;

  const pCongestion = Math.min(0.45, Math.max(0.03, config.qra.congestionHoursDay / 24));
  const pFreeFlow = 1 - pCongestion;
  const pVentFail = Math.max(0.004, 1 - ventilationAvailabilityPct / 100);
  const pVentOk = 1 - pVentFail;
  const pSupFail = fffsActive ? Math.max(0.02, 1 - fffsAvailabilityPct / 100) : 1.0;
  const pSupOk = 1 - pSupFail;
  const pExitFail = config.redundancy.pressurizedCrossPassages ? 0.015 : 0.14;
  const pExitOk = 1 - pExitFail;

  // Couple fatality magnitude N to ABM incapacitation, ASET/RSET margin, and vehicle occupancy
  const abmIncap = Math.max(0, evacuation.incapacitatedCount);
  const marginDeficitFactor =
    evacuation.safetyMarginS < 0 ? Math.min(2.2, 1 + Math.abs(evacuation.safetyMarginS) / 180) : 1.0;
  const busScale = Math.max(0.8, config.qra.peakOccupancyPerBus / 40);
  const egressSpacingM = (() => {
    const exits = geometry.elements
      .filter((el) => el.type === 'cross_passage' || el.type === 'emergency_exit' || el.type === 'refuge_area')
      .map((el) => el.chainageM)
      .sort((a, b) => a - b);
    const pts = [0, ...exits, geometry.lengthM];
    let maxGap = 0;
    for (let i = 1; i < pts.length; i++) maxGap = Math.max(maxGap, pts[i] - pts[i - 1]);
    return maxGap;
  })();
  const spacingPenalty = egressSpacingM > 300 ? 1.35 : 1.0;

  interface RawBranch {
    id: string;
    label: string;
    vehicleClass: 'Passeio/BEV' | 'Ônibus' | 'HGV Carga' | 'Tanque/Múltiplo';
    mitigationState: string;
    annualFrequency: number;
    baselineFrequency: number;
    estimatedFatalitiesN: number;
  }

  const rawBranches: RawBranch[] = [
    {
      id: 'et-01-pc-free-ok',
      label: 'Passeio/BEV · Fluxo livre, ventilação e saídas operacionais',
      vehicleClass: 'Passeio/BEV',
      mitigationState: 'Ventilação OK + Auto-resgate',
      annualFrequency: fPc * pFreeFlow * pVentOk,
      baselineFrequency: fPc * pFreeFlow * 0.75,
      estimatedFatalitiesN: 0,
    },
    {
      id: 'et-02-pc-cong-ok',
      label: 'Passeio/BEV · Congestionamento com ventilação e detecção ativas',
      vehicleClass: 'Passeio/BEV',
      mitigationState: 'Ventilação OK + Saídas OK',
      annualFrequency: fPc * pCongestion * pVentOk * pExitOk,
      baselineFrequency: fPc * pCongestion * 0.45,
      estimatedFatalitiesN: Math.max(1, Math.round((abmIncap * 0.15 + 1) * spacingPenalty)),
    },
    {
      id: 'et-03-pc-cong-fail',
      label: 'Passeio/BEV · Congestionamento com falha de controle de fumaça',
      vehicleClass: 'Passeio/BEV',
      mitigationState: 'Falha Ventilação / Back-layering',
      annualFrequency: fPc * pCongestion * (pVentFail + pVentOk * pExitFail),
      baselineFrequency: fPc * pCongestion * 0.55,
      estimatedFatalitiesN: Math.max(3, Math.round((abmIncap * 0.45 + 3) * marginDeficitFactor * spacingPenalty)),
    },
    {
      id: 'et-04-bus-vent-ok',
      label: 'Ônibus (30 MW) · Ventilação Vc atingida e evacuação assistida',
      vehicleClass: 'Ônibus',
      mitigationState: fffsActive ? 'Ventilação OK + FFFS' : 'Ventilação OK',
      annualFrequency: fBus * pVentOk * pExitOk,
      baselineFrequency: fBus * 0.4,
      estimatedFatalitiesN: Math.max(2, Math.round((abmIncap * 0.35 + 2) * busScale * spacingPenalty)),
    },
    {
      id: 'et-05-bus-cong-fail',
      label: 'Ônibus (30 MW) · Congestionamento + falha ventilação/pressurização',
      vehicleClass: 'Ônibus',
      mitigationState: 'Falha Ventilação / Saídas',
      annualFrequency: fBus * (pVentFail + pVentOk * pExitFail),
      baselineFrequency: fBus * 0.6,
      estimatedFatalitiesN: Math.max(10, Math.round((abmIncap + 12) * busScale * marginDeficitFactor * spacingPenalty)),
    },
    {
      id: 'et-06-hgv-sup',
      label: 'HGV (50–150 MW) · FFFS ativo + controle de fumaça Vc',
      vehicleClass: 'HGV Carga',
      mitigationState: fffsActive ? 'FFFS Ativo + Vc OK' : 'Vc OK (Sem FFFS)',
      annualFrequency: fHgv * pVentOk * (fffsActive ? pSupOk : 0.35),
      baselineFrequency: fHgv * 0.2,
      estimatedFatalitiesN: Math.max(1, Math.round((abmIncap * 0.3 + 2) * spacingPenalty)),
    },
    {
      id: 'et-07-hgv-unsup-ok',
      label: 'HGV (50–150 MW) · Sem supressão eficaz, ventilação Vc operacional',
      vehicleClass: 'HGV Carga',
      mitigationState: 'Vc OK / Sem Supressão',
      annualFrequency: fHgv * pFreeFlow * pVentOk * (fffsActive ? pSupFail : 0.65),
      baselineFrequency: fHgv * pFreeFlow * 0.8,
      estimatedFatalitiesN: Math.max(4, Math.round((abmIncap * 0.6 + 5) * marginDeficitFactor * spacingPenalty)),
    },
    {
      id: 'et-08-hgv-cong-fail',
      label: 'HGV Severo · Congestionamento + perda de controle de fumaça',
      vehicleClass: 'HGV Carga',
      mitigationState: 'Falha Ventilação + Sem Supressão',
      annualFrequency: fHgv * pCongestion * (pVentFail + pVentOk * pSupFail * pExitFail),
      baselineFrequency: fHgv * pCongestion * 0.65,
      estimatedFatalitiesN: Math.max(16, Math.round((abmIncap + 18) * busScale * marginDeficitFactor * spacingPenalty)),
    },
    {
      id: 'et-09-hgv-multi',
      label: 'Incêndio Múltiplo / Propagação entre veículos sem FFFS',
      vehicleClass: 'Tanque/Múltiplo',
      mitigationState: 'Propagação + Falha Múltipla',
      annualFrequency: fHgv * pCongestion * (fffsActive ? 0.04 * pSupFail : 0.14) * (pVentFail + 0.08),
      baselineFrequency: fHgv * pCongestion * 0.15,
      estimatedFatalitiesN: Math.max(28, Math.round((abmIncap + 28) * busScale * spacingPenalty)),
    },
    {
      id: 'et-10-dg-tanker',
      label: config.qra.dangerousGoodsAllowed
        ? 'Carga Perigosa / Tanque (200 MW · BLEVE / Pool Fire) em fila'
        : 'Evento Extremo Residual de Alta Severidade (Colapso localizado / Flash)',
      vehicleClass: 'Tanque/Múltiplo',
      mitigationState: config.qra.dangerousGoodsAllowed ? 'Tráfego ADR/MOPP Permitido' : 'Restrição ADR Ativa',
      annualFrequency: config.qra.dangerousGoodsAllowed
        ? fDg * (pCongestion * 0.75 + pFreeFlow * pVentFail)
        : fHgv * 0.006 * pVentFail,
      baselineFrequency: config.qra.dangerousGoodsAllowed ? fDg * 0.85 : fHgv * 0.03,
      estimatedFatalitiesN: config.qra.dangerousGoodsAllowed
        ? Math.max(45, Math.round(55 * busScale * spacingPenalty))
        : Math.max(35, Math.round(38 * busScale)),
    },
  ];

  const potentialLossOfLifeYear = rawBranches.reduce(
    (sum, b) => sum + b.annualFrequency * b.estimatedFatalitiesN,
    0
  );
  const baselinePllYear = rawBranches.reduce(
    (sum, b) => sum + b.baselineFrequency * b.estimatedFatalitiesN,
    0
  );
  const riskReductionPct =
    baselinePllYear > 0
      ? Number(Math.max(0, ((baselinePllYear - potentialLossOfLifeYear) / baselinePllYear) * 100).toFixed(1))
      : 0;

  const eventTreeBranches = rawBranches.map((b) => {
    const contrib = b.annualFrequency * b.estimatedFatalitiesN;
    return {
      id: b.id,
      label: b.label,
      vehicleClass: b.vehicleClass,
      mitigationState: b.mitigationState,
      annualFrequency: Number(b.annualFrequency.toExponential(3)),
      estimatedFatalitiesN: b.estimatedFatalitiesN,
      expectedPllContribution: Number(contrib.toExponential(3)),
      pllSharePct:
        potentialLossOfLifeYear > 0
          ? Number(((contrib / potentialLossOfLifeYear) * 100).toFixed(1))
          : 0,
    };
  });

  // Detailed 12-bin cumulative F-N curve (Mitigated vs Unmitigated Baseline)
  const nBins = [1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 75, 100];
  const fnCurve = nBins.map((nVal) => {
    const cumFreq = rawBranches
      .filter((b) => b.estimatedFatalitiesN >= nVal)
      .reduce((acc, b) => acc + b.annualFrequency, 0);
    const baseFreq = rawBranches
      .filter((b) => b.estimatedFatalitiesN >= nVal)
      .reduce((acc, b) => acc + b.baselineFrequency, 0);
    // PIARC / European ALARP reference per tunnel-year (slope -1.5 in log-log)
    const alarpUpperLimit = 1e-2 / Math.pow(nVal, 1.5);
    const alarpLowerLimit = 1e-4 / Math.pow(nVal, 1.5);
    return {
      nFatalities: nVal,
      cumulativeFrequency: Number(cumFreq.toExponential(3)),
      baselineFrequency: Number(baseFreq.toExponential(3)),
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

  // NFPA 502 Tunnel Category Classification (Ch. 7 / Table 7.2)
  let nfpa502Category: ProtectionAndRiskResult['qra']['nfpa502Category'] = 'D';
  let nfpa502CategoryRationale = '';
  if (geometry.lengthM < 90) {
    nfpa502Category = 'X';
    nfpa502CategoryRationale = 'Extensão < 90 m: Categoria X (NFPA 502).';
  } else if (geometry.lengthM < 240) {
    nfpa502Category = 'A';
    nfpa502CategoryRationale = 'Extensão 90–240 m: Categoria A (NFPA 502).';
  } else if (geometry.lengthM < 300) {
    nfpa502Category = 'B';
    nfpa502CategoryRationale = 'Extensão 240–300 m: Categoria B (NFPA 502).';
  } else if (geometry.lengthM < 1000) {
    nfpa502Category = config.qra.aadtVehiclesDay > 25000 || config.qra.dangerousGoodsAllowed ? 'D' : 'C';
    nfpa502CategoryRationale =
      nfpa502Category === 'D'
        ? 'Extensão 300–1000 m com TMDA > 25.000 ou cargas perigosas: elevada para Categoria D (NFPA 502).'
        : 'Extensão 300–1000 m: Categoria C (NFPA 502).';
  } else {
    nfpa502Category = 'D';
    nfpa502CategoryRationale = 'Extensão >= 1.000 m: Categoria D (nível máximo de exigência NFPA 502).';
  }

  const requiresFullControls = nfpa502Category === 'C' || nfpa502Category === 'D';
  const nfpa502Checks: ProtectionAndRiskResult['qra']['nfpa502Checks'] = [
    {
      id: 'nfpa-egress-spacing',
      clause: 'NFPA 502 §7.16.6',
      requirement: 'Espaçamento máximo entre saídas de emergência / cross-passages',
      measuredValue: `${egressSpacingM.toFixed(0)} m`,
      targetCriterion: requiresFullControls ? '<= 300 m (recomendado <= 250 m)' : 'Rotas até portais',
      status: !requiresFullControls || egressSpacingM <= 250 ? 'PASS' : egressSpacingM <= 300 ? 'WARNING' : 'FAIL',
      mitigation:
        egressSpacingM > 300
          ? 'Inserir galerias transversais ou áreas de refúgio intermediárias para limitar caminhamento <= 300 m.'
          : 'Conforme com limite máximo normativo.',
    },
    {
      id: 'nfpa-critical-velocity',
      clause: 'NFPA 502 §11.4 & Anexo D',
      requirement: 'Controle de fumaça / Velocidade crítica longitudinal (Back-layering = 0 m)',
      measuredValue: `V_imp = ${ventilation.imposedVelocityMs.toFixed(2)} m/s vs Vc = ${ventilation.recommendedVcMs.toFixed(2)} m/s`,
      targetCriterion: 'V_imp >= Vc recomendada',
      status: ventilation.backlayeringControlled ? 'PASS' : requiresFullControls ? 'FAIL' : 'WARNING',
      mitigation: ventilation.backlayeringControlled
        ? 'Back-layering controlado para o incêndio de projeto.'
        : `Elevar velocidade imposta para >= ${ventilation.recommendedVcMs.toFixed(2)} m/s ou ativar extração pontual.`,
    },
    {
      id: 'nfpa-tenability',
      clause: 'NFPA 502 Anexo B (ASET/RSET & FED)',
      requirement: 'Tenabilidade nas rotas de fuga durante evacuação (RSET95 < ASET)',
      measuredValue: `RSET95=${evacuation.rset95PctS.toFixed(0)}s / ASET=${evacuation.asetMinMZoneS.toFixed(0)}s · FED=${evacuation.maxFedObserved.toFixed(3)}`,
      targetCriterion: 'ASET > RSET95 e FED < 0.30',
      status:
        evacuation.tenableForAll && evacuation.maxFedObserved < 0.3
          ? 'PASS'
          : evacuation.incapacitatedCount === 0
          ? 'WARNING'
          : 'FAIL',
      mitigation:
        evacuation.tenableForAll && evacuation.maxFedObserved < 0.3
          ? 'Margem de segurança positiva e dose tóxica abaixo do limiar conservador.'
          : 'Reduzir tempo de detecção/alarme, ampliar largura de saída ou reforçar extração de fumaça.',
    },
    {
      id: 'nfpa-structural',
      clause: 'NFPA 502 §7.3 (Curva RWS / EN 1992-1-2)',
      requirement: 'Proteção estrutural contra incêndio severo e controle de spalling',
      measuredValue: `T_armadura=${maxRebarTempC} °C · Spalling ${spallingRisk}`,
      targetCriterion: 'T_armadura <= 300–500 °C e Spalling LOW',
      status:
        spallingRisk === 'HIGH'
          ? 'FAIL'
          : spallingRisk === 'MODERATE' || maxRebarTempC > 500
          ? 'WARNING'
          : 'PASS',
      mitigation:
        spallingRisk === 'LOW' && maxRebarTempC <= 500
          ? 'Revestimento atende aos limites térmicos de integridade estrutural.'
          : 'Adotar concreto com fibras de polipropileno (>= 2 kg/m³) ou placa passiva corta-fogo.',
    },
    {
      id: 'nfpa-power-redundancy',
      clause: 'NFPA 502 Cap. 12 & Redundância N+1',
      requirement: 'Alimentação elétrica dupla, backup de emergência e reserva de ventilação',
      measuredValue: `${ventilationAvailabilityPct}% disp. · ${singlePointsOfFailure.length} SPOF`,
      targetCriterion: '0 SPOF críticos e dupla alimentação',
      status:
        singlePointsOfFailure.length === 0
          ? 'PASS'
          : config.redundancy.dualPowerSupply
          ? 'WARNING'
          : 'FAIL',
      mitigation:
        singlePointsOfFailure.length === 0
          ? 'Sistemas críticos com redundância N+1 verificada.'
          : singlePointsOfFailure[0],
    },
    {
      id: 'nfpa-qra-alarp',
      clause: 'NFPA 502 §4.3 / PIARC QRA F-N',
      requirement: 'Avaliação Quantitativa de Risco Social (Curva F-N vs Critério ALARP)',
      measuredValue: `PLL=${potentialLossOfLifeYear.toExponential(2)} fat/ano · ${riskClassification}`,
      targetCriterion: 'Curva F-N abaixo do limite superior ALARP',
      status:
        riskClassification === 'ACCEPTABLE'
          ? 'PASS'
          : riskClassification === 'ALARP'
          ? 'WARNING'
          : 'FAIL',
      mitigation:
        riskClassification === 'UNACCEPTABLE'
          ? 'Reduzir frequência/consequência: implantar FFFS, restringir cargas perigosas em horário de pico ou adicionar saídas.'
          : 'Risco dentro da região tolerável/ALARP; manter medidas de mitigação monitoradas.',
    },
  ];

  const hasFail = nfpa502Checks.some((c) => c.status === 'FAIL');
  const hasWarn = nfpa502Checks.some((c) => c.status === 'WARNING');
  const nfpa502ComplianceStatus: ProtectionAndRiskResult['qra']['nfpa502ComplianceStatus'] = hasFail
    ? 'NON_COMPLIANT'
    : hasWarn
    ? 'CONDITIONAL_ALARP'
    : 'COMPLIANT';

  const individualRiskPer100MVehKm =
    annualVehKm > 0 ? Number(((potentialLossOfLifeYear / annualVehKm) * 1e8).toFixed(3)) : 0;
  const pllPerKmYear = Number((potentialLossOfLifeYear / lenKm).toFixed(5));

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
      potentialLossOfLifeYear: Number(potentialLossOfLifeYear.toExponential(3)),
      baselinePllYear: Number(baselinePllYear.toExponential(3)),
      riskReductionPct,
      individualRiskPer100MVehKm,
      pllPerKmYear,
      riskClassification,
      nfpa502Category,
      nfpa502CategoryRationale,
      nfpa502ComplianceStatus,
      nfpa502Checks,
      eventTreeBranches,
      fnCurve,
      provenance: 'ESTIMATED',
      assumptions: [
        'Taxas base de incêndio calibradas por referências PIARC/OECD (1,5×10⁻⁸ passeio; 3,8×10⁻⁸ ônibus; 6,0×10⁻⁸ HGV por veíc·km).',
        'Árvore de eventos de 10 ramos combinando classe veicular, congestionamento, disponibilidade de ventilação Vc, FFFS e pressurização de saídas.',
        'Consequências N acopladas à incapacitação Purser FED, margem ASET/RSET e penalidade de espaçamento de saídas (> 300 m).',
        'Curva F-N comparada simultaneamente com cenário base não mitigado e limites ALARP (inclinação -1,5 em escala log-log) + auditoria NFPA 502 (Categorias X–D).',
      ],
    },
  };
}
