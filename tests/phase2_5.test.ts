import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseCadGeometryFile } from '../src/core/cadImporter.ts';
import {
  DEFAULT_EVACUATION_CONFIG,
  runEvacuationSimulation,
} from '../src/core/evacuationEngine.ts';
import {
  estimateComputationalCost,
  generateFdsInputFile,
  HARDWARE_PROFILES,
} from '../src/core/fdsBuilder.ts';
import { computeFireHrrCurve } from '../src/core/fireEngine.ts';
import type { FireScenarioConfig, TunnelGeometryConfig } from '../src/core/types.ts';
import { computeVentilationAnalysis } from '../src/core/ventilationEngine.ts';
import { SqliteRepository } from '../src/db/sqliteRepository.ts';

const baseTunnel: TunnelGeometryConfig = {
  id: 'geo-p25',
  projectId: 'proj-p25',
  name: 'Túnel Teste Fases 2-5',
  category: 'road',
  sectionShape: 'horseshoe',
  lengthM: 1000,
  widthM: 10.8,
  heightM: 6.4,
  archRadiusM: 5.4,
  gradientPct: -2.0,
  curvatureRadiusM: 0,
  lanes: 2,
  sidewalkLeftWidthM: 1.0,
  sidewalkRightWidthM: 1.0,
  sidewalkHeightM: 0.25,
  twinBore: true,
  boreSpacingM: 25,
  wallRoughnessDarcy: 0.022,
  updatedAt: '2026-01-01T00:00:00Z',
  elements: [
    {
      id: 'cp-1',
      type: 'cross_passage',
      name: 'Galeria Nivelada CP-01',
      chainageM: 300,
      lateralOffsetM: -5.4,
      elevationM: 0.25,
      widthM: 1.6,
      heightM: 2.3,
      lengthM: 25,
    },
    {
      id: 'shaft-1',
      type: 'shaft',
      name: 'Poço Escada P-01',
      chainageM: 700,
      lateralOffsetM: -5.4,
      elevationM: 0.25,
      widthM: 1.5,
      heightM: 2.3,
      lengthM: 10,
    },
  ],
};

const baseScenario: FireScenarioConfig = {
  id: 'scen-p25',
  projectId: 'proj-p25',
  name: 'Cenário Teste 30 MW',
  vehicleId: 'veh-bus-coach',
  fireChainageM: 500,
  peakHrrMw: 30,
  growthAlphaKwS2: 0.0469,
  plateauDurationS: 900,
  decayTimeS: 1000,
  convectiveFraction: 0.7,
  radiativeFraction: 0.3,
  coYieldKgKg: 0.055,
  sootYieldKgKg: 0.085,
  heatOfCombustionMjKg: 27,
  ambientTempC: 25,
  ambientPressureKpa: 101.325,
  imposedVelocityMs: 3.1,
  activeJetFans: 8,
  jetFanThrustN: 1100,
  standardRef: 'ABNT NBR 15661 / NFPA 502',
};

test('EvacuationEngine: reproducibility, wheelchair stair exclusion, SFM vs CA, ASET/RSET & FED', () => {
  const vent = computeVentilationAnalysis(baseTunnel, baseScenario);
  const cfg = { ...DEFAULT_EVACUATION_CONFIG, totalAgents: 120, seed: 4242 };

  const run1 = runEvacuationSimulation(baseTunnel, baseScenario, vent, cfg);
  const run2 = runEvacuationSimulation(baseTunnel, baseScenario, vent, cfg);
  assert.equal(run1.rset95PctS, run2.rset95PctS);
  assert.equal(run1.maxFedObserved, run2.maxFedObserved);
  assert.ok(run1.timeline.length > 5);

  // Hard invariant: wheelchair agents NEVER use shaft stairs ('Poço Escada P-01')
  const wheelchairOutcomes = run1.outcomes.filter((o) => o.profile === 'wheelchair');
  assert.ok(wheelchairOutcomes.length > 0);
  for (const wc of wheelchairOutcomes) {
    assert.notEqual(wc.exitUsed, 'Poço Escada P-01');
  }

  // Cellular Automata also runs and produces valid RSET
  const caRun = runEvacuationSimulation(baseTunnel, baseScenario, vent, {
    ...cfg,
    modelType: 'cellular_automata',
  });
  assert.ok(caRun.rset95PctS > 60 && caRun.evacuatedCount > 100);
});

