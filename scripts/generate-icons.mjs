// Генерация иконок PWA из векторного описания. Запуск: npm run icons
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const iconsDir = path.join(publicDir, 'icons');

const SCORES = [0.86, 0.55, 0.7, 0.48, 0.92, 0.62, 0.78, 0.6];

function polar(cx, cy, r, index) {
  const angle = ((-90 + index * 45) * Math.PI) / 180;
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

function pointsStr(points) {
  return points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

function glyph(cx, cy, r) {
  const rings = [0.34, 0.67, 1].map((k) => {
    const pts = Array.from({ length: 8 }, (_, i) => polar(cx, cy, r * k, i));
    return `<polygon points="${pointsStr(pts)}" fill="none" stroke="#ffffff" stroke-opacity="${k === 1 ? 0.62 : 0.3}" stroke-width="${k === 1 ? 3.5 : 2.2}" stroke-linejoin="round"/>`;
  });

  const spokes = Array.from({ length: 8 }, (_, i) => {
    const [x, y] = polar(cx, cy, r, i);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#ffffff" stroke-opacity="0.32" stroke-width="2.2"/>`;
  });

  const dataPts = SCORES.map((s, i) => polar(cx, cy, r * s, i));
  const dots = dataPts
    .map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r * 0.032).toFixed(1)}" fill="#ffffff"/>`)
    .join('');

  return `
    <g>
      ${spokes.join('\n      ')}
      ${rings.join('\n      ')}
      <polygon points="${pointsStr(dataPts)}" fill="#ffffff" fill-opacity="0.95" stroke="#ffffff" stroke-width="${(r * 0.02).toFixed(1)}" stroke-linejoin="round"/>
      ${dots}
    </g>`;
}

function svg({ size = 512, rounded = true, glyphRadius = 150 } = {}) {
  const corner = rounded ? size * 0.235 : 0;
  const c = size / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1B8F6B"/>
      <stop offset="1" stop-color="#0C5F49"/>
    </linearGradient>
    <clipPath id="clip"><rect width="${size}" height="${size}" rx="${corner}" ry="${corner}"/></clipPath>
  </defs>
  <g clip-path="url(#clip)">
    <rect width="${size}" height="${size}" fill="url(#bg)"/>
    <circle cx="${c}" cy="${c}" r="${glyphRadius * 1.62}" fill="#ffffff" fill-opacity="0.05"/>
    ${glyph(c, c, glyphRadius)}
  </g>
</svg>`;
}

await mkdir(iconsDir, { recursive: true });

// favicon.svg — скруглённая иконка
const faviconSvg = svg({ size: 512, rounded: true, glyphRadius: 160 });
await writeFile(path.join(publicDir, 'favicon.svg'), faviconSvg, 'utf8');

// PNG-иконки
const targets = [
  { file: 'icons/icon-192.png', size: 192, rounded: true, glyphRadius: 160 },
  { file: 'icons/icon-512.png', size: 512, rounded: true, glyphRadius: 160 },
  // maskable: фон на весь квадрат, глиф в безопасной зоне (центральные ~80%)
  { file: 'icons/icon-maskable-512.png', size: 512, rounded: false, glyphRadius: 118 },
  // apple-touch-icon: квадрат без прозрачности, скругление делает iOS
  { file: 'apple-touch-icon.png', size: 180, rounded: false, glyphRadius: 60 },
];

for (const t of targets) {
  const src = svg({ size: t.size, rounded: t.rounded, glyphRadius: t.glyphRadius });
  const out = path.join(publicDir, t.file);
  await sharp(Buffer.from(src)).png().toFile(out);
  console.log('written', path.relative(root, out));
}

console.log('icons done');
