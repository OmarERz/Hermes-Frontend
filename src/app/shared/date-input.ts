import {
  booleanAttribute,
  Component,
  computed,
  effect,
  ElementRef,
  forwardRef,
  input,
  model,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { LucideCalendar, LucideCalendarDays } from '@lucide/angular';

/** A `YYYY-MM-DD` day as the field shows it: dd/mm/aaaa ('' for anything else). */
export function formatDayInput(day: string | null | undefined): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '');
  return parts ? `${parts[3]}/${parts[2]}/${parts[1]}` : '';
}

/**
 * What the person typed, as a `YYYY-MM-DD` day: dd/mm/aaaa (a one-digit day or month, and /, - or . between them, are
 * fine), the eight digits alone (28112026) or a pasted ISO day (2026-11-28). '' when it is not a real calendar day.
 */
export function parseDayInput(text: string): string {
  const value = text.trim();
  let parts =
    /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(value);
  let day: number;
  let month: number;
  let year: number;
  if (parts) {
    [day, month, year] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  } else {
    parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!parts) return '';
    [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1000 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * A day field that always reads dd/mm/aaaa (F19.11). The native `<input type="date">` takes its format from the
 * browser's language, not from the page (mm/dd/yyyy in an English Chrome, even with lang="es-MX"), so this is a text
 * field the app formats itself, with the browser's calendar one button away. Its value is the same `YYYY-MM-DD` day
 * the native field gave ('' while it is empty or does not hold a real day), through `ngModel` or `[day]`/`(dayChange)`.
 * - Typing: the slashes go in as the digits are typed (a slash typed right after one of them is not doubled); on
 *   leaving, a valid day is rewritten as dd/mm/aaaa.
 * - A complete text that is not a day, or a day outside `min`–`max`, is marked aria-invalid and explained in a visible
 *   message under the field, which says when the filter is not applied (the value is then '').
 * - The calendar button opens the native picker (showPicker) of a hidden date field under the text field; where the
 *   browser has no picker, it focuses the text field.
 * - With `control`, the box is the shared `.control` of src/styles/forms.css, with its leading calendar icon;
 *   without it, the text field takes the page's own input rules.
 */
let nextId = 0;
@Component({
  selector: 'app-date-input',
  imports: [LucideCalendar, LucideCalendarDays],
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DateInput), multi: true },
  ],
  host: { class: 'date-input' },
  template: `
    <span class="date-input-box" [class.control]="control()">
      @if (control()) {
        <svg lucideCalendar aria-hidden="true"></svg>
      }
      <input
        #field
        type="text"
        class="date-input-text"
        lang="es-MX"
        inputmode="numeric"
        autocomplete="off"
        maxlength="10"
        placeholder="dd/mm/aaaa"
        [attr.aria-label]="label() || null"
        [attr.aria-invalid]="invalid() || null"
        [attr.aria-describedby]="problem() ? errorId : null"
        [value]="text()"
        [disabled]="disabled()"
        (input)="typed($event)"
        (blur)="leave()"
      />
      <span class="date-input-anchor" aria-hidden="true"
        ><input
          #picker
          type="date"
          tabindex="-1"
          [value]="day()"
          [attr.min]="min() || null"
          [attr.max]="max() || null"
          [disabled]="disabled()"
          (change)="picked(picker.value)"
      /></span>
      <button
        type="button"
        class="date-input-picker"
        [attr.aria-label]="pickerLabel()"
        [disabled]="disabled()"
        (click)="openPicker()"
      >
        <svg lucideCalendarDays aria-hidden="true"></svg>
      </button>
    </span>
    @if (problem(); as message) {
      <span class="date-input-error" role="alert" [id]="errorId">{{ message }}</span>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--space-1);
      min-width: 0;
    }
    .date-input-box {
      position: relative;
      display: flex;
      align-items: center;
      min-width: 0;
    }
    /* Room on the right for the calendar button (its icon and the steps around it, as the leading icon). */
    :host .date-input-text {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      padding-right: calc(var(--control-pad-x) + var(--icon-sm) + var(--space-3));
      font-variant-numeric: tabular-nums;
    }
    :host .date-input-text[aria-invalid='true'] {
      border-color: var(--danger-text);
    }
    .date-input-error {
      color: var(--danger-text);
      font-size: var(--text-xs);
      font-weight: var(--weight-semibold);
      line-height: var(--leading-snug);
    }
    /* Under the text field, where the picker opens; never seen, never reached with Tab. */
    .date-input-anchor {
      position: absolute;
      inset: 0;
      overflow: hidden;
      opacity: 0;
      pointer-events: none;
    }
    .date-input-anchor input {
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .date-input-picker {
      position: absolute;
      top: 50%;
      right: var(--space-1);
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--accent-violet);
      cursor: pointer;
      transform: translateY(-50%);
    }
    .date-input-picker svg {
      width: var(--icon-sm);
      height: var(--icon-sm);
      stroke-width: 1.9;
    }
    .date-input-picker:disabled {
      color: var(--text-muted);
      cursor: not-allowed;
    }
  `,
})
export class DateInput implements ControlValueAccessor {
  /** The day, `YYYY-MM-DD`, or '' when the field is empty or does not hold a real day. */
  readonly day = model('');
  /** Earliest and latest days (`YYYY-MM-DD`): the picker keeps to them and a day outside is marked invalid. */
  readonly min = input<string | null | undefined>('');
  readonly max = input<string | null | undefined>('');
  /** Accessible name of the field when no visible label names it; it also names the calendar button. */
  readonly label = input('');
  /** Drawn as the shared `.control` box, with its leading calendar icon. */
  readonly control = input(false, { transform: booleanAttribute });
  readonly errorId = `date-input-error-${++nextId}`;

