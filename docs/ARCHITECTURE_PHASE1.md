# SYGMA TUNNEL FIRE & EVACUATION AI — Arquitetura Definitiva & Especificação da Fase 1
**Desenvolvedor:** SYGMA SMS AIS | **Versão:** 1.0 (Fase 1) | **Licenciamento:** Offline-First / Local SQLite

---

## 1. Arquitetura Modular e Separação de Responsabilidades

A plataforma é estruturada em camadas desacopladas para garantir rastreabilidade física, portabilidade offline (pen-drive / desktop Windows Electron + empacotamento local) e evolução incremental entre fases:

1. **Camada de Interface & Visualização (`/src/components/`)**:
   - Workspace técnico com paleta institucional SYGMA SMS AIS (`#0A2540` azul-marinho, `#00B4D8` ciano, `#FFFFFF` branco, cinza técnico).
   - Editor paramétrico de geometria 2D (seção transversal e perfil longitudinal CAD em SVG/Canvas escalado).
   - Viewport 3D interativo em **Three.js** (`MeshStandardMaterial`, IBL `RoomEnvironment`, detecção de software WebGL, zero dependências externas).
   - Gráficos científicos vetoriais interativos (curvas HRR $t^2$, curvas térmicas RWS/HC, comparativo de velocidades críticas e perdas de carga).
2. **Camada de Motor de Engenharia (`/src/core/`)**:
   - `types.ts`: Contratos imutáveis entre interface, banco de dados, cálculos físicos e relatórios.
   - `catalogs.ts`: Biblioteca técnica referenciada de veículos, combustíveis, ensaios (Memorial Tunnel, Runehamar, EUREKA 499) e normas (NFPA 502, ABNT NBR 15661, ABNT NBR 15981, Diretiva 2004/54/CE, PIARC).
   - `geometryEngine.ts`: Cálculo de área útil $A$, perímetro molhado $P$, diâmetro hidráulico $D_h = 4A/P$, fator de inclinação $K_g$ e validação geométrica normativa.
   - `fireEngine.ts`: Gerador de curvas HRR ($t^2$ + platô + decaimento), taxas de queima, produção de CO/fuligem e curvas estruturais RWS / Eurocode HC.
   - `ventilationEngine.ts`: Solucionador acoplado de velocidade crítica (NFPA 502 / Kennedy, Wu & Bakar 2000, Oka & Atkinson 1995, Thomas 1968), comprimento de *back-layering* (Li et al. 2010), balanço de pressão 1D e dimensionamento preliminar de jato-ventiladores.
3. **Camada de Persistência Local (`/src/db/` + `/data/`)**:
   - Banco de dados relacional **SQLite** embarcado via `sql.js` (WebAssembly offline, zero servidor externo), persistido em disco (`/data/sygma_tunnel.sqlite`).
   - Backup binário `.sqlite` e restauração integral com validação de integridade de esquema.
4. **Camada Desktop Electron & Ponte Python/FDS (Contrato para Fases Subsequentes)**:
   - Em empacotamento desktop Windows (`electron/main.ts` + `preload.ts`), a comunicação entre UI e motores externos (Python CFD/ABM, FDS, Smokeview) segue contrato IPC tipado:
     - `ipcMain.handle('engine:run-python-solver', (event, jobSpec))` com validação de schema JSON via `stdin/stdout`, código de saída, timeout e log estruturado em `audit_logs`.
     - `ipcMain.handle('fds:generate-input', (event, scenarioId))` e `ipcMain.handle('fds:spawn-local', ...)` sem dependência do descontinuado FDS+Evac.

---

## 2. Estrutura de Diretórios (Fase 1 e Expansão Planejada)

```text
/
├── server.ts                       # Servidor local Express + API SQLite + Vite
├── data/
│   └── sygma_tunnel.sqlite         # Banco de dados SQLite local persistido em disco
├── docs/
│   └── ARCHITECTURE_PHASE1.md      # Documentação arquitetural e plano de testes
├── src/
│   ├── core/
│   │   ├── types.ts                # Interfaces e contratos entre módulos
│   │   ├── catalogs.ts             # Catálogo de veículos, ensaios e normas
│   │   ├── geometryEngine.ts       # Motor geométrico e hidráulico
│   │   ├── fireEngine.ts           # Motor de dinâmica de incêndio e curvas RWS/HC
│   │   └── ventilationEngine.ts    # Motor de controle de fumaça e velocidade crítica
│   ├── db/
│   │   ├── schema.sql              # DDL SQLite relacional
│   │   └── sqliteRepository.ts     # Repositório SQLite, seed e backup/restore
│   ├── components/
│   │   ├── Tunnel3DViewport.tsx    # Visualização 3D Three.js com PBR e pluma
│   │   ├── Tunnel2DCadView.tsx     # Seção transversal e perfil longitudinal CAD 2D
│   │   ├── ScientificCharts.tsx    # Gráficos HRR, RWS/HC e velocidades críticas
│   │   └── EngineeringDossier.tsx  # Dossiê técnico imprimível e exportação CSV/JSON
│   ├── App.tsx                     # Shell principal da estação de engenharia
│   └── index.css                   # Tokens visuais e estilos de impressão
└── tests/
    └── phase1.test.ts              # Suíte automatizada de testes unitários e integração
```

---

## 3. Modelo de Banco de Dados SQLite

- `projects`: Metadados do empreendimento, norma de referência e responsável técnico.
- `tunnel_geometries`: Parâmetros geométricos, inclinação, curvatura, passeios e rugosidade Darcy-Weisbach.
- `tunnel_elements`: Portais, *cross-passages*, áreas de refúgio, poços e jato-ventiladores vinculados por chave estrangeira.
- `fire_scenarios`: Cenários de incêndio de projeto, rendimentos de CO/fuligem, velocidade imposta e configuração de ventilação.
- `audit_logs`: Rastreamento de gravações, exclusões e restaurações de banco.

---

## 4. Plano de Testes da Fase 1 (`tests/phase1.test.ts`)

1. **Validação Geométrica & Hidráulica**: Seção retangular (10 m × 5 m), ferradura e circular TBM com verificação exata de $A$, $P$, $D_h = 4A/P$ e fator de aclive/declive $K_g$.
2. **Conservação de Energia da Curva HRR**: Integração trapezoidal da curva $t^2$ + platô + decaimento e verificação das curvas RWS ($1350\,^\circ\text{C}$ aos 60 min) e HC ($>1050\,^\circ\text{C}$ aos 30 min).
3. **Benchmarks de Velocidade Crítica**: Comparação entre NFPA 502 / Kennedy, Wu & Bakar (2000), Oka & Atkinson (1995) e Thomas (1968), incluindo verificação do aviso `OUT_OF_DOMAIN` de Thomas para incêndios de alto HRR e saturação de Wu-Bakar para $Q^* > 0,20$.
4. **Integridade do Banco SQLite**: Inicialização, leitura de projetos semeados, gravação/atualização CRUD, exportação binária `.sqlite` e restauração com verificação de tabelas.
