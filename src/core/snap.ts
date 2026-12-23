import type { PixelGrid, SnapMode, SnapOptions } from '../types';
import {
  assertInteger,
  assertPixelGrid,
  cloneGrid,
  createGrid,
  normalizeAlphaThreshold,
} from './utils';

interface ColorBucket {
  count: number;
  sumR: number;
  sumG: number;
  sumB: number;
}

function validateMode(mode: SnapMode): SnapMode {
  if (mode !== 'majority' && mode !== 'center') {
    throw new RangeError(`snap mode must be "majority" or "center" (received ${String(mode)}).`);
  }
  return mode;
}

function snapCenter(
  image: PixelGrid,
  gridSize: number,
  cutoff: number,
  outWidth: number,
  outHeight: number,
): PixelGrid {
  const output = createGrid(outWidth, outHeight);
  const src = image.data;
  const dst = output.data;

  for (let blockY = 0; blockY < outHeight; blockY += 1) {
    const y0 = blockY * gridSize;
    const y1 = Math.min(image.height, y0 + gridSize);
    const sampleY = Math.min(y1 - 1, y0 + ((y1 - y0) >> 1));

    for (let blockX = 0; blockX < outWidth; blockX += 1) {
      const x0 = blockX * gridSize;
      const x1 = Math.min(image.width, x0 + gridSize);
      const sampleX = Math.min(x1 - 1, x0 + ((x1 - x0) >> 1));

      const srcIndex = (sampleY * image.width + sampleX) * 4;
      const dstIndex = (blockY * outWidth + blockX) * 4;
      const alpha = src[srcIndex + 3] ?? 0;

      if (alpha >= cutoff) {
        dst[dstIndex] = src[srcIndex] ?? 0;
        dst[dstIndex + 1] = src[srcIndex + 1] ?? 0;
        dst[dstIndex + 2] = src[srcIndex + 2] ?? 0;
        dst[dstIndex + 3] = 255;
      }
      // Transparent samples stay cleared to (0, 0, 0, 0).
    }
  }

  return output;
}

function snapMajority(
  image: PixelGrid,
  gridSize: number,
  cutoff: number,
  outWidth: number,
  outHeight: number,
): PixelGrid {
  const output = createGrid(outWidth, outHeight);
  const src = image.data;
  const dst = output.data;

  // Fast path: every source pixel is its own block.
  if (gridSize === 1) {
    for (let i = 0; i < src.length; i += 4) {
      if ((src[i + 3] ?? 0) >= cutoff) {
        dst[i] = src[i] ?? 0;
        dst[i + 1] = src[i + 1] ?? 0;
        dst[i + 2] = src[i + 2] ?? 0;
        dst[i + 3] = 255;
      }
    }
    return output;
  }

  for (let blockY = 0; blockY < outHeight; blockY += 1) {
    const y0 = blockY * gridSize;
    const y1 = Math.min(image.height, y0 + gridSize);

    for (let blockX = 0; blockX < outWidth; blockX += 1) {
      const x0 = blockX * gridSize;
      const x1 = Math.min(image.width, x0 + gridSize);

      const buckets = new Map<number, ColorBucket>();
      let transparentCount = 0;
      let opaqueCount = 0;
      let totalR = 0;
      let totalG = 0;
      let totalB = 0;

      for (let y = y0; y < y1; y += 1) {
        const rowOffset = y * image.width;
        for (let x = x0; x < x1; x += 1) {
          const index = (rowOffset + x) * 4;
          if ((src[index + 3] ?? 0) < cutoff) {
            transparentCount += 1;
            continue;
          }
          const r = src[index] ?? 0;
          const g = src[index + 1] ?? 0;
          const b = src[index + 2] ?? 0;
          opaqueCount += 1;
          totalR += r;
          totalG += g;
          totalB += b;

          // Group near-identical colors into 5-bit buckets so anti-aliased or
          // noisy blocks still produce a stable modal color.
          const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
          const bucket = buckets.get(key);
          if (bucket) {
            bucket.count += 1;
            bucket.sumR += r;
            bucket.sumG += g;
            bucket.sumB += b;
          } else {
            buckets.set(key, { count: 1, sumR: r, sumG: g, sumB: b });
          }
        }
      }

      // Transparent when the block is at least half transparent, or empty.
      if (opaqueCount === 0 || transparentCount >= opaqueCount) continue;

      const meanR = totalR / opaqueCount;
      const meanG = totalG / opaqueCount;
      const meanB = totalB / opaqueCount;

      let bestKey = -1;
      let bestCount = -1;
      let bestDistance = Number.POSITIVE_INFINITY;
      let bestR = 0;
      let bestG = 0;
      let bestB = 0;

      for (const [key, bucket] of buckets) {
        const avgR = bucket.sumR / bucket.count;
        const avgG = bucket.sumG / bucket.count;
        const avgB = bucket.sumB / bucket.count;
        const dr = avgR - meanR;
        const dg = avgG - meanG;
        const db = avgB - meanB;
        const distance = dr * dr + dg * dg + db * db;

        const better =
          bucket.count > bestCount ||
          (bucket.count === bestCount &&
            (distance < bestDistance - 1e-9 ||
              (Math.abs(distance - bestDistance) <= 1e-9 && key < bestKey)));

        if (better) {
          bestKey = key;
          bestCount = bucket.count;
          bestDistance = distance;
          bestR = avgR;
          bestG = avgG;
          bestB = avgB;
        }
      }

      const dstIndex = (blockY * outWidth + blockX) * 4;
      dst[dstIndex] = Math.round(bestR);
      dst[dstIndex + 1] = Math.round(bestG);
      dst[dstIndex + 2] = Math.round(bestB);
      dst[dstIndex + 3] = 255;
    }
  }

  return output;
}

