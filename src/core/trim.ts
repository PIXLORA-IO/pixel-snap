import type { PixelGrid, TrimOptions, TrimResult } from '../types';
import { assertInteger, assertPixelGrid, cloneGrid, createGrid, normalizeAlphaThreshold } from './utils';

/**
 * Crops fully transparent borders around visible content.
 *
 * Content is every pixel with alpha at or above the effective threshold
 * (default 1, so any non-transparent pixel counts). Optional padding keeps
 * that many transparent pixels around the content, clamped to the source
 * bounds. An image without visible content is returned unchanged as a copy.
 */
export function trim(image: PixelGrid, options: TrimOptions = {}): TrimResult {
  assertPixelGrid(image);
  if (!options || typeof options !== 'object') {
    throw new TypeError('trim options must be an object.');
  }

  const cutoff = normalizeAlphaThreshold(options.alphaThreshold, 1, 'alphaThreshold');
  const padding = assertInteger(options.padding ?? 0, 'padding', 0);
  const { width, height, data } = image;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      if ((data[(rowOffset + x) * 4 + 3] ?? 0) < cutoff) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX < 0) {
    return { image: cloneGrid(image), x: 0, y: 0, width, height, trimmed: false };
  }

  const x0 = Math.max(0, minX - padding);
  const y0 = Math.max(0, minY - padding);
  const x1 = Math.min(width - 1, maxX + padding);
  const y1 = Math.min(height - 1, maxY + padding);
  const outWidth = x1 - x0 + 1;
  const outHeight = y1 - y0 + 1;

  const output = createGrid(outWidth, outHeight);
  const rowBytes = outWidth * 4;
  for (let row = 0; row < outHeight; row += 1) {
    const srcStart = ((y0 + row) * width + x0) * 4;
    output.data.set(data.subarray(srcStart, srcStart + rowBytes), row * rowBytes);
  }

  return {
    image: output,
    x: x0,
    y: y0,
    width: outWidth,
    height: outHeight,
    trimmed: outWidth !== width || outHeight !== height,
  };
}
