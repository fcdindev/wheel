import { useMemo } from 'react';

export interface RadarChartItem {
  name: string;
  score: number | null;
}

interface RadarChartProps {
  /** 8 значений по порядку сфер (order 0..7). */
  items: RadarChartItem[];
  /** Значения предыдущей версии (тот же порядок); пунктирный контур без заливки. */
  previous?: { score: number | null }[] | null;
}

// Геометрия: viewBox 440×380. Подписи сфер живут снаружи восьмиугольника:
// сбоку остаётся ~110 ед. под текст (при переносе по 12 символам хватает с запасом),
// сверху/снизу — до 5 строк (4 строки имени + оценка).
const WIDTH = 440;
const HEIGHT = 380;
const CX = 220;
const CY = 190;
const R = 96;
const LABEL_OFFSET = 14;
const AXIS_COUNT = 8;
const RING_VALUES = [2, 4, 6, 8, 10] as const;
const LINE_HEIGHT = 13;
const NAME_FONT = 11.5;
/** Консервативная оценка ширины символа (в долях кегля) для подгонки под бюджет. */
const CHAR_WIDTH_FACTOR = 0.68;
const NAME_WRAP_CHARS = 12;
const NAME_MAX_LINES = 4;

function axisAngle(index: number): number {
  return -Math.PI / 2 + (index * 2 * Math.PI) / AXIS_COUNT;
}

function pointAt(index: number, value: number): [number, number] {
  const r = (value / 10) * R;
  const angle = axisAngle(index);
  return [CX + r * Math.cos(angle), CY + r * Math.sin(angle)];
}

function polygonPoints(values: Array<number | null>): string {
  return values
    .map((value, index) => pointAt(index, value ?? 0))
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
}

function truncate(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

/**
 * Перенос названия: максимум NAME_MAX_LINES строк по NAME_WRAP_CHARS;
 * длинные слова режутся жёстко, всё, что не влезло, — в последнюю строку с многоточием.
 */
function wrapName(name: string): string[] {
  const words = name.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const wordRaw of words) {
    let word = wordRaw;
    while (word.length > NAME_WRAP_CHARS) {
      if (current) {
        lines.push(current);
        current = '';
      }
      lines.push(word.slice(0, NAME_WRAP_CHARS));
      word = word.slice(NAME_WRAP_CHARS);
    }
    const candidate = current ? `${current} ${word}` : word;
    if (!current || candidate.length <= NAME_WRAP_CHARS) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length === 0) lines.push(name);
  if (lines.length > NAME_MAX_LINES) {
    const tail = lines.slice(NAME_MAX_LINES - 1).join(' ');
    lines.splice(NAME_MAX_LINES - 1, lines.length - NAME_MAX_LINES + 1, truncate(tail, NAME_WRAP_CHARS));
  }
  return lines;
}

/** Обрезка строки под горизонтальный бюджет оси (в единицах viewBox). */
function fitLine(line: string, budget: number): string {
  const maxChars = Math.floor(budget / (NAME_FONT * CHAR_WIDTH_FACTOR));
  return truncate(line, Math.max(1, maxChars));
}

