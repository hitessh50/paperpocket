// Generates PWA icons from an inline SVG. Run: node scripts/gen-icons.mjs
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";

const glyph = (scale = 1) => {
  // An open book with a ribbon bookmark, centred in a 512 box.
  const s = scale;
  const t = (v) => 256 + (v - 256) * s;
  return `
  <g fill="none" stroke="#f3faf5" stroke-width="${22 * s}" stroke-linecap="round" stroke-linejoin="round">
    <path d="M${t(256)} ${t(170)} C ${t(214)} ${t(140)} ${t(160)} ${t(132)} ${t(112)} ${t(140)} L ${t(112)} ${t(360)} C ${t(160)} ${t(352)} ${t(214)} ${t(360)} ${t(256)} ${t(390)} Z"/>
    <path d="M${t(256)} ${t(170)} C ${t(298)} ${t(140)} ${t(352)} ${t(132)} ${t(400)} ${t(140)} L ${t(400)} ${t(360)} C ${t(352)} ${t(352)} ${t(298)} ${t(360)} ${t(256)} ${t(390)} Z"/>
  </g>
  <path d="M${t(330)} ${t(142)} L ${t(330)} ${t(238)} L ${t(352)} ${t(218)} L ${t(374)} ${t(238)} L ${t(374)} ${t(138)}" fill="#9fdcb6"/>`;
};

const svg = ({ rounded = true, scale = 1 } = {}) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" ${rounded ? 'rx="112"' : ""} fill="#2d6a4f"/>
  ${glyph(scale)}
</svg>`);

mkdirSync("public/icons", { recursive: true });
const out = [
  ["public/icons/icon-192.png", 192, svg()],
  ["public/icons/icon-512.png", 512, svg()],
  ["public/icons/maskable-512.png", 512, svg({ rounded: false, scale: 0.78 })],
  ["public/icons/apple-touch-icon.png", 180, svg({ rounded: false, scale: 0.85 })],
];
for (const [file, size, src] of out) await sharp(src).resize(size, size).png().toFile(file);
writeFileSync("public/icons/icon.svg", svg());
await sharp(svg()).resize(48, 48).png().toFile("public/icons/favicon-48.png");
console.log("icons written");
