/** Read the module shortcut only when a page opens. Ignore unknown options. */
export function initialSelection<T extends string>(options: readonly T[], fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  const selected = new URLSearchParams(window.location.search).get('view');
  return options.find(option => option === selected) ?? fallback;
}
