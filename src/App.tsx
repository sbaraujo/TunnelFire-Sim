import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Box,
  Cpu,
  Database,
  Download,
  FileCode2,
  FileSpreadsheet,
  Flame,
  HelpCircle,
  Layers,
  MonitorDown,
  Moon,
  Plus,
  Save,
  ShieldAlert,
  Sun,
  Trash2,
  Upload,
  Users,
  Wind,
} from 'lucide-react';
import { EngineeringDossier } from './components/EngineeringDossier.tsx';
import { EvacuationWorkspace } from './components/EvacuationWorkspace.tsx';
import { FdsIntegrationWorkspace } from './components/FdsIntegrationWorkspace.tsx';
import { ProtectionAndRiskWorkspace } from './components/ProtectionAndRiskWorkspace.tsx';
import { ScientificCharts } from './components/ScientificCharts.tsx';
import { APP_ICON_PATH, SplashScreen } from './components/SplashScreen.tsx';
import { Tunnel2DCadView } from './components/Tunnel2DCadView.tsx';
import { Tunnel3DViewport } from './components/Tunnel3DViewport.tsx';
import { UserManualWorkspace } from './components/UserManualWorkspace.tsx';
import { parseCadGeometryFile } from './core/cadImporter.ts';
import {
  EXPERIMENTAL_BENCHMARKS,
  NORMATIVE_LIBRARY,
  VEHICLE_FIRE_CATALOG,
} from './core/catalogs.ts';
import {
  createProjectWithFallback,
  type DatabaseMeta,
  downloadBackupWithFallback,
  loadProjectsWithFallback,
  restoreBackupWithFallback,
  saveProjectWithFallback,
  type StorageBackendMode,
} from './core/clientRepository.ts';
import {
  DEFAULT_EVACUATION_CONFIG,
  runEvacuationSimulation,
} from './core/evacuationEngine.ts';
import { computeFireHrrCurve } from './core/fireEngine.ts';
import { computeGeometryMetrics } from './core/geometryEngine.ts';
import {
  computeProtectionAndRiskAnalysis,
  DEFAULT_PROTECTION_AND_RISK_CONFIG,
} from './core/protectionAndRiskEngine.ts';
import { buildEngineeringDocxBuffer } from './core/reportExporters.ts';
import type {
  CadImportResult,
  CrossSectionShape,
  EngineeringProject,
  EvacuationAgentSnapshot,
  EvacuationConfig,
  FireScenarioConfig,
  ProtectionAndRiskConfig,
  SecondaryFireSource,
  TunnelCategory,
  TunnelElement,
  VentilationSystemType,
} from './core/types.ts';
import { computeVentilationAnalysis } from './core/ventilationEngine.ts';

type WorkspaceTab =
  | 'overview'
  | 'geometry'
  | 'fire'
  | 'ventilation'
  | 'evacuation'
  | 'fds'
  | 'protection'
  | 'dossier'
  | 'manual'
  | 'database';

