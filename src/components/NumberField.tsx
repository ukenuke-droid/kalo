// Labeled number input. It's a text input with `inputmode`, not type="number": iOS shows the right
// keypad, and the raw text survives for friendly validation (parse with lib/validation.ts).
import type { Ref } from 'preact';
import { useId } from 'preact/hooks';

export interface NumberFieldProps {
  label: string;
  value: string;
  onValue: (value: string) => void;
  /** 'numeric' = digits only (calories); 'decimal' = digits and a decimal point (servings). */
  inputMode?: 'numeric' | 'decimal';
  /** Unit shown inside the field, e.g. "cal". */
  suffix?: string;
  placeholder?: string;
  /** Inline error under the field (also marks the input invalid). */
  error?: string | null;
  hint?: string;
  /** Large type, for the main field of a form. */
  large?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  name?: string;
}

export function NumberField({
  label,
  value,
  onValue,
  inputMode = 'numeric',
  suffix,
  placeholder,
  error,
  hint,
  large,
  inputRef,
  name,
}: NumberFieldProps) {
  const id = useId();
  const describedBy = [error ? `${id}-error` : '', hint ? `${id}-hint` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div class={`field${large ? ' field-lg' : ''}`}>
      <label class="field-label" for={id}>
        {label}
      </label>
      <div class="field-control">
        <input
          ref={inputRef}
          id={id}
          name={name}
          class="field-input"
          type="text"
          inputMode={inputMode}
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="off"
          spellcheck={false}
          placeholder={placeholder}
          value={value}
          onInput={(e) => onValue(e.currentTarget.value)}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy || undefined}
        />
        {suffix && (
          <span class="field-suffix" aria-hidden="true">
            {suffix}
          </span>
        )}
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} class="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} class="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
