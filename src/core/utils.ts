import type { PixelGrid, RGB } from '../types';

export function createGrid(width: number, height: number): PixelGrid {
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  };
}

export function cloneGrid(image: PixelGrid): PixelGrid {
  assertPixelGrid(image);
  return {
    width: image.width,
    height: image.height,
    data: new Uint8ClampedArray(image.data),
  };
}

export function assertPixelGrid(image: PixelGrid, label = 'image'): void {
  if (!image || typeof image !== 'object') {
    throw new TypeError(`${label} must be a PixelGrid object.`);
  }
  const { width, height, data } = image;
  if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
    throw new RangeError(
      `${label} width and height must be positive integers (received ${String(width)}x${String(height)}).`,
    );
  }
  if (!(data instanceof Uint8ClampedArray)) {
    throw new TypeError(`${label}.data must be a Uint8ClampedArray.`);
  }
  if (data.length !== width * height * 4) {
    throw new RangeError(
      `${label}.data has length ${data.length}, expected ${width * height * 4} for a ${width}x${height} image.`,
    );
  }
}

export function assertInteger(
  value: number,
  name: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    const range =
      max === Number.MAX_SAFE_INTEGER ? `>= ${min}` : `between ${min} and ${max}`;
    throw new RangeError(`${name} must be an integer ${range} (received ${String(value)}).`);
  }
  return value;
}

/**
 * Validates an alpha threshold in [0, 255] and returns the effective cutoff.
 * A threshold of 0 still keeps fully transparent pixels transparent, so the
 * effective value is clamped to at least 1.
 */
export function normalizeAlphaThreshold(
  value: number | undefined,
  fallback = 128,
  name = 'alphaThreshold',
): number {
  const threshold = value === undefined ? fallback : value;
  assertInteger(threshold, name, 0, 255);
  return Math.max(1, threshold);
}

const HEX_COLOR_PATTERN = /^(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function isHexColorToken(token: string): boolean {
  return HEX_COLOR_PATTERN.test(token.replace(/^#/, ''));
}

/**
 * Parses #rgb, #rgba, #rrggbb or #rrggbbaa (the leading # is optional).
 * Any alpha component is ignored; pixel-snap color inputs are fully opaque.
 */
export function parseHexColor(value: string): RGB {
  if (typeof value !== 'string') {
    throw new TypeError(`Invalid hex color: expected a string (received ${typeof value}).`);
  }
  const raw = value.trim().replace(/^#/, '').toLowerCase();
  if (!HEX_COLOR_PATTERN.test(raw)) {
    throw new Error(
      `Invalid hex color "${value}". Expected 3, 4, 6, or 8 hexadecimal digits, e.g. #ff004d.`,
    );
  }
  let rgbHex: string;
  if (raw.length === 3 || raw.length === 4) {
    rgbHex = `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`;
  } else {
    rgbHex = raw.slice(0, 6);
  }
  return {
    r: Number.parseInt(rgbHex.slice(0, 2), 16),
    g: Number.parseInt(rgbHex.slice(2, 4), 16),
    b: Number.parseInt(rgbHex.slice(4, 6), 16),
  };
}

export function formatHexColor(color: RGB): string {
  const toHex = (channel: number): string => {
    const clamped = Math.min(255, Math.max(0, Math.round(channel)));
    return clamped.toString(16).padStart(2, '0');
  };
  return `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`;
}

export function normalizeColor(color: string | RGB, name = 'color'): RGB {
  if (typeof color === 'string') {
    return parseHexColor(color);
  }
  if (!color || typeof color !== 'object') {
    throw new TypeError(`${name} must be a hex string or an { r, g, b } object.`);
  }
  const channels = [color.r, color.g, color.b];
  if (channels.some((channel) => typeof channel !== 'number' || !Number.isFinite(channel))) {
    throw new RangeError(`${name} channels must be finite numbers.`);
  }
  if (channels.some((channel) => channel < 0 || channel > 255)) {
    throw new RangeError(`${name} channels must be between 0 and 255.`);
  }
  return {
    r: Math.round(color.r),
    g: Math.round(color.g),
    b: Math.round(color.b),
  };
}

export function colorKey(r: number, g: number, b: number): number {
  return (r << 16) | (g << 8) | b;
}
