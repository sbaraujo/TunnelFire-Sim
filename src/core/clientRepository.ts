import { createDefaultSeedProjects } from '../db/defaultSeedProjects.ts';
import type { EngineeringProject } from './types.ts';

export type StorageBackendMode = 'sqlite-server' | 'browser-local';

export interface DatabaseMeta {
  filePath: string;
  fileSizeBytes: number;
  projectCount: number;
  lastAuditAt: string | null;
  mode?: StorageBackendMode;
}

const LOCAL_STORAGE_KEY = 'sygma_tunnel_projects_v1';
const LOCAL_AUDIT_KEY = 'sygma_tunnel_last_audit_v1';

export type SafeJsonResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; apiUnavailable: boolean };

/**
 * Safely fetches and parses JSON without ever throwing
 * "Unexpected end of JSON input" or HTML parse crashes on static hosts (e.g., Netlify).
 */
export async function safeFetchJson<T>(
  url: string,
  init?: RequestInit
): Promise<SafeJsonResult<T>> {
  try {
    const res = await fetch(url, init);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text();
    const trimmed = rawText.trim();

    if (!trimmed) {
      return {
        ok: false,
        status: res.status,
        error: `Resposta vazia do servidor (${res.status}).`,
        apiUnavailable: res.status === 404 || res.status === 405 || res.status >= 500 || !res.ok,
      };
    }

    // Netlify / SPA static hosts often return index.html (200 OK) or HTML 404 for unknown /api/* routes
    if (
      trimmed.startsWith('<') ||
      (contentType && !contentType.includes('application/json') && !contentType.includes('+json'))
    ) {
      return {
        ok: false,
        status: res.status,
        error: 'Endpoint de API indisponível em hospedagem estática.',
        apiUnavailable: true,
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {
        ok: false,
        status: res.status,
        error: 'Resposta JSON inválida recebida do servidor.',
        apiUnavailable: res.status === 404 || !res.ok,
      };
    }

    if (!res.ok) {
      const errMsg =
        typeof parsed === 'object' &&
        parsed !== null &&
        'error' in parsed &&
        typeof (parsed as { error?: unknown }).error === 'string'
          ? (parsed as { error: string }).error
          : `Erro HTTP ${res.status}`;
      return {
        ok: false,
        status: res.status,
        error: errMsg,
        apiUnavailable: res.status === 404 || res.status === 405,
      };
    }

    return { ok: true, status: res.status, data: parsed as T };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Servidor local indisponível.',
      apiUnavailable: true,
    };
  }
}

function readBrowserProjects(): EngineeringProject[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as EngineeringProject[];
      }
    }
  } catch {
    // Fallback to seed below
  }
  const seeded = createDefaultSeedProjects();
  writeBrowserProjects(seeded);
  return seeded;
}

function writeBrowserProjects(projects: EngineeringProject[]): DatabaseMeta {
  const serialized = JSON.stringify(projects);
  const now = new Date().toISOString();
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, serialized);
    window.localStorage.setItem(LOCAL_AUDIT_KEY, now);
  } catch {
    // Ignore storage quota exceptions cleanly
  }
  return {
    filePath: 'Armazenamento Local Offline (Navegador / Netlify Static)',
    fileSizeBytes: new TextEncoder().encode(serialized).byteLength,
    projectCount: projects.length,
    lastAuditAt: now,
    mode: 'browser-local',
  };
}

function getBrowserMeta(projects: EngineeringProject[]): DatabaseMeta {
  let lastAuditAt: string | null = null;
  let bytes = 0;
  try {
    lastAuditAt = window.localStorage.getItem(LOCAL_AUDIT_KEY);
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY) || JSON.stringify(projects);
    bytes = new TextEncoder().encode(raw).byteLength;
  } catch {
    bytes = 0;
  }
  return {
    filePath: 'Armazenamento Local Offline (Navegador / Netlify Static)',
    fileSizeBytes: bytes,
    projectCount: projects.length,
    lastAuditAt,
    mode: 'browser-local',
  };
}

export async function loadProjectsWithFallback(): Promise<{
  projects: EngineeringProject[];
  database: DatabaseMeta;
  mode: StorageBackendMode;
}> {
  const res = await safeFetchJson<{
    projects?: EngineeringProject[];
    database?: DatabaseMeta;
  }>('/api/projects');

  if (res.ok && Array.isArray(res.data.projects)) {
    const dbMeta: DatabaseMeta = {
      ...(res.data.database ?? {
        filePath: 'data/sygma_tunnel.sqlite',
        fileSizeBytes: 0,
        projectCount: res.data.projects.length,
        lastAuditAt: null,
      }),
      mode: 'sqlite-server',
    };
    return {
      projects: res.data.projects,
      database: dbMeta,
      mode: 'sqlite-server',
    };
  }

  const localProjects = readBrowserProjects();
  return {
    projects: localProjects,
    database: getBrowserMeta(localProjects),
    mode: 'browser-local',
  };
}

