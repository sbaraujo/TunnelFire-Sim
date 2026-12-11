import { useState } from 'react';
import { BookOpen, Layers, Printer, Search } from 'lucide-react';
import { APP_ICON_PATH } from './SplashScreen.tsx';

interface ManualSection {
  id: string;
  title: string;
  module: string;
  summary: string;
  steps: string[];
  equationsAndStandards: string[];
}

const MANUAL_SECTIONS: ManualSection[] = [
  {
    id: 'sec-1-geom',
    title: '1. Geometria 2D/3D, Hidráulica e Importação CAD (DXF / SVG)',
    module: 'Geometria & CAD 2D',
    summary:
      'Define extensão, seção transversal (retangular, ferradura NATM ou circular TBM), inclinação longitudinal e elementos construtivos.',
    steps: [
      'Selecione o projeto no painel esquerdo ou crie um novo projeto paramétrico clicando em "+ Novo".',
      'Ajuste comprimento L, largura livre W, altura livre H, inclinação (%) e coeficiente de atrito de Darcy (f).',
      'Para importar uma seção de projeto, informe a largura de referência (m) e clique em "Carregar DXF / SVG" para calibração automática.',
      'Adicione galerias transversais (cross-passages), áreas de refúgio, jato-ventiladores, poços ou obstáculos veiculares.',
    ],
    equationsAndStandards: [
      'Diâmetro hidráulico exato: Dh = 4 · A / P (NFPA 502 / Mecânica dos Fluidos).',
      'Fator de inclinação NFPA 502: Kg = 1 + 0,0374 · (min(0, grad%))^0,8 para aclives/declives no sentido da ventilação.',
      'Validação automática do espaçamento máximo de saídas (<= 300 m conforme NFPA 502 / ABNT NBR 15661).',
    ],
  },
  {
    id: 'sec-2-fire',
    title: '2. Dinâmica de Incêndio e Propagação Multi-Veículo',
    module: 'Dinâmica de Incêndio',
    summary:
      'Modela incêndio de projeto com curva t² (α·t²), patamar, decaimento linear, frações convectiva/radiativa, espécies tóxicas e propagação entre veículos.',
    steps: [
      'Escolha o veículo de referência (Automóvel 5 MW, BEV Elétrico 7,5 MW, Ônibus 30 MW, HGV 50–150 MW, Tanque 200 MW ou Metrô 35 MW).',
      'Se desejar estudar propagação em fila congestionada, clique em "+ Propagar Veículo" e defina HRR e atraso de ignição (s).',
      'Compare os resultados com os ensaios em escala real (Memorial Tunnel, Runehamar T1–T3 e EUREKA 499).',
    ],
    equationsAndStandards: [
      'Crescimento t²: Q(t) = min(Q_pico, α · t²) em kW; energia total integrada por regra trapezoidal (GJ).',
      'Curvas térmicas de referência estrutural RWS (1350 °C) e Hidrocarbonetos HC (1100 °C).',
    ],
  },
  {
    id: 'sec-3-vent',
    title: '3. Controle de Fumaça, Velocidade Crítica e Modos de Ventilação',
    module: 'Ventilação & Fumaça',
    summary:
      'Calcula a velocidade crítica (Vc) por 4 correlações clássicas, verifica extensão de back-layering e dimensiona jato-ventiladores, Saccardo ou extração pontual.',
    steps: [
      'Selecione a arquitetura: Longitudinal (Jato-ventiladores), Injetor Saccardo, Extração Pontual ou Transversal.',
      'Informe a velocidade imposta V_imp e o tráfego para estimar o efeito pistão veicular (Pa).',
      'Verifique se V_imp >= Vc recomendada para zerar o back-layering (0,0 m) ou avalie o recuo estimado de fumaça a montante.',
    ],
    equationsAndStandards: [
      'Correlações implementadas com verificação de domínio: NFPA 502 / Kennedy, Wu & Bakar (2000), Oka & Atkinson (1995) e Thomas (1968).',
      'Extensão estimada de back-layering baseada em Li, Lei & Ingason (2010) e taxa de captura por pluma de Heskestad na extração pontual.',
    ],
  },
  {
    id: 'sec-4-evac',
    title: '4. Evacuação Humana por Agentes (SFM vs. CA), Cadeirantes e Purser FED',
    module: 'Evacuação & ASET/RSET',
    summary:
      'Simulação determinística multi-agente integrando perfis populacionais heterogêneos, interação com fumaça e regras rigorosas de acessibilidade.',
    steps: [
      'Escolha entre o modelo Social Force (contínuo, força social + Weidmann/Fruin) ou Autômatos Celulares (grade 0,5 m) — ou ative "Comparar SFM vs CA".',
      'Configure população total, pré-movimento, familiaridade com cross-passages e nível de cooperação/assistência.',
      'Regra de segurança inviolável: agentes cadeirantes NUNCA utilizam escadas comuns sem assistência; exigem saída em nível, área de refúgio ou equipe de apoio.',
      'Use o reprodutor temporal para observar gargalos SFPE (1,3 p/m·s), avanço da fumaça e curvas RSET vs. ASET.',
    ],
    equationsAndStandards: [
      'Redução de velocidade em fumaça por coeficiente de extinção (Jin 1978 / SFPE Handbook).',
      'Dose Fracional Efetiva (Purser FED) acumulando exposição a monóxido de carbono (CO) e calor convectivo ao longo do trajeto.',
    ],
  },
  {
    id: 'sec-5-fds',
    title: '5. Integração NIST FDS (Gerador, Hardware ASUS i7 8 GB e Pós-Processamento)',
    module: 'Integração FDS (CFD)',
    summary:
      'Gera arquivos .fds válidos, estima RAM e tempo em notebooks (como ASUS i7-3517U / 8 GB RAM), dispara FDS local se instalado e lê CSVs reais de saída.',
    steps: [
      'Selecione o perfil de hardware (ex.: ASUS i7-3517U · 2 núcleos / 8 GB RAM) e o tamanho de célula Δx.',
      'Verifique a qualidade da malha pelo critério NIST D*/Δx (faixa recomendada 4 a 16) e o aviso de consumo de RAM.',
      'Clique em "Executar FDS Local" (se o binário fds estiver no PATH) ou baixe o arquivo .fds para rodar externamente.',
      'Após a simulação externa, importe o CSV (*_devc.csv / *_hrr.csv) para comparar CFD vs. modelos analíticos sem fabricar resultados.',
    ],
    equationsAndStandards: [
      'Diâmetro característico do incêndio D* = (Q / (ρ·cp·T∞·√g))^(2/5) segundo NIST FDS User & Validation Guide.',
    ],
  },
  {
    id: 'sec-6-prot',
    title: '6. Proteção Ativa (FFFS), Estrutural 1D, Redundância e QRA (Curva F-N)',
    module: 'Proteção, Estrutural & QRA',
    summary:
      'Integra dimensionamento de dilúvio/water mist, detecção Alpert, condução térmica 1D em concreto, disponibilidade k-de-n e risco social QRA.',
    steps: [
      'Configure o sistema FFFS (vazão, densidade em mm/min e tempo de ativação) e observe o alerta de destratificação da fumaça.',
      'Escolha o tipo de revestimento (Concreto comum, Fibras PP, Placa Corta-Fogo) e a curva (RWS/HC) para avaliar temperatura na armadura e risco de spalling.',
      'Audite pontos únicos de falha (SPOF) em ventilação N+1 e dupla alimentação elétrica.',
      'Ajuste TMDA e % de veículos pesados (HGV) para gerar a árvore de eventos, PLL e curva log-log F-N frente aos limites ALARP.',
    ],
    equationsAndStandards: [
      'Condução térmica transiente 1D explícita (Fourier + radiação Stefan-Boltzmann) e critérios EN 1992-1-2.',
      'Taxas base de incêndio em túneis calibradas por referências PIARC / OECD.',
    ],
  },
  {
    id: 'sec-7-export',
    title: '7. Relatórios (DOCX, XLSX, PDF, CSV), SQLite e Portabilidade Pen-Drive',
    module: 'Normas & Relatório / Banco SQLite',
    summary:
      'Exporta dossiê completo em Word (.docx), planilhas multi-abas Excel (.xlsx), PDF impresso, CSV e backup binário .sqlite.',
    steps: [
      'Acesse "Normas & Relatório" e clique em "Exportar DOCX (Word)", "Exportar XLSX (Excel)" ou "Imprimir / PDF".',
      'Na aba "Banco SQLite & Backup", baixe o arquivo .sqlite completo para transferência segura via pen-drive entre estações Windows.',
    ],
    equationsAndStandards: [
      'Todos os resultados carregam classificação explícita: CALCULADO, ESTIMADO, REFERÊNCIA EXPERIMENTAL ou IMPORTED_CFD.',
    ],
  },
];

