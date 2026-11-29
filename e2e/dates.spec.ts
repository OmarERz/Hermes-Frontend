import { asRole, expect, test } from './support/fixtures';

/**
 * Day fields read and take dd/mm/aaaa whatever the browser's language (F19.11; docs/front/diseno-ronda-3.md §8: the
 * native date field followed the browser and showed mm/dd/yyyy in the container's Chromium). The same checks run in a
 * Spanish (es-MX) and an English (en-US) browser: the field (app-date-input) shows and takes dd/mm/aaaa, the filter
 * gets the right day, the calendar hands its day back in the same format, and the dates the screens print use the
 * app's own Spanish format, not the browser's.
 */
const SPANISH_DATE = /\b\d{1,2}\s(ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic)\b/u;

for (const locale of ['es-MX', 'en-US']) {
  test.describe(`day fields in an ${locale} browser`, () => {
    asRole('admin');
    test.use({ locale, timezoneId: 'UTC' });

    test('the audit filter shows and takes dd/mm/aaaa', async ({ page }) => {
      await page.goto('/auditoria');
      expect(await page.evaluate(() => navigator.language)).toBe(locale);
      await expect(page.locator('html')).toHaveAttribute('lang', 'es-MX');
      const from = page.getByRole('textbox', { name: 'Registrados desde' });
      await expect(from).toHaveAttribute('placeholder', 'dd/mm/aaaa');
      await expect(from).toHaveAttribute('lang', 'es-MX');

      // Typed as the digits only: the slashes go in by themselves and the filter asks for 28 November.
      const filtered = page.waitForRequest((request) =>
        /date_from=2026-11-28T/.test(decodeURIComponent(request.url())),
      );
      await from.pressSequentially('28112026');
      await expect(from).toHaveValue('28/11/2026');
      await filtered;
      await expect(from).not.toHaveAttribute('aria-invalid', 'true');

      // Typed with its slashes, as it reads, the day is the same: the slashes are not doubled.
      await from.fill('');
      await from.pressSequentially('28/11/2026');
      await expect(from).toHaveValue('28/11/2026');

      // A day that does not exist is marked and explained under the field: that filter is not applied.
      const to = page.getByRole('textbox', { name: 'Registrados hasta' });
      await to.pressSequentially('31022026');
      await expect(to).toHaveValue('31/02/2026');
      await expect(to).toHaveAttribute('aria-invalid', 'true');
      await expect(to).toHaveAccessibleDescription(
        'No es una fecha válida (dd/mm/aaaa): este filtro no se aplica.',
      );
      await expect(
        page.getByRole('alert').filter({ hasText: 'este filtro no se aplica' }),
      ).toBeVisible();

      // The calendar button opens the browser's picker on the hidden date field; the day it gives comes back as
      // dd/mm/aaaa (the picker itself is drawn by the browser, so its change is sent directly).
      await expect(
        page.getByRole('button', { name: 'Elegir en el calendario: Registrados hasta' }),
      ).toBeVisible();
      await page
        .locator('app-date-input')
        .filter({ has: to })
        .locator('.date-input-anchor input')
        .fill('2026-11-30', { force: true });
      await expect(to).toHaveValue('30/11/2026');
      await expect(to).not.toHaveAttribute('aria-invalid', 'true');
      await expect(
        page.getByRole('alert').filter({ hasText: 'este filtro no se aplica' }),
      ).toHaveCount(0);
    });

    test('the runs filter and the printed dates are in Spanish', async ({ page }) => {
      await page.goto('/corridas');
      const from = page.getByRole('textbox', { name: 'Iniciadas desde' });
      await from.pressSequentially('01112026');
      await expect(from).toHaveValue('01/11/2026');
      await from.blur();
      await expect(from).toHaveValue('01/11/2026');
      // The table's dates come from the app's es-MX formatting, never from the browser's language.
      const table = page.getByRole('region', { name: /Corridas.*desplazamiento horizontal/ });
      await expect(table.or(page.getByText(/Sin corridas|No hay corridas/))).toBeVisible();
      if (await table.isVisible()) await expect(table).toContainText(SPANISH_DATE);
    });
  });
}
