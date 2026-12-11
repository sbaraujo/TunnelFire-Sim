import type { CadImportResult, CrossSectionShape } from './types.ts';

/**
 * Parses ASCII DXF and SVG geometric files locally (zero external dependencies)
 * to extract cross-section bounding dimensions, shape classification, and calibration.
 */
export function parseCadGeometryFile(
  fileName: string,
  content: string,
  targetWidthM?: number
): CadImportResult {
  const lower = fileName.toLowerCase();
  const warnings: string[] = [];

  if (lower.endsWith('.dxf')) {
    const lines = content.split(/\r?\n/).map((l) => l.trim());
    const xs: number[] = [];
    const ys: number[] = [];
    let entityCount = 0;
    let arcCount = 0;
    let obstacleCount = 0;

    for (let i = 0; i < lines.length - 1; i++) {
      const code = lines[i];
      const val = lines[i + 1];
      if (code === '0' && ['LINE', 'LWPOLYLINE', 'POLYLINE', 'CIRCLE', 'ARC', 'VERTEX'].includes(val)) {
        entityCount++;
        if (val === 'ARC' || val === 'CIRCLE') arcCount++;
        if (val === 'CIRCLE') obstacleCount++;
      }
      if (code === '10' || code === '11') {
        const num = Number(val);
        if (Number.isFinite(num)) xs.push(num);
      }
      if (code === '20' || code === '21') {
        const num = Number(val);
        if (Number.isFinite(num)) ys.push(num);
      }
    }

    if (xs.length === 0 || ys.length === 0) {
      warnings.push('Nenhuma coordenada DXF ASCII (códigos 10/20) encontrada.');
      return {
        format: 'dxf',
        fileName,
        entityCount,
        rawBounds: { minX: 0, minY: 0, maxX: 10, maxY: 6, width: 10, height: 6 },
        calibratedWidthM: targetWidthM || 10,
        calibratedHeightM: 6,
        suggestedShape: 'horseshoe',
        detectedObstacles: 0,
        warnings,
      };
    }

    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const rawW = Math.max(0.01, maxX - minX);
    const rawH = Math.max(0.01, maxY - minY);

    // Heuristic unit normalization (if rawW > 200 assume mm; if > 30 assume cm)
    let autoScale = 1;
    if (rawW > 500) {
      autoScale = 0.001;
      warnings.push('Unidade DXF detectada como milímetros (escala 0,001 aplicada).');
    } else if (rawW > 45) {
      autoScale = 0.01;
      warnings.push('Unidade DXF detectada como centímetros (escala 0,01 aplicada).');
    }

    const baseW = rawW * autoScale;
    const scale = targetWidthM && targetWidthM > 1 ? targetWidthM / rawW : autoScale;
    const calibratedWidthM = Number(Math.max(3, Math.min(35, rawW * scale)).toFixed(2));
    const calibratedHeightM = Number(Math.max(3, Math.min(20, rawH * scale)).toFixed(2));
    const suggestedShape: CrossSectionShape =
      arcCount > 2 ? 'circular' : arcCount > 0 ? 'horseshoe' : 'rectangular';

    return {
      format: 'dxf',
      fileName,
      entityCount,
      rawBounds: {
        minX: Number(minX.toFixed(2)),
        minY: Number(minY.toFixed(2)),
        maxX: Number(maxX.toFixed(2)),
        maxY: Number(maxY.toFixed(2)),
        width: Number(baseW.toFixed(2)),
        height: Number((rawH * autoScale).toFixed(2)),
      },
      calibratedWidthM,
      calibratedHeightM,
      suggestedShape,
      detectedObstacles: obstacleCount,
      warnings,
    };
  }

  // SVG Parser
  const numMatches = [...content.matchAll(/(?:width|height|x|y|x1|x2|y1|y2|cx|cy|r)="([0-9.-]+)"/gi)];
  const viewBoxMatch = content.match(/viewBox="([^"]+)"/i);
  let rawW = 10;
  let rawH = 6;
  if (viewBoxMatch) {
    const parts = viewBoxMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      rawW = parts[2];
      rawH = parts[3];
    }
  }
  const aspect = rawH / Math.max(1, rawW);
  const calibratedWidthM = Number((targetWidthM && targetWidthM > 1 ? targetWidthM : 10.8).toFixed(2));
  const calibratedHeightM = Number(Math.max(3.5, Math.min(18, calibratedWidthM * aspect)).toFixed(2));
  const hasArc = /<circle|<path[^>]+A\s/i.test(content);

  return {
    format: 'svg',
    fileName,
    entityCount: numMatches.length,
    rawBounds: { minX: 0, minY: 0, maxX: rawW, maxY: rawH, width: rawW, height: rawH },
    calibratedWidthM,
    calibratedHeightM,
    suggestedShape: hasArc ? 'horseshoe' : 'rectangular',
    detectedObstacles: (content.match(/<rect/gi) || []).length,
    warnings:
      rawW === 10 && !viewBoxMatch
        ? ['Atributo viewBox ausente no SVG; aplicada proporção padrão com calibração manual.']
        : [],
  };
}
