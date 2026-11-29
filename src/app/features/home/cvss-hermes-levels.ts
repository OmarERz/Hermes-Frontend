import { formatCount } from '../agents/formatting';
import { LEVEL_LABELS, LEVELS, type Level } from '../../shared/labels';
import type { ComparisonSummary } from './home.service';

export type LevelCounts = Record<Level, number>;

/**
 * What the chart reads of `GET /api/comparison/summary`. `unrated_by_level` (F18.10) is optional: a backend from
 * before F18.10 does not send it, and the chart then shows the findings with CVSS only. `funnel.raw` counts every
 * current finding, also the ones with a CVSS of 0.0, which have no CVSS level and are on neither side.
 */
export type LevelSummary = Pick<ComparisonSummary, 'reclassification_matrix' | 'unrated_by_level'> &
  Partial<Pick<ComparisonSummary, 'funnel'>>;

/** Both sides of the chart, over the same current findings. */
export interface LevelComparison {
  /** Findings by the level their CVSS alone would give: the row sums of the reclassification matrix. */
  cvss: LevelCounts;
  /** Findings by the final level of Hermes: the column sums of the matrix plus the findings without CVSS. */
  hermes: LevelCounts;
  /** Findings without a published CVSS; null when the backend does not send `unrated_by_level`. */
  unrated: number | null;
  /** Every finding counted: the CVSS side (with `unrated`) and the Hermes side add up to it. */
  total: number;
  /** Current findings on neither side (a CVSS of 0.0 has no level); 0 when the backend cannot tell. */
  outside: number;
  /** Every current finding (`funnel.raw`, 0 when absent): the chart is empty only when this and `total` are 0. */
  raw: number;
}

/** One group of bars: a level, or «Sin CVSS» (the CVSS side only). */
export interface ChartGroup {
  key: Level | 'unrated';
  label: string;
  cvss: number;
  /** Null on «Sin CVSS»: those findings are already in the Hermes bar of their final level. */
  hermes: number | null;
}

export const UNRATED_LABEL = 'Sin CVSS';

/** A count from the API as a whole number of findings (a missing or broken value counts as none). */
function count(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function zeros(): LevelCounts {
  return { critical: 0, high: 0, medium: 0, low: 0 };
}

function sum(counts: LevelCounts): number {
  return LEVELS.reduce((total, level) => total + counts[level], 0);
}

/**
 * The two sides of D-115 from the summary: the matrix gives the CVSS side (rows) and the Hermes side of the findings
 * with CVSS (columns); `unrated_by_level` adds the findings without CVSS to the Hermes side and is the «Sin CVSS» bar.
 */
export function compareLevels(summary: LevelSummary): LevelComparison {
  const matrix = summary.reclassification_matrix;
  const cvss = zeros();
  const hermes = zeros();
  for (const from of LEVELS) {
    for (const to of LEVELS) {
      const findings = count(matrix[from]?.[to]);
      cvss[from] += findings;
      hermes[to] += findings;
    }
  }
  const byLevel = summary.unrated_by_level;
  let unrated: number | null = null;
  if (byLevel && typeof byLevel === 'object') {
    unrated = 0;
    for (const level of LEVELS) {
      const findings = count(byLevel[level]);
      hermes[level] += findings;
      unrated += findings;
    }
  }
  const total = sum(hermes);
  const raw = count(summary.funnel?.['raw']);
  // Without `unrated_by_level` the gap to `funnel.raw` is the findings without CVSS, which the chart already notes.
  const outside = unrated === null ? 0 : Math.max(0, raw - total);
  return { cvss, hermes, unrated, total, outside, raw };
}

/** The groups from the lowest level to the highest, as people read a scale, then «Sin CVSS» when it is known. */
export function chartGroups(comparison: LevelComparison): ChartGroup[] {
  const groups: ChartGroup[] = [...LEVELS].reverse().map((level) => ({
    key: level,
    label: LEVEL_LABELS[level],
    cvss: comparison.cvss[level],
    hermes: comparison.hermes[level],
  }));
  if (comparison.unrated !== null) {
    groups.push({ key: 'unrated', label: UNRATED_LABEL, cvss: comparison.unrated, hermes: null });
  }
  return groups;
}

/** «1 hallazgo», «1,234 hallazgos». */
export function findings(value: number): string {
  return `${formatCount(value)} ${value === 1 ? 'hallazgo' : 'hallazgos'}`;
}

/** The note under the chart when some current findings are on neither side. */
export function outsideNote(outside: number): string {
  return outside === 1
    ? '1 hallazgo con CVSS 0.0 no tiene nivel por CVSS y no aparece en la gráfica.'
    : `${formatCount(outside)} hallazgos con CVSS 0.0 no tienen nivel por CVSS y no aparecen en la gráfica.`;
}

/** The accessible name of a group: its label and every bar it draws, with the series named. */
export function describeGroup(group: ChartGroup): string {
  if (group.hermes === null) {
    return `${group.label}: ${findings(group.cvss)} sin CVSS publicado; Hermes los cuenta en su nivel final.`;
  }
  return `${group.label}: CVSS, ${findings(group.cvss)}; Hermes, ${findings(group.hermes)}.`;
}

/** Height of a bar as a share of the tallest one (0 to 100). */
export function barShare(value: number, top: number): number {
  return top > 0 ? Math.round((value / top) * 1000) / 10 : 0;
}
