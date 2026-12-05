// A panel that temporarily replaces a sheet's main content (the Add sheet's Adjust / New food /
// Copy, the recipe editor's ingredient pickers): a back button, a title, and its content.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { ChevronLeftIcon } from './icons';

export function SubPanel({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: ComponentChildren;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Move focus into the panel (unless a field in it already took focus) so keyboard and
  // screen-reader users land on it.
  useEffect(() => {
    if (!panelRef.current?.contains(document.activeElement)) {
      headingRef.current?.focus({ preventScroll: true });
    }
  }, []);
  return (
    <div class="sub-panel" ref={panelRef}>
      <div class="sub-panel-header">
        <button type="button" class="icon-btn" aria-label="Back" onClick={onBack}>
          <ChevronLeftIcon />
        </button>
        <h3 ref={headingRef} class="sub-panel-title" tabIndex={-1}>
          {title}
        </h3>
      </div>
      {children}
    </div>
  );
}
