import type {
  FdsPostProcessChannel,
  FdsPostProcessPoint,
  FdsPostProcessResult,
} from './types.ts';

/**
 * Parses NIST FDS output CSV files (*_devc.csv and *_hrr.csv).
 * Standard FDS CSV format:
 *   Row 1: Units   (e.g., s, C, m, mol/mol, kW)
 *   Row 2: Headers (e.g., Time, TEMP_FIRE_CROWN, VIS_DOWN_100M, CO_DOWN_100M, HRR)
 *   Row 3+: Numeric values
 * Also supports single-header CSV files (Time, TEMP, ...).
 */
export function parseFdsOutputCsv(fileName: string, csvText: string): FdsPostProcessResult {
  const rawLines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length < 3) {
    throw new Error('Arquivo CSV do FDS insuficiente (mínimo de cabeçalho e dados).');
  }

  const splitRow = (line: string) =>
    line.split(',').map((cell) => cell.replace(/^"|"$/g, '').trim());

  const row0 = splitRow(rawLines[0]);
  const row1 = splitRow(rawLines[1]);

  // Detect NIST FDS 2-row header (row 0 = units, row 1 = channel names)
  const isTwoRowFdsHeader =
    row0[0]?.toLowerCase() === 's' ||
    row1[0]?.toLowerCase() === 'time' ||
    Number.isNaN(Number(row1[0]));

  const units = isTwoRowFdsHeader ? row0 : row0.map(() => '');
  const headers = isTwoRowFdsHeader ? row1 : row0;
  const dataStartIdx = isTwoRowFdsHeader ? 2 : 1;

  if (headers.length < 2) {
    throw new Error('Cabeçalho de canais FDS inválido.');
  }

  const colCount = headers.length;
  const colValues: number[][] = Array.from({ length: colCount }, () => []);
  const series: FdsPostProcessPoint[] = [];

  const hrrIdx = headers.findIndex((h) => /^hrr$/i.test(h) || /hrr/i.test(h));
  const crownTempIdx = headers.findIndex(
    (h) => /temp.*crown/i.test(h) || (/temp/i.test(h) && !/down/i.test(h))
  );
  const visIdx = headers.findIndex((h) => /vis/i.test(h));
  const coIdx = headers.findIndex((h) => /\bco\b|co_|carbon/i.test(h));

  for (let r = dataStartIdx; r < rawLines.length; r++) {
    const cells = splitRow(rawLines[r]);
    if (cells.length < 2) continue;
    const t = Number(cells[0]);
    if (!Number.isFinite(t)) continue;

    for (let c = 0; c < colCount; c++) {
      const val = Number(cells[c]);
      if (Number.isFinite(val)) {
        colValues[c].push(val);
      }
    }

    const pt: FdsPostProcessPoint = { timeS: t };
    if (hrrIdx >= 0 && Number.isFinite(Number(cells[hrrIdx]))) {
      const unit = (units[hrrIdx] || 'kW').toLowerCase();
      const rawHrr = Number(cells[hrrIdx]);
      pt.hrrMw = unit.includes('mw') ? rawHrr : rawHrr / 1000;
    }
    if (crownTempIdx >= 0 && Number.isFinite(Number(cells[crownTempIdx]))) {
      pt.crownTempC = Number(cells[crownTempIdx]);
    }
    if (visIdx >= 0 && Number.isFinite(Number(cells[visIdx]))) {
      pt.visibilityM = Number(cells[visIdx]);
    }
    if (coIdx >= 0 && Number.isFinite(Number(cells[coIdx]))) {
      const unit = (units[coIdx] || '').toLowerCase();
      const rawCo = Number(cells[coIdx]);
      // Convert mol/mol to ppm if values are < 0.1 or unit says mol/mol
      pt.coPpm = unit.includes('mol/mol') || rawCo < 0.05 ? rawCo * 1e6 : rawCo;
    }

    series.push(pt);
  }

  if (series.length === 0) {
    throw new Error('Nenhuma linha numérica válida encontrada no CSV do FDS.');
  }

  const channels: FdsPostProcessChannel[] = [];
  for (let c = 1; c < colCount; c++) {
    const vals = colValues[c];
    if (vals.length === 0) continue;
    channels.push({
      name: headers[c],
      unit: units[c] || '-',
      minValue: Number(Math.min(...vals).toFixed(4)),
      maxValue: Number(Math.max(...vals).toFixed(4)),
      finalValue: Number(vals[vals.length - 1].toFixed(4)),
    });
  }

  const hrrSeries = series.map((p) => p.hrrMw).filter((v): v is number => v !== undefined);
  const tempSeries = series.map((p) => p.crownTempC).filter((v): v is number => v !== undefined);
  const visSeries = series.map((p) => p.visibilityM).filter((v): v is number => v !== undefined);
  const coSeries = series.map((p) => p.coPpm).filter((v): v is number => v !== undefined);

  // Determine CFD ASET: earliest time visibility < 10 m or CO > 1200 ppm or temperature > 60 C (at occupant height)
  let cfdAsetS: number | null = null;
  for (const pt of series) {
    if (
      (pt.visibilityM !== undefined && pt.visibilityM < 10) ||
      (pt.coPpm !== undefined && pt.coPpm >= 1200)
    ) {
      cfdAsetS = pt.timeS;
      break;
    }
  }

  return {
    fileName,
    sampleCount: series.length,
    durationS: Number((series[series.length - 1].timeS - series[0].timeS).toFixed(1)),
    peakHrrMw: hrrSeries.length > 0 ? Number(Math.max(...hrrSeries).toFixed(2)) : null,
    peakCrownTempC: tempSeries.length > 0 ? Number(Math.max(...tempSeries).toFixed(1)) : null,
    minVisibilityM: visSeries.length > 0 ? Number(Math.min(...visSeries).toFixed(2)) : null,
    peakCoPpm: coSeries.length > 0 ? Number(Math.max(...coSeries).toFixed(1)) : null,
    cfdAsetS,
    channels,
    series,
    provenance: 'IMPORTED_CFD',
  };
}
