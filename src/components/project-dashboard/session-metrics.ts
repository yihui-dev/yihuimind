type Row = { date: string } & Record<string, unknown>;
export type SessionLayering = {
  finalized_through: string | null;
  provisional_through: string | null;
};

const FIELDS = [
  'sessions',
  'engaged_sessions',
  'bounced_sessions',
  'avg_session_duration_ms',
  'avg_active_duration_ms',
];
const numeric = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Require every expected UTC day for each measure; sparse rows are not a period total. */
export function summarizeSessionWindow(rows: readonly Row[], dates: readonly string[]) {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const selected = dates.map((date) => byDate.get(date));
  const complete = (...fields: string[]) =>
    selected.length > 0 &&
    selected.every((row) => row && fields.every((field) => numeric(row[field])));
  const total = (field: string) =>
    selected.reduce((value, row) => value + (row![field] as number), 0);
  const sessions = complete('sessions') ? total('sessions') : null;
  const rate = (field: string) =>
    complete('sessions', field) && sessions ? (total(field) / sessions) * 100 : null;
  const active = complete('sessions', 'avg_active_duration_ms')
    ? sessions
      ? selected.reduce(
          (value, row) =>
            value + (row!.sessions as number) * (row!.avg_active_duration_ms as number),
          0,
        ) / sessions
      : 0
    : null;
  const completeDays = selected.filter(
    (row) => row && FIELDS.every((field) => numeric(row[field])),
  ).length;
  return {
    sessions,
    engagedRate: rate('engaged_sessions'),
    bounceRate: rate('bounced_sessions'),
    avgActiveDurationMs: active,
    completeDays,
    expectedDays: dates.length,
  };
}

/** Provisional values are valid revisable facts, distinct from an absent day's facts. */
export function sessionLayeringNote(
  layering: SessionLayering | undefined,
  end: string,
): string | null {
  if (!layering) return null;
  const finalized = Date.parse(layering.finalized_through ?? '');
  const provisional = Date.parse(layering.provisional_through ?? '');
  const endExclusive = Date.parse(`${end}T00:00:00Z`) + 86400000;
  if (![finalized, provisional, endExclusive].every(Number.isFinite) || finalized > provisional)
    return null;
  if (finalized >= endExclusive) return '当前区间会话已最终确认。';
  const watermark = new Date(finalized).toISOString().replace('T', ' ').slice(0, 16);
  return `会话快照最终确认至 ${watermark} UTC；此后的已有数据为暂定数据（provisional），会随迟到事件修订。`;
}
