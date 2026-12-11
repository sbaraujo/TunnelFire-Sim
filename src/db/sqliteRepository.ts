import fs from 'fs';
import path from 'path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type {
  EngineeringProject,
  FireScenarioConfig,
  TunnelElement,
  TunnelGeometryConfig,
} from '../core/types.ts';

export class SqliteRepository {
  private SQL!: SqlJsStatic;
  private db!: Database;
  private dbFilePath: string;
  private initialized = false;

  constructor(
    dbFilePath = path.resolve(
      process.env.SYGMA_DATA_DIR || path.resolve(process.cwd(), 'data'),
      'sygma_tunnel.sqlite'
    )
  ) {
    this.dbFilePath = dbFilePath;
  }

  async init(): Promise<void> {
    if (this.initialized) return;

    const wasmPath = path.resolve(
      process.cwd(),
      'node_modules',
      'sql.js',
      'dist',
      'sql-wasm.wasm'
    );
    this.SQL = await initSqlJs({
      locateFile: () => wasmPath,
    });

    const dir = path.dirname(this.dbFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    if (fs.existsSync(this.dbFilePath)) {
      const fileBuffer = fs.readFileSync(this.dbFilePath);
      this.db = new this.SQL.Database(fileBuffer);
    } else {
      this.db = new this.SQL.Database();
    }

    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'db', 'schema.sql'),
      'utf8'
    );
    this.db.run(schemaSql);

    // Safe forward migrations for existing Phase 1 SQLite files
    this.ensureColumn('projects', 'evacuation_config_json', "TEXT NOT NULL DEFAULT '{}'");
    this.ensureColumn('projects', 'protection_config_json', "TEXT NOT NULL DEFAULT '{}'");
    this.ensureColumn('fire_scenarios', 'extensions_json', "TEXT NOT NULL DEFAULT '{}'");

    // Seed initial engineering projects if database is empty
    const countRes = this.db.exec('SELECT COUNT(*) FROM projects');
    const projectCount = Number(countRes[0]?.values[0]?.[0] ?? 0);
    if (projectCount === 0) {
      this.seedInitialProjects();
    } else {
      this.persistToDisk();
    }

