# Guia de Empacotamento Windows Desktop (Instalador EXE & Versão Portátil Pen-Drive)

**Produto:** SYGMA TUNNEL FIRE & EVACUATION AI  
**Desenvolvedor:** SYGMA SMS AIS  

## 1. Requisitos na Máquina de Compilação Windows
- Node.js 20+ LTS instalado localmente
- Dependências locais instaladas (`npm install`)
- Pacotes desktop para empacotamento (instalar uma única vez na máquina Windows de build):
  ```bash
  npm install -D electron electron-builder
  ```

## 2. Geração do Instalador `.exe` (NSIS) e Versão Portátil (Pen-Drive)
1. Compile o frontend Vite e valide os testes:
   ```bash
   npm run build
   npm test
   ```
2. Converta (opcional se usar `.ico` nativo) ou utilize o ícone configurado em `electron-builder.json` (`public/assets/aistudio/homeworkdirartifactsimagine_images513514f1-e200-493e-818b-c92b8a-2_3dde8eb8.jpg`).
3. Gere os artefatos Windows na pasta `release/`:
   ```bash
   npx electron-builder --config electron-builder.json --win
   ```

Serão gerados dois executáveis offline em `release/`:
- **`SYGMA TUNNEL FIRE & EVACUATION AI Setup 1.0.0.exe`** — Instalador tradicional Windows com atalho na Área de Trabalho e Menu Iniciar.
- **`SYGMA-Tunnel-Fire-AI-Portable-x64.exe`** — Executável portátil autocontido para execução direta via pen-drive, preservando o banco SQLite localmente sem internet ou servidores externos.

## 3. Operação em Notebook ASUS i7-3517U / 8 GB RAM
- Todos os módulos analíticos (Geometria, HRR, Ventilação, Evacuação SFM/CA, Estrutural 1D, FFFS, QRA) e relatórios (PDF, DOCX, XLSX, CSV) rodam localmente com uso de memória inferior a 400 MB.
- Para simulações CFD 3D no NIST FDS externo, utilize o **Estimador de Custo Computacional** na aba **Integração FDS (CFD)** para dimensionar malhas compatíveis com os 8 GB de RAM disponíveis.
