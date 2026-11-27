/**
 * Colour tokens from docs/redesign/design-direction.md §3, as data so a test can check contrast.
 * index.css repeats these values as CSS variables; tokens.test.ts fails if the two drift apart.
 */
export const light = {
  paper: "#F5F6F8",
  surface: "#FFFFFF",
  surface2: "#ECEEF2",
  ink: "#161A2B",
  ink2: "#535B70",
  line: "#DEE1E8",
  mark: "#FFE45C",
  markSoft: "#FFF5BF",
  device: "#0F766E",
  deviceSoft: "#D9F2EE",
  cloud: "#4338CA",
  cloudSoft: "#E4E6FB",
  success: "#15803D",
  warn: "#B45309",
  danger: "#B42318",
} as const;

export const dark = {
  paper: "#0E1018",
  surface: "#161926",
  surface2: "#1F2333",
  ink: "#E9EBF2",
  ink2: "#A3A9BC",
  line: "#2B3044",
  mark: "#F2D64B",
  markSoft: "#3A3417",
  device: "#2DD4BF",
  deviceSoft: "#0F2E2B",
  cloud: "#A5B4FC",
  cloudSoft: "#1E2250",
  success: "#4ADE80",
  warn: "#FBBF24",
  danger: "#F87171",
} as const;

export type TokenSet = Record<keyof typeof light, string>;

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG 2.1 contrast ratio between two #RRGGBB colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The text-on-background pairs the app uses. Every one must reach 4.5:1. */
export const textPairs: ReadonlyArray<readonly [fg: keyof TokenSet, bg: keyof TokenSet]> = [
  ["ink", "paper"], ["ink", "surface"], ["ink", "surface2"],
  ["ink2", "paper"], ["ink2", "surface"], ["ink2", "surface2"],
  ["device", "deviceSoft"], ["device", "surface"], ["device", "paper"],
  ["cloud", "cloudSoft"], ["cloud", "surface"], ["cloud", "paper"],
  ["success", "surface"], ["warn", "surface"], ["danger", "surface"],
];

/** The highlighter is a fill under fixed dark ink (light and dark themes alike), never a text colour. */
export const MARK_INK = "#161A2B";
