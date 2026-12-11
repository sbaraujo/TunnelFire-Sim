import { computeFireHrrCurve } from './fireEngine.ts';
import { computeGeometryMetrics } from './geometryEngine.ts';
import type {
  AgentProfileType,
  EvacuationAgentOutcome,
  EvacuationAgentSnapshot,
  EvacuationConfig,
  EvacuationResult,
  EvacuationTimeStep,
  FireScenarioConfig,
  TunnelGeometryConfig,
  VentilationAnalysisResult,
} from './types.ts';

export const DEFAULT_EVACUATION_CONFIG: EvacuationConfig = {
  totalAgents: 180,
  modelType: 'social_force',
  detectionTimeS: 45,
  alarmDelayS: 30,
  preMovementMeanS: 65,
  preMovementStdS: 20,
  familiarityRatio: 0.72,
  cooperationLevel: 0.8,
  crowdFollowingBias: 0.45,
  wheelchairStairAllowed: false,
  profileShares: {
    adult: 0.58,
    elderly: 0.14,
    child: 0.12,
    reduced_mobility: 0.08,
    wheelchair: 0.04,
    staff_emergency: 0.04,
  },
  seed: 202601,
};

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleNormal(rng: () => number, mean: number, std: number): number {
  const u1 = Math.max(1e-6, rng());
  const u2 = rng();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + z * std;
}

interface InternalAgent {
  id: number;
  profile: AgentProfileType;
  xM: number;
  yM: number;
  vxMs: number;
  baseSpeedMs: number;
  preMovementEndS: number;
  startChainageM: number;
  targetExitId: string;
  targetExitXM: number;
  targetExitName: string;
  familiarWithCrossPassages: boolean;
  evacuated: boolean;
  evacuationTimeS: number | null;
  incapacitated: boolean;
  assisted: boolean;
  assistingTargetId: number | null;
  fed: number;
  minVisibilityM: number;
  queued: boolean;
}

interface ExitNode {
  id: string;
  name: string;
  chainageM: number;
  widthM: number;
  wheelchairAccessible: boolean;
  isPortal: boolean;
  queuePool: number; // fractional discharge accumulator
}

