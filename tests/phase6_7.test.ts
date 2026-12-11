import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_EVACUATION_CONFIG,
  runEvacuationSimulation,
} from '../src/core/evacuationEngine.ts';
import { generateFdsInputFile, validateFdsInput } from '../src/core/fdsBuilder.ts';
import { parseFdsOutputCsv } from '../src/core/fdsPostProcessor.ts';
import { FdsJobManager } from '../src/core/fdsRunner.ts';
import {
  computeProtectionAndRiskAnalysis,
  DEFAULT_PROTECTION_AND_RISK_CONFIG,
} from '../src/core/protectionAndRiskEngine.ts';
import type { FireScenarioConfig, TunnelGeometryConfig } from '../src/core/types.ts';
import { computeVentilationAnalysis } from '../src/core/ventilationEngine.ts';
import { SqliteRepository } from '../src/db/sqliteRepository.ts';

const baseGeo: TunnelGeometryConfig = {
  id: 'geo-test-67',
  projectId: 'proj-test-67',
  name: 'Túnel Teste Fases 6–7',
  category: 'road',
  sectionShape: 'horseshoe',
  lengthM: 1000,
  widthM: 10.5,
  heightM: 6.4,
  archRadiusM: 5.25,
  gradientPct: -2.0,
  curvatureRadiusM: 1200,
  lanes: 2,
  sidewalkLeftWidthM: 1.0,
  sidewalkRightWidthM: 1.0,
  sidewalkHeightM: 0.25,
  twinBore: true,
  boreSpacingM: 25,
  wallRoughnessDarcy: 0.022,
  updatedAt: new Date().toISOString(),
  elements: [
    {
      id: 'cp1',
      type: 'cross_passage',
      name: 'CP-01',
      chainageM: 250,
      lateralOffsetM: -5.25,
      elevationM: 0.25,
      widthM: 1.5,
      heightM: 2.2,
      lengthM: 25,
    },
    {
      id: 'cp2',
      type: 'cross_passage',
      name: 'CP-02',
      chainageM: 650,
      lateralOffsetM: -5.25,
      elevationM: 0.25,
      widthM: 1.5,
      heightM: 2.2,
      lengthM: 25,
    },
  ],
};

const baseScenario: FireScenarioConfig = {
  id: 'scen-test-67',
  projectId: 'proj-test-67',
  name: 'HGV 50 MW + Saccardo',
  vehicleId: 'veh-hgv-standard',
  fireChainageM: 500,
  peakHrrMw: 50,
  growthAlphaKwS2: 0.12,
  plateauDurationS: 1200,
  decayTimeS: 1200,
  convectiveFraction: 0.68,
  radiativeFraction: 0.32,
  coYieldKgKg: 0.06,
  sootYieldKgKg: 0.1,
  heatOfCombustionMjKg: 26,
  ambientTempC: 25,
  ambientPressureKpa: 101.325,
  imposedVelocityMs: 3.4,
  activeJetFans: 8,
  jetFanThrustN: 1150,
  standardRef: 'NFPA 502',
  ventilationSystem: 'saccardo',
  saccardoFlowM3s: 90,
  saccardoVelocityMs: 28,
  secondaryFires: [
    {
      id: 'sf-1',
      vehicleId: 'veh-passenger-car',
      name: 'Passeio Propagado',
      chainageM: 515,
      ignitionDelayS: 300,
      peakHrrMw: 5,
      growthAlphaKwS2: 0.0117,
      plateauDurationS: 900,
      decayTimeS: 900,
    },
  ],
};

test('FdsBuilder & Validator: emits Saccardo/secondary fires and calculates D*/dx', () => {
  const fdsText = generateFdsInputFile('SYG-67', baseGeo, baseScenario, 0.4, 900);
  assert.ok(fdsText.includes('SACCARDO_NOZZLE'));
  assert.ok(fdsText.includes('SEC_FIRE_1'));

  const validation = validateFdsInput(fdsText, baseScenario, 0.4);
  assert.equal(validation.validSyntax, true);
  assert.ok(validation.characteristicFireDiameterM > 3.5);
  assert.ok(validation.resolutionRatioDStarDx >= 8);
  assert.ok(validation.deviceCount >= 4);
});

test('FdsPostProcessor: parses NIST FDS 2-row CSV and detects CFD ASET threshold', () => {
  const sampleCsv = [
    's,kW,C,m,mol/mol',
    'Time,HRR,TEMP_FIRE_CROWN,VIS_DOWN_100M,CO_DOWN_100M',
    '0,0,25.0,30.0,0.000001',
    '60,12000,320.0,18.0,0.000120',
    '120,45000,780.0,6.5,0.001450',
    '180,50000,840.0,4.2,0.001800',
  ].join('\n');

  const res = parseFdsOutputCsv('SYG67_devc.csv', sampleCsv);
  assert.equal(res.provenance, 'IMPORTED_CFD');
  assert.equal(res.sampleCount, 4);
  assert.equal(res.peakHrrMw, 50);
  assert.equal(res.peakCrownTempC, 840);
  assert.equal(res.minVisibilityM, 4.2);
  assert.equal(res.peakCoPpm, 1800);
  assert.equal(res.cfdAsetS, 120);
});

