import { TestBed } from '@angular/core/testing';
import { NEVER, of, throwError } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import { CvssHermesChart } from './cvss-hermes-chart';
import { ComparisonSummary, HomeService } from './home.service';

const SUMMARY = {
  reclassification_matrix: {
    critical: { critical: 1, high: 0, medium: 2, low: 0 },
    high: { critical: 0, high: 3, medium: 0, low: 4 },
    medium: { critical: 0, high: 0, medium: 0, low: 0 },
    low: { critical: 0, high: 0, medium: 0, low: 1 },
  },
  unrated_by_level: { critical: 0, high: 1, medium: 0, low: 1200 },
  funnel: {},
  reclassified_percent: '54.5',
  hidden_criticals: 0,
  avoided_noise: 0,
  rank_correlation: '0.50',
} satisfies ComparisonSummary;

async function render(summary: () => ReturnType<HomeService['comparisonSummary']>) {
  const service = { comparisonSummary: vi.fn(summary) };
  TestBed.configureTestingModule({
    imports: [CvssHermesChart],
    providers: [{ provide: HomeService, useValue: service }],
  });
  const fixture = TestBed.createComponent(CvssHermesChart);
  await fixture.whenStable();
  return { fixture, service, element: fixture.nativeElement as HTMLElement };
}

function groups(element: HTMLElement): string[] {
  return Array.from(element.querySelectorAll('.chart-hit')).map(
    (group) => group.getAttribute('aria-label') ?? '',
  );
}

function values(element: HTMLElement, series: 'cvss' | 'hermes'): number[] {
  return Array.from(element.querySelectorAll(`.bar.${series} .bar-value`)).map((value) =>
    Number((value.textContent ?? '').replace(/,/g, '')),
  );
}

