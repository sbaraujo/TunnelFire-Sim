import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Cpu, Download, Play, RefreshCw, Terminal, Upload } from 'lucide-react';
import { safeFetchJson } from '../core/clientRepository.ts';
import {
  estimateComputationalCost,
  generateFdsInputFile,
  HARDWARE_PROFILES,
  validateFdsInput,
} from '../core/fdsBuilder.ts';
import { parseFdsOutputCsv } from '../core/fdsPostProcessor.ts';
import type {
  EngineeringProject,
  FdsJobStatus,
  FdsPostProcessResult,
  FireCurveSummary,
  FireScenarioConfig,
} from '../core/types.ts';

interface FdsIntegrationWorkspaceProps {
  project: EngineeringProject;
  scenario: FireScenarioConfig;
  fireCurve: FireCurveSummary;
  evacuationAgents: number;
}

interface FdsEnvInfo {
  fdsInstalled: boolean;
  binaryPath: string | null;
  versionOutput: string | null;
  jobsBaseDir: string;
  jobs: FdsJobStatus[];
}

export function FdsIntegrationWorkspace({
  project,
  scenario,
  fireCurve,
  evacuationAgents,
}: FdsIntegrationWorkspaceProps) {
  const [selectedHardwareId, setSelectedHardwareId] = useState<string>('hw-asus-i7-8gb');
  const [fdsCellSizeM, setFdsCellSizeM] = useState<number>(0.5);
  const [fdsSimTimeS, setFdsSimTimeS] = useState<number>(900);

  const [envInfo, setEnvInfo] = useState<FdsEnvInfo | null>(null);
  const [activeJob, setActiveJob] = useState<FdsJobStatus | null>(null);
  const [runningReq, setRunningReq] = useState(false);
  const [runnerError, setRunnerError] = useState<string | null>(null);

  const [postProcess, setPostProcess] = useState<FdsPostProcessResult | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const hardwareProfile = useMemo(
    () => HARDWARE_PROFILES.find((h) => h.id === selectedHardwareId) ?? HARDWARE_PROFILES[0],
    [selectedHardwareId]
  );

  const computeCost = useMemo(
    () =>
      estimateComputationalCost(
        project.geometry,
        fdsCellSizeM,
        fdsSimTimeS,
        evacuationAgents,
        hardwareProfile
      ),
    [project.geometry, fdsCellSizeM, fdsSimTimeS, evacuationAgents, hardwareProfile]
  );

  const fdsPreviewText = useMemo(
    () =>
      generateFdsInputFile(
        project.code,
        project.geometry,
        scenario,
        fdsCellSizeM,
        fdsSimTimeS
      ),
    [project.code, project.geometry, scenario, fdsCellSizeM, fdsSimTimeS]
  );

  const fdsValidation = useMemo(
    () => validateFdsInput(fdsPreviewText, scenario, fdsCellSizeM),
    [fdsPreviewText, scenario, fdsCellSizeM]
  );

  const refreshEnvStatus = async () => {
    const res = await safeFetchJson<FdsEnvInfo>('/api/fds/status');
    if (res.ok) {
      setEnvInfo(res.data);
    } else {
      setEnvInfo({
        fdsInstalled: false,
        binaryPath: null,
        versionOutput: null,
        jobsBaseDir: 'Modo Web Estático (Baixe o .fds para executar localmente)',
        jobs: [],
      });
    }
  };

  useEffect(() => {
    refreshEnvStatus();
  }, []);

  // Poll running FDS job every 2s until finished
  useEffect(() => {
    if (!activeJob || activeJob.status !== 'running') return;
    const timer = window.setInterval(async () => {
      const res = await safeFetchJson<{ job?: FdsJobStatus }>(`/api/fds/jobs/${activeJob.id}`);
      if (res.ok && res.data.job) {
        setActiveJob(res.data.job);
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [activeJob]);

  const handleLaunchLocalFds = async () => {
    setRunningReq(true);
    setRunnerError(null);
    try {
      const res = await safeFetchJson<{ job: FdsJobStatus }>('/api/fds/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectCode: project.code,
          fdsInputText: fdsPreviewText,
        }),
      });
      if (!res.ok) {
        throw new Error(
          res.apiUnavailable
            ? 'Execução local do NIST FDS indisponível em hospedagem web estática. Baixe o arquivo .fds acima e execute localmente no seu Windows.'
            : res.error
        );
      }
      setActiveJob(res.data.job);
      refreshEnvStatus();
    } catch (err) {
      setRunnerError(err instanceof Error ? err.message : 'Erro ao preparar execução FDS.');
    } finally {
      setRunningReq(false);
    }
  };

  const handleDownloadFds = () => {
    const blob = new Blob([fdsPreviewText], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.code.replace(/[^A-Za-z0-9_-]/g, '_')}.fds`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadFdsCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError(null);
    try {
      const text = await file.text();
      const parsed = parseFdsOutputCsv(file.name, text);
      setPostProcess(parsed);
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Falha ao interpretar CSV do FDS.');
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  // Post-processing SVG overlay (Imported CFD Temperature / HRR vs Analytical)
  const renderPostProcessChart = () => {
    if (!postProcess || postProcess.series.length < 2) return null;
    const w = 680;
    const h = 210;
    const padL = 48;
    const padR = 20;
    const padT = 18;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const maxT = Math.max(10, postProcess.series[postProcess.series.length - 1].timeS);
    const hasTemp = postProcess.series.some((p) => p.crownTempC !== undefined);
    const hasHrr = postProcess.series.some((p) => p.hrrMw !== undefined);

    const maxY = hasTemp
      ? Math.max(150, ...(postProcess.series.map((p) => p.crownTempC ?? 0)))
      : Math.max(5, ...(postProcess.series.map((p) => p.hrrMw ?? 0)), fireCurve.combinedPeakHrrMw);

    const toX = (t: number) => padL + (t / maxT) * plotW;
    const toY = (v: number) => padT + plotH - (v / maxY) * plotH;

    const cfdPath = postProcess.series
      .filter((p) => (hasTemp ? p.crownTempC !== undefined : p.hrrMw !== undefined))
      .map((p, idx) => {
        const yVal = hasTemp ? p.crownTempC! : p.hrrMw!;
        return `${idx === 0 ? 'M' : 'L'} ${toX(p.timeS).toFixed(1)} ${toY(yVal).toFixed(1)}`;
      })
      .join(' ');

    const analyticalPath = hasTemp
      ? fireCurve.points
          .filter((p) => p.timeS <= maxT)
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(p.timeS).toFixed(1)} ${toY(Math.min(maxY, p.hcTempC)).toFixed(1)}`)
          .join(' ')
      : hasHrr
      ? fireCurve.points
          .filter((p) => p.timeS <= maxT)
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(p.timeS).toFixed(1)} ${toY(p.hrrMw).toFixed(1)}`)
          .join(' ')
      : '';

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto border border-slate-100 rounded bg-white">
        <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#CBD5E1" />
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />
        {analyticalPath && (
          <path d={analyticalPath} fill="none" stroke="#94A3B8" strokeWidth={1.6} strokeDasharray="4 4" />
        )}
        <path d={cfdPath} fill="none" stroke="#0086A8" strokeWidth={2.2} />
        <text x={padL + 6} y={padT + 12} className="fill-[#0A2540] text-[10px] font-mono">
          {hasTemp ? 'Temperatura (°C): CFD Importado (azul) vs. Curva HC Analítica (tracejado)' : 'HRR (MW): CFD Importado (azul) vs. Curva t² Analítica (tracejado)'}
        </text>
        <text x={padL} y={h - 6} className="fill-slate-500 text-[9px] font-mono">0 s</text>
        <text x={w - padR} y={h - 6} textAnchor="end" className="fill-slate-500 text-[9px] font-mono">
          {maxT.toFixed(0)} s
        </text>
        <text x={padL - 4} y={padT + 6} textAnchor="end" className="fill-slate-500 text-[9px] font-mono">
          {maxY.toFixed(0)}
        </text>
      </svg>
    );
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Hardware Estimator + Validation + Local Runner */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#0086A8]" />
              <h2 className="text-sm font-semibold text-[#0A2540]">
                Estimador de Hardware e Qualidade da Malha FDS
              </h2>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Perfil de Hardware</label>
                <select
                  value={selectedHardwareId}
                  onChange={(e) => setSelectedHardwareId(e.target.value)}
                  className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                >
                  {HARDWARE_PROFILES.map((hw) => (
                    <option key={hw.id} value={hw.id}>
                      {hw.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">Célula Δx (m)</label>
                  <input
                    type="number"
                    min={0.2}
                    max={1.0}
                    step={0.05}
                    value={fdsCellSizeM}
                    onChange={(e) => setFdsCellSizeM(Number(e.target.value) || 0.5)}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Duração T_END (s)</label>
                  <input
                    type="number"
                    min={120}
                    max={3600}
                    step={60}
                    value={fdsSimTimeS}
                    onChange={(e) => setFdsSimTimeS(Number(e.target.value) || 900)}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded p-3 space-y-1 font-mono tabular-nums">
                <div>Células FDS: {computeCost.estimatedFdsCells.toLocaleString('pt-BR')}</div>
                <div>RAM est. FDS: {computeCost.estimatedFdsRamGb} GB · Tempo CFD: {computeCost.estimatedFdsHoursOnHardware} h</div>
                <div>Diâmetro característico D*: {fdsValidation.characteristicFireDiameterM} m (D*/Δx = {fdsValidation.resolutionRatioDStarDx})</div>
                <div className={computeCost.fitsInRam ? 'text-emerald-700 font-semibold font-sans' : 'text-rose-700 font-semibold font-sans'}>
                  {computeCost.fitsInRam
                    ? '● Compatível com RAM do hardware selecionado'
                    : '✖ Memória insuficiente para malha contínua completa'}
                </div>
              </div>

              <div className="space-y-1">
                {fdsValidation.checks.map((c) => (
                  <div
                    key={c.id}
                    className={`text-[11px] flex items-start gap-1.5 ${
                      c.severity === 'error'
                        ? 'text-rose-700'
                        : c.severity === 'warning'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span className="text-slate-700">{c.message}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Local FDS Process Launcher & Monitor */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[#0086A8]" />
                <h3 className="text-sm font-semibold text-[#0A2540]">
                  Executor Local NIST FDS (Bridge Desktop)
                </h3>
              </div>
              <button
                type="button"
                onClick={refreshEnvStatus}
                className="p-1 text-slate-500 hover:text-[#0A2540]"
                title="Reverificar instalação local do FDS"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="text-xs space-y-1.5">
              <div className="flex items-center justify-between border border-slate-200 rounded p-2.5">
                <span className="text-slate-600">Binário FDS no PATH:</span>
                <span className="font-mono font-semibold text-[#0A2540]">
                  {envInfo?.fdsInstalled ? `Instalado (${envInfo.binaryPath})` : 'Não detectado neste host'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleLaunchLocalFds}
                  disabled={runningReq || !fdsValidation.validSyntax}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#0A2540] text-white rounded hover:bg-[#12365c] disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  {envInfo?.fdsInstalled ? 'Executar FDS Local' : 'Gravar Caso & Gerar Comando FDS'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadFds}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Baixar .fds
                </button>
              </div>

              {runnerError && <div className="text-rose-700 font-medium">{runnerError}</div>}

              {activeJob && (
                <div className="border border-slate-200 rounded p-2.5 bg-slate-50 space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-semibold text-[#0A2540]">Job: {activeJob.id}</span>
                    <span className="uppercase">{activeJob.status}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 break-all">
                    Comando: {activeJob.commandHint}
                  </div>
                  <pre className="bg-[#0B1626] text-slate-100 rounded p-2 text-[10px] font-mono overflow-x-auto max-h-36">
                    {activeJob.logTail.join('\n')}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: .fds Input Preview + Post-Processing CSV Reader */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#0A2540]">
                  Arquivo NIST FDS 6.x Gerado (Sincronizado com Cenário e Ventilação)
                </h2>
                <p className="text-xs text-slate-500">
                  Inclui focos secundários, modo {scenario.ventilationSystem ?? 'longitudinal_jetfan'} e matriz &amp;DEVC para pós-processamento.
                </p>
              </div>
            </div>

            <pre className="bg-[#0B1626] text-slate-100 rounded p-3 text-[11px] font-mono overflow-x-auto max-h-64 leading-relaxed">
              {fdsPreviewText}
            </pre>
          </div>

          {/* FDS Post-Processor */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#0A2540]">
                  Pós-Processamento CFD (Leitor Real *_devc.csv / *_hrr.csv)
                </h2>
                <p className="text-xs text-slate-500">
                  Importe arquivos CSV gerados pelo NIST FDS para comparar com os modelos analíticos do SYGMA (nunca gera dados CFD fictícios).
                </p>
              </div>
              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#0086A8] text-white rounded hover:bg-[#007391]"
              >
                <Upload className="w-3.5 h-3.5" />
                Importar CSV do FDS
              </button>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv"
                onChange={handleUploadFdsCsv}
                className="hidden"
              />
            </div>

            {csvError && <div className="text-xs text-rose-700 font-medium">{csvError}</div>}

            {postProcess ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
                  <div className="border border-slate-200 rounded p-2">
                    <div className="font-sans text-slate-500">Amostras / Duração</div>
                    <div className="font-semibold text-[#0A2540] mt-0.5">
                      {postProcess.sampleCount} · {postProcess.durationS} s
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded p-2">
                    <div className="font-sans text-slate-500">Temp. Máx. Coroa (CFD)</div>
                    <div className="font-semibold text-[#0A2540] mt-0.5">
                      {postProcess.peakCrownTempC !== null ? `${postProcess.peakCrownTempC} °C` : '—'}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded p-2">
                    <div className="font-sans text-slate-500">Visib. Mín. / CO Máx.</div>
                    <div className="font-semibold text-[#0A2540] mt-0.5">
                      {postProcess.minVisibilityM !== null ? `${postProcess.minVisibilityM} m` : '—'} /{' '}
                      {postProcess.peakCoPpm !== null ? `${postProcess.peakCoPpm} ppm` : '—'}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded p-2">
                    <div className="font-sans text-slate-500">ASET CFD (Vis &lt; 10 m)</div>
                    <div className="font-semibold text-[#0A2540] mt-0.5">
                      {postProcess.cfdAsetS !== null ? `${postProcess.cfdAsetS.toFixed(0)} s` : 'Mantida'}
                    </div>
                  </div>
                </div>

                {renderPostProcessChart()}

                <div className="overflow-x-auto max-h-40">
                  <table className="w-full text-xs border-collapse font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 text-left font-sans text-slate-500">
                        <th className="py-1.5 pr-2">Canal FDS</th>
                        <th className="py-1.5 pr-2">Unidade</th>
                        <th className="py-1.5 pr-2 text-right">Mínimo</th>
                        <th className="py-1.5 pr-2 text-right">Máximo</th>
                        <th className="py-1.5 text-right">Final</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {postProcess.channels.map((ch) => (
                        <tr key={ch.name}>
                          <td className="py-1 pr-2 font-semibold text-[#0A2540]">{ch.name}</td>
                          <td className="py-1 pr-2 text-slate-500">{ch.unit}</td>
                          <td className="py-1 pr-2 text-right">{ch.minValue}</td>
                          <td className="py-1 pr-2 text-right">{ch.maxValue}</td>
                          <td className="py-1 text-right">{ch.finalValue}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="border border-dashed border-slate-300 rounded p-4 text-xs text-slate-500 text-center">
                Nenhum arquivo de saída CFD carregado. Após rodar o <code>.fds</code> localmente, importe aqui o CSV de sensores (<code>*_devc.csv</code>) ou taxa de liberação de calor (<code>*_hrr.csv</code>).
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
