// TR/EN number, percent and currency recognition and formatting. Pure module.
// Step 3 adds display helpers for counts and file sizes; parsing comes in step 4.

const integer = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

// 5041 -> "5.041"
export function formatCount(n) {
  return integer.format(n);
}

// 1536 -> "1,5 KB" (binary units, tr-TR decimal comma)
export function formatBytes(bytes) {
  const units = ['bayt', 'KB', 'MB', 'GB'];
  let value = Math.max(0, Number(bytes) || 0);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? integer.format(value) : oneDecimal.format(value)} ${units[unit]}`;
}
