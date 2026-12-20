export const BUILTIN_REPORT_CODES = [
  'orbe.platform.summary',
  'orbe.partners.overview',
  'orbe.queues.health'
] as const;

export type BuiltinReportCode = typeof BUILTIN_REPORT_CODES[number];

export function isBuiltinReportCode(code: string): code is BuiltinReportCode {
  return (BUILTIN_REPORT_CODES as readonly string[]).includes(code);
}

export function buildReportPayload(code: BuiltinReportCode, data: unknown, generatedAt: string) {
  return {
    schemaVersion: 1,
    reportCode: code,
    generatedAt,
    data
  };
}

export function retryDelaySeconds(attempt: number): number {
  const safeAttempt = Math.max(1, Math.min(Math.trunc(attempt) || 1, 8));
  return Math.min(3600, 15 * (2 ** (safeAttempt - 1)));
}