test('FireEngine: multi-fire vehicle propagation increases combined HRR and total energy', () => {
  const single = computeFireHrrCurve(baseScenario, 10);
  const multiScenario: FireScenarioConfig = {
    ...baseScenario,
    secondaryFires: [
      {
        id: 'sf-1',
        vehicleId: 'veh-van-suv',
        name: 'Van Adjacente',
        chainageM: 512,
        ignitionDelayS: 300,
        peakHrrMw: 15,
        growthAlphaKwS2: 0.0469,
        plateauDurationS: 800,
        decayTimeS: 900,
      },
    ],
  };
  const multi = computeFireHrrCurve(multiScenario, 10);
  assert.ok(multi.combinedPeakHrrMw > single.combinedPeakHrrMw);
  assert.ok(multi.totalEnergyGj > single.totalEnergyGj);
});

test('VentilationEngine: Saccardo, Point Extraction, and Piston Effect calculations', () => {
  const vPoint = computeVentilationAnalysis(baseTunnel, {
    ...baseScenario,
    ventilationSystem: 'point_extraction',
    extractionFlowM3s: 150,
  });
  assert.ok(vPoint.jetFanSizing.extractionCaptureRatioPct !== undefined);
  assert.ok(vPoint.jetFanSizing.extractionCaptureRatioPct! > 0);

  const vLong = computeVentilationAnalysis(baseTunnel, baseScenario);
  const vSacc = computeVentilationAnalysis(baseTunnel, {
    ...baseScenario,
    ventilationSystem: 'saccardo',
    saccardoFlowM3s: 90,
    saccardoVelocityMs: 30,
    trafficSpeedKmh: 60,
  });
  assert.ok(vSacc.pressureLossesPa.pistonEffectPa > 0);
  assert.ok(vSacc.pressureLossesPa.totalRequiredPa < vLong.pressureLossesPa.totalRequiredPa);
});

test('CadImporter: parses ASCII DXF in mm and calibrates dimensions', () => {
  const sampleDxf = [
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'LINE', '10', '0', '20', '0', '11', '10800', '21', '0',
    '0', 'ARC', '10', '5400', '20', '6400',
    '0', 'ENDSEC', '0', 'EOF',
  ].join('\n');
  const res = parseCadGeometryFile('secao_tunel.dxf', sampleDxf, 10.8);
  assert.equal(res.format, 'dxf');
  assert.equal(res.suggestedShape, 'horseshoe');
  assert.equal(res.calibratedWidthM, 10.8);
  assert.equal(res.calibratedHeightM, 6.4);
});

test('FdsBuilder: hardware estimator flags RAM overflow on ASUS i7 8GB and generates valid .fds', () => {
  const asusHw = HARDWARE_PROFILES.find((h) => h.id === 'hw-asus-i7-8gb')!;
  const fineEst = estimateComputationalCost(baseTunnel, 0.2, 900, 180, asusHw);
  assert.equal(fineEst.fitsInRam, false);

  const coarseEst = estimateComputationalCost(baseTunnel, 0.8, 900, 180, asusHw);
  assert.equal(coarseEst.fitsInRam, true);

  const fds = generateFdsInputFile('SYG-TEST-01', baseTunnel, baseScenario, 0.5, 900);
  assert.ok(fds.includes('&HEAD CHID='));
  assert.ok(fds.includes('&MESH IJK='));
  assert.ok(fds.includes('&REAC FUEL='));
  assert.ok(fds.includes('&RAMP ID='));
  assert.ok(fds.includes('&TAIL /'));
});

test('SqliteRepository: persists evacuationConfig and multi-fire/ventilation extensions', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sygma-p25-'));
  const dbPath = path.join(tmpDir, 'p25.sqlite');
  const repo = new SqliteRepository(dbPath);
  await repo.init();

  const proj = repo.listProjects()[0];
  proj.evacuationConfig = { ...DEFAULT_EVACUATION_CONFIG, totalAgents: 245, modelType: 'cellular_automata' };
  proj.scenarios[0].ventilationSystem = 'saccardo';
  proj.scenarios[0].secondaryFires = [
    {
      id: 'sf-db-1',
      vehicleId: 'veh-passenger-car',
      name: 'Carro 2',
      chainageM: 590,
      ignitionDelayS: 240,
      peakHrrMw: 5,
      growthAlphaKwS2: 0.0117,
      plateauDurationS: 900,
      decayTimeS: 900,
    },
  ];
  repo.saveProject(proj);

  const repoReloaded = new SqliteRepository(dbPath);
  await repoReloaded.init();
  const loaded = repoReloaded.getProjectById(proj.id)!;
  assert.equal(loaded.evacuationConfig?.totalAgents, 245);
  assert.equal(loaded.evacuationConfig?.modelType, 'cellular_automata');
  assert.equal(loaded.scenarios[0].ventilationSystem, 'saccardo');
  assert.equal(loaded.scenarios[0].secondaryFires?.length, 1);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
