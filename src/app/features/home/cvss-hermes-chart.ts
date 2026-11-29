import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { formatCount } from '../agents/formatting';
import { AsyncState } from '../../shared/async-state';
import { AsyncStateComponent, ViewState } from '../../shared/async-state.component';
import {
  barShare,
  chartGroups,
  compareLevels,
  describeGroup,
  findings,
  outsideNote,
} from './cvss-hermes-levels';
import { ComparisonSummary, HomeService } from './home.service';

/**
 * «Nivel por CVSS frente a nivel de Hermes» on Inicio (D-115, F19.12): per level, a «CVSS» bar (the level the CVSS
 * alone would give) next to a «Hermes» bar (the final level), and a «Sin CVSS» group with the CVSS side only. Both
 * sides count the same current findings (`GET /api/comparison/summary`), so they add up to the same total.
 *
 * Plain HTML bars like the funnel of the comparison screen, in the theme tokens: CVSS in `--accent-violet`, Hermes in
 * `--accent` (the two series colours of the prototype charts). Every bar carries its value; each group is focusable
 * and shows a tooltip with both values on hover or focus (Escape hides it, WCAG 1.4.13); its accessible name says
 * the same. On phones the bars lie down, one per line, like the waterfall of the vulnerability detail (VDE-6).
 */
@Component({
  selector: 'app-cvss-hermes-chart',
  imports: [AsyncStateComponent],
  templateUrl: './cvss-hermes-chart.html',
  styleUrl: './cvss-hermes-chart.css',
  host: { '(document:keydown.escape)': 'tipHidden.set(true)' },
})
export class CvssHermesChart {
  private readonly service = inject(HomeService);

  readonly summary = new AsyncState<ComparisonSummary>();
  /** Escape hides the tooltip until the pointer or the focus moves to a group again. */
  readonly tipHidden = signal(false);

  readonly comparison = computed(() => {
    const summary = this.summary.value();
    return summary ? compareLevels(summary) : null;
  });

  readonly groups = computed(() => {
    const comparison = this.comparison();
    return comparison ? chartGroups(comparison) : [];
  });

  /** The tallest bar, the 100 % of every height. */
  private readonly top = computed(() =>
    Math.max(0, ...this.groups().flatMap((group) => [group.cvss, group.hermes ?? 0])),
  );

  /** Older backends (before F18.10) do not send the findings without CVSS: the chart says it counts the rest only. */
  readonly withoutUnrated = computed(() => this.comparison()?.unrated === null);

  readonly total = computed(() => findings(this.comparison()?.total ?? 0));

  /** Findings with a CVSS of 0.0 (no CVSS level): counted by the summary, on neither side of the chart. */
  readonly outside = computed(() => {
    const outside = this.comparison()?.outside ?? 0;
    return outside > 0 ? outsideNote(outside) : null;
  });

  readonly state = computed<ViewState | null>(() => {
    const status = this.summary.status();
    if (status === 'idle' || status === 'loading') return 'loading';
    if (status === 'error') return 'error';
    // Empty only with no current findings at all: findings the bars cannot place (no CVSS on an older backend, or a
    // CVSS of 0.0) still show the chart with its note.
    const comparison = this.comparison();
    return comparison && (comparison.total > 0 || comparison.raw > 0) ? null : 'empty';
  });

  readonly describe = describeGroup;
  readonly format = formatCount;

  constructor() {
    this.load();
    inject(DestroyRef).onDestroy(() => this.summary.cancel());
  }

  load(): void {
    this.summary.run(this.service.comparisonSummary());
  }

  /** Size of a bar as a CSS percentage of the tallest. */
  size(value: number): string {
    return `${barShare(value, this.top())}%`;
  }
}
