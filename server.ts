import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  EXPERIMENTAL_BENCHMARKS,
  NORMATIVE_LIBRARY,
  VEHICLE_FIRE_CATALOG,
} from './src/core/catalogs.ts';
import { computeFireHrrCurve } from './src/core/fireEngine.ts';
import { detectLocalFdsBinary, FdsJobManager } from './src/core/fdsRunner.ts';
import { computeGeometryMetrics } from './src/core/geometryEngine.ts';
import type { EngineeringProject } from './src/core/types.ts';
import { computeVentilationAnalysis } from './src/core/ventilationEngine.ts';
import { SqliteRepository } from './src/db/sqliteRepository.ts';

async function startServer() {
  const app = express();
  const PORT = 3000;

  const repo = new SqliteRepository();
  await repo.init();
  const fdsJobs = new FdsJobManager();

  app.use(express.json({ limit: '10mb' }));

  // Health & Database Metadata
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      app: 'SYGMA TUNNEL FIRE & EVACUATION AI',
      vendor: 'SYGMA SMS AIS',
      phase: 10,
      database: repo.getDatabaseInfo(),
    });
  });

  // Phase 6: Local NIST FDS Binary Status & Job Runner
  app.get('/api/fds/status', async (_req, res) => {
    const status = await detectLocalFdsBinary();
    res.json({ ...status, jobs: fdsJobs.listJobs() });
  });

  app.post('/api/fds/jobs', async (req, res) => {
    try {
      const { projectCode, fdsInputText } = req.body as {
        projectCode?: string;
        fdsInputText?: string;
      };
      if (
        typeof projectCode !== 'string' ||
        typeof fdsInputText !== 'string' ||
        fdsInputText.length < 30 ||
        fdsInputText.length > 2_000_000
      ) {
        res.status(400).json({ error: 'Conteúdo .fds inválido ou ausente.' });
        return;
      }
      const job = await fdsJobs.createAndRunJob(projectCode, fdsInputText);
      res.status(201).json({ job });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erro ao preparar execução FDS.',
      });
    }
  });

  app.get('/api/fds/jobs/:id', (req, res) => {
    const job = fdsJobs.getJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job FDS não encontrado.' });
      return;
    }
    res.json({ job });
  });

  // Catalogs & Normative Libraries
  app.get('/api/catalogs', (_req, res) => {
    res.json({
      vehicles: VEHICLE_FIRE_CATALOG,
      benchmarks: EXPERIMENTAL_BENCHMARKS,
      standards: NORMATIVE_LIBRARY,
    });
  });

  // Projects CRUD
  app.get('/api/projects', (_req, res) => {
    res.json({ projects: repo.listProjects(), database: repo.getDatabaseInfo() });
  });

  app.get('/api/projects/:id', (req, res) => {
    const project = repo.getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Projeto não encontrado no banco SQLite.' });
      return;
    }
    res.json({ project });
  });

  app.post('/api/projects', (req, res) => {
    try {
      const payload = req.body as EngineeringProject;
      if (!payload?.id || !payload?.name || !payload?.geometry) {
        res.status(400).json({ error: 'Dados obrigatórios do projeto ausentes.' });
        return;
      }
      const saved = repo.saveProject(payload);
      res.status(201).json({ project: saved, database: repo.getDatabaseInfo() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao gravar projeto no SQLite.',
      });
    }
  });

  app.put('/api/projects/:id', (req, res) => {
    try {
      const payload = req.body as EngineeringProject;
      if (!payload?.geometry || payload.id !== req.params.id) {
        res.status(400).json({ error: 'Payload inválido ou ID inconsistente.' });
        return;
      }
      const saved = repo.saveProject(payload);
      res.json({ project: saved, database: repo.getDatabaseInfo() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao atualizar projeto no SQLite.',
      });
    }
  });

  app.delete('/api/projects/:id', (req, res) => {
    const deleted = repo.deleteProject(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Projeto não encontrado.' });
      return;
    }
    res.json({ deleted: true, database: repo.getDatabaseInfo() });
  });

  // Server-side Engineering Calculation Verification Endpoint
  app.post('/api/calculate/phase1', (req, res) => {
    try {
      const { geometry, scenario } = req.body;
      const geometryMetrics = computeGeometryMetrics(geometry);
      const fireCurve = computeFireHrrCurve(scenario);
      const ventilation = computeVentilationAnalysis(geometry, scenario);
      res.json({ geometryMetrics, fireCurve, ventilation });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha no motor de cálculo.',
      });
    }
  });

  // SQLite Binary Backup & Restore
  app.get('/api/backup/sqlite', (_req, res) => {
    const buffer = Buffer.from(repo.exportSqliteBuffer());
    res.setHeader('Content-Type', 'application/x-sqlite3');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sygma_tunnel_backup_${new Date().toISOString().slice(0, 10)}.sqlite"`
    );
    res.send(buffer);
  });

  app.post(
    '/api/restore/sqlite',
    express.raw({ type: 'application/octet-stream', limit: '25mb' }),
    (req, res) => {
      try {
        if (!Buffer.isBuffer(req.body) || req.body.length < 100) {
          res.status(400).json({ error: 'Arquivo SQLite vazio ou corrompido.' });
          return;
        }
        const result = repo.restoreFromSqliteBuffer(new Uint8Array(req.body));
        res.json({
          restored: true,
          ...result,
          projects: repo.listProjects(),
          database: repo.getDatabaseInfo(),
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Erro ao restaurar backup SQLite.',
        });
      }
    }
  );

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const publicPath = path.resolve(process.cwd(), 'public');
    app.use(express.static(publicPath));
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SYGMA TUNNEL FIRE & EVACUATION AI running on http://localhost:${PORT}`);
  });
}

startServer();
