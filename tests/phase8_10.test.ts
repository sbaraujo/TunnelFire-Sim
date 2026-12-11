import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as XLSX from 'xlsx';
import {
  DEFAULT_EVACUATION_CONFIG,
  runEvacuationSimulation,
} from '../src/core/evacuationEngine.ts';
import { computeFireHrrCurve } from '../src/core/fireEngine.ts';
import { computeGeometryMetrics } from '../src/core/geometryEngine.ts';
import {
  computeProtectionAndRiskAnalysis,
  DEFAULT_PROTECTION_AND_RISK_CONFIG,
} from '../src/core/protectionAndRiskEngine.ts';
import {
  buildEngineeringDocxBuffer,
  buildEngineeringXlsxBuffer,
} from '../src/core/reportExporters.ts';
import { computeVentilationAnalysis } from '../src/core/ventilationEngine.ts';
import { SqliteRepository } from '../src/db/sqliteRepository.ts';

test('ReportExporters: builds valid OOXML .docx and 5-sheet .xlsx buffers', async () => {
  const repo = new SqliteRepository(':memory:');
  await repo.init();
  const project = repo.listProjects()[0];
  const scenario = project.scenarios[0];

  const metrics = computeGeometryMetrics(project.geometry);
  const fireCurve = computeFireHrrCurve(scenario);
  const ventilation = computeVentilationAnalysis(project.geometry, scenario);
  const evacuation = runEvacuationSimulation(project.geometry, scenario, ventilation, {
    ...DEFAULT_EVACUATION_CONFIG,
    totalAgents: 40,
  });
  const protection = computeProtectionAndRiskAnalysis(
    project.geometry,
    scenario,
    ventilation,
    evacuation,
    DEFAULT_PROTECTION_AND_RISK_CONFIG
  );

  const bundle = {
    project,
    metrics,
    scenario,
    fireCurve,
    ventilation,
    evacuation,
    protection,
  };

  const docxBytes = await buildEngineeringDocxBuffer(bundle);
  assert.ok(docxBytes.byteLength > 4500);
  assert.equal(docxBytes[0], 0x50); // 'P'
  assert.equal(docxBytes[1], 0x4b); // 'K' (ZIP OOXML)

  const xlsxBytes = buildEngineeringXlsxBuffer(bundle);
  assert.ok(xlsxBytes.byteLength > 4000);
  const wb = XLSX.read(xlsxBytes, { type: 'array' });
  assert.deepEqual(wb.SheetNames, [
    'Resumo_Projeto',
    'Curva_HRR_RWS',
    'Ventilacao_Correlacoes',
    'Evacuacao_Agentes',
    'QRA_FN_Estrutural',
  ]);
  const agentRows = XLSX.utils.sheet_to_json(wb.Sheets['Evacuacao_Agentes']);
  assert.equal(agentRows.length, 40);

  const qraAoA = XLSX.utils.sheet_to_json(wb.Sheets['QRA_FN_Estrutural'], { header: 1 }) as Array<
    Array<string | number>
  >;
  assert.ok(qraAoA.some((row) => row.includes('Categoria_NFPA_502')));
  assert.ok(qraAoA.some((row) => row.includes('Auditoria Normativa NFPA 502')));
});

test('Assets & Phase 10 Packaging: splash screen, icon, and Electron configs exist', () => {
  const root = process.cwd();
  assert.ok(
    fs.existsSync(
      path.join(root, 'public/assets/aistudio/professional-dark-themed-splash-screen_e8b75b3b.jpg')
    )
  );
  assert.ok(
    fs.existsSync(
      path.join(
        root,
        'public/assets/aistudio/homeworkdirartifactsimagine_images513514f1-e200-493e-818b-c92b8a-2_3dde8eb8.jpg'
      )
    )
  );
  assert.ok(fs.existsSync(path.join(root, 'electron/main.cjs')));
  assert.ok(fs.existsSync(path.join(root, 'electron/preload.cjs')));
  assert.ok(fs.existsSync(path.join(root, 'electron-builder.json')));
  const builderCfg = JSON.parse(fs.readFileSync(path.join(root, 'electron-builder.json'), 'utf8'));
  assert.ok(
    builderCfg.win.icon.includes('homeworkdirartifactsimagine_images513514f1-e200-493e-818b-c92b8a-2_3dde8eb8.jpg')
  );
});