test('FdsRunner: safely creates .fds case folder inside confined directory', async () => {
  const manager = new FdsJobManager();
  const fdsText = generateFdsInputFile('SYG_JOB_TEST', baseGeo, baseScenario, 0.5, 300);
  const job = await manager.createAndRunJob('SYG_JOB_TEST', fdsText);

  assert.ok(fs.existsSync(job.fdsFilePath));
  assert.ok(['ready_for_external_fds', 'running', 'completed'].includes(job.status));
  // Cleanup generated job dir
  fs.rmSync(job.workingDir, { recursive: true, force: true });
});

test('ProtectionAndRiskEngine: FFFS, Alpert detection, 1D thermal conduction, SPOF & F-N curve', () => {
  const vent = computeVentilationAnalysis(baseGeo, baseScenario);
  const evac = runEvacuationSimulation(baseGeo, baseScenario, vent, {
    ...DEFAULT_EVACUATION_CONFIG,
    totalAgents: 60,
  });

  // Case A: Standard concrete without PP fibers under RWS -> HIGH spalling & hotter rebar
  const stdRes = computeProtectionAndRiskAnalysis(baseGeo, baseScenario, vent, evac, {
    ...DEFAULT_PROTECTION_AND_RISK_CONFIG,
    structural: {
      ...DEFAULT_PROTECTION_AND_RISK_CONFIG.structural,
      liningType: 'reinforced_concrete_standard',
      designCurve: 'RWS',
    },
    redundancy: {
      ...DEFAULT_PROTECTION_AND_RISK_CONFIG.redundancy,
      totalJetFansInstalled: 8,
      fansRequiredNormal: 8,
      dualPowerSupply: false,
    },
  });

  // Case B: Fire protection board -> much lower rebar temperature & LOW spalling
  const boardRes = computeProtectionAndRiskAnalysis(baseGeo, baseScenario, vent, evac, {
    ...DEFAULT_PROTECTION_AND_RISK_CONFIG,
    structural: {
      ...DEFAULT_PROTECTION_AND_RISK_CONFIG.structural,
      liningType: 'fire_protection_board',
      designCurve: 'RWS',
    },
  });

  assert.equal(stdRes.structural.spallingRisk, 'HIGH');
  assert.equal(boardRes.structural.spallingRisk, 'LOW');
  assert.ok(boardRes.structural.maxRebarTempC < stdRes.structural.maxRebarTempC);
  assert.ok(stdRes.fffs.waterFlowLMin > 0);
  assert.ok(stdRes.detection.estimatedDetectionTimeS < 250);
  assert.ok(stdRes.redundancy.singlePointsOfFailure.length >= 2);
  assert.ok(stdRes.qra.potentialLossOfLifeYear > 0);
  assert.ok(stdRes.qra.baselinePllYear >= stdRes.qra.potentialLossOfLifeYear);
  assert.equal(stdRes.qra.eventTreeBranches.length, 10);
  assert.equal(stdRes.qra.fnCurve.length, 12);
  assert.ok(['X', 'A', 'B', 'C', 'D'].includes(stdRes.qra.nfpa502Category));
  assert.equal(stdRes.qra.nfpa502Checks.length, 6);

  // Cumulative F-N curve (both mitigated and baseline) must be non-increasing with N
  for (let i = 1; i < stdRes.qra.fnCurve.length; i++) {
    assert.ok(
      stdRes.qra.fnCurve[i].cumulativeFrequency <= stdRes.qra.fnCurve[i - 1].cumulativeFrequency
    );
    assert.ok(
      stdRes.qra.fnCurve[i].baselineFrequency <= stdRes.qra.fnCurve[i - 1].baselineFrequency
    );
  }
});

test('SqliteRepository: persists and restores Phase 7 protectionConfig', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sygma-p67-'));
  const dbPath = path.join(tmpDir, 'test_p67.sqlite');

  const repo = new SqliteRepository(dbPath);
  await repo.init();
  const projects = repo.listProjects();
  const target = projects[0];
  target.protectionConfig = {
    ...DEFAULT_PROTECTION_AND_RISK_CONFIG,
    fffs: {
      ...DEFAULT_PROTECTION_AND_RISK_CONFIG.fffs,
      systemType: 'high_pressure_water_mist',
      designDensityMmMin: 8.5,
    },
    qra: {
      ...DEFAULT_PROTECTION_AND_RISK_CONFIG.qra,
      aadtVehiclesDay: 42000,
    },
  };
  repo.saveProject(target);

  const reloaded = new SqliteRepository(dbPath);
  await reloaded.init();
  const loaded = reloaded.getProjectById(target.id);
  assert.equal(loaded?.protectionConfig?.fffs.systemType, 'high_pressure_water_mist');
  assert.equal(loaded?.protectionConfig?.qra.aadtVehiclesDay, 42000);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