export async function saveProjectWithFallback(
  project: EngineeringProject,
  preferredMode: StorageBackendMode
): Promise<{
  project: EngineeringProject;
  database: DatabaseMeta;
  mode: StorageBackendMode;
}> {
  if (preferredMode === 'sqlite-server') {
    const res = await safeFetchJson<{ project: EngineeringProject; database?: DatabaseMeta }>(
      `/api/projects/${encodeURIComponent(project.id)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(project),
      }
    );
    if (res.ok) {
      return {
        project: res.data.project,
        database: {
          ...(res.data.database ?? {
            filePath: 'data/sygma_tunnel.sqlite',
            fileSizeBytes: 0,
            projectCount: 1,
            lastAuditAt: new Date().toISOString(),
          }),
          mode: 'sqlite-server',
        },
        mode: 'sqlite-server',
      };
    }
    if (!res.apiUnavailable) {
      throw new Error(res.error);
    }
  }

  const now = new Date().toISOString();
  const updated: EngineeringProject = {
    ...project,
    updatedAt: now,
    geometry: { ...project.geometry, projectId: project.id, updatedAt: now },
  };
  const current = readBrowserProjects();
  const exists = current.some((p) => p.id === updated.id);
  const next = exists
    ? current.map((p) => (p.id === updated.id ? updated : p))
    : [updated, ...current];
  const database = writeBrowserProjects(next);
  return { project: updated, database, mode: 'browser-local' };
}

export async function createProjectWithFallback(
  project: EngineeringProject,
  preferredMode: StorageBackendMode
): Promise<{
  project: EngineeringProject;
  database: DatabaseMeta;
  mode: StorageBackendMode;
}> {
  if (preferredMode === 'sqlite-server') {
    const res = await safeFetchJson<{ project: EngineeringProject; database?: DatabaseMeta }>(
      '/api/projects',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(project),
      }
    );
    if (res.ok) {
      return {
        project: res.data.project,
        database: {
          ...(res.data.database ?? {
            filePath: 'data/sygma_tunnel.sqlite',
            fileSizeBytes: 0,
            projectCount: 1,
            lastAuditAt: new Date().toISOString(),
          }),
          mode: 'sqlite-server',
        },
        mode: 'sqlite-server',
      };
    }
    if (!res.apiUnavailable) {
      throw new Error(res.error);
    }
  }

  const current = readBrowserProjects();
  const next = [project, ...current];
  const database = writeBrowserProjects(next);
  return { project, database, mode: 'browser-local' };
}

export async function downloadBackupWithFallback(
  projects: EngineeringProject[],
  mode: StorageBackendMode
): Promise<{ format: 'sqlite' | 'json'; fileName: string }> {
  const dateTag = new Date().toISOString().slice(0, 10);

  if (mode === 'sqlite-server') {
    try {
      const res = await fetch('/api/backup/sqlite');
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && !contentType.includes('text/html')) {
        const buf = await res.arrayBuffer();
        if (buf.byteLength > 100) {
          const blob = new Blob([buf], { type: 'application/x-sqlite3' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          const fileName = `sygma_tunnel_backup_${dateTag}.sqlite`;
          a.href = url;
          a.download = fileName;
          a.click();
          URL.revokeObjectURL(url);
          return { format: 'sqlite', fileName };
        }
      }
    } catch {
      // Fallback to JSON snapshot
    }
  }

  const payload = {
    app: 'SYGMA TUNNEL FIRE & EVACUATION AI',
    vendor: 'SYGMA SMS AIS',
    exportedAt: new Date().toISOString(),
    projects,
  };
  const fileName = `sygma_tunnel_backup_${dateTag}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return { format: 'json', fileName };
}

export async function restoreBackupWithFallback(
  file: File,
  mode: StorageBackendMode
): Promise<{
  projects: EngineeringProject[];
  database: DatabaseMeta;
  projectCount: number;
  mode: StorageBackendMode;
}> {
  if (file.name.toLowerCase().endsWith('.json')) {
    const text = await file.text();
    const parsed = JSON.parse(text) as { projects?: EngineeringProject[] } | EngineeringProject[];
    const importedProjects = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.projects)
      ? parsed.projects
      : null;

    if (!importedProjects || importedProjects.length === 0) {
      throw new Error('Arquivo JSON de backup inválido ou sem projetos.');
    }
    const database = writeBrowserProjects(importedProjects);
    return {
      projects: importedProjects,
      database,
      projectCount: importedProjects.length,
      mode: 'browser-local',
    };
  }

  if (mode === 'sqlite-server') {
    const arrayBuffer = await file.arrayBuffer();
    const res = await safeFetchJson<{
      projects: EngineeringProject[];
      database: DatabaseMeta;
      projectCount: number;
    }>('/api/restore/sqlite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: arrayBuffer,
    });
    if (res.ok) {
      return {
        projects: res.data.projects,
        database: { ...res.data.database, mode: 'sqlite-server' },
        projectCount: res.data.projectCount,
        mode: 'sqlite-server',
      };
    }
    if (!res.apiUnavailable) {
      throw new Error(res.error);
    }
  }

  throw new Error(
    'Restauração de arquivo binário .sqlite requer o servidor local/Desktop. Em hospedagem estática (Netlify), utilize backup/restauração .json.'
  );
}