    this.initialized = true;
  }

  private ensureColumn(tableName: string, columnName: string, columnDef: string): void {
    const info = this.db.exec(`PRAGMA table_info(${tableName})`);
    const cols = (info[0]?.values ?? []).map((row) => String(row[1]));
    if (!cols.includes(columnName)) {
      this.db.run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
    }
  }

  private persistToDisk(): void {
    if (this.dbFilePath === ':memory:') return;
    const data = this.db.export();
    fs.writeFileSync(this.dbFilePath, Buffer.from(data));
  }

  private seedInitialProjects(): void {
    const now = new Date().toISOString();

    const roadProject: EngineeringProject = {
      id: 'proj-serra-mar-01',
      name: 'Túnel Rodoviário Serra do Mar — Galeria Sul',
      code: 'SYG-TUN-2026-001',
      client: 'Concessionária Rodoviária Atlântico Sul',
      location: 'Serra do Mar, SP / Brasil',
      engineer: 'Equipe Engenharia de Segurança contra Incêndio — SYGMA SMS AIS',
      normativeFramework: 'ABNT NBR 15661 / NFPA 502 / PIARC',
      description:
        'Projeto de referência de túnel rodoviário unidirecional em ferradura com 1.200 m de extensão, declive longitudinal de -2,5% no sentido do fluxo e ventilação longitudinal por jato-ventiladores.',
      createdAt: now,
      updatedAt: now,
      geometry: {
        id: 'geo-serra-mar-01',
        projectId: 'proj-serra-mar-01',
        name: 'Seção Tipo Ferradura — 2 Faixas + Passeios',
        category: 'road',
        sectionShape: 'horseshoe',
        lengthM: 1200,
        widthM: 10.8,
        heightM: 6.4,
        archRadiusM: 5.4,
        gradientPct: -2.5,
        curvatureRadiusM: 1400,
        lanes: 2,
        sidewalkLeftWidthM: 1.0,
        sidewalkRightWidthM: 1.0,
        sidewalkHeightM: 0.25,
        twinBore: true,
        boreSpacingM: 28,
        wallRoughnessDarcy: 0.022,
        updatedAt: now,
        elements: [
          {
            id: 'el-cp-1',
            type: 'cross_passage',
            name: 'Galeria Transversal CP-01',
            chainageM: 250,
            lateralOffsetM: -5.4,
            elevationM: 0.25,
            widthM: 1.6,
            heightM: 2.3,
            lengthM: 28,
          },
          {
            id: 'el-cp-2',
            type: 'cross_passage',
            name: 'Galeria Transversal CP-02',
            chainageM: 500,
            lateralOffsetM: -5.4,
            elevationM: 0.25,
            widthM: 1.6,
            heightM: 2.3,
            lengthM: 28,
          },
          {
            id: 'el-cp-3',
            type: 'cross_passage',
            name: 'Galeria Transversal CP-03',
            chainageM: 750,
            lateralOffsetM: -5.4,
            elevationM: 0.25,
            widthM: 1.6,
            heightM: 2.3,
            lengthM: 28,
          },
          {
            id: 'el-cp-4',
            type: 'cross_passage',
            name: 'Galeria Transversal CP-04',
            chainageM: 1000,
            lateralOffsetM: -5.4,
            elevationM: 0.25,
            widthM: 1.6,
            heightM: 2.3,
            lengthM: 28,
          },
          {
            id: 'el-jf-1',
            type: 'jet_fan',
            name: 'Par Jato-Ventiladores JV-01A/B',
            chainageM: 180,
            lateralOffsetM: 0,
            elevationM: 5.4,
            widthM: 1.15,
            heightM: 1.15,
            lengthM: 3.6,
          },
          {
            id: 'el-jf-2',
            type: 'jet_fan',
            name: 'Par Jato-Ventiladores JV-02A/B',
            chainageM: 420,
            lateralOffsetM: 0,
            elevationM: 5.4,
            widthM: 1.15,
            heightM: 1.15,
            lengthM: 3.6,
          },
          {
            id: 'el-jf-3',
            type: 'jet_fan',
            name: 'Par Jato-Ventiladores JV-03A/B',
            chainageM: 680,
            lateralOffsetM: 0,
            elevationM: 5.4,
            widthM: 1.15,
            heightM: 1.15,
            lengthM: 3.6,
          },
          {
            id: 'el-jf-4',
            type: 'jet_fan',
            name: 'Par Jato-Ventiladores JV-04A/B',
            chainageM: 940,
            lateralOffsetM: 0,
            elevationM: 5.4,
            widthM: 1.15,
            heightM: 1.15,
            lengthM: 3.6,
          },
        ],
      },
      scenarios: [
        {
          id: 'scen-serra-bus-30mw',
          projectId: 'proj-serra-mar-01',
          name: 'Cenário 01 — Ônibus Rodoviário (30 MW)',
          vehicleId: 'veh-bus-coach',
          fireChainageM: 580,
          peakHrrMw: 30,
          growthAlphaKwS2: 0.0469,
          plateauDurationS: 1050,
          decayTimeS: 1200,
          convectiveFraction: 0.70,
          radiativeFraction: 0.30,
          coYieldKgKg: 0.055,
          sootYieldKgKg: 0.085,
          heatOfCombustionMjKg: 27.0,
          ambientTempC: 25.0,
          ambientPressureKpa: 101.325,
          imposedVelocityMs: 3.2,
          activeJetFans: 8,
          jetFanThrustN: 1150,
          standardRef: 'ABNT NBR 15661 / NFPA 502',
        },
        {
          id: 'scen-serra-hgv-50mw',
          projectId: 'proj-serra-mar-01',
          name: 'Cenário 02 — Caminhão Pesado HGV (50 MW)',
          vehicleId: 'veh-hgv-standard',
          fireChainageM: 620,
          peakHrrMw: 50,
          growthAlphaKwS2: 0.12,
          plateauDurationS: 1500,
          decayTimeS: 1600,
          convectiveFraction: 0.68,
          radiativeFraction: 0.32,
          coYieldKgKg: 0.06,
          sootYieldKgKg: 0.10,
          heatOfCombustionMjKg: 26.0,
          ambientTempC: 25.0,
          ambientPressureKpa: 101.325,
          imposedVelocityMs: 3.4,
          activeJetFans: 10,
          jetFanThrustN: 1150,
          standardRef: 'NFPA 502 / PIARC 2016',
        },
      ],
    };

    const metroProject: EngineeringProject = {
      id: 'proj-metro-leste-02',
      name: 'Túnel Metroviário TBM — Trecho Estação Central / Leste',
      code: 'SYG-MET-2026-002',
      client: 'Companhia Metropolitana de Transportes',
      location: 'Região Metropolitana, Brasil',
      engineer: 'SYGMA SMS AIS — Engenharia Ferroviária',
      normativeFramework: 'ABNT NBR 15981 / NFPA 130',
      description:
        'Via singela circular executada por tuneladora (TBM) com passarela lateral de emergência e ventilação longitudinal reversível entre poços.',
      createdAt: now,
      updatedAt: now,
      geometry: {
        id: 'geo-metro-leste-02',
        projectId: 'proj-metro-leste-02',
        name: 'Seção Circular TBM Ø 6,20 m',
        category: 'metro',
        sectionShape: 'circular',
        lengthM: 880,
        widthM: 6.2,
        heightM: 5.5,
        archRadiusM: 3.1,
        gradientPct: 1.5,
        curvatureRadiusM: 800,
        lanes: 1,
        sidewalkLeftWidthM: 0.9,
        sidewalkRightWidthM: 0.0,
        sidewalkHeightM: 0.85,
        twinBore: true,
        boreSpacingM: 18,
        wallRoughnessDarcy: 0.019,
        updatedAt: now,
        elements: [
          {
            id: 'el-met-cp-1',
            type: 'cross_passage',
            name: 'Passagem de Emergência PE-01',
            chainageM: 220,
            lateralOffsetM: -3.1,
            elevationM: 0.85,
            widthM: 1.4,
            heightM: 2.2,
            lengthM: 18,
          },
          {
            id: 'el-met-cp-2',
            type: 'cross_passage',
            name: 'Passagem de Emergência PE-02',
            chainageM: 440,
            lateralOffsetM: -3.1,
            elevationM: 0.85,
            widthM: 1.4,
            heightM: 2.2,
            lengthM: 18,
          },
          {
            id: 'el-met-cp-3',
            type: 'cross_passage',
            name: 'Passagem de Emergência PE-03',
            chainageM: 660,
            lateralOffsetM: -3.1,
            elevationM: 0.85,
            widthM: 1.4,
            heightM: 2.2,
            lengthM: 18,
          },
        ],
      },
      scenarios: [
        {
          id: 'scen-metro-rail-35mw',
          projectId: 'proj-metro-leste-02',
          name: 'Cenário 01 — Carro Metroviário (35 MW)',
          vehicleId: 'veh-metro-rail',
          fireChainageM: 430,
          peakHrrMw: 35,
          growthAlphaKwS2: 0.0469,
          plateauDurationS: 1300,
          decayTimeS: 1300,
          convectiveFraction: 0.70,
          radiativeFraction: 0.30,
          coYieldKgKg: 0.055,
          sootYieldKgKg: 0.095,
          heatOfCombustionMjKg: 26.0,
          ambientTempC: 24.0,
          ambientPressureKpa: 101.325,
          imposedVelocityMs: 2.8,
          activeJetFans: 6,
          jetFanThrustN: 950,
          standardRef: 'ABNT NBR 15981 / NFPA 130',
        },
      ],
    };

    this.saveProject(roadProject);
    this.saveProject(metroProject);
  }

  listProjects(): EngineeringProject[] {
    const rows = this.db.exec('SELECT id FROM projects ORDER BY updated_at DESC');
    if (rows.length === 0) return [];
    const ids = rows[0].values.map((v) => String(v[0]));
    return ids
      .map((id) => this.getProjectById(id))
      .filter((p): p is EngineeringProject => p !== null);
  }

  getProjectById(projectId: string): EngineeringProject | null {
    const pStmt = this.db.prepare(
      'SELECT id, name, code, client, location, engineer, normative_framework, description, evacuation_config_json, protection_config_json, created_at, updated_at FROM projects WHERE id = ?'
    );
    pStmt.bind([projectId]);
    if (!pStmt.step()) {
      pStmt.free();
      return null;
    }
    const pRow = pStmt.getAsObject();
    pStmt.free();

    const gStmt = this.db.prepare(
      'SELECT * FROM tunnel_geometries WHERE project_id = ?'
    );
    gStmt.bind([projectId]);
    if (!gStmt.step()) {
      gStmt.free();
      return null;
    }
    const gRow = gStmt.getAsObject();
    gStmt.free();

    const geometryId = String(gRow.id);
    const eStmt = this.db.prepare(
      'SELECT * FROM tunnel_elements WHERE geometry_id = ? ORDER BY chainage_m ASC'
    );
    eStmt.bind([geometryId]);
    const elements: TunnelElement[] = [];
    while (eStmt.step()) {
      const er = eStmt.getAsObject();
      elements.push({
        id: String(er.id),
        type: String(er.type) as TunnelElement['type'],
        name: String(er.name),
        chainageM: Number(er.chainage_m),
        lateralOffsetM: Number(er.lateral_offset_m),
        elevationM: Number(er.elevation_m),
        widthM: Number(er.width_m),
        heightM: Number(er.height_m),
        lengthM: Number(er.length_m),
        metadata: JSON.parse(String(er.metadata_json || '{}')),
      });
    }
    eStmt.free();

    const sStmt = this.db.prepare(
      'SELECT * FROM fire_scenarios WHERE project_id = ?'
    );
    sStmt.bind([projectId]);
    const scenarios: FireScenarioConfig[] = [];
    while (sStmt.step()) {
      const sr = sStmt.getAsObject();
      let ext: Record<string, unknown> = {};
      try {
        ext = JSON.parse(String(sr.extensions_json || '{}'));
      } catch {
        ext = {};
      }
      scenarios.push({
        id: String(sr.id),
        projectId: String(sr.project_id),
        name: String(sr.name),
        vehicleId: String(sr.vehicle_id),
        fireChainageM: Number(sr.fire_chainage_m),
        peakHrrMw: Number(sr.peak_hrr_mw),
        growthAlphaKwS2: Number(sr.growth_alpha_kw_s2),
        plateauDurationS: Number(sr.plateau_duration_s),
        decayTimeS: Number(sr.decay_time_s),
        convectiveFraction: Number(sr.convective_fraction),
        radiativeFraction: Number(sr.radiative_fraction),
        coYieldKgKg: Number(sr.co_yield_kg_kg),
        sootYieldKgKg: Number(sr.soot_yield_kg_kg),
        heatOfCombustionMjKg: Number(sr.heat_of_combustion_mj_kg),
        ambientTempC: Number(sr.ambient_temp_c),
        ambientPressureKpa: Number(sr.ambient_pressure_kpa),
        imposedVelocityMs: Number(sr.imposed_velocity_ms),
        activeJetFans: Number(sr.active_jet_fans),
        jetFanThrustN: Number(sr.jet_fan_thrust_n),
        standardRef: String(sr.standard_ref),
        ...ext,
      });
    }
    sStmt.free();

    const geometry: TunnelGeometryConfig = {
      id: geometryId,
      projectId,
      name: String(gRow.name),
      category: String(gRow.category) as TunnelGeometryConfig['category'],
      sectionShape: String(gRow.section_shape) as TunnelGeometryConfig['sectionShape'],
      lengthM: Number(gRow.length_m),
      widthM: Number(gRow.width_m),
      heightM: Number(gRow.height_m),
      archRadiusM: Number(gRow.arch_radius_m),
      gradientPct: Number(gRow.gradient_pct),
      curvatureRadiusM: Number(gRow.curvature_radius_m),
      lanes: Number(gRow.lanes),
      sidewalkLeftWidthM: Number(gRow.sidewalk_left_width_m),
      sidewalkRightWidthM: Number(gRow.sidewalk_right_width_m),
      sidewalkHeightM: Number(gRow.sidewalk_height_m),
      twinBore: Boolean(Number(gRow.twin_bore)),
      boreSpacingM: Number(gRow.bore_spacing_m),
      wallRoughnessDarcy: Number(gRow.wall_roughness_darcy),
      elements,
      updatedAt: String(gRow.updated_at),
    };

    let evacuationConfig: EngineeringProject['evacuationConfig'];
    try {
      const parsed = JSON.parse(String(pRow.evacuation_config_json || '{}'));
      if (parsed && typeof parsed.totalAgents === 'number') {
        evacuationConfig = parsed;
      }
    } catch {
      evacuationConfig = undefined;
    }

    let protectionConfig: EngineeringProject['protectionConfig'];
    try {
      const parsedProt = JSON.parse(String(pRow.protection_config_json || '{}'));
      if (parsedProt && parsedProt.fffs && parsedProt.structural && parsedProt.qra) {
        protectionConfig = parsedProt;
      }
    } catch {
      protectionConfig = undefined;
    }

    return {
      id: String(pRow.id),
      name: String(pRow.name),
      code: String(pRow.code),
      client: String(pRow.client),
      location: String(pRow.location),
      engineer: String(pRow.engineer),
      normativeFramework: String(pRow.normative_framework),
      description: String(pRow.description),
      createdAt: String(pRow.created_at),
      updatedAt: String(pRow.updated_at),
      geometry,
      scenarios,
      evacuationConfig,
      protectionConfig,
    };
  }

  saveProject(project: EngineeringProject): EngineeringProject {
    const now = new Date().toISOString();
    const updatedProject: EngineeringProject = {
      ...project,
      updatedAt: now,
      geometry: { ...project.geometry, projectId: project.id, updatedAt: now },
    };

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        `INSERT INTO projects (id, name, code, client, location, engineer, normative_framework, description, evacuation_config_json, protection_config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name,
           code=excluded.code,
           client=excluded.client,
           location=excluded.location,
           engineer=excluded.engineer,
           normative_framework=excluded.normative_framework,
           description=excluded.description,
           evacuation_config_json=excluded.evacuation_config_json,
           protection_config_json=excluded.protection_config_json,
           updated_at=excluded.updated_at`,
        [
          updatedProject.id,
          updatedProject.name,
          updatedProject.code,
          updatedProject.client,
          updatedProject.location,
          updatedProject.engineer,
          updatedProject.normativeFramework,
          updatedProject.description,
          JSON.stringify(updatedProject.evacuationConfig || {}),
          JSON.stringify(updatedProject.protectionConfig || {}),
          updatedProject.createdAt || now,
          now,
        ]
      );

      const g = updatedProject.geometry;
      this.db.run(
        `INSERT INTO tunnel_geometries (
           id, project_id, name, category, section_shape, length_m, width_m, height_m,
           arch_radius_m, gradient_pct, curvature_radius_m, lanes,
           sidewalk_left_width_m, sidewalk_right_width_m, sidewalk_height_m,
           twin_bore, bore_spacing_m, wall_roughness_darcy, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name, category=excluded.category, section_shape=excluded.section_shape,
           length_m=excluded.length_m, width_m=excluded.width_m, height_m=excluded.height_m,
           arch_radius_m=excluded.arch_radius_m, gradient_pct=excluded.gradient_pct,
           curvature_radius_m=excluded.curvature_radius_m, lanes=excluded.lanes,
           sidewalk_left_width_m=excluded.sidewalk_left_width_m,
           sidewalk_right_width_m=excluded.sidewalk_right_width_m,
           sidewalk_height_m=excluded.sidewalk_height_m,
           twin_bore=excluded.twin_bore, bore_spacing_m=excluded.bore_spacing_m,
           wall_roughness_darcy=excluded.wall_roughness_darcy, updated_at=excluded.updated_at`,
        [
          g.id,
          updatedProject.id,
          g.name,
          g.category,
          g.sectionShape,
          g.lengthM,
          g.widthM,
          g.heightM,
          g.archRadiusM,
          g.gradientPct,
          g.curvatureRadiusM,
          g.lanes,
          g.sidewalkLeftWidthM,
          g.sidewalkRightWidthM,
          g.sidewalkHeightM,
          g.twinBore ? 1 : 0,
          g.boreSpacingM,
          g.wallRoughnessDarcy,
          now,
        ]
      );

      this.db.run('DELETE FROM tunnel_elements WHERE geometry_id = ?', [g.id]);
      for (const el of g.elements) {
        this.db.run(
          `INSERT INTO tunnel_elements (id, geometry_id, type, name, chainage_m, lateral_offset_m, elevation_m, width_m, height_m, length_m, metadata_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            el.id,
            g.id,
            el.type,
            el.name,
            el.chainageM,
            el.lateralOffsetM,
            el.elevationM,
            el.widthM,
            el.heightM,
            el.lengthM,
            JSON.stringify(el.metadata || {}),
          ]
        );
      }

      this.db.run('DELETE FROM fire_scenarios WHERE project_id = ?', [updatedProject.id]);
      for (const sc of updatedProject.scenarios) {
        const extensions = {
          secondaryFires: sc.secondaryFires,
          ventilationSystem: sc.ventilationSystem,
          extractionFlowM3s: sc.extractionFlowM3s,
          saccardoFlowM3s: sc.saccardoFlowM3s,
          saccardoVelocityMs: sc.saccardoVelocityMs,
          trafficSpeedKmh: sc.trafficSpeedKmh,
        };
        this.db.run(
          `INSERT INTO fire_scenarios (
             id, project_id, name, vehicle_id, fire_chainage_m, peak_hrr_mw,
             growth_alpha_kw_s2, plateau_duration_s, decay_time_s,
             convective_fraction, radiative_fraction, co_yield_kg_kg, soot_yield_kg_kg,
             heat_of_combustion_mj_kg, ambient_temp_c, ambient_pressure_kpa,
             imposed_velocity_ms, active_jet_fans, jet_fan_thrust_n, standard_ref, extensions_json
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            sc.id,
            updatedProject.id,
            sc.name,
            sc.vehicleId,
            sc.fireChainageM,
            sc.peakHrrMw,
            sc.growthAlphaKwS2,
            sc.plateauDurationS,
            sc.decayTimeS,
            sc.convectiveFraction,
            sc.radiativeFraction,
            sc.coYieldKgKg,
            sc.sootYieldKgKg,
            sc.heatOfCombustionMjKg,
            sc.ambientTempC,
            sc.ambientPressureKpa,
            sc.imposedVelocityMs,
            sc.activeJetFans,
            sc.jetFanThrustN,
            sc.standardRef,
            JSON.stringify(extensions),
          ]
        );
      }

      this.db.run(
        'INSERT INTO audit_logs (entity_type, entity_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?)',
        ['project', updatedProject.id, 'SAVE', `Saved project ${updatedProject.code}`, now]
      );

      this.db.run('COMMIT');
      this.persistToDisk();
      return this.getProjectById(updatedProject.id) ?? updatedProject;
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  deleteProject(projectId: string): boolean {
    const existing = this.getProjectById(projectId);
    if (!existing) return false;
    this.db.run('DELETE FROM projects WHERE id = ?', [projectId]);
    this.db.run(
      'INSERT INTO audit_logs (entity_type, entity_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?)',
      ['project', projectId, 'DELETE', `Deleted project ${existing.code}`, new Date().toISOString()]
    );
    this.persistToDisk();
    return true;
  }

  exportSqliteBuffer(): Uint8Array {
    return this.db.export();
  }

  restoreFromSqliteBuffer(buffer: Uint8Array): { projectCount: number } {
    const candidateDb = new this.SQL.Database(buffer);
    // Validate required tables exist
    const tablesRes = candidateDb.exec(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('projects','tunnel_geometries','fire_scenarios')"
    );
    const found = tablesRes[0]?.values.length ?? 0;
    if (found < 3) {
      candidateDb.close();
      throw new Error('Arquivo SQLite inválido: tabelas principais do SYGMA ausentes.');
    }
    const countRes = candidateDb.exec('SELECT COUNT(*) FROM projects');
    const projectCount = Number(countRes[0]?.values[0]?.[0] ?? 0);

    this.db.close();
    this.db = candidateDb;
    this.db.run('PRAGMA foreign_keys = ON;');
    this.persistToDisk();
    return { projectCount };
  }

  getDatabaseInfo(): { filePath: string; fileSizeBytes: number; projectCount: number; lastAuditAt: string | null } {
    const countRes = this.db.exec('SELECT COUNT(*) FROM projects');
    const projectCount = Number(countRes[0]?.values[0]?.[0] ?? 0);
    const auditRes = this.db.exec('SELECT created_at FROM audit_logs ORDER BY id DESC LIMIT 1');
    const lastAuditAt = auditRes[0]?.values[0]?.[0] ? String(auditRes[0].values[0][0]) : null;
    let fileSizeBytes = 0;
    if (this.dbFilePath !== ':memory:' && fs.existsSync(this.dbFilePath)) {
      fileSizeBytes = fs.statSync(this.dbFilePath).size;
    }
    return {
      filePath: this.dbFilePath,
      fileSizeBytes,
      projectCount,
      lastAuditAt,
    };
  }
}
