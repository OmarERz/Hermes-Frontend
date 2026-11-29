import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { DateInput, formatDayInput, parseDayInput } from './date-input';

describe('parseDayInput and formatDayInput', () => {
  it('read dd/mm/aaaa, the eight digits alone and a pasted ISO day', () => {
    expect(parseDayInput('28/11/2026')).toBe('2026-11-28');
    expect(parseDayInput(' 1/2/2026 ')).toBe('2026-02-01');
    expect(parseDayInput('01-02-2026')).toBe('2026-02-01');
    expect(parseDayInput('01.02.2026')).toBe('2026-02-01');
    expect(parseDayInput('28112026')).toBe('2026-11-28');
    expect(parseDayInput('2026-11-28')).toBe('2026-11-28');
  });

  it('turn down what is not a real day', () => {
    for (const text of [
      '',
      '28/11',
      '31/02/2026',
      '29/02/2025',
      '00/01/2026',
      '12/13/2026',
      '1/1/0999',
      'mañana',
    ])
      expect(parseDayInput(text)).toBe('');
    expect(parseDayInput('29/02/2028')).toBe('2028-02-29');
  });

  it('show a day as dd/mm/aaaa and anything else as empty', () => {
    expect(formatDayInput('2026-11-28')).toBe('28/11/2026');
    expect(formatDayInput('')).toBe('');
    expect(formatDayInput(null)).toBe('');
    expect(formatDayInput('28/11/2026')).toBe('');
  });
});

@Component({
  imports: [DateInput, FormsModule],
  template: `
    <app-date-input
      label="Desde"
      [day]="day()"
      [min]="min()"
      [max]="max()"
      (dayChange)="changes.push($event); day.set($event)"
    />
    <label>Hasta <app-date-input [(ngModel)]="model" [disabled]="locked()" /></label>
  `,
})
class Host {
  readonly day = signal('');
  readonly min = signal('');
  readonly max = signal('');
  readonly locked = signal(false);
  readonly changes: string[] = [];
  model = '2026-11-01';
}

async function render() {
  const fixture = TestBed.createComponent(Host);
  await fixture.whenStable();
  const element = fixture.nativeElement as HTMLElement;
  const [first, second] = Array.from(element.querySelectorAll('app-date-input'));
  const field = (host: Element) => host.querySelector('.date-input-text') as HTMLInputElement;
  const picker = (host: Element) =>
    host.querySelector('.date-input-anchor input') as HTMLInputElement;
  const type = async (input: HTMLInputElement, text: string, inputType = 'insertText') => {
    input.value = text;
    input.setSelectionRange(text.length, text.length);
    input.dispatchEvent(new InputEvent('input', { inputType }));
    await fixture.whenStable();
  };
  return { fixture, host: fixture.componentInstance, first, second, field, picker, type };
}

describe('DateInput', () => {
  it('is a text field in dd/mm/aaaa, named, with the calendar one button away', async () => {
    const { first, field, picker } = await render();
    const input = field(first);
    expect(input.type).toBe('text');
    expect(input.placeholder).toBe('dd/mm/aaaa');
    expect(input.getAttribute('lang')).toBe('es-MX');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('aria-label')).toBe('Desde');
    expect(first.querySelector('.date-input-anchor')?.getAttribute('aria-hidden')).toBe('true');
    expect(picker(first).tabIndex).toBe(-1);
    expect(first.querySelector('.date-input-picker')?.getAttribute('aria-label')).toBe(
      'Elegir en el calendario: Desde',
    );
    expect(first.querySelector('svg[lucideCalendar]')).toBeNull();
  });

  it('puts the slashes in as the digits are typed and gives the day once it is whole', async () => {
    const { host, first, field, type } = await render();
    const input = field(first);
    await type(input, '28');
    expect(input.value).toBe('28/');
    await type(input, '28/11');
    expect(input.value).toBe('28/11/');
    expect(host.changes).toEqual([]);
    await type(input, '28/11/2026');
    expect(host.changes).toEqual(['2026-11-28']);
    expect(input.getAttribute('aria-invalid')).toBeNull();
    // Deleting never brings a slash back.
    await type(input, '28/1', 'deleteContentBackward');
    expect(input.value).toBe('28/1');
    expect(host.changes).toEqual(['2026-11-28', '']);
  });

  it('rewrites a valid day on leaving and marks a wrong or out-of-range one', async () => {
    const { host, first, field, type, fixture } = await render();
    const input = field(first);
    await type(input, '1/2/2026', 'insertFromPaste');
    expect(host.changes).toEqual(['2026-02-01']);
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(input.value).toBe('01/02/2026');

    await type(input, '31/02/2026');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    await type(input, '3/1', 'deleteContentBackward');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(input.getAttribute('aria-invalid')).toBe('true');

    host.min.set('2026-03-01');
    await type(input, '01/02/2026');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    host.min.set('');
    host.max.set('2026-01-31');
    await fixture.whenStable();
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('shows a day set from outside and the one the calendar picks', async () => {
    const { host, first, field, picker, fixture } = await render();
    host.day.set('2026-11-28');
    await fixture.whenStable();
    expect(field(first).value).toBe('28/11/2026');
    expect(picker(first).value).toBe('2026-11-28');

    picker(first).value = '2026-12-05';
    picker(first).dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(field(first).value).toBe('05/12/2026');
    expect(host.changes).toEqual(['2026-12-05']);
  });

  it('opens the browser calendar, or focuses the field where there is none', async () => {
    const { first, field, picker } = await render();
    const button = first.querySelector<HTMLButtonElement>('.date-input-picker')!;
    const showPicker = vi.fn();
    Object.defineProperty(picker(first), 'showPicker', { configurable: true, value: showPicker });
    button.click();
    expect(showPicker).toHaveBeenCalled();

    Object.defineProperty(picker(first), 'showPicker', {
      configurable: true,
      value: () => {
        throw new DOMException('no picker', 'NotSupportedError');
      },
    });
    button.click();
    expect(document.activeElement).toBe(field(first));
  });

  it('works with ngModel: the model in, the typed day out, touched and disabled', async () => {
    const { host, second, field, type, fixture } = await render();
    const input = field(second);
    expect(input.value).toBe('01/11/2026');
    expect(second.querySelector('.date-input-picker')?.getAttribute('aria-label')).toBe(
      'Elegir en el calendario',
    );
    await type(input, '15/11/2026');
    expect(host.model).toBe('2026-11-15');
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(second.classList).toContain('ng-touched');

    host.locked.set(true);
    await fixture.whenStable();
    expect(input.disabled).toBe(true);
    expect(second.querySelector<HTMLButtonElement>('.date-input-picker')!.disabled).toBe(true);
  });
});
