import { computeGeometryMetrics } from './geometryEngine.ts';
import type {
  CorrelationMethodResult,
  FireScenarioConfig,
  TunnelGeometryConfig,
  VentilationAnalysisResult,
} from './types.ts';

const G = 9.81; // m/s^2
const CP_AIR = 1.005; // kJ/(kg·K)
const R_AIR = 287.058; // J/(kg·K)

/**
 * Computes critical velocity across recognized engineering correlations
 * (NFPA 502 / Kennedy, Wu & Bakar 2000, Oka & Atkinson 1995, Thomas 1968),
 * evaluates back-layering length (Li et al. 2010), piston effect, extraction/Saccardo
 * contribution, and 1D longitudinal pressure balance.
 */
export function computeVentilationAnalysis(
  geo: TunnelGeometryConfig,
  scenario: FireScenarioConfig
): VentilationAnalysisResult {
  const geoMetrics = computeGeometryMetrics(geo);
  const A = geoMetrics.crossSectionAreaM2;
  const Dh = geoMetrics.hydraulicDiameterM;
  const H = Math.max(2.0, geo.heightM);
  const W = Math.max(2.0, geo.widthM);
  const Kg = geoMetrics.gradeFactorKg;
  const ventSystem = scenario.ventilationSystem ?? 'longitudinal_jetfan';

  const T0 = scenario.ambientTempC + 273.15; // K
  const P0Pa = scenario.ambientPressureKpa * 1000;
  const rho0 = P0Pa / (R_AIR * T0); // kg/m^3

  // Include secondary fires if active in combined peak
  const extraMw = (scenario.secondaryFires ?? []).reduce((acc, sf) => acc + sf.peakHrrMw, 0);
  const effectivePeakMw = scenario.peakHrrMw + extraMw;

  const qTotalKw = Math.max(100, effectivePeakMw * 1000);
  const qConvKw = qTotalKw * Math.max(0.3, Math.min(0.95, scenario.convectiveFraction));

  // 1. NFPA 502 / Kennedy (2020/2023 Annex D)
  const K1 = 0.606;
  let vcNfpa = 2.5;
  let tfNfpaK = T0 + 150;
  for (let i = 0; i < 80; i++) {
    tfNfpaK = qConvKw / (rho0 * CP_AIR * A * Math.max(0.2, vcNfpa)) + T0;
    const nextVc =
      K1 * Kg * Math.pow((G * H * qConvKw) / (rho0 * CP_AIR * A * tfNfpaK), 1 / 3);
    if (Math.abs(nextVc - vcNfpa) < 1e-6) {
      vcNfpa = nextVc;
      break;
    }
    vcNfpa = 0.5 * vcNfpa + 0.5 * nextVc;
  }

  const nfpaRes: CorrelationMethodResult = {
    methodId: 'nfpa_502',
    methodName: 'NFPA 502 / Kennedy (Anexo D)',
    standardRef: 'NFPA 502 (2020/2023) Eq. D.1.1–D.1.3',
    criticalVelocityMs: Number(vcNfpa.toFixed(3)),
    hotGasTempC: Number((tfNfpaK - 273.15).toFixed(1)),
    froudeNumber: 4.5,
    qStar: null,
    validity: effectivePeakMw > 100 ? 'CAUTION' : 'IN_DOMAIN',
    validityMessage:
      effectivePeakMw > 100
        ? 'HRR > 100 MW: NFPA 502 tende a superestimar levemente frente à saturação experimental; comparar com Wu-Bakar.'
        : 'Dentro do domínio padrão (incêndios veiculares até 100 MW, Fr_c = 4,5).',
    provenance: 'CALCULATED',
  };

  // 2. Wu & Bakar (2000)
  const qStarDh = qTotalKw / (rho0 * CP_AIR * T0 * Math.sqrt(G) * Math.pow(Dh, 2.5));
  const vStarWu = qStarDh <= 0.2 ? 0.4 * Math.pow(qStarDh / 0.2, 1 / 3) : 0.4;
  const vcWu = vStarWu * Math.sqrt(G * Dh) * Kg;

  const wuRes: CorrelationMethodResult = {
    methodId: 'wu_bakar',
    methodName: 'Wu & Bakar (2000)',
    standardRef: 'Fire Safety Journal 35 (2000), pp. 363–390',
    criticalVelocityMs: Number(vcWu.toFixed(3)),
    hotGasTempC: null,
    froudeNumber: null,
    qStar: Number(qStarDh.toFixed(4)),
    validity: Dh >= 1.5 && Dh <= 16 ? 'IN_DOMAIN' : 'CAUTION',
    validityMessage:
      qStarDh > 0.2
        ? `Regime supercrítico saturado (Q* = ${qStarDh.toFixed(3)} > 0,20): V* atinge platô de 0,40.`
        : `Regime subsaturado (Q* = ${qStarDh.toFixed(3)} <= 0,20): dependência cúbica Q*^(1/3).`,
    provenance: 'CALCULATED',
  };

  // 3. Oka & Atkinson (1995)
  const qStarH = qTotalKw / (rho0 * CP_AIR * T0 * Math.sqrt(G) * Math.pow(H, 2.5));
  const vStarOka = qStarH <= 0.124 ? 0.35 * Math.pow(qStarH / 0.124, 1 / 3) : 0.35;
  const vcOka = vStarOka * Math.sqrt(G * H) * Kg;

  const okaRes: CorrelationMethodResult = {
    methodId: 'oka_atkinson',
    methodName: 'Oka & Atkinson (1995)',
    standardRef: 'Fire Safety Journal 25 (1995), pp. 305–322',
    criticalVelocityMs: Number(vcOka.toFixed(3)),
    hotGasTempC: null,
    froudeNumber: null,
    qStar: Number(qStarH.toFixed(4)),
    validity: W / H > 2.2 ? 'CAUTION' : 'IN_DOMAIN',
    validityMessage:
      W / H > 2.2
        ? 'Razão largura/altura > 2,2: Oka-Atkinson não corrige largura via Dh (preferir Wu-Bakar).'
        : 'Aplicável para seções compactas; incorpora saturação em Q*_H > 0,124.',
    provenance: 'CALCULATED',
  };

  // 4. Thomas (1968)
  const vcThomas = Math.pow((G * qConvKw * H) / (rho0 * CP_AIR * T0 * W), 1 / 3) * Kg;

  const thomasRes: CorrelationMethodResult = {
    methodId: 'thomas',
    methodName: 'Thomas (1968 — Clássica)',
    standardRef: 'Fire Research Station Note 723 (1968)',
    criticalVelocityMs: Number(vcThomas.toFixed(3)),
    hotGasTempC: null,
    froudeNumber: 1.0,
    qStar: Number(qStarH.toFixed(4)),
    validity: qStarH > 0.15 ? 'OUT_OF_DOMAIN' : 'IN_DOMAIN',
    validityMessage:
      qStarH > 0.15
        ? `Fora do domínio de validade (Q*_H = ${qStarH.toFixed(3)} > 0,15): Thomas não captura saturação e superestima Vc em grandes incêndios.`
        : 'Válida apenas para incêndios de baixo HRR sem impacto de chama no teto.',
    provenance: 'CALCULATED',
  };

  const correlations: CorrelationMethodResult[] = [nfpaRes, wuRes, okaRes, thomasRes];
  const recommendedVcMs = Number(Math.max(vcNfpa, vcWu).toFixed(3));
  const imposedV = Math.max(0.05, scenario.imposedVelocityMs);

  // If point extraction or transverse system is active, smoke capture depends on volumetric extraction Q_ext vs smoke production
  const extractionM3s = Math.max(0, scenario.extractionFlowM3s ?? 120);
  // Heskestad / PIARC smoke plume volumetric rate approximation at ceiling height: m_p ~ 0.071 * Qc^(1/3) * z^(5/3)
  const zEff = Math.max(2.0, H - 1.2);
  const smokeMassKgS = 0.071 * Math.pow(qConvKw, 1 / 3) * Math.pow(zEff, 5 / 3);
  const hotSmokeVolM3s = smokeMassKgS / 0.55; // hot smoke density ~0.55 kg/m^3 at ceiling
  const extractionCaptureRatioPct =
    ventSystem === 'point_extraction' || ventSystem === 'transverse'
      ? Number(Math.min(100, (extractionM3s / Math.max(1, hotSmokeVolM3s)) * 100).toFixed(1))
      : undefined;

  const backlayeringControlled =
    ventSystem === 'point_extraction' || ventSystem === 'transverse'
      ? (extractionCaptureRatioPct ?? 0) >= 95 || imposedV >= recommendedVcMs
      : imposedV >= recommendedVcMs;

  let estimatedBacklayeringLengthM = 0;
  if (!backlayeringControlled) {
    const vStarImposed = imposedV / Math.sqrt(G * H);
    const ratio =
      qStarH <= 0.15
        ? (0.81 * Math.pow(qStarH, 1 / 3)) / Math.max(0.02, vStarImposed)
        : 0.43 / Math.max(0.02, vStarImposed);
    const lbStar = Math.max(0, 18.5 * Math.log(Math.max(1, ratio)));
    estimatedBacklayeringLengthM = Number(Math.min(geo.lengthM, lbStar * H).toFixed(1));
  }

  // 1D Longitudinal Pressure Losses + Piston Effect + Saccardo
  const vTarget = Math.max(imposedV, recommendedVcMs);
  const qDyn = 0.5 * rho0 * vTarget * vTarget;
  const frictionPa = geo.wallRoughnessDarcy * (geo.lengthM / Dh) * qDyn;
  const portalPa = 1.5 * qDyn;
  const fireThrottlingPa = Math.min(
    180,
    1.8 * qDyn * (1 + Math.min(4, effectivePeakMw / 30))
  );

  const deltaH = Math.abs((geo.gradientPct / 100) * Math.min(geo.lengthM, 600));
  const rhoHotAvg = P0Pa / (R_AIR * (T0 + 120));
  const stackEffectPa = geo.gradientPct < 0 ? (rho0 - rhoHotAvg) * G * deltaH : 0;

  // Traffic piston effect (opposing or assisting; conservatively 0 unless trafficSpeedKmh > 0)
  const vTrafficMs = Math.max(0, (scenario.trafficSpeedKmh ?? 0) / 3.6);
  const pistonEffectPa =
    vTrafficMs > 0
      ? Number((0.5 * rho0 * Math.pow(Math.max(0, vTrafficMs - vTarget), 2) * 0.12).toFixed(1))
      : 0;

  // Saccardo nozzle impulse contribution (rho * Q_sacc * V_sacc * cos(25 deg) / A)
  const saccardoPressurePa =
    ventSystem === 'saccardo'
      ? (rho0 *
          Math.max(0, scenario.saccardoFlowM3s ?? 90) *
          Math.max(5, scenario.saccardoVelocityMs ?? 28) *
          0.906) /
        A
      : 0;

  const totalRequiredPa = Math.max(
    10,
    frictionPa + portalPa + fireThrottlingPa + stackEffectPa - saccardoPressurePa - pistonEffectPa
  );

  const installationEta = 0.78;
  const rawThrustN = Math.max(100, scenario.jetFanThrustN);
  const effectiveThrustPerFanN = rawThrustN * installationEta;
  const requiredForceN = totalRequiredPa * A;
  const requiredFansN =
    ventSystem === 'point_extraction' || ventSystem === 'transverse'
      ? 0
      : Math.max(1, Math.ceil(requiredForceN / effectiveThrustPerFanN));
  const configuredFansN = Math.max(0, scenario.activeJetFans);
  const safetyMarginPct =
    requiredFansN > 0
      ? Number((((configuredFansN - requiredFansN) / requiredFansN) * 100).toFixed(1))
      : 100;

  return {
    hydraulicDiameterM: Number(Dh.toFixed(3)),
    crossSectionAreaM2: Number(A.toFixed(2)),
    gradeFactorKg: Number(Kg.toFixed(3)),
    airDensityKgM3: Number(rho0.toFixed(4)),
    ventilationSystem: ventSystem,
    correlations,
    recommendedVcMs,
    imposedVelocityMs: Number(imposedV.toFixed(2)),
    backlayeringControlled,
    estimatedBacklayeringLengthM,
    backlayeringProvenance: 'ESTIMATED',
    pressureLossesPa: {
      frictionPa: Number(frictionPa.toFixed(1)),
      portalPa: Number(portalPa.toFixed(1)),
      fireThrottlingPa: Number(fireThrottlingPa.toFixed(1)),
      stackEffectPa: Number(stackEffectPa.toFixed(1)),
      pistonEffectPa,
      totalRequiredPa: Number(totalRequiredPa.toFixed(1)),
    },
    jetFanSizing: {
      effectiveThrustPerFanN: Number(effectiveThrustPerFanN.toFixed(1)),
      requiredFansN,
      configuredFansN,
      safetyMarginPct,
      extractionCaptureRatioPct,
    },
  };
}