export function RadarChart({ items, previous = null }: RadarChartProps) {
  const rings = useMemo(
    () =>
      RING_VALUES.map((value) => ({
        value,
        points: Array.from({ length: AXIS_COUNT }, (_, i) => pointAt(i, value))
          .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
          .join(' '),
      })),
    [],
  );

  const labels = useMemo(
    () =>
      items.map((item, index) => {
        const angle = axisAngle(index);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const lx = CX + (R + LABEL_OFFSET) * cos;
        const ly = CY + (R + LABEL_OFFSET) * sin;
        const nameLines = wrapName(item.name);
        const scoreLine = item.score === null ? '—' : String(item.score);

        let anchor: 'start' | 'middle' | 'end';
        let firstBaseline: number;
        // Порядок строк: на нижней оси оценка — первой (ближе к графику).
        const ordered: Array<{ text: string; score: boolean }> = [];

        if (Math.abs(cos) < 0.35) {
          anchor = 'middle';
          if (sin < 0) {
            // верх: блок над точкой, последняя строка ближе к графику
            firstBaseline = ly - 8 - (nameLines.length) * LINE_HEIGHT;
            ordered.push(...nameLines.map((text) => ({ text, score: false })), { text: scoreLine, score: true });
          } else {
            // низ: блок под точкой, первая строка ближе к графику
            firstBaseline = ly + 16;
            ordered.push({ text: scoreLine, score: true }, ...nameLines.map((text) => ({ text, score: false })));
          }
        } else {
          anchor = cos > 0 ? 'start' : 'end';
          const total = nameLines.length + 1;
          firstBaseline = ly + 4 - ((total - 1) * LINE_HEIGHT) / 2;
          ordered.push(...nameLines.map((text) => ({ text, score: false })), { text: scoreLine, score: true });
        }

        // Горизонтальный бюджет: сколько места от точки привязки до края viewBox (с запасом 6).
        const budget =
          anchor === 'middle'
            ? CX - 6
            : anchor === 'start'
              ? WIDTH - lx - 6
              : lx - 6;

        return {
          x: lx,
          anchor,
          firstBaseline,
          lines: ordered.map((line) => ({
            ...line,
            text: line.score ? line.text : fitLine(line.text, budget),
          })),
        };
      }),
    [items],
  );

  const currentDesc = items
    .map((item) => `${item.name} — ${item.score === null ? 'нет оценки' : item.score}`)
    .join('; ');
  const previousDesc =
    previous && previous.length > 0
      ? previous
          .map(
            (item, index) =>
              `${items[index]?.name ?? ''} — ${item.score === null ? 'нет оценки' : item.score}`,
          )
          .join('; ')
      : null;
  const label = `Колесо баланса: ${currentDesc}${
    previousDesc ? `. Пунктиром показана предыдущая версия: ${previousDesc}` : ''
  }`;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={label}
      className="radar-chart"
    >
      <title>{label}</title>
      {rings.map((ring) => (
        <polygon
          key={ring.value}
          points={ring.points}
          fill="none"
          stroke="var(--border)"
          strokeWidth="1"
        />
      ))}
      {items.map((_, index) => {
        const [x, y] = pointAt(index, 10);
        return (
          <line
            key={index}
            x1={CX}
            y1={CY}
            x2={x}
            y2={y}
            stroke="var(--border)"
            strokeWidth="1"
          />
        );
      })}
      {RING_VALUES.map((value) => (
        <text
          key={`scale-${value}`}
          x={CX + 5}
          y={CY - (value / 10) * R + 3}
          fontSize="9"
          fill="var(--muted)"
          opacity="0.8"
        >
          {value}
        </text>
      ))}
      {previous && (
        <polygon
          points={polygonPoints(previous.map((item) => item.score))}
          fill="none"
          stroke="var(--muted)"
          strokeWidth="1.8"
          strokeDasharray="6 5"
          strokeLinejoin="round"
        />
      )}
      <polygon
        points={polygonPoints(items.map((item) => item.score))}
        fill="var(--accent)"
        fillOpacity="0.16"
        stroke="var(--accent)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {items.map((item, index) => {
        const [x, y] = pointAt(index, item.score ?? 0);
        return <circle key={`dot-${index}`} cx={x} cy={y} r="3.6" fill="var(--accent)" />;
      })}
      {labels.map((labelItem, index) => (
        <text
          key={`label-${index}`}
          x={labelItem.x}
          y={labelItem.firstBaseline}
          textAnchor={labelItem.anchor}
          fontSize={NAME_FONT}
          fill="var(--ink)"
        >
          {labelItem.lines.map((line, lineIndex) => (
            <tspan
              key={lineIndex}
              x={labelItem.x}
              dy={lineIndex === 0 ? 0 : LINE_HEIGHT}
              fontWeight={line.score ? 700 : 400}
              fill={line.score ? 'var(--accent)' : 'var(--ink)'}
            >
              {line.text}
            </tspan>
          ))}
        </text>
      ))}
    </svg>
  );
}
