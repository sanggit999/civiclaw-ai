const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** Đổi số giây gateway đã chạy thành chữ dễ đọc, làm tròn xuống */
export function formatUptime(seconds: number): string {
  if (seconds < SECONDS_PER_MINUTE) return `${Math.floor(seconds)} giây`;

  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  if (minutes < MINUTES_PER_HOUR) return `${minutes} phút`;

  return `${Math.floor(minutes / MINUTES_PER_HOUR)} giờ ${minutes % MINUTES_PER_HOUR} phút`;
}
