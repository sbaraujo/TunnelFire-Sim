import type { FireCurveSummary, FireScenarioConfig, HrrTimePoint } from './types.ts';

const RWS_POINTS: Array<[number, number]> = [
  [0, 20],
  [3, 890],
  [5, 1140],
  [10, 1200],
  [30, 1300],
  [60, 1350],
  [90, 1300],
  [120, 1200],
  [180, 1200],
];

export function evaluateRwsTemperatureC(timeS: number): number {
  const tMin = Math.max(0, timeS / 60);
  if (tMin >= 180) return 1200;
  for (let i = 0; i < RWS_POINTS.length - 1; i++) {
    const [t0, temp0] = RWS_POINTS[i];
    const [t1, temp1] = RWS_POINTS[i + 1];
    if (tMin >= t0 && tMin <= t1) {
      const frac = (tMin - t0) / (t1 - t0);
      return temp0 + frac * (temp1 - temp0);
    }
  }
  return 20;
}

export function evaluateHcTemperatureC(timeS: number): number {
  const tMin = Math.max(0, timeS / 60);
  return (
    20 +
    1080 * (1 - 0.325 * Math.exp(-0.167 * tMin) - 0.675 * Math.exp(-2.5 * tMin))
  );
}

function evaluateSingleFireMw(
  t: number,
  delayS: number,
  peakMw: number,
  alphaKwS2: number,
  plateauS: number,
  decayS: number
): number {
  const localT = t - delayS;
  if (localT <= 0) return 0;
  const tPeak = Math.sqrt((1000 * peakMw) / Math.max(0.001, alphaKwS2));
  const decayStart = tPeak + plateauS;
  const tEnd = decayStart + decayS;
  if (localT < tPeak) return Math.min(peakMw, (alphaKwS2 * localT * localT) / 1000);
  if (localT <= decayStart) return peakMw;
  if (localT < tEnd) return Math.max(0, peakMw * (1 - (localT - decayStart) / decayS));
  return 0;
}

/**
 * Computes t-squared + plateau + linear decay HRR curve (supporting primary +
 * secondary ignited vehicles), species production rates, and integrated thermal energy (GJ).
 */
export function computeFireHrrCurve(
  scenario: FireScenarioConfig,
  stepS = 10
): FireCurveSummary {
  const peakMw = Math.max(0.5, scenario.peakHrrMw);
  const alpha = Math.max(0.001, scenario.growthAlphaKwS2);
  const plateauS = Math.max(0, scenario.plateauDurationS);
  const decayS = Math.max(60, scenario.decayTimeS);

  const timeToPeakS = Math.sqrt((1000 * peakMw) / alpha);
  const primaryDurationS = timeToPeakS + plateauS + decayS;

  const secondaryFires = scenario.secondaryFires ?? [];
  let maxDurationS = primaryDurationS;
  for (const sf of secondaryFires) {
    const sfPeakT = Math.sqrt((1000 * Math.max(0.5, sf.peakHrrMw)) / Math.max(0.001, sf.growthAlphaKwS2));
    const sfEnd = sf.ignitionDelayS + sfPeakT + sf.plateauDurationS + Math.max(60, sf.decayTimeS);
    if (sfEnd > maxDurationS) maxDurationS = sfEnd;
  }

  const hocMjKg = Math.max(5, scenario.heatOfCombustionMjKg);
  const dt = Math.max(1, stepS);
  const points: HrrTimePoint[] = [];

  let combinedPeakHrrMw = 0;

  for (let t = 0; t <= maxDurationS; t += dt) {
    let hrrMw = evaluateSingleFireMw(t, 0, peakMw, alpha, plateauS, decayS);
    for (const sf of secondaryFires) {
      hrrMw += evaluateSingleFireMw(
        t,
        sf.ignitionDelayS,
        Math.max(0.5, sf.peakHrrMw),
        Math.max(0.001, sf.growthAlphaKwS2),
        Math.max(0, sf.plateauDurationS),
        Math.max(60, sf.decayTimeS)
      );
    }
    if (hrrMw > combinedPeakHrrMw) combinedPeakHrrMw = hrrMw;

    const fuelMassRateKgS = hrrMw / hocMjKg;
    points.push({
      timeS: t,
      timeMin: Number((t / 60).toFixed(2)),
      hrrMw: Number(hrrMw.toFixed(3)),
      convectiveMw: Number((hrrMw * scenario.convectiveFraction).toFixed(3)),
      radiativeMw: Number((hrrMw * scenario.radiativeFraction).toFixed(3)),
      fuelMassRateKgS: Number(fuelMassRateKgS.toFixed(4)),
      coRateKgS: Number((fuelMassRateKgS * scenario.coYieldKgKg).toFixed(4)),
      sootRateKgS: Number((fuelMassRateKgS * scenario.sootYieldKgKg).toFixed(4)),
      rwsTempC: Number(evaluateRwsTemperatureC(t).toFixed(1)),
      hcTempC: Number(evaluateHcTemperatureC(t).toFixed(1)),
    });
  }

  if (points.length === 0 || points[points.length - 1].timeS < maxDurationS) {
    points.push({
      timeS: Math.round(maxDurationS),
      timeMin: Number((maxDurationS / 60).toFixed(2)),
      hrrMw: 0,
      convectiveMw: 0,
      radiativeMw: 0,
      fuelMassRateKgS: 0,
      coRateKgS: 0,
      sootRateKgS: 0,
      rwsTempC: Number(evaluateRwsTemperatureC(maxDurationS).toFixed(1)),
      hcTempC: Number(evaluateHcTemperatureC(maxDurationS).toFixed(1)),
    });
  }

  let totalEnergyMj = 0;
  for (let i = 1; i < points.length; i++) {
    const dtSeg = points[i].timeS - points[i - 1].timeS;
    totalEnergyMj += 0.5 * (points[i].hrrMw + points[i - 1].hrrMw) * dtSeg;
  }

  const effectivePeak = Math.max(peakMw, combinedPeakHrrMw);
  const peakFuelBurnRateKgS = effectivePeak / hocMjKg;

  return {
    points,
    timeToPeakS: Number(timeToPeakS.toFixed(1)),
    totalDurationS: Number(maxDurationS.toFixed(1)),
    totalEnergyGj: Number((totalEnergyMj / 1000).toFixed(2)),
    combinedPeakHrrMw: Number(effectivePeak.toFixed(2)),
    peakFuelBurnRateKgS: Number(peakFuelBurnRateKgS.toFixed(3)),
    peakCoRateKgS: Number((peakFuelBurnRateKgS * scenario.coYieldKgKg).toFixed(4)),
    peakSootRateKgS: Number((peakFuelBurnRateKgS * scenario.sootYieldKgKg).toFixed(4)),
    provenance: 'CALCULATED',
  };
}