export function runEvacuationSimulation(
  geo: TunnelGeometryConfig,
  scenario: FireScenarioConfig,
  ventilation: VentilationAnalysisResult,
  config: EvacuationConfig = DEFAULT_EVACUATION_CONFIG
): EvacuationResult {
  const rng = createRng(config.seed || 202601);
  const geoMetrics = computeGeometryMetrics(geo);
  const fireCurve = computeFireHrrCurve(scenario, 10);

  // Build Exit Nodes (Portals + Cross-Passages + Emergency Exits + Refuge Areas)
  const exits: ExitNode[] = [
    {
      id: 'portal-w',
      name: 'Portal Oeste (0 m)',
      chainageM: 0,
      widthM: Math.max(3.0, geoMetrics.effectiveRoadwayWidthM),
      wheelchairAccessible: true,
      isPortal: true,
      queuePool: 0,
    },
    {
      id: 'portal-e',
      name: `Portal Leste (${geo.lengthM} m)`,
      chainageM: geo.lengthM,
      widthM: Math.max(3.0, geoMetrics.effectiveRoadwayWidthM),
      wheelchairAccessible: true,
      isPortal: true,
      queuePool: 0,
    },
  ];

  for (const el of geo.elements) {
    if (
      el.type === 'cross_passage' ||
      el.type === 'emergency_exit' ||
      el.type === 'refuge_area' ||
      el.type === 'shaft'
    ) {
      // Shaft stairs are NOT wheelchair accessible without specialized equipment/lift
      const wheelchairAccessible = el.type !== 'shaft';
      exits.push({
        id: el.id,
        name: el.name,
        chainageM: el.chainageM,
        widthM: Math.max(1.0, el.widthM),
        wheelchairAccessible,
        isPortal: false,
        queuePool: 0,
      });
    }
  }

  // Normalize profile weights
  const s = config.profileShares;
  const totalShare =
    s.adult + s.elderly + s.child + s.reduced_mobility + s.wheelchair + s.staff_emergency || 1;
  const cdf: Array<[AgentProfileType, number]> = [];
  let acc = 0;
  for (const [prof, w] of [
    ['adult', s.adult],
    ['elderly', s.elderly],
    ['child', s.child],
    ['reduced_mobility', s.reduced_mobility],
    ['wheelchair', s.wheelchair],
    ['staff_emergency', s.staff_emergency],
  ] as Array<[AgentProfileType, number]>) {
    acc += w / totalShare;
    cdf.push([prof, acc]);
  }

  const pickProfile = (): AgentProfileType => {
    const r = rng();
    for (const [prof, threshold] of cdf) {
      if (r <= threshold) return prof;
    }
    return 'adult';
  };

  const totalAgents = Math.max(10, Math.min(2500, Math.round(config.totalAgents)));
  const agents: InternalAgent[] = [];
  const fireX = scenario.fireChainageM;

  // Populate agents upstream & downstream (avoiding exact 8m fire core)
  for (let i = 0; i < totalAgents; i++) {
    const profile = pickProfile();
    let xM = rng() * geo.lengthM;
    if (Math.abs(xM - fireX) < 12) {
      xM = xM < fireX ? Math.max(5, fireX - 16) : Math.min(geo.lengthM - 5, fireX + 16);
    }
    const yM = (rng() - 0.5) * Math.max(2, geo.widthM - 1.2);

    let baseSpeed = 1.25;
    let extraPre = 0;
    if (profile === 'adult') baseSpeed = Math.max(0.85, sampleNormal(rng, 1.25, 0.14));
    else if (profile === 'elderly') {
      baseSpeed = Math.max(0.5, sampleNormal(rng, 0.85, 0.12));
      extraPre = 25;
    } else if (profile === 'child') {
      baseSpeed = Math.max(0.65, sampleNormal(rng, 0.96, 0.12));
      extraPre = 12;
    } else if (profile === 'reduced_mobility') {
      baseSpeed = Math.max(0.4, sampleNormal(rng, 0.65, 0.10));
      extraPre = 30;
    } else if (profile === 'wheelchair') {
      baseSpeed = Math.max(0.45, sampleNormal(rng, 0.75, 0.08));
      extraPre = 35;
    } else if (profile === 'staff_emergency') {
      baseSpeed = Math.max(1.1, sampleNormal(rng, 1.45, 0.12));
      extraPre = -20;
    }

    // Grade adjustment on walking speed
    const gradePenalty = Math.max(0.72, 1 - Math.abs(geo.gradientPct) * 0.03);
    baseSpeed *= gradePenalty;

    const preMov = Math.max(
      15,
      config.detectionTimeS +
        config.alarmDelayS +
        sampleNormal(rng, config.preMovementMeanS + extraPre, config.preMovementStdS)
    );

    const familiar =
      profile === 'staff_emergency' ? true : rng() < config.familiarityRatio;

    agents.push({
      id: i + 1,
      profile,
      xM,
      yM,
      vxMs: 0,
      baseSpeedMs: baseSpeed,
      preMovementEndS: preMov,
      startChainageM: xM,
      targetExitId: '',
      targetExitXM: 0,
      targetExitName: '',
      familiarWithCrossPassages: familiar,
      evacuated: false,
      evacuationTimeS: null,
      incapacitated: false,
      assisted: false,
      assistingTargetId: null,
      fed: 0,
      minVisibilityM: 30,
      queued: false,
    });
  }

  // Pair staff/cooperative adults with wheelchair users
  let assistedWheelchairCount = 0;
  if (config.cooperationLevel >= 0.35) {
    const wheelchairs = agents.filter((a) => a.profile === 'wheelchair');
    const helpers = agents.filter(
      (a) => a.profile === 'staff_emergency' || (a.profile === 'adult' && rng() < config.cooperationLevel * 0.4)
    );
    for (const wc of wheelchairs) {
      let bestHelper: InternalAgent | null = null;
      let bestDist = Infinity;
      for (const h of helpers) {
        if (h.assistingTargetId !== null) continue;
        const d = Math.abs(h.xM - wc.xM);
        if (d < bestDist && d < 180) {
          bestDist = d;
          bestHelper = h;
        }
      }
      if (bestHelper) {
        bestHelper.assistingTargetId = wc.id;
        wc.assisted = true;
        wc.baseSpeedMs = Math.max(wc.baseSpeedMs, 0.95); // Assisted transit speed on level floor
        assistedWheelchairCount++;
      }
    }
  }

  const chooseTargetExit = (agent: InternalAgent, smokeUpX: number, smokeDownX: number): ExitNode => {
    let bestExit = exits[0];
    let bestScore = Infinity;

    for (const ex of exits) {
      if (!ex.isPortal && !agent.familiarWithCrossPassages && !agent.assisted) {
        continue;
      }
      if (agent.profile === 'wheelchair' && !ex.wheelchairAccessible) {
        continue;
      }
      const dist = Math.abs(ex.chainageM - agent.xM);
      // Penalize crossing through fire zone or smoke zone
      const crossesFire =
        (agent.xM < fireX && ex.chainageM > fireX) ||
        (agent.xM > fireX && ex.chainageM < fireX);
      const insideSmoke = ex.chainageM >= smokeUpX && ex.chainageM <= smokeDownX;
      const penalty = (crossesFire ? 5000 : 0) + (insideSmoke ? 450 : 0);
      const score = dist + penalty;
      if (score < bestScore) {
        bestScore = score;
        bestExit = ex;
      }
    }
    return bestExit;
  };

  // Helper to sample fire curve at time t
  const sampleFireAt = (tS: number) => {
    const pts = fireCurve.points;
    if (pts.length === 0) return { hrrMw: 0, coKgS: 0, sootKgS: 0 };
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].timeS >= tS) return { hrrMw: pts[i].hrrMw, coKgS: pts[i].coRateKgS, sootKgS: pts[i].sootRateKgS };
    }
    const last = pts[pts.length - 1];
    return { hrrMw: last.hrrMw, coKgS: last.coRateKgS, sootKgS: last.sootRateKgS };
  };

  const dt = 2.0; // seconds per simulation step
  const maxTimeS = 1800;
  const timeline: EvacuationTimeStep[] = [];
  const exitUsageCounts: Record<string, number> = {};
  for (const ex of exits) exitUsageCounts[ex.name] = 0;

  let asetMinMZoneS = maxTimeS;
  let asetLocked = false;
  let maxQueueDensityPm2 = 0;
  let maxFedObserved = 0;

  // Main Time-Stepping Simulation Loop
  for (let t = 0; t <= maxTimeS; t += dt) {
    const fireState = sampleFireAt(t);
    const vLong = Math.max(0.8, ventilation.imposedVelocityMs);

    // Smoke front propagation (1D physical front speeds)
    const convMw = Math.max(0.5, fireState.hrrMw * scenario.convectiveFraction);
    const downstreamFrontSpeed = Math.max(0.9, vLong * 0.95 + 0.35 * Math.pow(convMw, 0.2));
    const smokeFrontDownstreamM = Math.min(geo.lengthM, fireX + downstreamFrontSpeed * Math.max(0, t - 20));
    const targetBackLen = ventilation.backlayeringControlled
      ? 0
      : ventilation.estimatedBacklayeringLengthM;
    const backSpread = Math.min(targetBackLen, 0.75 * Math.max(0, t - 25));
    const smokeFrontUpstreamM = Math.max(0, fireX - backSpread);

    // Volumetric airflow diluting smoke products
    const airVolFlowM3s = Math.max(15, geoMetrics.crossSectionAreaM2 * vLong);
    // Downstream CO mass concentration (kg/m^3) -> ppm (MW CO = 28, air density ~1.18 kg/m^3 -> ppm ~ C_kg_m3 * (24.45 / 28) * 1e6 / 1.18?)
    // Exact ideal gas at ~310K: ppm_CO = (C_co_kg_m3 / 0.028) * (0.08206 * 310 / 1.0) * 1000
    const coConcKgM3 = fireState.coKgS / airVolFlowM3s;
    const coPpmPlume = Math.min(8000, (coConcKgM3 / 0.028) * 25.4 * 1000);
    const sootConcKgM3 = fireState.sootKgS / airVolFlowM3s;
    const extCoeff = 8700 * sootConcKgM3; // m^-1 (SFPE Km=8700 m^2/kg)
    const visibilityPlumeM = extCoeff > 0.005 ? Math.max(0.6, 3.0 / extCoeff) : 30.0;
    const gasTempRiseC = (convMw * 1000) / (1.15 * 1.005 * airVolFlowM3s);

    // Record ASET loss in downstream smoke zone (visibility < 10 m or T > 60 C)
    const plumeTempC = scenario.ambientTempC + gasTempRiseC * 0.75;
    if (!asetLocked && (visibilityPlumeM < 10 || plumeTempC > 60)) {
      asetMinMZoneS = t;
      asetLocked = true;
    }

    // Spatial bin density (20 m longitudinal bins)
    const binCounts = new Map<number, number>();
    for (const ag of agents) {
      if (ag.evacuated || ag.incapacitated) continue;
      const bin = Math.floor(ag.xM / 20);
      binCounts.set(bin, (binCounts.get(bin) ?? 0) + 1);
    }

    // Reset exit discharge pools each step (SFPE flow capacity 1.3 p/(m*s))
    for (const ex of exits) {
      ex.queuePool = 1.3 * Math.max(0.9, ex.widthM) * dt;
    }

    let activeCount = 0;
    let evacuatedCount = 0;
    let queuedCount = 0;
    let incapacitatedCount = 0;
    let stepMaxDensity = 0;

    for (const ag of agents) {
      if (ag.evacuated) {
        evacuatedCount++;
        continue;
      }
      if (ag.incapacitated) {
        incapacitatedCount++;
        continue;
      }
      activeCount++;

      // Local smoke exposure at agent position xM
      const inSmokeZone =
        ag.xM >= smokeFrontUpstreamM && ag.xM <= smokeFrontDownstreamM;
      const distFromFire = Math.abs(ag.xM - fireX);
      const decayFactor = inSmokeZone ? Math.exp(-distFromFire / 350) : 0;

      const localCoPpm = inSmokeZone ? coPpmPlume * (0.45 + 0.55 * decayFactor) : 0;
      const localVisM = inSmokeZone
        ? Math.min(30, visibilityPlumeM / (0.45 + 0.55 * decayFactor))
        : 30;
      const localTempC = inSmokeZone
        ? scenario.ambientTempC + gasTempRiseC * decayFactor
        : scenario.ambientTempC;

      if (localVisM < ag.minVisibilityM) ag.minVisibilityM = localVisM;

      // Purser FED increment
      if (localCoPpm > 50) {
        const dtMin = dt / 60;
        const fedCo =
          (3.317e-5 * Math.pow(localCoPpm, 1.036) * 25 * dtMin) / 35.0;
        ag.fed += fedCo;
      }
      if (localTempC > 60) {
        const dtMin = dt / 60;
        const fedHeat = dtMin / Math.max(0.5, 5e7 * Math.pow(localTempC, -3.4));
        ag.fed += fedHeat;
      }
      if (ag.fed > maxFedObserved) maxFedObserved = ag.fed;

      if (ag.fed >= 1.0) {
        ag.incapacitated = true;
        ag.vxMs = 0;
        continue;
      }

      // Pre-movement phase
      if (t < ag.preMovementEndS) {
        ag.vxMs = 0;
        continue;
      }

      // Select/re-evaluate exit target
      const targetEx = chooseTargetExit(ag, smokeFrontUpstreamM, smokeFrontDownstreamM);
      ag.targetExitId = targetEx.id;
      ag.targetExitXM = targetEx.chainageM;
      ag.targetExitName = targetEx.name;

      const bin = Math.floor(ag.xM / 20);
      const countInBin = binCounts.get(bin) ?? 1;
      const binAreaM2 = Math.max(12, geoMetrics.effectiveRoadwayWidthM * 20);
      const densityPm2 = countInBin / binAreaM2;
      if (densityPm2 > stepMaxDensity) stepMaxDensity = densityPm2;

      // Speed reduction from density (Weidmann/Fruin) & smoke visibility (Jin)
      const densityFactor =
        config.modelType === 'social_force'
          ? Math.max(0.22, 1 - Math.exp(-1.913 * (1 / Math.max(0.2, densityPm2) - 1 / 5.4)))
          : densityPm2 > 2.5
          ? 0.45
          : densityPm2 > 1.2
          ? 0.72
          : 1.0;

      const visFactor = localVisM < 10 ? Math.max(0.35, 0.35 + 0.065 * localVisM) : 1.0;
      const desiredSpeed = ag.baseSpeedMs * densityFactor * visFactor;

      const dir = ag.targetExitXM >= ag.xM ? 1 : -1;
      const distToExit = Math.abs(ag.targetExitXM - ag.xM);

      // Cellular Automata discrete grid stochastic pause vs Social Force exponential velocity damping
      if (config.modelType === 'cellular_automata') {
        const cellStep = Math.floor(desiredSpeed * dt * 2) * 0.5;
        ag.vxMs = dir * (cellStep / dt);
      } else {
        const tau = 0.5;
        const dv = ((dir * desiredSpeed - ag.vxMs) / tau) * dt;
        ag.vxMs += dv;
      }

      const nextX = ag.xM + ag.vxMs * dt;
      if (distToExit <= Math.abs(ag.vxMs * dt) + 0.6) {
        // Reached exit: check bottleneck capacity
        if (targetEx.queuePool >= 1.0) {
          targetEx.queuePool -= 1.0;
          ag.xM = targetEx.chainageM;
          ag.evacuated = true;
          ag.evacuationTimeS = t;
          ag.queued = false;
          exitUsageCounts[targetEx.name] = (exitUsageCounts[targetEx.name] ?? 0) + 1;
        } else {
          ag.xM = targetEx.chainageM - dir * 1.2;
          ag.vxMs = 0;
          ag.queued = true;
          queuedCount++;
        }
      } else {
        ag.xM = Math.max(0, Math.min(geo.lengthM, nextX));
        ag.queued = false;
      }
    }

    if (stepMaxDensity > maxQueueDensityPm2) maxQueueDensityPm2 = stepMaxDensity;

    // Sample timeline snapshot every 4 seconds (or at start/end) to keep memory compact
    if (t % 4 === 0 || activeCount === 0) {
      const snapshots: EvacuationAgentSnapshot[] = agents.map((a) => ({
        id: a.id,
        profile: a.profile,
        xM: Number(a.xM.toFixed(1)),
        yM: Number(a.yM.toFixed(2)),
        vxMs: Number(a.vxMs.toFixed(2)),
        status: a.incapacitated
          ? 'incapacitated'
          : a.evacuated
          ? 'evacuated'
          : a.queued
          ? 'queued'
          : a.assisted
          ? 'assisted'
          : t < a.preMovementEndS
          ? 'pre_movement'
          : 'moving',
        targetExitName: a.targetExitName,
        fed: Number(a.fed.toFixed(4)),
      }));

      timeline.push({
        timeS: t,
        evacuatedCount,
        activeCount,
        queuedCount,
        incapacitatedCount,
        maxQueueDensityPm2: Number(stepMaxDensity.toFixed(2)),
        smokeFrontDownstreamM: Number(smokeFrontDownstreamM.toFixed(1)),
        smokeFrontUpstreamM: Number(smokeFrontUpstreamM.toFixed(1)),
        agents: snapshots,
      });
    }

    if (activeCount === 0) break;
  }

  const evacTimes = agents
    .map((a) => a.evacuationTimeS)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);

  const percentile = (arr: number[], q: number) => {
    if (arr.length === 0) return maxTimeS;
    const idx = Math.min(arr.length - 1, Math.floor(arr.length * q));
    return arr[idx];
  };

  const rsetFirstS = evacTimes[0] ?? maxTimeS;
  const rset50PctS = percentile(evacTimes, 0.5);
  const rset95PctS = percentile(evacTimes, 0.95);
  const rset100PctS = evacTimes[evacTimes.length - 1] ?? maxTimeS;
  const incapacitatedCount = agents.filter((a) => a.incapacitated).length;
  const evacuatedCount = evacTimes.length;
  const safetyMarginS = Number((asetMinMZoneS - rset95PctS).toFixed(1));

  const outcomes: EvacuationAgentOutcome[] = agents.map((a) => ({
    id: a.id,
    profile: a.profile,
    startChainageM: Number(a.startChainageM.toFixed(1)),
    preMovementS: Number(a.preMovementEndS.toFixed(1)),
    evacuationTimeS: a.evacuationTimeS,
    exitUsed: a.evacuated ? a.targetExitName : 'Não evacuado',
    maxFed: Number(a.fed.toFixed(4)),
    minVisibilityM: Number(a.minVisibilityM.toFixed(1)),
    assisted: a.assisted,
    incapacitated: a.incapacitated,
  }));

  return {
    modelType: config.modelType,
    totalAgents,
    evacuatedCount,
    incapacitatedCount,
    rsetFirstS: Number(rsetFirstS.toFixed(1)),
    rset50PctS: Number(rset50PctS.toFixed(1)),
    rset95PctS: Number(rset95PctS.toFixed(1)),
    rset100PctS: Number(rset100PctS.toFixed(1)),
    asetMinMZoneS: Number(asetMinMZoneS.toFixed(1)),
    safetyMarginS,
    tenableForAll: incapacitatedCount === 0 && maxFedObserved < 0.3,
    maxFedObserved: Number(maxFedObserved.toFixed(4)),
    maxQueueDensityPm2: Number(maxQueueDensityPm2.toFixed(2)),
    assistedWheelchairCount,
    exitUsageCounts,
    timeline,
    outcomes,
    provenance: 'CALCULATED',
    assumptions: [
      `Modelo cinemático: ${config.modelType === 'social_force' ? 'Social Force + Weidmann/Fruin' : 'Cellular Automata 0,5 m'} (semente ${config.seed}).`,
      'Capacidade de descarga por saída: 1,30 pessoas/(m·s) conforme SFPE Handbook.',
      'Cadeirantes impedidos de usar escadas/poços sem equipamento específico (wheelchairStairAllowed = false).',
      'Toxicidade avaliada por Dose Efetiva Fracionada (FED) de Purser para CO e calor convectivo.',
    ],
  };
}
