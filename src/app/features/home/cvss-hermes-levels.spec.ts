import {
  barShare,
  chartGroups,
  compareLevels,
  describeGroup,
  findings,
  outsideNote,
  type LevelSummary,
} from './cvss-hermes-levels';

/** CVSS level (row) → Hermes level (column) → findings, as the API sends it. */
const MATRIX: LevelSummary['reclassification_matrix'] = {
  critical: { critical: 1, high: 0, medium: 76, low: 37 },
  high: { critical: 0, high: 0, medium: 59, low: 597 },
  medium: { critical: 0, high: 0, medium: 6, low: 104 },
  low: { critical: 0, high: 0, medium: 0, low: 11 },
};
const UNRATED = { critical: 0, high: 3, medium: 400, low: 1064 };

describe('compareLevels', () => {
  it('takes the CVSS side from the row sums of the matrix', () => {
    const { cvss } = compareLevels({ reclassification_matrix: MATRIX, unrated_by_level: UNRATED });
    expect(cvss).toEqual({ critical: 114, high: 656, medium: 110, low: 11 });
  });

  it('takes the Hermes side from the column sums plus the findings without CVSS', () => {
    const { hermes, unrated } = compareLevels({
      reclassification_matrix: MATRIX,
      unrated_by_level: UNRATED,
    });
    // Columns: critical 1, high 0, medium 141, low 749; plus the unrated by level.
    expect(hermes).toEqual({ critical: 1, high: 3, medium: 541, low: 1813 });
    expect(unrated).toBe(1467);
  });

  it('gives both sides the same total: every current finding', () => {
    const comparison = compareLevels({
      reclassification_matrix: MATRIX,
      unrated_by_level: UNRATED,
    });
    const cvssSide = Object.values(comparison.cvss).reduce((a, b) => a + b, 0);
    const hermesSide = Object.values(comparison.hermes).reduce((a, b) => a + b, 0);
    expect(cvssSide + (comparison.unrated ?? 0)).toBe(2358);
    expect(hermesSide).toBe(2358);
    expect(comparison.total).toBe(2358);
  });

  it('counts only the findings with CVSS when the backend does not send the unrated levels', () => {
    const comparison = compareLevels({ reclassification_matrix: MATRIX });
    expect(comparison.unrated).toBeNull();
    expect(comparison.hermes).toEqual({ critical: 1, high: 0, medium: 141, low: 749 });
    expect(comparison.total).toBe(891);
  });

  it('reads a missing level, a missing row or a broken count as zero', () => {
    const comparison = compareLevels({
      reclassification_matrix: { critical: { critical: 2, low: -1 }, high: { medium: Number.NaN } },
      unrated_by_level: { low: 1.9 },
    });
    expect(comparison.cvss).toEqual({ critical: 2, high: 0, medium: 0, low: 0 });
    expect(comparison.hermes).toEqual({ critical: 2, high: 0, medium: 0, low: 1 });
    expect(comparison.unrated).toBe(1);
    expect(comparison.total).toBe(3);
  });

  it('gives zero everywhere with no findings', () => {
    const comparison = compareLevels({ reclassification_matrix: {}, unrated_by_level: {} });
    expect(comparison).toEqual({
      cvss: { critical: 0, high: 0, medium: 0, low: 0 },
      hermes: { critical: 0, high: 0, medium: 0, low: 0 },
      unrated: 0,
      total: 0,
      outside: 0,
      raw: 0,
    });
  });

  it('counts the current findings on neither side (CVSS 0.0) from funnel.raw', () => {
    const funnel = { raw: 2360 };
    expect(
      compareLevels({ reclassification_matrix: MATRIX, unrated_by_level: UNRATED, funnel }).outside,
    ).toBe(2);
    // Without the unrated levels the gap is the findings without CVSS, which the chart notes on its own.
    expect(compareLevels({ reclassification_matrix: MATRIX, funnel }).outside).toBe(0);
    expect(
      compareLevels({ reclassification_matrix: MATRIX, unrated_by_level: UNRATED, funnel: {} })
        .outside,
    ).toBe(0);
  });
});

describe('chartGroups', () => {
  it('orders the levels from Baja to Crítica and ends with «Sin CVSS» on the CVSS side only', () => {
    const groups = chartGroups(
      compareLevels({ reclassification_matrix: MATRIX, unrated_by_level: UNRATED }),
    );
    expect(groups.map((group) => [group.label, group.cvss, group.hermes])).toEqual([
      ['Baja', 11, 1813],
      ['Media', 110, 541],
      ['Alta', 656, 3],
      ['Crítica', 114, 1],
      ['Sin CVSS', 1467, null],
    ]);
  });

  it('leaves out «Sin CVSS» when the backend does not send it', () => {
    const groups = chartGroups(compareLevels({ reclassification_matrix: MATRIX }));
    expect(groups.map((group) => group.key)).toEqual(['low', 'medium', 'high', 'critical']);
  });
});

describe('chart texts', () => {
  it('names both series of a level and the meaning of «Sin CVSS»', () => {
    expect(describeGroup({ key: 'high', label: 'Alta', cvss: 656, hermes: 1 })).toBe(
      'Alta: CVSS, 656 hallazgos; Hermes, 1 hallazgo.',
    );
    expect(describeGroup({ key: 'unrated', label: 'Sin CVSS', cvss: 1467, hermes: null })).toBe(
      'Sin CVSS: 1,467 hallazgos sin CVSS publicado; Hermes los cuenta en su nivel final.',
    );
  });

  it('says how many findings with CVSS 0.0 are left out', () => {
    expect(outsideNote(1)).toBe(
      '1 hallazgo con CVSS 0.0 no tiene nivel por CVSS y no aparece en la gráfica.',
    );
    expect(outsideNote(1200)).toBe(
      '1,200 hallazgos con CVSS 0.0 no tienen nivel por CVSS y no aparecen en la gráfica.',
    );
  });

  it('writes a count of findings in singular or plural', () => {
    expect(findings(0)).toBe('0 hallazgos');
    expect(findings(1)).toBe('1 hallazgo');
    expect(findings(2358)).toBe('2,358 hallazgos');
  });

  it('sizes a bar as a share of the tallest one', () => {
    expect(barShare(1813, 1813)).toBe(100);
    expect(barShare(11, 1813)).toBe(0.6);
    expect(barShare(0, 1813)).toBe(0);
    expect(barShare(0, 0)).toBe(0);
  });
});
