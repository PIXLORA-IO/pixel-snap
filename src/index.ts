import type {
  PixelGrid,
  PixelSnapInfo,
  PixelSnapOptions,
  PixelSnapResult,
  SnapMode,
} from './types';
import { addOutline, cleanAlpha } from './core/alpha';
import { detectGrid } from './core/grid-detect';
import { countColors, quantizeImage } from './core/quantize';
import { snapToGrid, upscaleNearest } from './core/snap';
import {
  assertInteger,
  assertPixelGrid,
  formatHexColor,
  normalizeAlphaThreshold,
  parseHexColor,
} from './core/utils';

export * from './types';
export { VERSION } from './version';

export {
  decodePng,
  encodePng,
  readPngFile,
  writePngFile,
} from './io/png';

export {
  detectGrid,
  detectGridSize,
} from './core/grid-detect';

export {
  snapToGrid,
  upscaleNearest,
} from './core/snap';

export {
  colorDistance,
  countColors,
  mapToPalette,
  medianCut,
  quantizeImage,
} from './core/quantize';

export {
  addOutline,
  cleanAlpha,
} from './core/alpha';

export {
  METADATA_FORMATS,
  buildMetadata,
  buildMetadataJson,
  isMetadataFormat,
  packSheet,
  sliceSheet,
} from './core/spritesheet';

export {
  BUILTIN_PALETTES,
  BUILTIN_PALETTE_NAMES,
  PALETTES,
  getBuiltinPalette,
  loadPalette,
  parseGplPalette,
  parseHexPalette,
  parsePalette,
  parsePaletteFile,
} from './core/palettes';
export type { BuiltinPaletteName, PaletteFormat } from './core/palettes';

export { formatHexColor, parseHexColor };

function validateSnapMode(mode: SnapMode): SnapMode {
  if (mode !== 'majority' && mode !== 'center') {
    throw new RangeError(`mode must be "majority" or "center" (received ${String(mode)}).`);
  }
  return mode;
}

/**
 * Full pixel-snap pipeline with a report of what happened.
 *
 * Order of operations:
 *   1. Detect the block size (or use the explicit grid).
 *   2. Snap blocks to one pixel each (majority or center sampling).
 *   3. Clean alpha to crisp 1-bit transparency.
 *   4. Quantize colors with Median-Cut or map to a palette.
 *   5. Add an optional outer outline.
 *   6. Apply an optional integer nearest-neighbor upscale.
 */
export function pixelSnapWithInfo(
  input: PixelGrid,
  options: PixelSnapOptions = {},
): PixelSnapResult {
  assertPixelGrid(input, 'input');

  const requestedGrid = options.grid ?? 'auto';
  const mode = validateSnapMode(options.mode ?? 'majority');
  const alphaThreshold = options.alphaThreshold ?? 128;
  normalizeAlphaThreshold(alphaThreshold, 128, 'alphaThreshold');
  const scale = assertInteger(options.scale ?? 1, 'scale', 1);

  if (options.colors !== undefined && options.palette !== undefined) {
    throw new Error('Specify either "colors" or "palette", not both.');
  }
  if (
    options.metric !== undefined &&
    options.metric !== 'euclidean' &&
    options.metric !== 'perceptual'
  ) {
    throw new RangeError(
      `metric must be "euclidean" or "perceptual" (received ${String(options.metric)}).`,
    );
  }

  let gridSize: number;
  let gridDetected = false;
  if (requestedGrid === 'auto') {
    const detection = detectGrid(input);
    gridSize = detection.size;
    gridDetected = detection.detected;
  } else {
    if (typeof requestedGrid !== 'number') {
      throw new TypeError(
        `grid must be a positive integer or "auto" (received ${String(requestedGrid)}).`,
      );
    }
    gridSize = assertInteger(requestedGrid, 'grid', 1);
  }

  const snapped = snapToGrid(input, {
    gridSize,
    mode,
    alphaThreshold,
    scale: 1,
  });
  const cleaned = cleanAlpha(snapped, { threshold: alphaThreshold });

  let result: PixelGrid;
  if (options.colors !== undefined || options.palette !== undefined) {
    result = quantizeImage(cleaned, {
      colors: options.colors,
      palette: options.palette,
      metric: options.metric,
    });
  } else {
    result = cleaned;
  }

  if (options.outline !== undefined && options.outline !== null) {
    result = addOutline(
      result,
      options.outline,
      options.outlineMode ?? 4,
      options.outlineExpand ?? false,
    );
  }

  if (scale > 1) {
    result = upscaleNearest(result, scale);
  }

  const info: PixelSnapInfo = {
    inputWidth: input.width,
    inputHeight: input.height,
    outputWidth: result.width,
    outputHeight: result.height,
    snappedWidth: snapped.width,
    snappedHeight: snapped.height,
    gridSize,
    gridRequested: requestedGrid,
    gridDetected,
    mode,
    scale,
    colors: countColors(result),
  };

  return { image: result, info };
}

/**
 * Converts messy pixel art into clean, grid-aligned, palette-quantized pixel art.
 *
 * This is the primary library entry point; see pixelSnapWithInfo for the same
 * pipeline plus diagnostics.
 */
export function pixelSnap(input: PixelGrid, options: PixelSnapOptions = {}): PixelGrid {
  return pixelSnapWithInfo(input, options).image;
}