export default function App() {
  const [projects, setProjects] = useState<EngineeringProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [activeScenarioId, setActiveScenarioId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [storageMode, setStorageMode] = useState<StorageBackendMode>('sqlite-server');
  const [dbMeta, setDbMeta] = useState<DatabaseMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [themeMode, setThemeMode] = useState<'day' | 'night'>(() => {
    try {
      const saved = window.localStorage.getItem('sygma_theme_mode');
      return saved === 'night' ? 'night' : 'day';
    } catch {
      return 'day';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (themeMode === 'night') {
      root.classList.add('theme-dark');
    } else {
      root.classList.remove('theme-dark');
    }
    try {
      window.localStorage.setItem('sygma_theme_mode', themeMode);
    } catch {
      // Ignore storage error in restricted context
    }
  }, [themeMode]);

  // CAD import state
  const [cadImport, setCadImport] = useState<CadImportResult | null>(null);
  const [cadTargetWidthM, setCadTargetWidthM] = useState<number>(10.8);
  const cadInputRef = useRef<HTMLInputElement | null>(null);

  // Evacuation live 3D snapshot
  const [liveEvacAgents, setLiveEvacAgents] = useState<EvacuationAgentSnapshot[] | undefined>(
    undefined
  );

  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let mounted = true;
    loadProjectsWithFallback()
      .then((res) => {
        if (!mounted) return;
        setProjects(res.projects);
        setDbMeta(res.database);
        setStorageMode(res.mode);
        if (res.projects.length > 0) {
          setActiveProjectId(res.projects[0].id);
          setActiveScenarioId(res.projects[0].scenarios[0]?.id || '');
        }
        setLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  const activeScenario = useMemo(() => {
    if (!activeProject) return null;
    return (
      activeProject.scenarios.find((s) => s.id === activeScenarioId) ??
      activeProject.scenarios[0] ??
      null
    );
  }, [activeProject, activeScenarioId]);

  const evacuationConfig: EvacuationConfig = useMemo(
    () => activeProject?.evacuationConfig ?? DEFAULT_EVACUATION_CONFIG,
    [activeProject]
  );

  const protectionConfig: ProtectionAndRiskConfig = useMemo(
    () => activeProject?.protectionConfig ?? DEFAULT_PROTECTION_AND_RISK_CONFIG,
    [activeProject]
  );

  const geoMetrics = useMemo(
    () => (activeProject ? computeGeometryMetrics(activeProject.geometry) : null),
    [activeProject]
  );

  const fireCurve = useMemo(
    () => (activeScenario ? computeFireHrrCurve(activeScenario) : null),
    [activeScenario]
  );

  const ventilation = useMemo(
    () =>
      activeProject && activeScenario
        ? computeVentilationAnalysis(activeProject.geometry, activeScenario)
        : null,
    [activeProject, activeScenario]
  );

  const evacuationResult = useMemo(
    () =>
      activeProject && activeScenario && ventilation
        ? runEvacuationSimulation(
            activeProject.geometry,
            activeScenario,
            ventilation,
            evacuationConfig
          )
        : null,
    [activeProject, activeScenario, ventilation, evacuationConfig]
  );

  const protectionResult = useMemo(
    () =>
      activeProject && activeScenario && ventilation && evacuationResult
        ? computeProtectionAndRiskAnalysis(
            activeProject.geometry,
            activeScenario,
            ventilation,
            evacuationResult,
            protectionConfig
          )
        : null,
    [activeProject, activeScenario, ventilation, evacuationResult, protectionConfig]
  );

  const updateActiveProject = (updater: (p: EngineeringProject) => EngineeringProject) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProjectId ? updater(p) : p))
    );
    setDirty(true);
    setFeedback(null);
  };

  const updateActiveScenario = (updater: (s: FireScenarioConfig) => FireScenarioConfig) => {
    if (!activeScenario) return;
    updateActiveProject((p) => ({
      ...p,
      scenarios: p.scenarios.map((s) => (s.id === activeScenario.id ? updater(s) : s)),
    }));
  };

  const updateEvacuationConfig = (updater: (prev: EvacuationConfig) => EvacuationConfig) => {
    updateActiveProject((p) => ({
      ...p,
      evacuationConfig: updater(p.evacuationConfig ?? DEFAULT_EVACUATION_CONFIG),
    }));
  };

  const updateProtectionConfig = (
    updater: (prev: ProtectionAndRiskConfig) => ProtectionAndRiskConfig
  ) => {
    updateActiveProject((p) => ({
      ...p,
      protectionConfig: updater(p.protectionConfig ?? DEFAULT_PROTECTION_AND_RISK_CONFIG),
    }));
  };

  const handleSaveProject = async () => {
    if (!activeProject) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveProjectWithFallback(activeProject, storageMode);
      setProjects((prev) =>
        prev.map((p) => (p.id === activeProject.id ? saved.project : p))
      );
      setDbMeta(saved.database);
      setStorageMode(saved.mode);
      setDirty(false);
      setFeedback({
        type: 'ok',
        text:
          saved.mode === 'sqlite-server'
            ? 'Projeto gravado no banco SQLite local.'
            : 'Projeto gravado no armazenamento local do navegador.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Falha na gravação.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExportDocxReport = async () => {
    if (!activeProject || !geoMetrics || !activeScenario || !fireCurve || !ventilation) {
      return;
    }
    try {
      const bytes = await buildEngineeringDocxBuffer({
        project: activeProject,
        metrics: geoMetrics,
        scenario: activeScenario,
        fireCurve,
        ventilation,
        evacuation: evacuationResult ?? undefined,
        protection: protectionResult ?? undefined,
      });
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeProject.code}_Relatorio_Engenharia.docx`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({
        type: 'ok',
        text: `Relatório DOCX (${activeProject.code}_Relatorio_Engenharia.docx) exportado com QRA F-N e matriz NFPA 502.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Falha ao gerar relatório DOCX.',
      });
    }
  };

  const handleCreateProject = async () => {
    const newId = `proj-${Date.now()}`;
    const newGeoId = `geo-${Date.now()}`;
    const newScenId = `scen-${Date.now()}`;
    const now = new Date().toISOString();

    const newProject: EngineeringProject = {
      id: newId,
      name: `Novo Túnel de Projeto (${projects.length + 1})`,
      code: `SYG-TUN-2026-00${projects.length + 1}`,
      client: 'Empreendimento em Estudo',
      location: 'Brasil',
      engineer: 'SYGMA SMS AIS',
      normativeFramework: 'ABNT NBR 15661 / NFPA 502',
      description: 'Novo projeto paramétrico criado localmente.',
      createdAt: now,
      updatedAt: now,
      evacuationConfig: DEFAULT_EVACUATION_CONFIG,
      protectionConfig: DEFAULT_PROTECTION_AND_RISK_CONFIG,
      geometry: {
        id: newGeoId,
        projectId: newId,
        name: 'Seção Padrão 2 Faixas',
        category: 'road',
        sectionShape: 'horseshoe',
        lengthM: 800,
        widthM: 10.5,
        heightM: 6.2,
        archRadiusM: 5.25,
        gradientPct: -1.5,
        curvatureRadiusM: 0,
        lanes: 2,
        sidewalkLeftWidthM: 1.0,
        sidewalkRightWidthM: 1.0,
        sidewalkHeightM: 0.25,
        twinBore: false,
        boreSpacingM: 25,
        wallRoughnessDarcy: 0.022,
        updatedAt: now,
        elements: [
          {
            id: `el-cp-${Date.now()}`,
            type: 'cross_passage',
            name: 'Saída de Emergência SE-01',
            chainageM: 260,
            lateralOffsetM: -5.25,
            elevationM: 0.25,
            widthM: 1.5,
            heightM: 2.2,
            lengthM: 20,
          },
          {
            id: `el-cp2-${Date.now()}`,
            type: 'cross_passage',
            name: 'Saída de Emergência SE-02',
            chainageM: 530,
            lateralOffsetM: -5.25,
            elevationM: 0.25,
            widthM: 1.5,
            heightM: 2.2,
            lengthM: 20,
          },
          {
            id: `el-jf-${Date.now()}`,
            type: 'jet_fan',
            name: 'Jato-Ventilador JV-01',
            chainageM: 180,
            lateralOffsetM: 0,
            elevationM: 5.2,
            widthM: 1.1,
            heightM: 1.1,
            lengthM: 3.4,
          },
        ],
      },
      scenarios: [
        {
          id: newScenId,
          projectId: newId,
          name: 'Cenário Base — Ônibus (30 MW)',
          vehicleId: 'veh-bus-coach',
          fireChainageM: 400,
          peakHrrMw: 30,
          growthAlphaKwS2: 0.0469,
          plateauDurationS: 1050,
          decayTimeS: 1200,
          convectiveFraction: 0.70,
          radiativeFraction: 0.30,
          coYieldKgKg: 0.055,
          sootYieldKgKg: 0.085,
          heatOfCombustionMjKg: 27,
          ambientTempC: 25,
          ambientPressureKpa: 101.325,
          imposedVelocityMs: 3.0,
          activeJetFans: 6,
          jetFanThrustN: 1100,
          standardRef: 'ABNT NBR 15661 / NFPA 502',
          ventilationSystem: 'longitudinal_jetfan',
        },
      ],
    };

    try {
      const created = await createProjectWithFallback(newProject, storageMode);
      setProjects((prev) => [created.project, ...prev]);
      setActiveProjectId(created.project.id);
      setActiveScenarioId(created.project.scenarios[0].id);
      setDbMeta(created.database);
      setStorageMode(created.mode);
      setDirty(false);
      setFeedback({
        type: 'ok',
        text:
          created.mode === 'sqlite-server'
            ? 'Novo projeto criado e persistido no SQLite.'
            : 'Novo projeto criado e salvo no armazenamento local do navegador.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao criar projeto.',
      });
    }
  };

  const handleAddTunnelElement = (type: TunnelElement['type']) => {
    if (!activeProject) return;
    const nextChainage = Math.round(activeProject.geometry.lengthM * 0.5);
    const labelMap: Record<TunnelElement['type'], string> = {
      cross_passage: 'Galeria Transversal',
      emergency_exit: 'Saída de Emergência',
      refuge_area: 'Área de Refúgio',
      jet_fan: 'Par Jato-Ventiladores',
      shaft: 'Poço (Escadas/Exaustão)',
      portal: 'Portal',
      obstacle: 'Obstáculo / Veículo Parado',
    };
    const newEl: TunnelElement = {
      id: `el-${Date.now()}`,
      type,
      name: `${labelMap[type]} (${activeProject.geometry.elements.length + 1})`,
      chainageM: nextChainage,
      lateralOffsetM: type === 'jet_fan' || type === 'obstacle' ? 0 : -activeProject.geometry.widthM / 2,
      elevationM: type === 'jet_fan' ? activeProject.geometry.heightM - 1.0 : activeProject.geometry.sidewalkHeightM,
      widthM: type === 'jet_fan' ? 1.15 : type === 'obstacle' ? 2.4 : 1.6,
      heightM: type === 'jet_fan' ? 1.15 : type === 'obstacle' ? 2.2 : 2.3,
      lengthM: type === 'jet_fan' ? 3.5 : type === 'obstacle' ? 6.0 : 20,
    };
    updateActiveProject((p) => ({
      ...p,
      geometry: {
        ...p.geometry,
        elements: [...p.geometry.elements, newEl],
      },
    }));
  };

  const handleRemoveTunnelElement = (id: string) => {
    updateActiveProject((p) => ({
      ...p,
      geometry: {
        ...p.geometry,
        elements: p.geometry.elements.filter((el) => el.id !== id),
      },
    }));
  };

  const handleCadFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseCadGeometryFile(file.name, text, cadTargetWidthM);
    setCadImport(parsed);
    if (cadInputRef.current) cadInputRef.current.value = '';
  };

  const handleApplyCadCalibration = () => {
    if (!cadImport) return;
    updateActiveProject((p) => ({
      ...p,
      geometry: {
        ...p.geometry,
        widthM: cadImport.calibratedWidthM,
        heightM: cadImport.calibratedHeightM,
        sectionShape: cadImport.suggestedShape,
        archRadiusM: Number((cadImport.calibratedWidthM / 2).toFixed(2)),
      },
    }));
    setFeedback({
      type: 'ok',
      text: `Geometria calibrada a partir de ${cadImport.fileName} (${cadImport.calibratedWidthM} m × ${cadImport.calibratedHeightM} m).`,
    });
  };

  const handleApplyVehiclePreset = (vehicleId: string) => {
    const spec = VEHICLE_FIRE_CATALOG.find((v) => v.id === vehicleId);
    if (!spec) return;
    updateActiveScenario((s) => ({
      ...s,
      vehicleId: spec.id,
      peakHrrMw: spec.peakHrrMw,
      growthAlphaKwS2: spec.growthAlphaKwS2,
      plateauDurationS: spec.plateauDurationS,
      decayTimeS: spec.decayTimeS,
      convectiveFraction: spec.convectiveFraction,
      radiativeFraction: spec.radiativeFraction,
      coYieldKgKg: spec.coYieldKgKg,
      sootYieldKgKg: spec.sootYieldKgKg,
      heatOfCombustionMjKg: spec.heatOfCombustionMjKg,
      standardRef: spec.sourceRef,
    }));
  };

  const handleAddSecondaryFire = () => {
    if (!activeScenario) return;
    const newSf: SecondaryFireSource = {
      id: `sf-${Date.now()}`,
      vehicleId: 'veh-passenger-car',
      name: `Veículo Propagado ${(activeScenario.secondaryFires?.length ?? 0) + 1}`,
      chainageM: activeScenario.fireChainageM + 12,
      ignitionDelayS: 360,
      peakHrrMw: 5,
      growthAlphaKwS2: 0.0117,
      plateauDurationS: 900,
      decayTimeS: 900,
    };
    updateActiveScenario((s) => ({
      ...s,
      secondaryFires: [...(s.secondaryFires ?? []), newSf],
    }));
  };

  const handleRemoveSecondaryFire = (id: string) => {
    updateActiveScenario((s) => ({
      ...s,
      secondaryFires: (s.secondaryFires ?? []).filter((sf) => sf.id !== id),
    }));
  };

  const handleAddScenario = () => {
    if (!activeProject || !activeScenario) return;
    const clone: FireScenarioConfig = {
      ...activeScenario,
      id: `scen-${Date.now()}`,
      name: `Cenário 0${activeProject.scenarios.length + 1} — Cópia Editável`,
    };
    updateActiveProject((p) => ({
      ...p,
      scenarios: [...p.scenarios, clone],
    }));
    setActiveScenarioId(clone.id);
  };

  const handleDownloadBackup = async () => {
    const exported = await downloadBackupWithFallback(projects, storageMode);
    setFeedback({
      type: 'ok',
      text: `Backup (${exported.fileName}) gerado em formato ${exported.format.toUpperCase()}.`,
    });
  };

  const handleRestoreSqliteFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = await restoreBackupWithFallback(file, storageMode);
      setProjects(data.projects || []);
      setDbMeta(data.database || null);
      setStorageMode(data.mode);
      if (data.projects?.length > 0) {
        setActiveProjectId(data.projects[0].id);
        setActiveScenarioId(data.projects[0].scenarios[0]?.id || '');
      }
      setDirty(false);
      setFeedback({
        type: 'ok',
        text: `Backup restaurado com ${data.projectCount} projeto(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro na restauração do backup.',
      });
    } finally {
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const navItems: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Visão Geral & 3D', icon: Box },
    { id: 'geometry', label: 'Geometria & CAD 2D', icon: Layers },
    { id: 'fire', label: 'Dinâmica de Incêndio', icon: Flame },
    { id: 'ventilation', label: 'Ventilação & Fumaça', icon: Wind },
    { id: 'evacuation', label: 'Evacuação & ASET/RSET', icon: Users },
    { id: 'fds', label: 'Integração FDS (CFD)', icon: FileCode2 },
    { id: 'protection', label: 'Proteção, Estrutural & QRA', icon: ShieldAlert },
    { id: 'dossier', label: 'Normas & Relatório', icon: FileSpreadsheet },
    { id: 'manual', label: 'Manual & Casos', icon: HelpCircle },
    { id: 'database', label: 'Banco SQLite & Desktop', icon: Database },
  ];

  // Use initial t=60s snapshot for Overview 3D if user hasn't scrubbed playback yet
  const overviewAgents =
    liveEvacAgents ?? evacuationResult?.timeline[Math.min(15, (evacuationResult?.timeline.length ?? 1) - 1)]?.agents;

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0A2540]">
      {showSplash && (
        <SplashScreen ready={!loading} onDismiss={() => setShowSplash(false)} />
      )}
      {loading ? (
        <div className="flex-1 min-h-screen flex items-center justify-center bg-[#F8FAFC] text-[#0A2540]">
          <div className="text-center space-y-2">
            <div className="text-sm font-semibold">SYGMA TUNNEL FIRE &amp; EVACUATION AI</div>
            <div className="text-xs text-slate-500">Inicializando banco de dados SQLite local...</div>
          </div>
        </div>
      ) : (
        <>
      {/* Left Engineering Navigation Sidebar */}
      <aside className="w-64 shrink-0 bg-[#0A2540] text-white flex flex-col justify-between border-r border-[#081D33]">
        <div>
          <div className="px-4 py-4 border-b border-white/10 flex items-center gap-3">
            <img
              src={APP_ICON_PATH}
              alt="Ícone SYGMA"
              className="w-10 h-10 rounded-lg border border-white/20 object-cover shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-bold tracking-tight leading-snug">
                SYGMA TUNNEL FIRE &amp; EVACUATION AI
              </div>
              <div className="text-[11px] text-[#00B4D8] mt-0.5 font-medium">
                SYGMA SMS AIS · Fases 1–10
              </div>
            </div>
          </div>

          <div className="px-4 py-4 border-b border-white/10 space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="project-select" className="text-[11px] font-medium text-slate-300">
                Projeto Ativo (SQLite)
              </label>
              <button
                type="button"
                onClick={handleCreateProject}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#00B4D8] hover:text-white transition-colors"
              >
                <Plus className="w-3 h-3" />
                Novo
              </button>
            </div>
            <select
              id="project-select"
              value={activeProjectId}
              onChange={(e) => {
                const nextId = e.target.value;
                setActiveProjectId(nextId);
                const nextProj = projects.find((p) => p.id === nextId);
                setActiveScenarioId(nextProj?.scenarios[0]?.id || '');
                setLiveEvacAgents(undefined);
                setDirty(false);
                setFeedback(null);
              }}
              className="w-full bg-[#07192C] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#00B4D8]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>

          <nav className="px-3 py-4 space-y-1" aria-label="Módulos da plataforma">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#00B4D8] text-[#0A2540] font-semibold'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="px-5 py-4 border-t border-white/10 text-[11px] text-slate-400 space-y-1">
          <div>Operação 100% Offline</div>
          <div className="font-mono tabular-nums text-slate-300">
            SQLite: {dbMeta ? `${(dbMeta.fileSizeBytes / 1024).toFixed(1)} KB` : '—'}
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print bg-white border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 truncate">
              {activeProject?.code} · {activeProject?.normativeFramework}
            </div>
            <h1 className="text-base font-bold text-[#0A2540] truncate">
              {activeProject?.name || 'Nenhum projeto selecionado'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {activeProject && activeProject.scenarios.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="scenario-select" className="text-xs text-slate-500 whitespace-nowrap">
                  Cenário:
                </label>
                <select
                  id="scenario-select"
                  value={activeScenario?.id || ''}
                  onChange={(e) => setActiveScenarioId(e.target.value)}
                  className="border border-slate-300 rounded-md px-2.5 py-1.5 text-xs bg-white text-[#0A2540] focus:outline-none focus:border-[#00B4D8]"
                >
                  {activeProject.scenarios.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => setThemeMode((prev) => (prev === 'day' ? 'night' : 'day'))}
              title={themeMode === 'day' ? 'Alternar para Modo Noite' : 'Alternar para Modo Dia'}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-white border border-slate-300 text-[#0A2540] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              {themeMode === 'day' ? (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#0086A8]" />
                  Modo Noite
                </>
              ) : (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  Modo Dia
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowSplash(true)}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-md bg-white border border-slate-300 text-[#0A2540] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Tela Inicial
            </button>

            <button
              type="button"
              onClick={handleSaveProject}
              disabled={saving || !activeProject}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#0A2540] text-white hover:bg-[#12365c] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Gravando...' : dirty ? 'Salvar Alterações *' : 'Salvar no SQLite'}
            </button>
          </div>
        </header>

        {feedback && (
          <div
            className={`no-print px-6 py-2 text-xs font-medium border-b ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <main className="flex-1 p-6 space-y-6 overflow-y-auto">
          {activeProject && activeScenario && geoMetrics && fireCurve && ventilation && evacuationResult ? (
            <>
              {/* OVERVIEW & 3D */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-slate-200 rounded-lg p-4">
                      <div className="text-xs text-slate-500">Seção Livre / Diâm. Hidráulico</div>
                      <div className="text-2xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
                        {geoMetrics.crossSectionAreaM2.toFixed(1)}{' '}
                        <span className="text-xs font-normal text-slate-500">m²</span>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-600 mt-1">
                        Dh = {geoMetrics.hydraulicDiameterM.toFixed(2)} m · Calculado
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-4">
                      <div className="text-xs text-slate-500">HRR Combinado / Energia</div>
                      <div className="text-2xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
                        {fireCurve.combinedPeakHrrMw.toFixed(1)}{' '}
                        <span className="text-xs font-normal text-slate-500">MW</span>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-600 mt-1">
                        E = {fireCurve.totalEnergyGj.toFixed(1)} GJ · Calculado
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-4">
                      <div className="text-xs text-slate-500">Velocidade Crítica / Controle</div>
                      <div className="text-2xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
                        {ventilation.recommendedVcMs.toFixed(2)}{' '}
                        <span className="text-xs font-normal text-slate-500">m/s</span>
                      </div>
                      <div className={`text-xs font-semibold mt-1 ${ventilation.backlayeringControlled ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {ventilation.backlayeringControlled
                          ? '● Back-layering 0,0 m'
                          : `✖ Recuo est. ${ventilation.estimatedBacklayeringLengthM} m`}
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-4">
                      <div className="text-xs text-slate-500">Evacuação RSET₉₅ / ASET</div>
                      <div className="text-2xl font-mono tabular-nums font-bold text-[#0A2540] mt-1">
                        {evacuationResult.rset95PctS.toFixed(0)} / {evacuationResult.asetMinMZoneS.toFixed(0)}{' '}
                        <span className="text-xs font-normal text-slate-500">s</span>
                      </div>
                      <div className={`text-xs font-semibold mt-1 ${evacuationResult.tenableForAll ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {evacuationResult.tenableForAll
                          ? `● FED máx ${evacuationResult.maxFedObserved.toFixed(3)}`
                          : `▲ ${evacuationResult.incapacitatedCount} incapacitado(s)`}
                      </div>
                    </div>
                  </div>

                  <Tunnel3DViewport
                    geometry={activeProject.geometry}
                    scenario={activeScenario}
                    ventilation={ventilation}
                    evacuationAgents={overviewAgents}
                  />

                  <ScientificCharts fireCurve={fireCurve} ventilation={ventilation} />
                </div>
              )}

              {/* GEOMETRY & CAD 2D */}
              {activeTab === 'geometry' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
                      <h2 className="text-sm font-semibold text-[#0A2540]">
                        Parâmetros Geométricos do Túnel
                      </h2>

                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block text-slate-600 mb-1">Categoria</label>
                          <select
                            value={activeProject.geometry.category}
                            onChange={(e) =>
                              updateActiveProject((p) => ({
                                ...p,
                                geometry: { ...p.geometry, category: e.target.value as TunnelCategory },
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                          >
                            <option value="road">Rodoviário</option>
                            <option value="metro">Metroviário</option>
                            <option value="rail">Ferroviário</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-slate-600 mb-1">Seção Transversal</label>
                          <select
                            value={activeProject.geometry.sectionShape}
                            onChange={(e) =>
                              updateActiveProject((p) => ({
                                ...p,
                                geometry: { ...p.geometry, sectionShape: e.target.value as CrossSectionShape },
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                          >
                            <option value="horseshoe">Ferradura (NATM)</option>
                            <option value="rectangular">Retangular (Cut &amp; Cover)</option>
                            <option value="circular">Circular (TBM)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-slate-600 mb-1">Comprimento L (m)</label>
                          <input
                            type="number"
                            min={50}
                            max={20000}
                            step={10}
                            value={activeProject.geometry.lengthM}
                            onChange={(e) =>
                              updateActiveProject((p) => ({
                                ...p,
                                geometry: { ...p.geometry, lengthM: Number(e.target.value) || 100 },
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-600 mb-1">Largura Livre W (m)</label>
                          <input
                            type="number"
                            min={3}
                            max={30}
                            step={0.1}
                            value={activeProject.geometry.widthM}
                            onChange={(e) =>
                              updateActiveProject((p) => ({
                                ...p,
                                geometry: { ...p.geometry, widthM: Number(e.target.value) || 6 },
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-600 mb-1">Altura Livre H (m)</label>
                          <input
                            type="number"
                            min={3}
                            max={18}
                            step={0.1}
                            value={activeProject.geometry.heightM}
                            onChange={(e) =>
                              updateActiveProject((p) => ({
                                ...p,
                                geometry: { ...p.geometry, heightM: Number(e.target.value) || 5 },
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-600 mb-1">Inclinação (% fluxo)</label>
                          <input
                            type="number"
                            min={-12}
                            max={12}
                            step={0.1}
                            value={activeProject.geometry.gradientPct}
                            onChange={(e) =>
                              updateActiveProject((p) => ({
                                ...p,
                                geometry: { ...p.geometry, gradientPct: Number(e.target.value) || 0 },
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-600 mb-1">Nº de Faixas / Vias</label>
                          <input
                            type="number"
                            min={1}
                            max={6}
                            value={activeProject.geometry.lanes}
                            onChange={(e) =>
                              updateActiveProject((p) => ({
                                ...p,
                                geometry: { ...p.geometry, lanes: Number(e.target.value) || 1 },
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-600 mb-1">Atrito Darcy (f)</label>
                          <input
                            type="number"
                            min={0.01}
                            max={0.08}
                            step={0.001}
                            value={activeProject.geometry.wallRoughnessDarcy}
                            onChange={(e) =>
                              updateActiveProject((p) => ({
                                ...p,
                                geometry: { ...p.geometry, wallRoughnessDarcy: Number(e.target.value) || 0.022 },
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                          />
                        </div>
                      </div>

                      {/* CAD Import & Calibration */}
                      <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                        <div className="font-semibold text-[#0A2540]">
                          Importação CAD Local (DXF ASCII / SVG) e Calibração
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-slate-600">Largura ref. (m):</label>
                          <input
                            type="number"
                            min={3}
                            max={30}
                            step={0.1}
                            value={cadTargetWidthM}
                            onChange={(e) => setCadTargetWidthM(Number(e.target.value) || 10)}
                            className="w-20 border border-slate-300 rounded px-2 py-1 font-mono tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => cadInputRef.current?.click()}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded hover:bg-slate-50 font-medium"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Carregar DXF / SVG
                          </button>
                          <input
                            ref={cadInputRef}
                            type="file"
                            accept=".dxf,.svg"
                            onChange={handleCadFileUpload}
                            className="hidden"
                          />
                        </div>

                        {cadImport && (
                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded space-y-1.5">
                            <div className="font-mono tabular-nums">
                              {cadImport.fileName} ({cadImport.entityCount} entidades) → W={cadImport.calibratedWidthM} m · H={cadImport.calibratedHeightM} m · Forma: {cadImport.suggestedShape}
                            </div>
                            {cadImport.warnings.map((w, idx) => (
                              <div key={idx} className="text-[11px] text-amber-700">{w}</div>
                            ))}
                            <button
                              type="button"
                              onClick={handleApplyCadCalibration}
                              className="px-2.5 py-1 bg-[#0A2540] text-white rounded text-[11px] font-semibold hover:bg-[#12365c]"
                            >
                              Aplicar Dimensões Calibradas
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <div className="text-xs font-semibold text-[#0A2540]">Validação Geométrica Normativa</div>
                        {geoMetrics.validations.map((val) => (
                          <div key={val.id} className="text-xs flex items-start gap-2">
                            <span
                              className={
                                val.severity === 'error'
                                  ? 'text-rose-700 font-semibold shrink-0'
                                  : val.severity === 'warning'
                                  ? 'text-amber-700 font-semibold shrink-0'
                                  : 'text-emerald-700 font-semibold shrink-0'
                              }
                            >
                              {val.severity === 'error' ? '✖ Erro' : val.severity === 'warning' ? '▲ Alerta' : '● OK'}
                            </span>
                            <span className="text-slate-600">
                              <strong className="text-[#0A2540]">{val.standardRef}:</strong> {val.message}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between space-y-4">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                          <h2 className="text-sm font-semibold text-[#0A2540]">
                            Elementos Construtivos, Refúgios e Equipamentos
                          </h2>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAddTunnelElement('cross_passage')}
                              className="px-2 py-1 text-xs font-medium bg-[#0A2540] text-white rounded hover:bg-[#12365c]"
                            >
                              + Cross-Passage
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddTunnelElement('refuge_area')}
                              className="px-2 py-1 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50"
                            >
                              + Refúgio
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddTunnelElement('jet_fan')}
                              className="px-2 py-1 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50"
                            >
                              + Jato-Ventilador
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddTunnelElement('shaft')}
                              className="px-2 py-1 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50"
                            >
                              + Poço
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddTunnelElement('obstacle')}
                              className="px-2 py-1 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50"
                            >
                              + Obstáculo
                            </button>
                          </div>
                        </div>

                        <div className="overflow-x-auto max-h-80">
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 text-left text-slate-500">
                                <th className="py-2 pr-2 font-medium">Nome</th>
                                <th className="py-2 pr-2 font-medium">Tipo</th>
                                <th className="py-2 pr-2 font-medium text-right">Estaca (m)</th>
                                <th className="py-2 pr-2 font-medium text-right">Largura (m)</th>
                                <th className="py-2 text-right">Ação</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {activeProject.geometry.elements.map((el) => (
                                <tr key={el.id} className="hover:bg-slate-50">
                                  <td className="py-1.5 pr-2 font-medium text-[#0A2540]">{el.name}</td>
                                  <td className="py-1.5 pr-2 text-slate-600">{el.type}</td>
                                  <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                                    <input
                                      type="number"
                                      min={0}
                                      max={activeProject.geometry.lengthM}
                                      value={el.chainageM}
                                      onChange={(e) => {
                                        const val = Number(e.target.value) || 0;
                                        updateActiveProject((p) => ({
                                          ...p,
                                          geometry: {
                                            ...p.geometry,
                                            elements: p.geometry.elements.map((item) =>
                                              item.id === el.id ? { ...item, chainageM: val } : item
                                            ),
                                          },
                                        }));
                                      }}
                                      className="w-20 border border-slate-200 rounded px-1.5 py-0.5 text-right"
                                    />
                                  </td>
                                  <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                                    {el.widthM.toFixed(2)}
                                  </td>
                                  <td className="py-1.5 text-right">
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveTunnelElement(el.id)}
                                      aria-label={`Remover ${el.name}`}
                                      className="p-1 text-slate-400 hover:text-rose-600"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-3 text-xs font-mono tabular-nums">
                        <div>
                          <span className="text-slate-500 block font-sans">Perímetro Molhado</span>
                          <span className="font-semibold text-[#0A2540]">{geoMetrics.wettedPerimeterM.toFixed(2)} m</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block font-sans">Volume Interno</span>
                          <span className="font-semibold text-[#0A2540]">{geoMetrics.internalVolumeM3.toFixed(0)} m³</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block font-sans">Espaç. Máx. Saídas</span>
                          <span className="font-semibold text-[#0A2540]">{geoMetrics.crossPassageMaxSpacingM?.toFixed(0) ?? '—'} m</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <Tunnel2DCadView
                    geometry={activeProject.geometry}
                    metrics={geoMetrics}
                    scenario={activeScenario}
                    ventilation={ventilation}
                  />
                </div>
              )}

              {/* FIRE DYNAMICS + MULTI-FIRE */}
              {activeTab === 'fire' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-[#0A2540]">
                          Incêndio Principal e Propagação Múltipla
                        </h2>
                        <button
                          type="button"
                          onClick={handleAddScenario}
                          className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          + Clonar Cenário
                        </button>
                      </div>

                      <div className="text-xs space-y-3">
                        <div>
                          <label className="block text-slate-600 mb-1">Nome do Cenário</label>
                          <input
                            type="text"
                            value={activeScenario.name}
                            onChange={(e) => updateActiveScenario((s) => ({ ...s, name: e.target.value }))}
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-600 mb-1">Veículo / Combustível de Referência</label>
                          <select
                            value={activeScenario.vehicleId}
                            onChange={(e) => handleApplyVehiclePreset(e.target.value)}
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                          >
                            {VEHICLE_FIRE_CATALOG.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name} ({v.peakHrrMw} MW)
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-slate-600 mb-1">HRR Principal (MW)</label>
                            <input
                              type="number"
                              min={1}
                              max={350}
                              value={activeScenario.peakHrrMw}
                              onChange={(e) =>
                                updateActiveScenario((s) => ({ ...s, peakHrrMw: Number(e.target.value) || 5 }))
                              }
                              className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-slate-600 mb-1">Fator t² α (kW/s²)</label>
                            <input
                              type="number"
                              min={0.002}
                              max={0.5}
                              step={0.005}
                              value={activeScenario.growthAlphaKwS2}
                              onChange={(e) =>
                                updateActiveScenario((s) => ({
                                  ...s,
                                  growthAlphaKwS2: Number(e.target.value) || 0.0469,
                                }))
                              }
                              className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-slate-600 mb-1">Estaca Ignição (m)</label>
                            <input
                              type="number"
                              min={0}
                              max={activeProject.geometry.lengthM}
                              step={10}
                              value={activeScenario.fireChainageM}
                              onChange={(e) =>
                                updateActiveScenario((s) => ({ ...s, fireChainageM: Number(e.target.value) || 0 }))
                              }
                              className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-slate-600 mb-1">Rendimento CO (kg/kg)</label>
                            <input
                              type="number"
                              min={0.01}
                              max={0.25}
                              step={0.005}
                              value={activeScenario.coYieldKgKg}
                              onChange={(e) =>
                                updateActiveScenario((s) => ({ ...s, coYieldKgKg: Number(e.target.value) || 0.055 }))
                              }
                              className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                            />
                          </div>
                        </div>

                        {/* Secondary / Propagating Vehicles */}
                        <div className="pt-3 border-t border-slate-100 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[#0A2540]">
                              Incêndios Múltiplos / Propagação ({activeScenario.secondaryFires?.length ?? 0})
                            </span>
                            <button
                              type="button"
                              onClick={handleAddSecondaryFire}
                              className="px-2 py-1 text-[11px] font-medium bg-[#0A2540] text-white rounded hover:bg-[#12365c]"
                            >
                              + Propagar Veículo
                            </button>
                          </div>

                          {(activeScenario.secondaryFires ?? []).map((sf) => (
                            <div key={sf.id} className="grid grid-cols-12 gap-1.5 items-center border border-slate-200 rounded p-2">
                              <div className="col-span-4 truncate font-medium">{sf.name}</div>
                              <div className="col-span-3">
                                <label className="block text-[10px] text-slate-500">HRR (MW)</label>
                                <input
                                  type="number"
                                  min={1}
                                  max={200}
                                  value={sf.peakHrrMw}
                                  onChange={(e) =>
                                    updateActiveScenario((s) => ({
                                      ...s,
                                      secondaryFires: (s.secondaryFires ?? []).map((item) =>
                                        item.id === sf.id ? { ...item, peakHrrMw: Number(e.target.value) || 5 } : item
                                      ),
                                    }))
                                  }
                                  className="w-full border border-slate-300 rounded px-1.5 py-0.5 font-mono tabular-nums"
                                />
                              </div>
                              <div className="col-span-3">
                                <label className="block text-[10px] text-slate-500">Atraso (s)</label>
                                <input
                                  type="number"
                                  min={30}
                                  max={3600}
                                  step={30}
                                  value={sf.ignitionDelayS}
                                  onChange={(e) =>
                                    updateActiveScenario((s) => ({
                                      ...s,
                                      secondaryFires: (s.secondaryFires ?? []).map((item) =>
                                        item.id === sf.id ? { ...item, ignitionDelayS: Number(e.target.value) || 60 } : item
                                      ),
                                    }))
                                  }
                                  className="w-full border border-slate-300 rounded px-1.5 py-0.5 font-mono tabular-nums"
                                />
                              </div>
                              <div className="col-span-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSecondaryFire(sf.id)}
                                  className="p-1 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                      <div>
                        <h2 className="text-sm font-semibold text-[#0A2540]">
                          Biblioteca de Ensaios Experimentais em Escala Real
                        </h2>
                        <p className="text-xs text-slate-500">
                          Dados de referência experimental (Memorial Tunnel, Runehamar, EUREKA 499) com fontes e condições de ensaio
                        </p>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 text-left text-slate-500">
                              <th className="py-2 pr-2 font-medium">Campanha / Ensaio</th>
                              <th className="py-2 pr-2 font-medium text-right">HRR Pico</th>
                              <th className="py-2 pr-2 font-medium text-right">T Máx.</th>
                              <th className="py-2 pr-2 font-medium text-right">Vc Medida</th>
                              <th className="py-2 font-medium">Observação Técnica</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {EXPERIMENTAL_BENCHMARKS.map((b) => (
                              <tr key={b.id} className="hover:bg-slate-50">
                                <td className="py-2 pr-2">
                                  <div className="font-semibold text-[#0A2540]">{b.campaign}</div>
                                  <div className="text-[11px] text-slate-500">{b.testName}</div>
                                </td>
                                <td className="py-2 pr-2 text-right font-mono tabular-nums font-semibold">
                                  {b.peakHrrMw.toFixed(1)} MW
                                </td>
                                <td className="py-2 pr-2 text-right font-mono tabular-nums">
                                  {b.peakTempC} °C
                                </td>
                                <td className="py-2 pr-2 text-right font-mono tabular-nums">
                                  {b.criticalVelocityMs ? `${b.criticalVelocityMs.toFixed(2)} m/s` : '—'}
                                </td>
                                <td className="py-2 text-[11px] text-slate-600">{b.notes}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>

                  <ScientificCharts fireCurve={fireCurve} ventilation={ventilation} />
                </div>
              )}

              {/* SMOKE CONTROL & VENTILATION (Phase 4) */}
              {activeTab === 'ventilation' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
                      <h2 className="text-sm font-semibold text-[#0A2540]">
                        Sistema de Ventilação e Escoamento
                      </h2>
                      <div className="space-y-3 text-xs">
                        <div>
                          <label className="block text-slate-600 mb-1">Arquitetura de Ventilação</label>
                          <select
                            value={activeScenario.ventilationSystem ?? 'longitudinal_jetfan'}
                            onChange={(e) =>
                              updateActiveScenario((s) => ({
                                ...s,
                                ventilationSystem: e.target.value as VentilationSystemType,
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                          >
                            <option value="longitudinal_jetfan">Longitudinal (Jato-Ventiladores)</option>
                            <option value="saccardo">Longitudinal (Injetor Saccardo)</option>
                            <option value="point_extraction">Extração Pontual Localizada</option>
                            <option value="transverse">Transversal / Semitransversal</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-slate-600 mb-1">
                            Velocidade Longitudinal Imposta V_imp (m/s)
                          </label>
                          <input
                            type="number"
                            min={0.2}
                            max={10}
                            step={0.1}
                            value={activeScenario.imposedVelocityMs}
                            onChange={(e) =>
                              updateActiveScenario((s) => ({
                                ...s,
                                imposedVelocityMs: Number(e.target.value) || 0.5,
                              }))
                            }
                            className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                          />
                        </div>

                        {(activeScenario.ventilationSystem === 'point_extraction' ||
                          activeScenario.ventilationSystem === 'transverse') && (
                          <div>
                            <label className="block text-slate-600 mb-1">Vazão de Extração (m³/s)</label>
                            <input
                              type="number"
                              min={20}
                              max={400}
                              step={10}
                              value={activeScenario.extractionFlowM3s ?? 140}
                              onChange={(e) =>
                                updateActiveScenario((s) => ({
                                  ...s,
                                  extractionFlowM3s: Number(e.target.value) || 120,
                                }))
                              }
                              className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                            />
                          </div>
                        )}

                        {activeScenario.ventilationSystem === 'saccardo' && (
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-slate-600 mb-1">Vazão Saccardo (m³/s)</label>
                              <input
                                type="number"
                                min={20}
                                max={250}
                                value={activeScenario.saccardoFlowM3s ?? 90}
                                onChange={(e) =>
                                  updateActiveScenario((s) => ({
                                    ...s,
                                    saccardoFlowM3s: Number(e.target.value) || 90,
                                  }))
                                }
                                className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-slate-600 mb-1">Vel. Bocal (m/s)</label>
                              <input
                                type="number"
                                min={10}
                                max={45}
                                value={activeScenario.saccardoVelocityMs ?? 28}
                                onChange={(e) =>
                                  updateActiveScenario((s) => ({
                                    ...s,
                                    saccardoVelocityMs: Number(e.target.value) || 28,
                                  }))
                                }
                                className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                              />
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-slate-600 mb-1">Jato-Vent. Ativos</label>
                            <input
                              type="number"
                              min={0}
                              max={60}
                              value={activeScenario.activeJetFans}
                              onChange={(e) =>
                                updateActiveScenario((s) => ({
                                  ...s,
                                  activeJetFans: Number(e.target.value) || 0,
                                }))
                              }
                              className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-slate-600 mb-1">Empuxo Nominal (N)</label>
                            <input
                              type="number"
                              min={200}
                              max={4000}
                              step={50}
                              value={activeScenario.jetFanThrustN}
                              onChange={(e) =>
                                updateActiveScenario((s) => ({
                                  ...s,
                                  jetFanThrustN: Number(e.target.value) || 1000,
                                }))
                              }
                              className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-slate-600 mb-1">Efeito Pistão (km/h)</label>
                            <input
                              type="number"
                              min={0}
                              max={120}
                              step={5}
                              value={activeScenario.trafficSpeedKmh ?? 0}
                              onChange={(e) =>
                                updateActiveScenario((s) => ({
                                  ...s,
                                  trafficSpeedKmh: Number(e.target.value) || 0,
                                }))
                              }
                              className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-slate-600 mb-1">Temp. Ambiente (°C)</label>
                            <input
                              type="number"
                              min={-20}
                              max={55}
                              value={activeScenario.ambientTempC}
                              onChange={(e) =>
                                updateActiveScenario((s) => ({
                                  ...s,
                                  ambientTempC: Number(e.target.value) || 20,
                                }))
                              }
                              className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
                      <div className="flex items-baseline justify-between">
                        <h2 className="text-sm font-semibold text-[#0A2540]">
                          Balanço de Pressões 1D e Eficiência do Sistema
                        </h2>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          ρ_ar = {ventilation.airDensityKgM3.toFixed(3)} kg/m³ · CALCULADO
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
                        <div className="border border-slate-200 rounded p-2.5">
                          <div className="text-slate-500">Atrito</div>
                          <div className="font-mono tabular-nums font-semibold mt-1">
                            {ventilation.pressureLossesPa.frictionPa.toFixed(1)} Pa
                          </div>
                        </div>
                        <div className="border border-slate-200 rounded p-2.5">
                          <div className="text-slate-500">Portais</div>
                          <div className="font-mono tabular-nums font-semibold mt-1">
                            {ventilation.pressureLossesPa.portalPa.toFixed(1)} Pa
                          </div>
                        </div>
                        <div className="border border-slate-200 rounded p-2.5">
                          <div className="text-slate-500">Incêndio</div>
                          <div className="font-mono tabular-nums font-semibold mt-1">
                            {ventilation.pressureLossesPa.fireThrottlingPa.toFixed(1)} Pa
                          </div>
                        </div>
                        <div className="border border-slate-200 rounded p-2.5">
                          <div className="text-slate-500">Chaminé</div>
                          <div className="font-mono tabular-nums font-semibold mt-1">
                            {ventilation.pressureLossesPa.stackEffectPa.toFixed(1)} Pa
                          </div>
                        </div>
                        <div className="border border-slate-200 rounded p-2.5">
                          <div className="text-slate-500">Pistão</div>
                          <div className="font-mono tabular-nums font-semibold mt-1">
                            {ventilation.pressureLossesPa.pistonEffectPa.toFixed(1)} Pa
                          </div>
                        </div>
                        <div className="border border-[#00B4D8] bg-[#00B4D8]/5 rounded p-2.5">
                          <div className="font-medium text-[#0A2540]">Total Req.</div>
                          <div className="font-mono tabular-nums font-bold mt-1">
                            {ventilation.pressureLossesPa.totalRequiredPa.toFixed(1)} Pa
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs">
                        {ventilation.jetFanSizing.extractionCaptureRatioPct !== undefined ? (
                          <div>
                            <span className="text-slate-500">Taxa de Captura da Extração Pontual: </span>
                            <span className="font-mono tabular-nums font-bold text-[#0A2540]">
                              {ventilation.jetFanSizing.extractionCaptureRatioPct}%
                            </span>
                          </div>
                        ) : (
                          <div>
                            <span className="text-slate-500">Jato-Ventiladores: </span>
                            <span className="font-mono tabular-nums font-bold text-[#0A2540]">
                              {ventilation.jetFanSizing.requiredFansN} req. / {ventilation.jetFanSizing.configuredFansN} config. (Margem {ventilation.jetFanSizing.safetyMarginPct}%)
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <ScientificCharts fireCurve={fireCurve} ventilation={ventilation} />
                </div>
              )}

              {/* EVACUATION & ASET/RSET (Phase 5 - Priority #1) */}
              {activeTab === 'evacuation' && (
                <EvacuationWorkspace
                  geometry={activeProject.geometry}
                  scenario={activeScenario}
                  ventilation={ventilation}
                  config={evacuationConfig}
                  onChangeConfig={updateEvacuationConfig}
                  result={evacuationResult}
                  onTimeStepChange={setLiveEvacAgents}
                />
              )}

              {/* FDS INTEGRATION (Phase 6) */}
              {activeTab === 'fds' && (
                <FdsIntegrationWorkspace
                  project={activeProject}
                  scenario={activeScenario}
                  fireCurve={fireCurve}
                  evacuationAgents={evacuationConfig.totalAgents}
                />
              )}

              {/* PROTECTION, STRUCTURAL & QRA (Phase 7) */}
              {activeTab === 'protection' && protectionResult && (
                <ProtectionAndRiskWorkspace
                  config={protectionConfig}
                  onChangeConfig={updateProtectionConfig}
                  result={protectionResult}
                  onExportDocx={handleExportDocxReport}
                />
              )}

              {/* NORMS & ENGINEERING DOSSIER */}
              {activeTab === 'dossier' && (
                <div className="space-y-6">
                  <div className="no-print bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#0086A8]" />
                      <h2 className="text-sm font-semibold text-[#0A2540]">
                        Biblioteca Normativa Rastreável
                      </h2>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {NORMATIVE_LIBRARY.map((norm) => (
                        <div key={norm.id} className="border border-slate-200 rounded p-3 text-xs space-y-1.5">
                          <div className="font-semibold text-[#0A2540]">
                            {norm.code} ({norm.year})
                          </div>
                          <div className="text-slate-600">{norm.title}</div>
                          <ul className="list-disc pl-4 text-[11px] text-slate-600 space-y-0.5">
                            {norm.keyRequirements.map((req, idx) => (
                              <li key={idx}>{req}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>

                  <EngineeringDossier
                    project={activeProject}
                    metrics={geoMetrics}
                    scenario={activeScenario}
                    fireCurve={fireCurve}
                    ventilation={ventilation}
                    evacuation={evacuationResult}
                    protection={protectionResult ?? undefined}
                  />
                </div>
              )}

              {/* USER MANUAL (Phase 9) */}
              {activeTab === 'manual' && <UserManualWorkspace />}

              {/* SQLITE DATABASE, BACKUP & DESKTOP PACKAGING (Phase 10) */}
              {activeTab === 'database' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                    <h2 className="text-sm font-semibold text-[#0A2540]">
                      Banco de Dados SQLite Local e Backup Portátil
                    </h2>
                    <p className="text-xs text-slate-600">
                      Todos os projetos, geometrias, cenários múltiplos, parâmetros de evacuação e proteção ficam gravados no arquivo SQLite local.
                    </p>

                    <div className="border border-slate-200 rounded p-3 text-xs space-y-1.5 font-mono tabular-nums">
                      <div>Arquivo: {dbMeta?.filePath || 'data/sygma_tunnel.sqlite'}</div>
                      <div>
                        Tamanho em disco: {dbMeta ? `${(dbMeta.fileSizeBytes / 1024).toFixed(2)} KB` : '—'}
                      </div>
                      <div>Projetos armazenados: {dbMeta?.projectCount ?? projects.length}</div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={handleDownloadBackup}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0A2540] text-white rounded-md hover:bg-[#12365c] transition-colors whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {storageMode === 'sqlite-server'
                          ? 'Baixar Backup .sqlite'
                          : 'Baixar Backup .json'}
                      </button>

                      <button
                        type="button"
                        onClick={() => restoreInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-[#0A2540] rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Restaurar Backup (.sqlite / .json)
                      </button>
                      <input
                        ref={restoreInputRef}
                        type="file"
                        accept=".sqlite,.db,.json"
                        onChange={handleRestoreSqliteFile}
                        className="hidden"
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <MonitorDown className="w-4 h-4 text-[#0086A8]" />
                      <h2 className="text-sm font-semibold text-[#0A2540]">
                        Fase 10 — Empacotamento Windows Desktop (.EXE) &amp; Versão Portátil Pen-Drive
                      </h2>
                    </div>
                    <div className="text-xs text-slate-600 space-y-2">
                      <div>
                        <strong>● Fases 1–10 Implementadas:</strong> Arquitetura modular offline/SQLite, Geometria + CAD DXF/SVG, Fire Dynamics + Multi-Fogo, Ventilação (Longitudinal/Saccardo/Extração/Pistão), Evacuação ABM (SFM/CA + Cadeirantes + Purser FED), Ponte FDS + CSV CFD, Proteção (FFFS/Detecção/Estrutural 1D/QRA F-N), Exportação nativa DOCX/XLSX/PDF/CSV, Manual Ilustrado e Configuração Electron Windows.
                      </div>
                      <div className="border border-slate-200 rounded p-3 bg-slate-50 font-mono text-[11px] space-y-1">
                        <div>Arquivos de distribuição desktop incluídos no projeto:</div>
                        <div>• electron/main.cjs &amp; electron/preload.cjs</div>
                        <div>• electron-builder.json (alvos: Windows NSIS .exe + Portable Pen-Drive .exe)</div>
                        <div>• docs/BUILD_WINDOWS_DESKTOP.md (roteiro de build offline)</div>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Para compilar o instalador Windows e o executável portátil em uma máquina Windows: execute <code>npm run build &amp;&amp; npx electron-builder --config electron-builder.json --win</code>.
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
              Nenhum projeto carregado. Clique em <strong>+ Novo</strong> na barra lateral para criar um projeto de túnel.
            </div>
          )}
        </main>
      </div>
        </>
      )}
    </div>
  );
}
