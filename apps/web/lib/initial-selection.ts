export function initialSelection<T extends string>(options: readonly T[], fallback: T, value: string|null): T {
  return options.find(option=>option===value)??fallback;
}
