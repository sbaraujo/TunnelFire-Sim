import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { FdsJobStatus } from './types.ts';

const JOBS_BASE_DIR = path.resolve(process.cwd(), 'data', 'fds_jobs');

function ensureJobsDir(): void {
  if (!fs.existsSync(JOBS_BASE_DIR)) {
    fs.mkdirSync(JOBS_BASE_DIR, { recursive: true });
  }
}

function resolveConfinedJobDir(jobId: string): string {
  const safeId = jobId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!safeId || safeId !== jobId) {
    throw new Error('Identificador de job FDS inválido.');
  }
  const resolved = path.resolve(JOBS_BASE_DIR, safeId);
  if (!resolved.startsWith(JOBS_BASE_DIR + path.sep)) {
    throw new Error('Caminho fora do diretório permitido de jobs FDS.');
  }
  return resolved;
}

export interface FdsEnvironmentStatus {
  fdsInstalled: boolean;
  binaryPath: string | null;
  versionOutput: string | null;
  jobsBaseDir: string;
}

export function detectLocalFdsBinary(): Promise<FdsEnvironmentStatus> {
  ensureJobsDir();
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  return new Promise((resolve) => {
    execFile(cmd, ['fds'], { timeout: 3000 }, (err, stdout) => {
      if (err || !stdout || !stdout.trim()) {
        resolve({
          fdsInstalled: false,
          binaryPath: null,
          versionOutput: null,
          jobsBaseDir: JOBS_BASE_DIR,
        });
        return;
      }
      const binaryPath = stdout.trim().split(/\r?\n/)[0].trim();
      resolve({
        fdsInstalled: true,
        binaryPath,
        versionOutput: 'NIST FDS detectado no PATH local',
        jobsBaseDir: JOBS_BASE_DIR,
      });
    });
  });
}

export class FdsJobManager {
  private jobs = new Map<string, FdsJobStatus>();

  async createAndRunJob(projectCode: string, fdsInputText: string): Promise<FdsJobStatus> {
    ensureJobsDir();
    const cleanCode = projectCode.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32) || 'SYGMA_FDS';
    const jobId = `fds_${cleanCode}_${Date.now()}`;
    const jobDir = resolveConfinedJobDir(jobId);
    fs.mkdirSync(jobDir, { recursive: true });

    const fdsFileName = `${cleanCode}.fds`;
    const fdsFilePath = path.resolve(jobDir, fdsFileName);
    if (!fdsFilePath.startsWith(jobDir + path.sep)) {
      throw new Error('Caminho de arquivo .fds inválido.');
    }

    fs.writeFileSync(fdsFilePath, fdsInputText, 'utf8');

    const env = await detectLocalFdsBinary();
    const now = new Date().toISOString();

    if (!env.fdsInstalled || !env.binaryPath) {
      const readyJob: FdsJobStatus = {
        id: jobId,
        projectCode: cleanCode,
        status: 'ready_for_external_fds',
        fdsInstalled: false,
        fdsFilePath,
        workingDir: jobDir,
        commandHint: `fds "${fdsFileName}"`,
        startedAt: now,
        finishedAt: now,
        exitCode: null,
        logTail: [
          `Arquivo gravado com sucesso em: ${fdsFilePath}`,
          'Binário local NIST FDS ("fds") não encontrado no PATH deste sistema.',
          `Para executar manualmente no computador com FDS instalado, execute no diretório do caso: fds ${fdsFileName}`,
          'Após concluir, importe o arquivo *_devc.csv ou *_hrr.csv na aba Pós-Processamento FDS.',
        ],
      };
      this.jobs.set(jobId, readyJob);
      return readyJob;
    }

    const job: FdsJobStatus = {
      id: jobId,
      projectCode: cleanCode,
      status: 'running',
      fdsInstalled: true,
      fdsFilePath,
      workingDir: jobDir,
      commandHint: `"${env.binaryPath}" "${fdsFileName}"`,
      startedAt: now,
      finishedAt: null,
      exitCode: null,
      logTail: [`Iniciando NIST FDS local: ${env.binaryPath} ${fdsFileName}`],
    };
    this.jobs.set(jobId, job);

    const child = spawn(env.binaryPath, [fdsFileName], {
      cwd: jobDir,
      shell: false,
    });

    const appendLines = (chunk: Buffer) => {
      const lines = chunk
        .toString('utf8')
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
      if (lines.length === 0) return;
      job.logTail = [...job.logTail, ...lines].slice(-40);
    };

    child.stdout?.on('data', appendLines);
    child.stderr?.on('data', appendLines);
    child.on('error', (err) => {
      job.status = 'failed';
      job.finishedAt = new Date().toISOString();
      job.logTail = [...job.logTail, `Erro ao executar FDS: ${err.message}`].slice(-40);
    });
    child.on('close', (code) => {
      job.exitCode = code ?? -1;
      job.finishedAt = new Date().toISOString();
      job.status = code === 0 ? 'completed' : 'failed';
      job.logTail = [...job.logTail, `Processo FDS encerrado com código ${job.exitCode}.`].slice(-40);
    });

    return job;
  }

  getJob(jobId: string): FdsJobStatus | null {
    return this.jobs.get(jobId) ?? null;
  }

  listJobs(): FdsJobStatus[] {
    return Array.from(this.jobs.values()).sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt)
    );
  }
}
