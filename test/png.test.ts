import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng, readPngFile, writePngFile } from '../src/index';
import { ensureDir, getPixel, makeImage, makeTempDir, removeTempDir } from './helpers';
import { setPixel } from './helpers';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('PNG input/output', () => {
  let dir: string;

  beforeEach(() => {
    dir = makeTempDir('pixel-snap-png-');
  });

  afterEach(() => {
    removeTempDir(dir);
  });

  it('round-trips RGBA pixels through encodePng and decodePng', () => {
    const image = makeImage(3, 2);
    setPixel(image, 0, 0, [255, 0, 0, 255]);
    setPixel(image, 1, 0, [0, 255, 0, 128]);
    setPixel(image, 2, 0, [0, 0, 255, 1]);
    setPixel(image, 0, 1, [12, 34, 56, 0]);
    setPixel(image, 1, 1, [255, 255, 255, 255]);
    setPixel(image, 2, 1, [20, 16, 19, 255]);

    const encoded = encodePng(image);
    expect(Array.from(encoded.subarray(0, 8))).toEqual(PNG_SIGNATURE);

    const decoded = decodePng(encoded);
    expect(decoded.width).toBe(3);
    expect(decoded.height).toBe(2);
    expect(Array.from(decoded.data)).toEqual(Array.from(image.data));
    expect(getPixel(decoded, 1, 0)).toEqual([0, 255, 0, 128]);
    expect(getPixel(decoded, 1, 1)).toEqual([255, 255, 255, 255]);
  });

  it('writes files with parent directories and reads them back', () => {
    const image = makeImage(2, 2, [10, 20, 30, 255]);
    const filePath = path.join(dir, 'nested', 'deeper', 'image.png');
    writePngFile(filePath, image);

    const loaded = readPngFile(filePath);
    expect(loaded.width).toBe(2);
    expect(loaded.height).toBe(2);
    expect(Array.from(loaded.data)).toEqual(Array.from(image.data));
  });

  it('rejects invalid inputs and reports file errors with context', () => {
    expect(() => decodePng('not bytes' as never)).toThrow(TypeError);
    expect(() => decodePng(new Uint8Array([1, 2, 3, 4]))).toThrow(/Failed to decode PNG/);
    expect(() => encodePng({ width: 0, height: 1, data: new Uint8ClampedArray(0) })).toThrow(
      RangeError,
    );

    const missingPath = path.join(dir, 'missing.png');
    expect(() => readPngFile(missingPath)).toThrow(/Failed to read PNG file/);

    const badPath = path.join(ensureDir(path.join(dir, 'bad')), 'broken.png');
    writeFileSync(badPath, 'definitely not a png', 'utf8');
    expect(() => readPngFile(badPath)).toThrow(/Failed to read PNG file/);
  });
});
