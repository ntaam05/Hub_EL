/**
 * Returns midnight UTC Date representing the current calendar date in Asia/Ho_Chi_Minh (UTC+7),
 * compatible with SQL Server `@db.Date` columns (`daily_stats.date`, `assignedDate`, etc.).
 */
export function getVnTodayUtcDate(date: Date = new Date()): Date {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  const [y, m, d] = formatted.split("-").map(Number);
  if (!y || !m || !d) {
    const vnTime = new Date(date.toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
    return new Date(Date.UTC(vnTime.getFullYear(), vnTime.getMonth(), vnTime.getDate()));
  }
  return new Date(Date.UTC(y, m - 1, d));
}

/**
 * Returns the exact UTC instant corresponding to Monday 00:00:00 Asia/Ho_Chi_Minh (UTC+7)
 * of the week containing `date`.
 * Example: Monday 00:00 VN = Sunday 17:00 UTC.
 */
export function getVnMondayStartUtc(date: Date = new Date()): Date {
  const vnTodayUtc = getVnTodayUtcDate(date); // 00:00 UTC of VN calendar date
  const dayOfWeek = vnTodayUtc.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const daysSinceMonday = (dayOfWeek + 6) % 7; // Mon=0, Tue=1, ..., Sun=6
  const mondayVnCalendarMidnightUtc = Date.UTC(
    vnTodayUtc.getUTCFullYear(),
    vnTodayUtc.getUTCMonth(),
    vnTodayUtc.getUTCDate() - daysSinceMonday,
    0,
    0,
    0
  );
  // Shift -7h to convert 00:00 VN time to real UTC epoch
  return new Date(mondayVnCalendarMidnightUtc - 7 * 60 * 60 * 1000);
}

/**
 * Returns the exact UTC instant of the NEXT Monday 00:00:00 Asia/Ho_Chi_Minh (UTC+7).
 */
export function getNextVnMondayStartUtc(date: Date = new Date()): Date {
  const currentMonday = getVnMondayStartUtc(date);
  return new Date(currentMonday.getTime() + 7 * 24 * 60 * 60 * 1000);
}
