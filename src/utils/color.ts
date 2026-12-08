import type { RgbLike } from "../types";

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** @internal Parses a `#rgb` or `#rrggbb` string into a 24-bit hex number. */
export function hexStringToNumber(hex: string): number {
  const raw = hex.slice(1);
  const full = raw.length === 3 ? raw.replace(/./g, "$&$&") : raw;
  return parseInt(full, 16);
}

/** @internal Formats a 24-bit hex number as a `#rrggbb` string. */
export function numberToHexString(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** @internal Converts a normalized `{ r, g, b }` object into a 24-bit hex number. */
export function rgbToHex(rgb: RgbLike): number {
  const r = Math.round(clamp01(rgb.r) * 255);
  const g = Math.round(clamp01(rgb.g) * 255);
  const b = Math.round(clamp01(rgb.b) * 255);
  return (r << 16) | (g << 8) | b;
}

/** @internal Writes a 24-bit hex number into a normalized `{ r, g, b }` object in place. */
export function writeHexToRgb(hex: number, target: RgbLike): void {
  target.r = ((hex >> 16) & 255) / 255;
  target.g = ((hex >> 8) & 255) / 255;
  target.b = (hex & 255) / 255;
}
