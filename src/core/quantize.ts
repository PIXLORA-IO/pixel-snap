import type {
  DistanceMetric,
  Palette,
  PaletteColor,
  PixelGrid,
  QuantizeOptions,
  RGB,
} from '../types';
import { loadPalette } from './palettes';
import { assertInteger, assertPixelGrid, cloneGrid, colorKey, createGrid } from './utils';

const MAX_QUANTIZE_COLORS = 65536;

interface ColorEntry {
  r: number;
  g: number;
  b: number;
  count: number;
}

interface ColorBox {
  entries: ColorEntry[];
  count: number;
  ranges: [number, number, number];
  maxRange: number;
  splittable: boolean;
  priority: number;
}

function assertMetric(metric: DistanceMetric): DistanceMetric {
  if (metric !== 'euclidean' && metric !== 'perceptual') {
    throw new RangeError(`metric must be "euclidean" or "perceptual" (received ${String(metric)}).`);
  }
  return metric;
}

function perceptualDistanceSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  // "Redmean" perceptual RGB distance: cheap, low-cost approximation that
  // weights channels according to where they sit in the red spectrum.
  const rMean = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (
    (2 + rMean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rMean) / 256) * db * db
  );
}

/**
 * Squared-or-linear color distance between two RGB colors.
 * - "euclidean": plain squared Euclidean RGB distance.
 * - "perceptual": redmean-weighted perceptual RGB distance.
 */
export function colorDistance(a: RGB, b: RGB, metric: DistanceMetric = 'euclidean'): number {
  assertMetric(metric);
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  if (metric === 'euclidean') {
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }
  return Math.sqrt(perceptualDistanceSq(a.r, a.g, a.b, b.r, b.g, b.b));
}

function distanceSq(
  r: number,
  g: number,
  b: number,
  color: PaletteColor,
  metric: DistanceMetric,
): number {
  const dr = r - color.r;
  const dg = g - color.g;
  const db = b - color.b;
  if (metric === 'euclidean') {
    return dr * dr + dg * dg + db * db;
  }
  return perceptualDistanceSq(r, g, b, color.r, color.g, color.b);
}

function nearestColorIndex(
  r: number,
  g: number,
  b: number,
  colors: PaletteColor[],
  metric: DistanceMetric,
): number {
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < colors.length; i += 1) {
    const color = colors[i];
    if (!color) continue;
    const distance = distanceSq(r, g, b, color, metric);
    // Strict comparison preserves the first palette entry on ties.
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }
  return bestIndex;
}

function createBox(entries: ColorEntry[]): ColorBox {
  let rMin = 255;
  let gMin = 255;
  let bMin = 255;
  let rMax = 0;
  let gMax = 0;
  let bMax = 0;
  let count = 0;

  for (const entry of entries) {
    count += entry.count;
    if (entry.r < rMin) rMin = entry.r;
    if (entry.r > rMax) rMax = entry.r;
    if (entry.g < gMin) gMin = entry.g;
    if (entry.g > gMax) gMax = entry.g;
    if (entry.b < bMin) bMin = entry.b;
    if (entry.b > bMax) bMax = entry.b;
  }

  const ranges: [number, number, number] = [rMax - rMin, gMax - gMin, bMax - bMin];
  const maxRange = Math.max(ranges[0], ranges[1], ranges[2]);
  const splittable = entries.length > 1 && maxRange > 0;

  return {
    entries,
    count,
    ranges,
    maxRange,
    splittable,
    // Favor boxes that are both populous and wide in color space.
    priority: splittable ? maxRange * count : -1,
  };
}

function splitBox(box: ColorBox): [ColorBox, ColorBox] {
  const [rRange, gRange, bRange] = box.ranges;
  const axis: 0 | 1 | 2 = rRange >= gRange && rRange >= bRange ? 0 : gRange >= bRange ? 1 : 2;

  const sorted = [...box.entries].sort((a, b) => {
    if (axis === 0) return a.r - b.r || a.g - b.g || a.b - b.b;
    if (axis === 1) return a.g - b.g || a.r - b.r || a.b - b.b;
    return a.b - b.b || a.r - b.r || a.g - b.g;
  });

  const half = box.count / 2;
  let accumulated = 0;
  let splitIndex = 1;
  for (let i = 0; i < sorted.length - 1; i += 1) {
    accumulated += sorted[i]?.count ?? 0;
    splitIndex = i + 1;
    if (accumulated >= half) break;
  }

  return [createBox(sorted.slice(0, splitIndex)), createBox(sorted.slice(splitIndex))];
}

/**
 * Median-Cut color quantization over visible pixels (alpha > 0).
 *
 * Returns a palette containing at most maxColors colors. Pixel frequency is
 * respected when choosing split points and representatives are frequency-
 * weighted averages of each box.
 */
