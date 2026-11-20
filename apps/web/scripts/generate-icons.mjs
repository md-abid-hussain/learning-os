// Renders the PNG icons the web app manifest needs from public/icon.svg (the existing mark). Run: pnpm --filter @learning-os/web icons
// The output is committed, so a normal build does not need this. The maskable icon is full-bleed with the mark inside the 80% safe zone.
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const publicDir = new URL("../public/", import.meta.url);
const svg = readFileSync(new URL("icon.svg", publicDir), "utf8").trim();
const BRAND = "#2f4fd8";

function render(source, size) {
  return new Resvg(source, { fitTo: { mode: "width", value: size } }).render().asPng();
}

// Strip the rounded background so the mark can sit on a full-bleed square.
const mark = svg.replace(/<rect width="64" height="64"[^>]*\/>/, "").replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${BRAND}"/><g transform="translate(9.6 9.6) scale(0.7)">${mark}</g></svg>`;

const files = { "icon-192.png": render(svg, 192), "icon-512.png": render(svg, 512), "icon-maskable-512.png": render(maskable, 512), "apple-touch-icon.png": render(maskable, 180) };
for (const [name, data] of Object.entries(files)) writeFileSync(fileURLToPath(new URL(name, publicDir)), data);
console.log(`Wrote ${Object.keys(files).join(", ")}`);