/**
 * Integer nearest-neighbor upscale. scale = 1 returns a copy.
 */
export function upscaleNearest(image: PixelGrid, scale = 1): PixelGrid {
  assertPixelGrid(image);
  assertInteger(scale, 'scale', 1);
  if (scale === 1) return cloneGrid(image);

  const outWidth = image.width * scale;
  const outHeight = image.height * scale;
  const output = createGrid(outWidth, outHeight);
  const src = image.data;
  const dst = output.data;

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const si = (y * image.width + x) * 4;
      const r = src[si] ?? 0;
      const g = src[si + 1] ?? 0;
      const b = src[si + 2] ?? 0;
      const a = src[si + 3] ?? 0;

      for (let dy = 0; dy < scale; dy += 1) {
        const rowStart = ((y * scale + dy) * outWidth + x * scale) * 4;
        for (let dx = 0; dx < scale; dx += 1) {
          const di = rowStart + dx * 4;
          dst[di] = r;
          dst[di + 1] = g;
          dst[di + 2] = b;
          dst[di + 3] = a;
        }
      }
    }
  }

  return output;
}

/**
 * Collapses every gridSize x gridSize block into one crisp pixel.
 *
 * - "majority" picks the modal color inside each block (via 5-bit color
 *   buckets, ignoring pixels below the alpha threshold). A block becomes fully
 *   transparent when at least half of its pixels are transparent.
 * - "center" samples the block center pixel and hardens its alpha.
 *
 * Partial blocks at the right/bottom edges are kept; output dimensions are
 * ceil(width / gridSize) x ceil(height / gridSize). An integer scale can be
 * applied at the end with nearest-neighbor sampling.
 */
export function snapToGrid(image: PixelGrid, options: SnapOptions = {}): PixelGrid {
  assertPixelGrid(image);

  const gridSize = assertInteger(options.gridSize ?? 1, 'gridSize', 1);
  const mode = validateMode(options.mode ?? 'majority');
  const cutoff = normalizeAlphaThreshold(options.alphaThreshold, 128, 'alphaThreshold');
  const scale = assertInteger(options.scale ?? 1, 'scale', 1);

  const outWidth = Math.ceil(image.width / gridSize);
  const outHeight = Math.ceil(image.height / gridSize);

  const snapped =
    mode === 'center'
      ? snapCenter(image, gridSize, cutoff, outWidth, outHeight)
      : snapMajority(image, gridSize, cutoff, outWidth, outHeight);

  return scale === 1 ? snapped : upscaleNearest(snapped, scale);
}
