// Search box: magnifier, type="search" (iOS shows a Search key), and a clear button.
import type { Ref } from 'preact';
import { CloseIcon, SearchIcon } from './icons';

interface SearchFieldProps {
  /** Accessible name, e.g. "Search foods". */
  label: string;
  value: string;
  onValue: (value: string) => void;
  placeholder?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** Enter / the iOS Search key. */
  onSubmit?: () => void;
}

export function SearchField({
  label,
  value,
  onValue,
  placeholder,
  inputRef,
  onSubmit,
}: SearchFieldProps) {
  return (
    <form
      role="search"
      class="search-field"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
    >
      <SearchIcon class="search-icon" />
      <input
        ref={inputRef}
        class="search-input"
        type="search"
        aria-label={label}
        placeholder={placeholder}
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellcheck={false}
        value={value}
        onInput={(e) => onValue(e.currentTarget.value)}
      />
      {value && (
        <button
          type="button"
          class="icon-btn search-clear"
          aria-label="Clear search"
          onClick={(e) => {
            onValue('');
            // Keep typing: put focus back in the box.
            (e.currentTarget.parentElement?.querySelector('input') as HTMLInputElement)?.focus();
          }}
        >
          <CloseIcon />
        </button>
      )}
    </form>
  );
}
