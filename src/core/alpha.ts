import type { AlphaCleanupOptions, ColorValue, OutlineMode, PixelGrid } from '../types';
import { assertPixelGrid, cloneGrid, createGrid, normalizeAlphaThreshold, normalizeColor } from './utils';

/**
 * Snaps semi-transparent pixels to fully opaque or fully transparent.
 *
 * Pixels with alpha >= the effective threshold become (r, g, b, 255); every
 * other pixel is cleared to (0, 0, 0, 0). Fully transparent pixels always stay
 * transparent, even when threshold is 0.
 */
export function cleanAlpha(
  image: PixelGrid,
  thresholdOrOptions: number | AlphaCleanupOptions = {},
): PixelGrid {
  assertPixelGrid(image);

  let requested: number | undefined;
  if (typeof thresholdOrOptions === 'number') {
    requested = thresholdOrOptions;
  } else if (thresholdOrOptions && typeof thresholdOrOptions === 'object') {
    requested = thresholdOrOptions.threshold;
  } else {
    throw new TypeError('cleanAlpha options must be a number or an { threshold } object.');
  }

  const cutoff = normalizeAlphaThreshold(requested, 128, 'alpha threshold');
  const output = cloneGrid(image);
  const data = output.data;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= cutoff) {
      data[i + 3] = 255;
    } else {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
    }
  }

  return output;
}

const OUTLINE_OFFSETS_4: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const OUTLINE_OFFSETS_8: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

/**
 * Adds a crisp 1px outer outline around solid pixels (alpha >= 128).
 *
 * mode 4 outlines north/south/east/west neighbors; mode 8 also outlines the
 * diagonals. Existing solid pixels are never overwritten, and outline pixels
 * do not chain outward. By default the canvas size is unchanged and outlines
 * are clipped at the edges; pass expand = true to add a 1px transparent border
 * on all sides so the outline is never clipped.
 */
export function addOutline(
  image: PixelGrid,
  color: ColorValue,
  mode: OutlineMode = 4,
  expand = false,
): PixelGrid {
  assertPixelGrid(image);
  if (mode !== 4 && mode !== 8) {
    throw new RangeError(`outline mode must be 4 or 8 (received ${String(mode)}).`);
  }
  if (typeof expand !== 'boolean') {
    throw new TypeError('outline expand must be a boolean.');
  }
  const rgb = normalizeColor(color, 'outline color');

  const pad = expand ? 1 : 0;
  const outWidth = image.width + pad * 2;
  const outHeight = image.height + pad * 2;
  const output = createGrid(outWidth, outHeight);

  // Copy the source image into the (possibly expanded) output canvas.
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const src = (y * image.width + x) * 4;
      const dst = ((y + pad) * outWidth + (x + pad)) * 4;
      output.data[dst] = image.data[src] ?? 0;
      output.data[dst + 1] = image.data[src + 1] ?? 0;
      output.data[dst + 2] = image.data[src + 2] ?? 0;
      output.data[dst + 3] = image.data[src + 3] ?? 0;
    }
  }

  // Snapshot the solid mask so newly drawn outline pixels never act as sources.
  const solid = new Uint8Array(outWidth * outHeight);
  for (let index = 0; index < solid.length; index += 1) {
    if ((output.data[index * 4 + 3] ?? 0) >= 128) solid[index] = 1;
  }

  const offsets = mode === 4 ? OUTLINE_OFFSETS_4 : OUTLINE_OFFSETS_8;

  for (let y = 0; y < outHeight; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      const index = y * outWidth + x;
      if (solid[index] === 1) continue;

      let touchesSolid = false;
      for (const [dx, dy] of offsets) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= outWidth || ny >= outHeight) continue;
        if (solid[ny * outWidth + nx] === 1) {
          touchesSolid = true;
          break;
        }
      }

      if (touchesSolid) {
        const dst = index * 4;
        output.data[dst] = rgb.r;
        output.data[dst + 1] = rgb.g;
        output.data[dst + 2] = rgb.b;
        output.data[dst + 3] = 255;
      }
    }
  }

  return output;
}