describe('CvssHermesChart', () => {
  it('draws a CVSS and a Hermes bar per level, from Baja to Crítica, and «Sin CVSS» with the CVSS bar only', async () => {
    const { element } = await render(() => of(SUMMARY));
    expect(element.querySelector('h2')?.textContent).toBe(
      'Nivel por CVSS frente a nivel de Hermes',
    );
    expect(groups(element)).toEqual([
      'Baja: CVSS, 1 hallazgo; Hermes, 1,205 hallazgos.',
      'Media: CVSS, 0 hallazgos; Hermes, 2 hallazgos.',
      'Alta: CVSS, 7 hallazgos; Hermes, 4 hallazgos.',
      'Crítica: CVSS, 3 hallazgos; Hermes, 1 hallazgo.',
      'Sin CVSS: 1,201 hallazgos sin CVSS publicado; Hermes los cuenta en su nivel final.',
    ]);
    expect(
      Array.from(element.querySelectorAll('.chart-label')).map((label) => label.textContent),
    ).toEqual(['Baja', 'Media', 'Alta', 'Crítica', 'Sin CVSS']);
    expect(element.querySelector('[data-group="unrated"] .bar.hermes')).toBeNull();
    expect(element.querySelector('.chart-note')).toBeNull();
  });

  it('adds up both sides to the same total, which it states', async () => {
    const { element } = await render(() => of(SUMMARY));
    const cvss = values(element, 'cvss').reduce((a, b) => a + b, 0);
    const hermes = values(element, 'hermes').reduce((a, b) => a + b, 0);
    expect(cvss).toBe(1212);
    expect(hermes).toBe(1212);
    expect(element.querySelector('.chart-total')?.textContent).toBe(
      'Cada lado suma 1,212 hallazgos vigentes.',
    );
  });

  it('sizes every bar against the tallest one', async () => {
    const { element } = await render(() => of(SUMMARY));
    const low = element.querySelector<HTMLElement>('[data-group="low"] .bar.hermes');
    const high = element.querySelector<HTMLElement>('[data-group="high"] .bar.cvss');
    const medium = element.querySelector<HTMLElement>('[data-group="medium"] .bar.cvss');
    expect(low?.style.getPropertyValue('--size')).toBe('100%');
    expect(high?.style.getPropertyValue('--size')).toBe('0.6%');
    expect(medium?.style.getPropertyValue('--size')).toBe('0%');
    expect(high?.classList).toContain('bar-some');
    expect(medium?.classList).not.toContain('bar-some');
  });

  it('shows the matrix only, with a note, when the backend does not send the findings without CVSS', async () => {
    const older: ComparisonSummary = { ...SUMMARY, funnel: { raw: 1212 } };
    delete older.unrated_by_level;
    const { element } = await render(() => of(older));
    expect(groups(element)).toHaveLength(4);
    expect(element.querySelector('[data-group="unrated"]')).toBeNull();
    expect(element.querySelector('.chart-note')?.textContent).toContain(
      'todavía no informa los hallazgos sin CVSS',
    );
    expect(element.querySelector('.chart-total')?.textContent).toContain('11 hallazgos');
    expect(element.querySelectorAll('.chart-note')).toHaveLength(1);
  });

  it('notes the current findings with CVSS 0.0, which are on neither side', async () => {
    const { element } = await render(() => of({ ...SUMMARY, funnel: { raw: 1215 } }));
    expect(element.querySelector('.chart-total')?.textContent).toContain('1,212 hallazgos');
    expect(element.querySelector('.chart-note')?.textContent).toBe(
      '3 hallazgos con CVSS 0.0 no tienen nivel por CVSS y no aparecen en la gráfica.',
    );
  });

  it('makes every group focusable and hides the tooltips with Escape until a group is reached again', async () => {
    const { fixture, element } = await render(() => of(SUMMARY));
    const plot = element.querySelector('.chart-plot') as HTMLElement;
    const first = element.querySelector<HTMLElement>('.chart-hit');
    expect(first?.getAttribute('tabindex')).toBe('0');
    expect(first?.getAttribute('role')).toBe('img');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(plot.classList).toContain('tip-hidden');
    first?.dispatchEvent(new Event('focus'));
    await fixture.whenStable();
    expect(plot.classList).not.toContain('tip-hidden');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    first?.dispatchEvent(new Event('pointerenter'));
    await fixture.whenStable();
    expect(plot.classList).not.toContain('tip-hidden');
  });

  it('keeps the chart, with its note, when every current finding is off the bars', async () => {
    // Only findings with CVSS 0.0: nothing to draw, but they are evaluated findings, not an empty screen.
    let view = await render(() =>
      of({ ...SUMMARY, reclassification_matrix: {}, unrated_by_level: {}, funnel: { raw: 2 } }),
    );
    expect(view.element.querySelector('app-async-state')).toBeNull();
    expect(view.element.querySelector('.chart-note')?.textContent).toContain(
      '2 hallazgos con CVSS 0.0',
    );
    TestBed.resetTestingModule();
    // An older backend whose current findings all lack a CVSS: the plot stays, with the note of the missing field.
    const older: ComparisonSummary = {
      ...SUMMARY,
      reclassification_matrix: {},
      funnel: { raw: 5 },
    };
    delete older.unrated_by_level;
    view = await render(() => of(older));
    expect(view.element.querySelectorAll('.chart-hit')).toHaveLength(4);
    expect(view.element.querySelector('.chart-note')?.textContent).toContain(
      'todavía no informa los hallazgos sin CVSS',
    );
  });

  it('paints every bar and legend sample with the class of its series', async () => {
    const { element } = await render(() => of(SUMMARY));
    const series = (selector: string) =>
      Array.from(element.querySelectorAll(selector)).map((item) =>
        item.classList.contains('cvss')
          ? 'cvss'
          : item.classList.contains('hermes')
            ? 'hermes'
            : '',
      );
    expect(series('.chart-legend .swatch')).toEqual(['cvss', 'hermes']);
    expect(series('[data-group="high"] .bar')).toEqual(['cvss', 'hermes']);
    expect(series('[data-group="unrated"] .bar')).toEqual(['cvss']);
  });

  it('shows the loading state while the summary loads', async () => {
    const { element } = await render(() => NEVER);
    expect(element.querySelector('app-async-state')?.getAttribute('data-state')).toBe('loading');
    expect(element.querySelector('.chart-plot')).toBeNull();
  });

  it('shows the empty state with no current findings', async () => {
    const { element } = await render(() =>
      of({ ...SUMMARY, reclassification_matrix: {}, unrated_by_level: {} }),
    );
    expect(element.querySelector('app-async-state')?.getAttribute('data-state')).toBe('empty');
    expect(element.textContent).toContain('Aún no hay hallazgos evaluados.');
  });

  it('shows the error of the API and loads again on retry', async () => {
    let calls = 0;
    const { fixture, service, element } = await render(() =>
      calls++ === 0
        ? throwError(() => new ApiError(500, 'internal_error', 'El servicio falló.'))
        : of(SUMMARY),
    );
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('El servicio falló.');
    (element.querySelector('[role="alert"] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(service.comparisonSummary).toHaveBeenCalledTimes(2);
    expect(groups(element)).toHaveLength(5);
  });
});
