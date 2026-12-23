import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PixelGrid } from '../src/types';

export type RGBA = [number, number, number, number];

/** Deterministic PRNG (mulberry32) so synthetic fixtures are reproducible. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeImage(width: number, height: number, fill: RGBA = [0, 0, 0, 0]): PixelGrid {
  const image: PixelGrid = {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  };
  for (let i = 0; i < width * height; i += 1) {
    image.data[i * 4] = fill[0];
    image.data[i * 4 + 1] = fill[1];
    image.data[i * 4 + 2] = fill[2];
    image.data[i * 4 + 3] = fill[3];
  }
  return image;
}

export function setPixel(image: PixelGrid, x: number, y: number, color: RGBA): void {
  const index = (y * image.width + x) * 4;
  image.data[index] = color[0];
  image.data[index + 1] = color[1];
  image.data[index + 2] = color[2];
  image.data[index + 3] = color[3];
}

export function getPixel(image: PixelGrid, x: number, y: number): RGBA {
  const index = (y * image.width + x) * 4;
  return [
    image.data[index] ?? 0,
    image.data[index + 1] ?? 0,
    image.data[index + 2] ?? 0,
    image.data[index + 3] ?? 0,
  ];
}

export function fillRect(
  image: PixelGrid,
  x: number,
  y: number,
  width: number,
  height: number,
  color: RGBA,
): void {
  for (let py = y; py < y + height; py += 1) {
    for (let px = x; px < x + width; px += 1) {
      if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
      setPixel(image, px, py, color);
    }
  }
}

/** Nearest-neighbor integer upscale used to build scaled synthetic art. */
export function upscaleImage(image: PixelGrid, factor: number): PixelGrid {
  const output = makeImage(image.width * factor, image.height * factor);
  for (let y = 0; y < output.height; y += 1) {
    for (let x = 0; x < output.width; x += 1) {
      const sourceIndex =
        (Math.floor(y / factor) * image.width + Math.floor(x / factor)) * 4;
      const targetIndex = (y * output.width + x) * 4;
      output.data[targetIndex] = image.data[sourceIndex] ?? 0;
      output.data[targetIndex + 1] = image.data[sourceIndex + 1] ?? 0;
      output.data[targetIndex + 2] = image.data[sourceIndex + 2] ?? 0;
      output.data[targetIndex + 3] = image.data[sourceIndex + 3] ?? 0;
    }
  }
  return output;
}

const ART_COLORS: readonly RGBA[] = [
  [255, 0, 77, 255],
  [41, 173, 255, 255],
  [0, 228, 54, 255],
  [255, 163, 0, 255],
  [255, 236, 39, 255],
  [131, 118, 156, 255],
  [255, 119, 168, 255],
  [255, 204, 170, 255],
  [29, 43, 83, 255],
  [255, 241, 232, 255],
];

/**
 * Generates a small native-resolution "pixel art" tile: random palette colors,
 * optionally with transparent cells. Used as the logical source that gets
 * scaled, jittered, or blurred in grid detection fixtures.
 */
export function makePixelArt(
  columns: number,
  rows: number,
  seed: number,
  transparentChance = 0,
): PixelGrid {
  const rng = mulberry32(seed);
  const image = makeImage(columns, rows);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      if (rng() < transparentChance) continue;
      const color = ART_COLORS[Math.floor(rng() * ART_COLORS.length)] ?? ART_COLORS[0];
      setPixel(image, x, y, color ?? [255, 255, 255, 255]);
    }
  }
  return image;
}

/** Adds per-channel RGB noise (keeps alpha and clamps to 0-255). */
export function addJitter(image: PixelGrid, amount: number, seed: number): PixelGrid {
  const rng = mulberry32(seed);
  const output: PixelGrid = {
    width: image.width,
    height: image.height,
    data: new Uint8ClampedArray(image.data),
  };
  for (let i = 0; i < output.data.length; i += 4) {
    if ((output.data[i + 3] ?? 0) === 0) continue;
    for (let channel = 0; channel < 3; channel += 1) {
      const jittered = (output.data[i + channel] ?? 0) + (rng() * 2 - 1) * amount;
      output.data[i + channel] = Math.min(255, Math.max(0, Math.round(jittered)));
    }
  }
  return output;
}

/** Alpha-aware box blur (premultiplied RGB) to simulate anti-aliased upscales. */
export function boxBlur(image: PixelGrid, radius: number): PixelGrid {
  const output = makeImage(image.width, image.height);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const px = x + dx;
          const py = y + dy;
          if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
          const [sr, sg, sb, sa] = getPixel(image, px, py);
          const alpha = sa / 255;
          r += sr * alpha;
          g += sg * alpha;
          b += sb * alpha;
          a += sa;
          n += 1;
        }
      }
      const averageAlpha = a / n;
      const alphaFraction = averageAlpha / 255;
      const index = (y * image.width + x) * 4;
      output.data[index] = alphaFraction > 0 ? Math.round(r / n / alphaFraction) : 0;
      output.data[index + 1] = alphaFraction > 0 ? Math.round(g / n / alphaFraction) : 0;
      output.data[index + 2] = alphaFraction > 0 ? Math.round(b / n / alphaFraction) : 0;
      output.data[index + 3] = Math.round(averageAlpha);
    }
  }
  return output;
}

/** Native 1x artwork with overlapping random rectangles (no block grid). */
export function nativeRectArt(width: number, height: number, count: number, seed: number): PixelGrid {
  const rng = mulberry32(seed);
  const image = makeImage(width, height, [40, 60, 90, 255]);
  for (let i = 0; i < count; i += 1) {
    const x0 = Math.floor(rng() * width);
    const y0 = Math.floor(rng() * height);
    const x1 = Math.min(width, x0 + 1 + Math.floor(rng() * (width - x0)));
    const y1 = Math.min(height, y0 + 1 + Math.floor(rng() * (height - y0)));
    const color: RGBA = [
      Math.floor(rng() * 256),
      Math.floor(rng() * 256),
      Math.floor(rng() * 256),
      255,
    ];
    fillRect(image, x0, y0, x1 - x0, y1 - y0, color);
  }
  return image;
}

export function makeTempDir(prefix = 'pixel-snap-test-'): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

export function removeTempDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export function ensureDir(dir: string): string {
  mkdirSync(dir, { recursive: true });
  return dir;
}
