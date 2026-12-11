/**
 * SYGMA TUNNEL FIRE & EVACUATION AI
 * Core Domain Contracts & Interfaces (Phases 1–5)
 * Developer: SYGMA SMS AIS
 */

export type TunnelCategory = 'road' | 'rail' | 'metro';
export type CrossSectionShape = 'rectangular' | 'horseshoe' | 'circular';
export type ResultProvenance = 'CALCULATED' | 'ESTIMATED' | 'EXPERIMENTAL_REF' | 'ILLUSTRATIVE';
export type ValidityStatus = 'IN_DOMAIN' | 'OUT_OF_DOMAIN' | 'CAUTION';

export type VentilationSystemType =
  | 'longitudinal_jetfan'
  | 'saccardo'
  | 'point_extraction'
  | 'transverse';

export interface TunnelElement {
  id: string;
  type: 'cross_passage' | 'refuge_area' | 'portal' | 'shaft' | 'jet_fan' | 'emergency_exit' | 'obstacle';
  name: string;
  chainageM: number; // Longitudinal position from West/South portal (m)
  lateralOffsetM: number; // Transverse offset from centerline (m)
  elevationM: number; // Height above roadway/railbed (m)
  widthM: number;
  heightM: number;
  lengthM: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface TunnelGeometryConfig {
  id: string;
  projectId: string;
  name: string;
  category: TunnelCategory;
  sectionShape: CrossSectionShape;
  lengthM: number;
  widthM: number;
  heightM: number;
  archRadiusM: number;
  gradientPct: number;
  curvatureRadiusM: number;
  lanes: number;
  sidewalkLeftWidthM: number;
  sidewalkRightWidthM: number;
  sidewalkHeightM: number;
  twinBore: boolean;
  boreSpacingM: number;
  wallRoughnessDarcy: number;
  elements: TunnelElement[];
  updatedAt: string;
}

export interface GeometryDerivedMetrics {
  crossSectionAreaM2: number;
  wettedPerimeterM: number;
  hydraulicDiameterM: number;
  internalVolumeM3: number;
  effectiveRoadwayWidthM: number;
  gradeFactorKg: number;
  crossPassageMaxSpacingM: number | null;
  validations: GeometryValidationIssue[];
}

export interface GeometryValidationIssue {
  id: string;
  severity: 'ok' | 'warning' | 'error';
  code: string;
  standardRef: string;
  message: string;
}

export interface VehicleFireSpec {
  id: string;
  name: string;
  category: 'passenger' | 'bus' | 'hgv' | 'tanker' | 'ev_battery' | 'rail';
  peakHrrMw: number;
  peakHrrRangeMw: [number, number];
  totalEnergyGj: number;
  growthAlphaKwS2: number;
  plateauDurationS: number;
  decayTimeS: number;
  fuelMassKg: number;
  coYieldKgKg: number;
  co2YieldKgKg: number;
  sootYieldKgKg: number;
  heatOfCombustionMjKg: number;
  radiativeFraction: number;
  convectiveFraction: number;
  dimensionsM: { length: number; width: number; height: number };
  sourceRef: string;
  uncertaintyNote: string;
}

export interface ExperimentalBenchmark {
  id: string;
  campaign: 'Memorial Tunnel' | 'Runehamar' | 'EUREKA 499';
  testName: string;
  fuelDescription: string;
  peakHrrMw: number;
  peakTempC: number;
  criticalVelocityMs: number | null;
  tunnelSectionM2: number;
  slopePct: number;
  sourceRef: string;
  notes: string;
}

export interface SecondaryFireSource {
  id: string;
  vehicleId: string;
  name: string;
  chainageM: number;
  ignitionDelayS: number;
  peakHrrMw: number;
  growthAlphaKwS2: number;
  plateauDurationS: number;
  decayTimeS: number;
}

export interface FireScenarioConfig {
  id: string;
  projectId: string;
  name: string;
  vehicleId: string;
  fireChainageM: number;
  peakHrrMw: number;
  growthAlphaKwS2: number;
  plateauDurationS: number;
  decayTimeS: number;
  convectiveFraction: number;
  radiativeFraction: number;
  coYieldKgKg: number;
  sootYieldKgKg: number;
  heatOfCombustionMjKg: number;
  ambientTempC: number;
  ambientPressureKpa: number;
  imposedVelocityMs: number;
  activeJetFans: number;
  jetFanThrustN: number;
  standardRef: string;
  // Phase 3 & 4 extensions
  secondaryFires?: SecondaryFireSource[];
  ventilationSystem?: VentilationSystemType;
  extractionFlowM3s?: number;
  saccardoFlowM3s?: number;
  saccardoVelocityMs?: number;
  trafficSpeedKmh?: number;
}

export interface HrrTimePoint {
  timeS: number;
  timeMin: number;
  hrrMw: number;
  convectiveMw: number;
  radiativeMw: number;
  fuelMassRateKgS: number;
  coRateKgS: number;
  sootRateKgS: number;
  rwsTempC: number;
  hcTempC: number;
}

export interface FireCurveSummary {
  points: HrrTimePoint[];
  timeToPeakS: number;
  totalDurationS: number;
  totalEnergyGj: number;
  combinedPeakHrrMw: number;
  peakFuelBurnRateKgS: number;
  peakCoRateKgS: number;
  peakSootRateKgS: number;
  provenance: ResultProvenance;
}

export interface CorrelationMethodResult {
  methodId: 'nfpa_502' | 'wu_bakar' | 'oka_atkinson' | 'thomas';
  methodName: string;
  standardRef: string;
  criticalVelocityMs: number;
  hotGasTempC: number | null;
  froudeNumber: number | null;
  qStar: number | null;
  validity: ValidityStatus;
  validityMessage: string;
  provenance: ResultProvenance;
}

export interface VentilationAnalysisResult {
  hydraulicDiameterM: number;
  crossSectionAreaM2: number;
  gradeFactorKg: number;
  airDensityKgM3: number;
  ventilationSystem: VentilationSystemType;
  correlations: CorrelationMethodResult[];
  recommendedVcMs: number;
  imposedVelocityMs: number;
  backlayeringControlled: boolean;
  estimatedBacklayeringLengthM: number;
  backlayeringProvenance: ResultProvenance;
  pressureLossesPa: {
    frictionPa: number;
    portalPa: number;
    fireThrottlingPa: number;
    stackEffectPa: number;
    pistonEffectPa: number;
    totalRequiredPa: number;
  };
  jetFanSizing: {
    effectiveThrustPerFanN: number;
    requiredFansN: number;
    configuredFansN: number;
    safetyMarginPct: number;
    extractionCaptureRatioPct?: number;
  };
}

// ---------------------------------------------------------------------------
// Phase 5: Human Behaviour & Agent-Based Evacuation
// ---------------------------------------------------------------------------
export type AgentProfileType =
  | 'adult'
  | 'elderly'
  | 'child'
  | 'reduced_mobility'
  | 'wheelchair'
  | 'staff_emergency';

export type EvacuationModelType = 'social_force' | 'cellular_automata';

export interface EvacuationConfig {
  totalAgents: number;
  modelType: EvacuationModelType;
  detectionTimeS: number;
  alarmDelayS: number;
  preMovementMeanS: number;
  preMovementStdS: number;
  familiarityRatio: number; // 0..1 (fraction aware of cross-passages vs portals)
  cooperationLevel: number; // 0..1 (staff/bystander assistance for wheelchair & PRM)
  crowdFollowingBias: number; // 0..1 (herding tendency)
  wheelchairStairAllowed: false; // Hard safety invariant: never assume unassisted stairs
  profileShares: {
    adult: number;
    elderly: number;
    child: number;
    reduced_mobility: number;
    wheelchair: number;
    staff_emergency: number;
  };
  seed: number;
}

export interface EvacuationAgentSnapshot {
  id: number;
  profile: AgentProfileType;
  xM: number; // Longitudinal chainage (m)
  yM: number; // Lateral position across tunnel width (m)
  vxMs: number;
  status: 'pre_movement' | 'moving' | 'queued' | 'assisted' | 'evacuated' | 'incapacitated';
  targetExitName: string;
  fed: number;
}

export interface EvacuationTimeStep {
  timeS: number;
  evacuatedCount: number;
  activeCount: number;
  queuedCount: number;
  incapacitatedCount: number;
  maxQueueDensityPm2: number;
  smokeFrontDownstreamM: number;
  smokeFrontUpstreamM: number;
  agents: EvacuationAgentSnapshot[];
}

export interface EvacuationAgentOutcome {
  id: number;
  profile: AgentProfileType;
  startChainageM: number;
  preMovementS: number;
  evacuationTimeS: number | null;
  exitUsed: string;
  maxFed: number;
  minVisibilityM: number;
  assisted: boolean;
  incapacitated: boolean;
}

export interface EvacuationResult {
  modelType: EvacuationModelType;
  totalAgents: number;
  evacuatedCount: number;
  incapacitatedCount: number;
  rsetFirstS: number;
  rset50PctS: number;
  rset95PctS: number;
  rset100PctS: number;
  asetMinMZoneS: number; // Earliest tenability loss near fire/smoke zone
  safetyMarginS: number; // ASET - RSET_95 (or RSET_100)
  tenableForAll: boolean;
  maxFedObserved: number;
  maxQueueDensityPm2: number;
  assistedWheelchairCount: number;
  exitUsageCounts: Record<string, number>;
  timeline: EvacuationTimeStep[];
  outcomes: EvacuationAgentOutcome[];
  provenance: ResultProvenance;
  assumptions: string[];
}

// ---------------------------------------------------------------------------
// Phase 2 & 6: CAD Import, Hardware Estimator, FDS Generator
// ---------------------------------------------------------------------------
export interface CadImportResult {
  format: 'dxf' | 'svg';
  fileName: string;
  entityCount: number;
  rawBounds: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
  calibratedWidthM: number;
  calibratedHeightM: number;
  suggestedShape: CrossSectionShape;
  detectedObstacles: number;
  warnings: string[];
}

export interface HardwareProfile {
  id: string;
  label: string;
  cpuCores: number;
  ramGb: number;
}

export interface ComputationalCostEstimate {
  hardwareLabel: string;
  fdsCellSizeM: number;
  estimatedFdsCells: number;
  estimatedFdsRamGb: number;
  estimatedFdsHoursOnHardware: number;
  evacuationAgents: number;
  estimatedAbmSeconds: number;
  fitsInRam: boolean;
  recommendations: string[];
}

export interface NormativeReference {
  id: string;
  code: string;
  title: string;
  jurisdiction: string;
  year: string;
  scope: string;
  keyRequirements: string[];
}

// ---------------------------------------------------------------------------
// Phase 6: FDS Pre-flight Validation, Local Runner & Post-Processing
// ---------------------------------------------------------------------------
export interface FdsValidationResult {
  validSyntax: boolean;
  characteristicFireDiameterM: number; // D*
  resolutionRatioDStarDx: number; // D* / dx (target 4..16)
  resolutionQuality: 'COARSE' | 'MODERATE' | 'FINE';
  meshCount: number;
  deviceCount: number;
  checks: Array<{
    id: string;
    severity: 'ok' | 'warning' | 'error';
    message: string;
  }>;
}

export interface FdsJobStatus {
  id: string;
  projectCode: string;
  status: 'ready_for_external_fds' | 'running' | 'completed' | 'failed';
  fdsInstalled: boolean;
  fdsFilePath: string;
  workingDir: string;
  commandHint: string;
  startedAt: string;
  finishedAt: string | null;
  exitCode: number | null;
  logTail: string[];
}

export interface FdsPostProcessChannel {
  name: string;
  unit: string;
  minValue: number;
  maxValue: number;
  finalValue: number;
}

export interface FdsPostProcessPoint {
  timeS: number;
  hrrMw?: number;
  crownTempC?: number;
  visibilityM?: number;
  coPpm?: number;
}

export interface FdsPostProcessResult {
  fileName: string;
  sampleCount: number;
  durationS: number;
  peakHrrMw: number | null;
  peakCrownTempC: number | null;
  minVisibilityM: number | null;
  peakCoPpm: number | null;
  cfdAsetS: number | null;
  channels: FdsPostProcessChannel[];
  series: FdsPostProcessPoint[];
  provenance: 'IMPORTED_CFD';
}

// ---------------------------------------------------------------------------
// Phase 7: FFFS, Detection, Structural Fire, Redundancy & QRA (F-N Curve)
// ---------------------------------------------------------------------------
export type FffsSystemType =
  | 'none'
  | 'deluge_sprinkler'
  | 'high_pressure_water_mist'
  | 'cafs_foam';

export type DetectionSystemType =
  | 'linear_heat_fiber'
  | 'video_flame_smoke'
  | 'aspirating_smoke'
  | 'spot_heat_beam';

export type LiningType =
  | 'reinforced_concrete_standard'
  | 'pp_fiber_concrete'
  | 'fire_protection_board'
  | 'cast_iron_segment';

export type StructuralDesignCurve = 'RWS' | 'HC' | 'HC_INC' | 'ISO_834';

export interface ProtectionAndRiskConfig {
  fffs: {
    systemType: FffsSystemType;
    designDensityMmMin: number;
    zoneLengthM: number;
    activationTimeS: number;
    durationMin: number;
    pumpRedundancyNPlusOne: boolean;
  };
  detection: {
    systemType: DetectionSystemType;
    sensorSpacingM: number;
    alarmThresholdC: number;
    verificationDelayS: number;
  };
  structural: {
    liningType: LiningType;
    designCurve: StructuralDesignCurve;
    exposureDurationMin: number;
    rebarCoverMm: number;
    slabThicknessMm: number;
    ppFiberDosageKgM3: number;
  };
  redundancy: {
    totalJetFansInstalled: number;
    fansRequiredNormal: number;
    dualPowerSupply: boolean;
    upsGeneratorBackup: boolean;
    pressurizedCrossPassages: boolean;
  };
  qra: {
    aadtVehiclesDay: number;
    hgvSharePct: number;
    dangerousGoodsAllowed: boolean;
    congestionHoursDay: number;
    peakOccupancyPerBus: number;
  };
}

export interface ProtectionAndRiskResult {
  fffs: {
    active: boolean;
    waterFlowLMin: number;
    reservoirVolumeM3: number;
    estimatedHrrReductionPct: number;
    effectiveSuppressedHrrMw: number;
    destratificationRiskNote: string;
    provenance: ResultProvenance;
  };
  detection: {
    estimatedDetectionTimeS: number;
    hrrAtDetectionMw: number;
    ceilingJetTempAtAlarmC: number;
    provenance: ResultProvenance;
  };
  structural: {
    maxSurfaceTempC: number;
    maxRebarTempC: number;
    timeToRebar300CS: number | null;
    timeToRebar500CS: number | null;
    spallingRisk: 'LOW' | 'MODERATE' | 'HIGH';
    spallingReason: string;
    depthProfileMm: Array<{ depthMm: number; finalTempC: number; peakTempC: number }>;
    timeSeries: Array<{ timeMin: number; gasTempC: number; surfaceTempC: number; rebarTempC: number }>;
    provenance: ResultProvenance;
  };
  redundancy: {
    ventilationAvailabilityPct: number;
    fffsAvailabilityPct: number;
    overallSafetyAvailabilityPct: number;
    kOutOfNStatus: string;
    singlePointsOfFailure: string[];
    provenance: ResultProvenance;
  };
  qra: {
    baseAnnualFireFrequency: number;
    potentialLossOfLifeYear: number;
    baselinePllYear: number;
    riskReductionPct: number;
    individualRiskPer100MVehKm: number;
    pllPerKmYear: number;
    riskClassification: 'ACCEPTABLE' | 'ALARP' | 'UNACCEPTABLE';
    nfpa502Category: 'X' | 'A' | 'B' | 'C' | 'D';
    nfpa502CategoryRationale: string;
    nfpa502ComplianceStatus: 'COMPLIANT' | 'CONDITIONAL_ALARP' | 'NON_COMPLIANT';
    nfpa502Checks: Array<{
      id: string;
      clause: string;
      requirement: string;
      measuredValue: string;
      targetCriterion: string;
      status: 'PASS' | 'WARNING' | 'FAIL';
      mitigation: string;
    }>;
    eventTreeBranches: Array<{
      id: string;
      label: string;
      vehicleClass: 'Passeio/BEV' | 'Ônibus' | 'HGV Carga' | 'Tanque/Múltiplo';
      mitigationState: string;
      annualFrequency: number;
      estimatedFatalitiesN: number;
      expectedPllContribution: number;
      pllSharePct: number;
    }>;
    fnCurve: Array<{
      nFatalities: number;
      cumulativeFrequency: number;
      baselineFrequency: number;
      alarpUpperLimit: number;
      alarpLowerLimit: number;
    }>;
    provenance: ResultProvenance;
    assumptions: string[];
  };
}

export interface EngineeringProject {
  id: string;
  name: string;
  code: string;
  client: string;
  location: string;
  engineer: string;
  normativeFramework: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  geometry: TunnelGeometryConfig;
  scenarios: FireScenarioConfig[];
  evacuationConfig?: EvacuationConfig;
  protectionConfig?: ProtectionAndRiskConfig;
}

export interface Phase1VerificationCase {
  id: string;
  module: string;
  description: string;
  expected: string;
  actual: string;
  passed: boolean;
}