export function UserManualWorkspace() {
  const [query, setQuery] = useState('');

  const filtered = MANUAL_SECTIONS.filter((sec) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      sec.title.toLowerCase().includes(q) ||
      sec.summary.toLowerCase().includes(q) ||
      sec.steps.some((s) => s.toLowerCase().includes(q)) ||
      sec.equationsAndStandards.some((e) => e.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6">
      {/* Manual Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <img
            src={APP_ICON_PATH}
            alt="Ícone SYGMA"
            className="w-11 h-11 rounded-lg border border-slate-200 object-cover"
          />
          <div>
            <div className="text-xs font-semibold text-[#0086A8]">
              FASE 9 · MANUAL ILUSTRADO DO ENGENHEIRO &amp; ESTUDOS DE CASO
            </div>
            <h2 className="text-base font-bold text-[#0A2540]">
              Guia Técnico Offline — SYGMA TUNNEL FIRE &amp; EVACUATION AI
            </h2>
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Buscar módulo, norma ou equação..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md w-60"
            />
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0A2540] text-white rounded-md hover:bg-[#12365c]"
          >
            <Printer className="w-3.5 h-3.5" />
            Exportar Manual em PDF / Impressão (NFPA 502)
          </button>
        </div>
      </div>

      {/* Print-Only Cover Banner for A4 PDF Output */}
      <div className="hidden print:block border-b-2 border-[#0A2540] pb-3 mb-4">
        <div className="text-xs font-bold text-[#0086A8]">
          SYGMA SMS AIS · MANUAL TÉCNICO DE ENGENHARIA E CONFORMIDADE NFPA 502
        </div>
        <div className="text-lg font-bold text-[#0A2540]">
          SYGMA TUNNEL FIRE &amp; EVACUATION AI — Guia de Operação e Auditoria Normativa
        </div>
        <div className="text-[11px] text-slate-600">
          Edição Offline para Impressão / PDF · Referências: NFPA 502, PIARC, ABNT NBR 15661 / 15981, Diretiva 2004/54/CE
        </div>
      </div>

      {/* Illustrated Engineering Pipeline Diagram (SVG) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#0086A8]" />
          <h3 className="text-sm font-semibold text-[#0A2540]">
            Fluxograma Integrado de Engenharia e Rastreabilidade (Offline)
          </h3>
        </div>

        <svg
          viewBox="0 0 880 140"
          className="w-full h-auto border border-slate-100 rounded bg-white"
          role="img"
          aria-label="Fluxograma do motor SYGMA: Geometria, Incêndio, Ventilação, Evacuação ABM, Ponte FDS, Proteção/QRA e Relatórios"
        >
          {[
            { x: 14, label: '1. Geometria', sub: 'CAD DXF/SVG · Dh', color: '#0A2540' },
            { x: 158, label: '2. Incêndio t²', sub: 'HRR + Múltiplos', color: '#EA580C' },
            { x: 302, label: '3. Ventilação', sub: 'Vc + Back-layering', color: '#0086A8' },
            { x: 446, label: '4. Evacuação ABM', sub: 'SFM/CA + FED', color: '#10B981' },
            { x: 590, label: '5. Ponte FDS', sub: '.fds + CSV CFD', color: '#0A2540' },
            { x: 734, label: '6. Proteção/QRA', sub: 'FFFS · 1D · F-N', color: '#0086A8' },
          ].map((box, idx) => (
            <g key={box.label}>
              <rect
                x={box.x}
                y={28}
                width={126}
                height={68}
                rx={6}
                fill="#F8FAFC"
                stroke={box.color}
                strokeWidth={2}
              />
              <text
                x={box.x + 63}
                y={56}
                textAnchor="middle"
                className="fill-[#0A2540] text-[11px] font-bold"
              >
                {box.label}
              </text>
              <text
                x={box.x + 63}
                y={74}
                textAnchor="middle"
                className="fill-slate-600 text-[9.5px] font-mono"
              >
                {box.sub}
              </text>
              {idx < 5 && (
                <g>
                  <line
                    x1={box.x + 126}
                    y1={62}
                    x2={box.x + 144}
                    y2={62}
                    stroke="#64748B"
                    strokeWidth={1.8}
                  />
                  <polygon
                    points={`${box.x + 139},58 ${box.x + 146},62 ${box.x + 139},66`}
                    fill="#64748B"
                  />
                </g>
              )}
            </g>
          ))}
          <text x={440} y={122} textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
            Persistência Local SQLite (/data/sygma_tunnel.sqlite) → Dossiê DOCX · XLSX · PDF · CSV
          </text>
        </svg>
      </div>

      {/* Step-by-Step Illustrated Modules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filtered.map((sec) => (
          <div key={sec.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0A2540]">{sec.title}</h3>
              <span className="font-mono text-[10px] text-[#0086A8] shrink-0">{sec.module}</span>
            </div>
            <p className="text-slate-600 leading-relaxed">{sec.summary}</p>
            <div>
              <div className="font-semibold text-[#0A2540] mb-1">Procedimento Operacional:</div>
              <ol className="list-decimal pl-4 space-y-1 text-slate-600">
                {sec.steps.map((st, idx) => (
                  <li key={idx}>{st}</li>
                ))}
              </ol>
            </div>
            <div className="pt-2 border-t border-slate-100">
              <div className="font-semibold text-[#0A2540] mb-1">Base Matemática e Normativa:</div>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] font-mono text-slate-600">
                {sec.equationsAndStandards.map((eq, idx) => (
                  <li key={idx}>{eq}</li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </div>

      {/* Built-In Engineering Case Studies */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#0086A8]" />
          <h3 className="text-sm font-semibold text-[#0A2540]">
            Estudos de Caso Guiados (Pré-Carregados no SQLite)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="border border-slate-200 rounded p-4 space-y-2">
            <div className="font-bold text-[#0A2540]">
              Caso 1 — Túnel Rodoviário Serra do Mar (1.200 m, Ferradura, -2,5%)
            </div>
            <p className="text-slate-600">
              Avalia incêndio de ônibus (30 MW) e caminhão pesado HGV (50 MW) com 4 galerias transversais espaçadas a cada 250 m (conformidade NFPA 502 &le; 300 m).
            </p>
            <ul className="list-disc pl-4 space-y-1 text-slate-600">
              <li>Teste reduzir a velocidade imposta para 2,0 m/s e observe o surgimento imediato de back-layering a montante e impacto direto no ASET da evacuação.</li>
              <li>Compare Social Force vs. Cellular Automata na aba Evacuação e verifique como cadeirantes recebem suporte de acompanhantes/equipe sem uso de escadas.</li>
              <li>Na aba Proteção/QRA, alterne entre Concreto Comum e Concreto com Fibras PP sob curva RWS (1350 °C) para visualizar a mudança no risco de spalling.</li>
            </ul>
          </div>

          <div className="border border-slate-200 rounded p-4 space-y-2">
            <div className="font-bold text-[#0A2540]">
              Caso 2 — Túnel Metroviário TBM (880 m, Circular Ø 6,2 m, +1,5%)
            </div>
            <p className="text-slate-600">
              Estuda composição metroviária de 35 MW em via singela com passarela lateral de emergência (h = 0,85 m) e 3 passagens de emergência segundo ABNT NBR 15981 / NFPA 130.
            </p>
            <ul className="list-disc pl-4 space-y-1 text-slate-600">
              <li>Na aba Integração FDS, selecione o perfil <strong>Notebook ASUS i7-3517U (8 GB RAM)</strong> com Δx = 0,25 m para observar o alerta preventivo de memória antes de gerar a malha.</li>
              <li>Exporte o Dossiê Completo em <strong>DOCX</strong> e a Planilha de Cálculos multi-abas em <strong>XLSX</strong> para auditoria de projeto.</li>
            </ul>
          </div>
        </div>
      </div>

      {/* NFPA 502 Printable Compliance Reference Annex */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 print:break-inside-avoid">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-semibold text-[#0A2540]">
            Anexo Normativo NFPA 502 para Impressão / Auditoria Técnica
          </h3>
          <span className="text-[11px] font-mono text-slate-500">
            Referência: NFPA 502 (Standard for Road Tunnels, Bridges, and Other Limited Access Highways)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-2 pr-3 font-medium">Seção / Critério NFPA 502</th>
                <th className="py-2 pr-3 font-medium">Exigência de Engenharia</th>
                <th className="py-2 font-medium">Verificação no SYGMA AI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr>
                <td className="py-2 pr-3 font-semibold text-[#0A2540]">Cap. 7 / Tabela 7.2 — Categorias X, A, B, C, D</td>
                <td className="py-2 pr-3">Classificação por extensão do túnel (&lt;90 m até &ge;1.000 m), TMDA e cargas perigosas.</td>
                <td className="py-2">Classificação automática na aba Proteção, Estrutural &amp; QRA.</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 font-semibold text-[#0A2540]">§7.16.6 — Saídas de Emergência</td>
                <td className="py-2 pr-3">Espaçamento máximo de 300 m entre saídas/galerias transversais para Categorias B, C e D.</td>
                <td className="py-2">Validado em Geometria &amp; CAD 2D e na matriz NFPA 502.</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 font-semibold text-[#0A2540]">§11.4 &amp; Anexo D — Velocidade Crítica</td>
                <td className="py-2 pr-3">Controle de back-layering (0,0 m) com fator de inclinação Kg e empuxo efetivo.</td>
                <td className="py-2">Cálculo simultâneo NFPA 502 / Kennedy, Wu &amp; Bakar, Oka &amp; Atkinson e Thomas.</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 font-semibold text-[#0A2540]">Anexo B — Tenabilidade &amp; ASET/RSET</td>
                <td className="py-2 pr-3">Visibilidade, temperatura e toxicidade (FED) compatíveis com evacuação segura.</td>
                <td className="py-2">Motor ABM (SFM / CA) com Purser FED e proibição de escadas para cadeirantes.</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 font-semibold text-[#0A2540]">§7.3 &amp; §4.3 — Estrutural RWS e QRA F-N</td>
                <td className="py-2 pr-3">Resistência estrutural sob curva térmica severa e avaliação quantitativa de risco (QRA).</td>
                <td className="py-2">Solver térmico 1D (Fourier/spalling) + Curva F-N log-log com limites ALARP.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
