import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import type { PixelGrid } from '../types';
import { assertPixelGrid, createGrid } from '../core/utils';

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Decodes a PNG buffer (any color type supported by pngjs) into an 8-bit RGBA
 * PixelGrid. No native bindings are involved.
 */
export function decodePng(input: Uint8Array): PixelGrid {
  if (!(input instanceof Uint8Array)) {
    throw new TypeError('PNG input must be a Buffer or Uint8Array.');
  }
  let png: PNG;
  try {
    png = PNG.sync.read(Buffer.from(input));
  } catch (error) {
    throw new Error(`Failed to decode PNG: ${describeError(error)}`);
  }
  const image = createGrid(png.width, png.height);
  if (png.data.length < image.data.length) {
    throw new Error(
      `Decoded PNG buffer is smaller than expected (${png.data.length} bytes for ${png.width}x${png.height}).`,
    );
  }
  image.data.set(png.data.subarray(0, image.data.length));
  return image;
}

/**
 * Encodes an RGBA PixelGrid as an 8-bit RGBA PNG buffer.
 */
export function encodePng(image: PixelGrid): Buffer {
  assertPixelGrid(image);
  const png = new PNG({
    width: image.width,
    height: image.height,
    colorType: 6,
    inputColorType: 6,
    bitDepth: 8,
    inputHasAlpha: true,
  });
  png.data = Buffer.from(image.data);
  try {
    return PNG.sync.write(png, {
      colorType: 6,
      inputColorType: 6,
      bitDepth: 8,
      inputHasAlpha: true,
    });
  } catch (error) {
    throw new Error(`Failed to encode PNG: ${describeError(error)}`);
  }
}

/** Reads and decodes a PNG file into an RGBA PixelGrid. */
export function readPngFile(filePath: string): PixelGrid {
  let bytes: Buffer;
  try {
    bytes = readFileSync(filePath);
  } catch (error) {
    throw new Error(`Failed to read PNG file "${filePath}": ${describeError(error)}`);
  }
  try {
    return decodePng(bytes);
  } catch (error) {
    throw new Error(`Failed to read PNG file "${filePath}": ${describeError(error)}`);
  }
}

/** Encodes an RGBA PixelGrid and writes it as a PNG file, creating parent directories. */
export function writePngFile(filePath: string, image: PixelGrid): void {
  assertPixelGrid(image);
  const buffer = encodePng(image);
  try {
    mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
    writeFileSync(filePath, buffer);
  } catch (error) {
    throw new Error(`Failed to write PNG file "${filePath}": ${describeError(error)}`);
  }
}
