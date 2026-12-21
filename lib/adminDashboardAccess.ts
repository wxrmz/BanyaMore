import type { AdminDashboard } from './dashboardTypes';

export type CopyTextsOnlyDashboard = Pick<AdminDashboard, 'ok' | 'date' | 'range' | 'copyText' | 'generatedAt'>;

export function stripToCopyTexts(dashboard: AdminDashboard): CopyTextsOnlyDashboard {
  return {
    ok: dashboard.ok,
    date: dashboard.date,
    range: dashboard.range,
    copyText: dashboard.copyText,
    generatedAt: dashboard.generatedAt,
  };
}