export function medianCut(image: PixelGrid, maxColors: number): Palette {
  assertPixelGrid(image);
  assertInteger(maxColors, 'colors', 1, MAX_QUANTIZE_COLORS);

  const histogram = new Map<number, ColorEntry>();
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) === 0) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const key = colorKey(r, g, b);
    const existing = histogram.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      histogram.set(key, { r, g, b, count: 1 });
    }
  }

  if (histogram.size === 0) {
    return { name: 'median-cut', colors: [] };
  }

  const uniqueEntries = Array.from(histogram.values());
  if (uniqueEntries.length <= maxColors) {
    return {
      name: 'median-cut',
      colors: uniqueEntries.map((entry) => ({ r: entry.r, g: entry.g, b: entry.b })),
    };
  }

  const boxes: ColorBox[] = [createBox(uniqueEntries)];

  while (boxes.length < maxColors) {
    let targetIndex = -1;
    let targetPriority = -1;
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (!box || !box.splittable) continue;
      if (box.priority > targetPriority) {
        targetPriority = box.priority;
        targetIndex = i;
      }
    }
    if (targetIndex === -1) break;

    const box = boxes[targetIndex];
    if (!box) break;
    const [left, right] = splitBox(box);
    boxes.splice(targetIndex, 1, left, right);
  }

  const colors: PaletteColor[] = [];
  const seen = new Set<number>();
  for (const box of boxes) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;
    for (const entry of box.entries) {
      sumR += entry.r * entry.count;
      sumG += entry.g * entry.count;
      sumB += entry.b * entry.count;
      count += entry.count;
    }
    if (count === 0) continue;
    const r = Math.round(sumR / count);
    const g = Math.round(sumG / count);
    const b = Math.round(sumB / count);
    const key = colorKey(r, g, b);
    if (seen.has(key)) continue;
    seen.add(key);
    colors.push({ r, g, b });
  }

  return { name: 'median-cut', colors };
}

/**
 * Quantizes visible pixels to a palette.
 *
 * - With options.colors: builds a Median-Cut palette from the image.
 * - With options.palette: maps to a built-in palette, .hex/.gpl file, or
 *   inline Palette.
 * - With neither: returns a copy of the image.
 *
 * Transparent pixels (alpha 0) are ignored and emitted as (0, 0, 0, 0). Alpha
 * values of visible pixels are preserved, so run cleanAlpha first for crisp
 * 1-bit transparency.
 */
export function quantizeImage(image: PixelGrid, options: QuantizeOptions = {}): PixelGrid {
  assertPixelGrid(image);

  const metric = assertMetric(options.metric ?? 'euclidean');

  if (options.colors !== undefined && options.palette !== undefined) {
    throw new Error('Specify either "colors" or "palette", not both.');
  }
  if (options.colors === undefined && options.palette === undefined) {
    return cloneGrid(image);
  }

  let palette: Palette;
  if (options.colors !== undefined) {
    assertInteger(options.colors, 'colors', 1, MAX_QUANTIZE_COLORS);
    palette = medianCut(image, options.colors);
  } else {
    palette = loadPalette(options.palette as string | Palette);
  }

  const output = createGrid(image.width, image.height);
  const src = image.data;
  const dst = output.data;
  const cache = new Map<number, number>();

  for (let i = 0; i < src.length; i += 4) {
    const alpha = src[i + 3] ?? 0;
    if (alpha === 0) continue;

    const r = src[i] ?? 0;
    const g = src[i + 1] ?? 0;
    const b = src[i + 2] ?? 0;
    const key = colorKey(r, g, b);

    let paletteIndex = cache.get(key);
    if (paletteIndex === undefined) {
      paletteIndex = nearestColorIndex(r, g, b, palette.colors, metric);
      cache.set(key, paletteIndex);
    }

    const chosen = palette.colors[paletteIndex];
    if (!chosen) continue;
    dst[i] = chosen.r;
    dst[i + 1] = chosen.g;
    dst[i + 2] = chosen.b;
    dst[i + 3] = alpha;
  }

  return output;
}

/** Maps every visible pixel to the nearest color in a palette. */
export function mapToPalette(
  image: PixelGrid,
  palette: string | Palette,
  metric: DistanceMetric = 'euclidean',
): PixelGrid {
  return quantizeImage(image, { palette, metric });
}

/** Counts unique RGB colors among visible pixels (alpha > 0). */
export function countColors(image: PixelGrid): number {
  assertPixelGrid(image);
  const colors = new Set<number>();
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) === 0) continue;
    colors.add(colorKey(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0));
  }
  return colors.size;
}
