import type { ComponentChildren } from 'preact';

interface ScreenProps {
  title: string;
  /** Optional controls on the right of the title (e.g. a button). */
  actions?: ComponentChildren;
  children?: ComponentChildren;
}

/** Standard screen layout: safe-area padding, a large title, then content. */
export function Screen({ title, actions, children }: ScreenProps) {
  return (
    <main class="screen">
      <header class="screen-header">
        {/* tabIndex -1 so the shell can move focus here on tab change (screen readers). */}
        <h1 class="screen-title" tabIndex={-1}>
          {title}
        </h1>
        {actions}
      </header>
      {children}
    </main>
  );
}

interface PlaceholderProps {
  icon: ComponentChildren;
  title: string;
  children: ComponentChildren;
}

/** Calm "coming soon" card used by screens that aren't built yet. */
export function Placeholder({ icon, title, children }: PlaceholderProps) {
  return (
    <section class="card placeholder">
      <div class="placeholder-icon">{icon}</div>
      <h2 class="placeholder-title">{title}</h2>
      <p class="placeholder-text">{children}</p>
    </section>
  );
}