  /** What the field shows. */
  readonly text = signal('');
  readonly disabled = signal(false);
  /** The person left the field (a complete but wrong text is then marked at once). */
  private readonly left = signal(false);

  /** What is wrong with the text, in a visible message, or null while it is fine (or still being typed). */
  readonly problem = computed(() => {
    const text = this.text().trim();
    if (!text) return null;
    const day = parseDayInput(text);
    if (!day) {
      return text.length >= 10 || this.left()
        ? 'No es una fecha válida (dd/mm/aaaa): este filtro no se aplica.'
        : null;
    }
    const min = this.min();
    const max = this.max();
    if (min && day < min) return `Debe ser el ${formatDayInput(min)} o después.`;
    if (max && day > max) return `Debe ser el ${formatDayInput(max)} o antes.`;
    return null;
  });
  readonly invalid = computed(() => this.problem() !== null);
  readonly pickerLabel = computed(() =>
    this.label() ? `Elegir en el calendario: ${this.label()}` : 'Elegir en el calendario',
  );

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly picker = viewChild.required<ElementRef<HTMLInputElement>>('picker');
  private onChange: (day: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  constructor() {
    // A day set from outside is shown as dd/mm/aaaa, unless the text already says that day (the person is typing).
    effect(() => {
      const day = this.day();
      untracked(() => {
        if (parseDayInput(this.text()) !== day) this.text.set(formatDayInput(day));
      });
    });
  }

  typed(event: Event): void {
    const field = event.target as HTMLInputElement;
    let text = field.value;
    const adding = (event as InputEvent).inputType?.startsWith('insert') ?? false;
    if (adding && field.selectionStart === text.length) {
      // A separator typed right after the slash the field put in is not doubled; two digits get their slash.
      if (/\/[/.-]$/.test(text)) text = text.slice(0, -1);
      else if (/^\d{2}(\/\d{2})?$/.test(text)) text += '/';
      field.value = text;
    }
    this.left.set(false);
    this.text.set(text);
    this.commit(parseDayInput(text));
  }

  leave(): void {
    this.left.set(true);
    const day = parseDayInput(this.text());
    if (day) this.text.set(formatDayInput(day));
    this.onTouched();
  }

  picked(day: string): void {
    this.left.set(false);
    this.text.set(formatDayInput(day));
    this.commit(parseDayInput(day));
    this.onTouched();
  }

  openPicker(): void {
    try {
      this.picker().nativeElement.showPicker();
    } catch {
      this.field().nativeElement.focus();
    }
  }

  private commit(day: string): void {
    if (day === this.day()) return;
    this.day.set(day);
    this.onChange(day);
  }

  writeValue(day: string | null | undefined): void {
    this.day.set(day ?? '');
  }

  registerOnChange(fn: (day: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }
}
