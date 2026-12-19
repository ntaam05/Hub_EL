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
