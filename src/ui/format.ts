const dateTimeFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** «14 января 2027 г., 21:05» */
export function formatDateTime(ms: number): string {
  return dateTimeFormat.format(ms);
}

/** Средний балл: одна цифра после десятичной запятой. */
export function formatAverage(value: number): string {
  return value.toFixed(1).replace('.', ',');
}

/**
 * Число со знаком: «+0,5», «−0,3», «0» (обычный ноль — без знака).
 * fractionDigits: 1 для средних, 0 для целых дельт оценок.
 */
export function formatSigned(value: number, fractionDigits = 1): string {
  if (Math.round(value * 10 ** fractionDigits) === 0) return '0';
  const abs = Math.abs(value).toFixed(fractionDigits).replace('.', ',');
  return value > 0 ? `+${abs}` : `\u2212${abs}`;
}

/** Класс цвета дельты: рост — акцент, падение — опасность, ноль — приглушённый. */
export function deltaClass(value: number | null): string {
  if (value === null || Math.round(value * 10 ** 1) === 0) return 'zero';
  return value > 0 ? 'pos' : 'neg';
}
