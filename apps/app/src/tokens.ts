/**
 * Colour tokens from docs/redesign/design-approved.md §1, as data so a test can check contrast.
 * index.css repeats these values as CSS variables; tokens.test.ts fails if the two drift apart.
 */
export const light = {
  paper: "#F6F6F7",
  surface: "#FFFFFF",
  surface2: "#F1F2F4",
  ink: "#18191D",
  ink2: "#5F636C",
  line: "#E3E4E8",
  mark: "#FFE45C",
  markSoft: "#FFF5BF",
  device: "#0E7A69",
  deviceSoft: "#E2F3EF",
  cloud: "#4C44E0",
  cloudSoft: "#EDECFD",
  success: "#137A3A",
  successSoft: "#E5F5EA",
  warn: "#A35207",
  warnSoft: "#FCF1E3",
  danger: "#B42318",
} as const;

export const dark = {
  paper: "#0A0A0C",
  surface: "#121316",
  surface2: "#1A1B1F",
  ink: "#ECEDEF",
  ink2: "#9B9FA8",
  line: "#24252B",
  mark: "#F2D64B",
  markSoft: "#3A3417",
  device: "#3CCFB2",
  deviceSoft: "#0E2924",
  cloud: "#A3A2FF",
  cloudSoft: "#1E1D3B",
  success: "#57D68A",
  successSoft: "#10281A",
  warn: "#F2B25C",
  warnSoft: "#2E2312",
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
  ["success", "successSoft"], ["warn", "warnSoft"], ["ink2", "paper"],
];

/** The highlighter is a fill under fixed dark ink (light and dark themes alike), never a text colour. */
export const MARK_INK = "#161A2B";
