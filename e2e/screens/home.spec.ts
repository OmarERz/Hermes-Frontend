import { asRole, expect, expectScreen, test } from '../support/fixtures';

// src/app/features/home/ (lane A · Agentes y operación), against the backend's demo data (`make demo`). Owned by
// that lane. The values depend on the demo, so the checks are about real data being shown, not about the numbers.
const VALUE = /^(\d[\d,]*|\d+(\.\d+)? %|Sin datos)$/;

test.describe('home as reader', () => {
  asRole('reader');

  test('Inicio', ({ page }) => expectScreen(page, '/inicio', 'Inicio'));

  test('fills the four summary cards with the real inventory, tickets and judge', async ({
    page,
  }) => {
    await page.goto('/inicio');
    const summary = page.getByRole('region', { name: 'Indicadores resumidos' });
    const cards = summary.locator('.home-metric');
    await expect(cards.locator('small')).toHaveText([
      'Software instalado',
      'Activos en iTop',
      'Tickets abiertos',
      'Éxito del agente juez (7 días)',
    ]);
    for (const value of await cards.locator('strong').all()) await expect(value).toHaveText(VALUE);
    await expect(summary.getByRole('alert')).toHaveCount(0);
    // The chart below the cards has its own loading status: the data line is the one that names iTop.
    await expect(summary.getByRole('status').filter({ hasText: 'Datos reales' })).toContainText(
      'última sincronización con iTop',
    );
  });

  // D-115 (F19.12): the CVSS side (four levels and «Sin CVSS») and the Hermes side count the same current findings.
  // Against a backend without F18.10 (no `unrated_by_level`) the chart has no «Sin CVSS» group and says so.
  test('shows the CVSS vs Hermes level chart with both sides adding up', async ({ page }) => {
    await page.goto('/inicio');
    const chart = page.getByRole('region', { name: 'Nivel por CVSS frente a nivel de Hermes' });
    await expect(
      chart.getByRole('list', { name: 'Series de la gráfica' }).getByRole('listitem'),
    ).toHaveText(['CVSS', 'Hermes']);
    const plot = chart.getByRole('list', { name: 'Hallazgos vigentes por nivel' });
    const empty = chart.getByText('Aún no hay hallazgos evaluados.');
    await expect(plot.or(empty)).toBeVisible();
    await expect(chart.getByRole('alert')).toHaveCount(0);
    if (await empty.isVisible()) return;

    const groups = plot.getByRole('img');
    const partial = await chart.getByText(/todavía no informa los hallazgos sin CVSS/).isVisible();
    const names = await groups.evaluateAll((items) =>
      items.map((item) => item.getAttribute('aria-label') ?? ''),
    );
    expect(names.map((name) => name.split(':')[0])).toEqual([
      'Baja',
      'Media',
      'Alta',
      'Crítica',
      ...(partial ? [] : ['Sin CVSS']),
    ]);
    const count = (text: string) => Number(text.replace(/,/g, ''));
    let cvss = 0;
    let hermes = 0;
    for (const name of names) {
      const pair = /CVSS, ([\d,]+) hallazgos?; Hermes, ([\d,]+) hallazgos?/.exec(name);
      const unrated = /^Sin CVSS: ([\d,]+) hallazgos?/.exec(name);
      expect(pair ?? unrated, name).not.toBeNull();
      cvss += count((pair ?? unrated)?.[1] ?? '0');
      hermes += count(pair?.[2] ?? '0');
    }
    expect(cvss, 'the CVSS side and the Hermes side add up to the same total').toBe(hermes);
    await expect(chart.locator('.chart-total')).toContainText(
      `${new Intl.NumberFormat('es-MX').format(hermes)} hallazgo`,
    );

    // The bars are drawn, not just named: every bar and legend sample is painted in its series colour (the two
    // differ) and a bar with findings has a height.
    const paint = (selector: string) =>
      chart.locator(selector).evaluateAll((items) =>
        items.map((item) => ({
          series: item.classList.contains('cvss') ? 'cvss' : 'hermes',
          colour: getComputedStyle(item).backgroundColor,
          height: item.getBoundingClientRect().height,
          value: Number((item.textContent ?? '').replace(/,/g, '')),
        })),
      );
    const samples = await paint('.chart-legend .swatch');
    const bars = await paint('.chart-plot .bar');
    const transparent = /^(transparent|rgba\(0, 0, 0, 0\))$/;
    for (const item of [...samples, ...bars]) expect(item.colour).not.toMatch(transparent);
    expect(samples.map((sample) => sample.series)).toEqual(['cvss', 'hermes']);
    expect(samples[0].colour).not.toBe(samples[1].colour);
    for (const bar of bars) {
      expect(bar.colour).toBe(samples[bar.series === 'cvss' ? 0 : 1].colour);
      if (bar.value > 0) expect(bar.height, 'a bar with findings has a height').toBeGreaterThan(0);
    }

    // Keyboard: a group takes the focus and shows its tooltip; Escape hides it without moving the focus.
    const first = groups.first();
    await first.focus();
    await expect(first.locator('.chart-tip')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(first.locator('.chart-tip')).toBeHidden();
    await expect(first).toBeFocused();
  });

  // INI-1 (F19.6): at 1280 px the cards were ≈ 240 px wide and long words ran under the arrow button.
  test('keeps the text of every module card clear of its arrow', async ({ page }) => {
    await page.goto('/inicio');
    const cards = page.getByRole('navigation', { name: 'Módulos principales' }).getByRole('link');
    await expect(cards).toHaveCount(4);
    for (const width of [1280, 1100, 768, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const clashes = await cards.evaluateAll((links) =>
        links.flatMap((link) => {
          const copy = link.querySelector('.home-card-copy');
          const arrow = link.querySelector('.home-card-arrow');
          if (!copy || !arrow) return ['missing parts'];
          const text = document.createRange();
          text.selectNodeContents(copy);
          const gap = arrow.getBoundingClientRect().left - text.getBoundingClientRect().right;
          return gap < 0
            ? [`${copy.textContent?.trim().split(/\s+/)[0]}: ${Math.round(gap)} px`]
            : [];
        }),
      );
      expect(clashes, `module cards at ${width} px`).toEqual([]);
    }
  });

  test('links the main modules', async ({ page }) => {
    await page.goto('/inicio');
    const modules = page.getByRole('navigation', { name: 'Módulos principales' });
    await modules.getByRole('link', { name: /^Agentes/ }).click();
    await expect(page).toHaveURL(/\/agentes$/);
  });
});
