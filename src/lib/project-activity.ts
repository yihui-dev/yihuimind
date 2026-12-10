const dayInMilliseconds = 24 * 60 * 60 * 1000;

/**
 * 解析项目卡片的 updatedAt：支持绝对日期（YYYY-MM-DD，按当日 23:59:59 +08:00 计）
 * 和相对时间（N 分钟/小时/天/周/个月前，相对 now 回推）。无法解析返回 undefined。
 * 供服务端（首页 page.tsx）和客户端（home-projects）共用，不得放进 'use client' 文件。
 */
export function parseProjectUpdatedAt(value: string, now: number) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?Z)?$/i.exec(value);
  if (dateMatch) {
    const [, year, month, day] = dateMatch;
    return Date.parse(`${year}-${month}-${day}T23:59:59.999+08:00`);
  }

  const relativeMatch = /^(\d+)\s*(分钟|小时|天|周|个月)前$/.exec(value);
  if (!relativeMatch) {
    const parsedIso = Date.parse(value);
    return Number.isFinite(parsedIso) ? parsedIso : undefined;
  }

  const amount = Number(relativeMatch[1]);
  const unit = relativeMatch[2];
  const unitMilliseconds = {
    分钟: 60 * 1000,
    小时: 60 * 60 * 1000,
    天: dayInMilliseconds,
    周: 7 * dayInMilliseconds,
    个月: 30 * dayInMilliseconds,
  }[unit];

  if (unitMilliseconds === undefined) return undefined;

  return now - amount * unitMilliseconds;
}
