import type {
  GeometryDerivedMetrics,
  GeometryValidationIssue,
  TunnelGeometryConfig,
} from './types.ts';

/**
 * Computes exact aerodynamic cross-section, wetted perimeter, hydraulic diameter,
 * NFPA 502 grade factor, and normative geometric validations.
 */
export function computeGeometryMetrics(geo: TunnelGeometryConfig): GeometryDerivedMetrics {
  const W = Math.max(2.0, geo.widthM);
  const H = Math.max(2.0, geo.heightM);
  const L = Math.max(10.0, geo.lengthM);

  let grossArea = 0;
  let grossPerimeter = 0;

  if (geo.sectionShape === 'rectangular') {
    grossArea = W * H;
    grossPerimeter = 2 * (W + H);
  } else if (geo.sectionShape === 'horseshoe') {
    const r = Math.max(W / 2, Math.min(geo.archRadiusM || W / 2, H));
    const wallH = Math.max(0, H - r);
    // Lower rectangular box + semicircular upper arch of radius r (scaled horizontally if W != 2r)
    const archArea = 0.5 * Math.PI * (W / 2) * r;
    // Exact perimeter of semi-ellipse using Ramanujan approximation if W/2 != r
    const a = W / 2;
    const b = r;
    const hVal = Math.pow(a - b, 2) / Math.pow(a + b, 2);
    const fullEllipseP =
      Math.PI * (a + b) * (1 + (3 * hVal) / (10 + Math.sqrt(4 - 3 * hVal)));
    grossArea = W * wallH + archArea;
    grossPerimeter = W + 2 * wallH + 0.5 * fullEllipseP;
  } else {
    // Circular bore with flat roadway deck
    const R = Math.max(W, H) / 2;
    const d = H - R; // signed height from circle center to crown vs deck
    if (H >= 2 * R - 0.01) {
      grossArea = Math.PI * R * R;
      grossPerimeter = 2 * Math.PI * R;
    } else if (d > 0) {
      // Deck lies below center by d
      const alpha = 2 * Math.acos(Math.min(1, Math.max(-1, d / R)));
      const chord = 2 * Math.sqrt(Math.max(0, R * R - d * d));
      const removedSegArea = 0.5 * R * R * (alpha - Math.sin(alpha));
      grossArea = Math.PI * R * R - removedSegArea;
      grossPerimeter = R * (2 * Math.PI - alpha) + chord;
    } else {
      // Shallow segment above center
      const dAbs = Math.abs(d);
      const alpha = 2 * Math.acos(Math.min(1, Math.max(-1, dAbs / R)));
      const chord = 2 * Math.sqrt(Math.max(0, R * R - dAbs * dAbs));
      grossArea = 0.5 * R * R * (alpha - Math.sin(alpha));
      grossPerimeter = R * alpha + chord;
    }
  }

  // Subtract sidewalk solid blocks from free airway
  const swL = Math.max(0, geo.sidewalkLeftWidthM);
  const swR = Math.max(0, geo.sidewalkRightWidthM);
  const swH = Math.max(0, Math.min(geo.sidewalkHeightM, H * 0.4));
  const sidewalkArea = (swL + swR) * swH;
  const crossSectionAreaM2 = Math.max(4.0, grossArea - sidewalkArea);
  const wettedPerimeterM = Math.max(8.0, grossPerimeter + 2 * swH);
  const hydraulicDiameterM = (4 * crossSectionAreaM2) / wettedPerimeterM;
  const internalVolumeM3 = crossSectionAreaM2 * L;
  const effectiveRoadwayWidthM = Math.max(1.5, W - swL - swR);

  // NFPA 502 Annex D: Kg = 1 + 0.0374 * (|grade|)^0.8 for downgrade ventilation (gradientPct < 0)
  const adverseGrade = geo.gradientPct < 0 ? Math.abs(geo.gradientPct) : 0;
  const gradeFactorKg = 1 + 0.0374 * Math.pow(adverseGrade, 0.8);

  // Check spacing between emergency exits / cross-passages
  const egressPoints = geo.elements
    .filter((el) => el.type === 'cross_passage' || el.type === 'emergency_exit')
    .map((el) => el.chainageM)
    .sort((a, b) => a - b);

  const allNodes = [0, ...egressPoints, L];
  let maxSpacing = 0;
  for (let i = 1; i < allNodes.length; i++) {
    maxSpacing = Math.max(maxSpacing, allNodes[i] - allNodes[i - 1]);
  }
  const crossPassageMaxSpacingM = egressPoints.length > 0 ? maxSpacing : L;

  // Normative geometric validations
  const validations: GeometryValidationIssue[] = [];

  if (effectiveRoadwayWidthM < 3.5 * Math.max(1, geo.lanes)) {
    validations.push({
      id: 'val-lane-width',
      severity: 'warning',
      code: 'GEO-LANE-01',
      standardRef: 'PIARC / ABNT NBR 15661',
      message: `Largura útil de rolamento (${effectiveRoadwayWidthM.toFixed(2)} m) estreita para ${geo.lanes} faixa(s) (recomendado >= ${(3.5 * geo.lanes).toFixed(1)} m).`,
    });
  } else {
    validations.push({
      id: 'val-lane-width-ok',
      severity: 'ok',
      code: 'GEO-LANE-OK',
      standardRef: 'PIARC / ABNT NBR 15661',
      message: `Largura útil de pista (${effectiveRoadwayWidthM.toFixed(2)} m) compatível com ${geo.lanes} faixa(s).`,
    });
  }

  if (H < 4.5 && geo.category === 'road') {
    validations.push({
      id: 'val-height',
      severity: 'warning',
      code: 'GEO-GAUGE-02',
      standardRef: 'DNIT / NFPA 502',
      message: `Gálibo vertical (${H.toFixed(2)} m) inferior ao mínimo rodoviário usual de 4,50 m para veículos pesados.`,
    });
  }

  if (L > 500 && crossPassageMaxSpacingM > 300) {
    validations.push({
      id: 'val-egress-spacing',
      severity: 'error',
      code: 'EGRESS-300M',
      standardRef: 'NFPA 502 §7.16 / ABNT NBR 15661',
      message: `Espaçamento máximo sem saída de emergência (${crossPassageMaxSpacingM.toFixed(0)} m) excede o limite de 300 m.`,
    });
  } else if (L > 300) {
    validations.push({
      id: 'val-egress-ok',
      severity: 'ok',
      code: 'EGRESS-OK',
      standardRef: 'NFPA 502 §7.16 / Diretiva 2004/54/CE',
      message: `Espaçamento máximo entre saídas/portais (${crossPassageMaxSpacingM.toFixed(0)} m) atende ao limite de 300 m.`,
    });
  }

  if (Math.abs(geo.gradientPct) > 5.0) {
    validations.push({
      id: 'val-slope',
      severity: 'warning',
      code: 'GEO-SLOPE-03',
      standardRef: 'Diretiva 2004/54/CE / PIARC',
      message: `Aclive/declive longitudinal de ${geo.gradientPct.toFixed(1)}% acima de 5% exige mitigação adicional contra back-layering e drenagem de combustíveis.`,
    });
  }

  return {
    crossSectionAreaM2,
    wettedPerimeterM,
    hydraulicDiameterM,
    internalVolumeM3,
    effectiveRoadwayWidthM,
    gradeFactorKg,
    crossPassageMaxSpacingM,
    validations,
  };
}
