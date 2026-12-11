import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  computeFireHrrCurve,
  evaluateHcTemperatureC,
  evaluateRwsTemperatureC,
} from '../src/core/fireEngine.ts';
import { computeGeometryMetrics } from '../src/core/geometryEngine.ts';
import type { FireScenarioConfig, TunnelGeometryConfig } from '../src/core/types.ts';
import { computeVentilationAnalysis } from '../src/core/ventilationEngine.ts';
import { SqliteRepository } from '../src/db/sqliteRepository.ts';

function makeRectTunnel(overrides: Partial<TunnelGeometryConfig> = {}): TunnelGeometryConfig {
  return {
    id: 'test-geo',
    projectId: 'test-proj',
    name: 'Test Rectangular Tunnel',
    category: 'road',
    sectionShape: 'rectangular',
    lengthM: 1000,
    widthM: 10,
    heightM: 5,
    archRadiusM: 5,
    gradientPct: 0,
    curvatureRadiusM: 0,
    lanes: 2,
    sidewalkLeftWidthM: 0,
    sidewalkRightWidthM: 0,
    sidewalkHeightM: 0,
    twinBore: false,
    boreSpacingM: 25,
    wallRoughnessDarcy: 0.022,
    elements: [],
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeScenario(overrides: Partial<FireScenarioConfig> = {}): FireScenarioConfig {
  return {
    id: 'test-scen',
    projectId: 'test-proj',
    name: 'Test 30 MW Bus',
    vehicleId: 'veh-bus-coach',
    fireChainageM: 500,
    peakHrrMw: 30,
    growthAlphaKwS2: 0.0469,
    plateauDurationS: 1050,
    decayTimeS: 1200,
    convectiveFraction: 0.7,
    radiativeFraction: 0.3,
    coYieldKgKg: 0.055,
    sootYieldKgKg: 0.085,
    heatOfCombustionMjKg: 27,
    ambientTempC: 25,
    ambientPressureKpa: 101.325,
    imposedVelocityMs: 3.2,
    activeJetFans: 8,
    jetFanThrustN: 1100,
    standardRef: 'NFPA 502',
    ...overrides,
  };
}

test('GeometryEngine: exact rectangular area, hydraulic diameter, and NFPA 502 grade factor', () => {
  const flatGeo = makeRectTunnel();
  const mFlat = computeGeometryMetrics(flatGeo);
  assert.equal(mFlat.crossSectionAreaM2, 50);
  assert.equal(mFlat.wettedPerimeterM, 30);
  assert.ok(Math.abs(mFlat.hydraulicDiameterM - 200 / 30) < 1e-6);
  assert.equal(mFlat.gradeFactorKg, 1);

  const downGeo = makeRectTunnel({ gradientPct: -3.2 });
  const mDown = computeGeometryMetrics(downGeo);
  const expectedKg = 1 + 0.0374 * Math.pow(3.2, 0.8);
  assert.ok(Math.abs(mDown.gradeFactorKg - expectedKg) < 1e-6);

  // Egress spacing validation should flag > 300 m in 1000 m tunnel
  assert.ok(mFlat.validations.some((v) => v.code === 'EGRESS-300M' && v.severity === 'error'));
});

test('FireEngine: t-squared peak time, trapezoidal energy conservation, RWS and HC curves', () => {
  const scen = makeScenario({ peakHrrMw: 30, growthAlphaKwS2: 0.0469, plateauDurationS: 1000, decayTimeS: 1000 });
  const curve = computeFireHrrCurve(scen, 5);
  const expectedTPeak = Math.sqrt(30000 / 0.0469);
  assert.ok(Math.abs(curve.timeToPeakS - expectedTPeak) < 0.2);

  // Analytical energy (MJ): (1/3)*30*t_peak + 30*1000 + 0.5*30*1000
  const analyticalGj = ((1 / 3) * 30 * expectedTPeak + 30 * 1000 + 0.5 * 30 * 1000) / 1000;
  assert.ok(Math.abs(curve.totalEnergyGj - analyticalGj) < 0.6);

  // RWS Curve benchmarks
  assert.equal(evaluateRwsTemperatureC(0), 20);
  assert.equal(evaluateRwsTemperatureC(5 * 60), 1140);
  assert.equal(evaluateRwsTemperatureC(60 * 60), 1350);

  // Eurocode HC curve at 30 min (> 1080 C)
  const hc30 = evaluateHcTemperatureC(30 * 60);
  assert.ok(hc30 > 1080 && hc30 <= 1100);
});

test('VentilationEngine: critical velocity correlations, domain validity, and back-layering control', () => {
  const geo = makeRectTunnel({ widthM: 10.0, heightM: 6.0, gradientPct: -3.2 });

  // 20 MW fire
  const v20 = computeVentilationAnalysis(geo, makeScenario({ peakHrrMw: 20, imposedVelocityMs: 3.5 }));
  const nfpa20 = v20.correlations.find((c) => c.methodId === 'nfpa_502')!;
  const wu20 = v20.correlations.find((c) => c.methodId === 'wu_bakar')!;
  assert.ok(nfpa20.criticalVelocityMs > 2.0 && nfpa20.criticalVelocityMs < 3.6);
  assert.ok(wu20.criticalVelocityMs > 2.0 && wu20.criticalVelocityMs < 3.8);
  assert.equal(v20.backlayeringControlled, true);
  assert.equal(v20.estimatedBacklayeringLengthM, 0);

  // 150 MW fire: Thomas must warn OUT_OF_DOMAIN, and low imposed velocity must yield positive back-layering
  const v150 = computeVentilationAnalysis(geo, makeScenario({ peakHrrMw: 150, imposedVelocityMs: 1.5 }));
  const thomas150 = v150.correlations.find((c) => c.methodId === 'thomas')!;
  assert.equal(thomas150.validity, 'OUT_OF_DOMAIN');
  assert.equal(v150.backlayeringControlled, false);
  assert.ok(v150.estimatedBacklayeringLengthM > 5);
});

test('SqliteRepository: disk persistence, CRUD update, binary export, and restore', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sygma-sqlite-'));
  const dbPathA = path.join(tmpDir, 'db_a.sqlite');
  const dbPathB = path.join(tmpDir, 'db_b.sqlite');

  const repoA = new SqliteRepository(dbPathA);
  await repoA.init();
  const initialProjects = repoA.listProjects();
  assert.ok(initialProjects.length >= 2);

  // Modify project and save
  const proj = initialProjects[0];
  proj.name = 'Túnel Validado Teste SQLite';
  proj.geometry.lengthM = 1450;
  repoA.saveProject(proj);

  // Re-open from disk to prove persistence
  const repoReloaded = new SqliteRepository(dbPathA);
  await repoReloaded.init();
  const reloadedProj = repoReloaded.getProjectById(proj.id);
  assert.ok(reloadedProj);
  assert.equal(reloadedProj.name, 'Túnel Validado Teste SQLite');
  assert.equal(reloadedProj.geometry.lengthM, 1450);

  // Export binary SQLite and restore into repoB
  const backupBytes = repoReloaded.exportSqliteBuffer();
  const repoB = new SqliteRepository(dbPathB);
  await repoB.init();
  const restoreRes = repoB.restoreFromSqliteBuffer(backupBytes);
  assert.equal(restoreRes.projectCount, initialProjects.length);
  const restoredProj = repoB.getProjectById(proj.id);
  assert.equal(restoredProj?.geometry.lengthM, 1450);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
