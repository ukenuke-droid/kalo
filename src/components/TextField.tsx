import type { Ref } from 'preact';
import { useId } from 'preact/hooks';

export interface TextFieldProps {
  label: string;
  value: string;
  onValue: (value: string) => void;
  placeholder?: string;
  error?: string | null;
  maxLength?: number;
  inputRef?: Ref<HTMLInputElement>;
  name?: string;
  onBlur?: () => void;
}

/** Labeled single-line text input, styled like NumberField. */
export function TextField({
  label,
  value,
  onValue,
  placeholder,
  error,
  maxLength = 120,
  inputRef,
  name,
  onBlur,
}: TextFieldProps) {
  const id = useId();
  return (
    <div class="field">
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
          enterKeyHint="done"
          autoComplete="off"
          autoCapitalize="sentences"
          placeholder={placeholder}
          maxLength={maxLength}
          value={value}
          onInput={(e) => onValue(e.currentTarget.value)}
          onBlur={onBlur}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
      </div>
      {error && (
        <p id={`${id}-error`} class="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
