import { describe, expect, it } from 'vitest';
import { detectGrid, detectGridSize } from '../src/index';
import {
  boxBlur,
  makeImage,
  makePixelArt,
  mulberry32,
  nativeRectArt,
  addJitter,
  setPixel,
  upscaleImage,
  type RGBA,
} from './helpers';

function randomNoise(width: number, height: number, seed: number) {
  const rng = mulberry32(seed);
  const image = makeImage(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      setPixel(image, x, y, [
        Math.floor(rng() * 256),
        Math.floor(rng() * 256),
        Math.floor(rng() * 256),
        255,
      ]);
    }
  }
  return image;
}

function checkerboard(width: number, height: number) {
  const image = makeImage(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const color: RGBA = (x + y) % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255];
      setPixel(image, x, y, color);
    }
  }
  return image;
}

function gradient(width: number, height: number) {
  const image = makeImage(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      setPixel(image, x, y, [
        Math.round((x / (width - 1)) * 80 + 60),
        Math.round((y / (height - 1)) * 80 + 60),
        140,
        255,
      ]);
    }
  }
  return image;
}

describe('detectGrid', () => {
  it('detects exact block sizes for cleanly upscaled pixel art', () => {
    for (const factor of [2, 3, 4, 5, 6, 8, 12, 16, 24, 32]) {
      const art = makePixelArt(10, 8, 100 + factor, 0.1);
      const scaled = upscaleImage(art, factor);
      const result = detectGrid(scaled);
      expect(result.size, `factor ${factor}`).toBe(factor);
      expect(result.detected).toBe(true);
      expect(result.confidence).toBeGreaterThan(0.5);
    }
  });

  it('detects the same block size across different art layouts', () => {
    for (const [columns, rows] of [
      [16, 16],
      [12, 8],
      [8, 8],
      [6, 4],
      [4, 4],
    ] as const) {
      const art = makePixelArt(columns, rows, columns * 31 + rows, 0.08);
      const result = detectGrid(upscaleImage(art, 8));
      expect(result.size, `${columns}x${rows}`).toBe(8);
      expect(result.detected).toBe(true);
    }
  });

  it('detects clean grids with only vertical transitions (stripes)', () => {
    const stripes = makeImage(8, 3);
    for (let y = 0; y < stripes.height; y += 1) {
      for (let x = 0; x < stripes.width; x += 1) {
        const colors: RGBA[] = [
          [255, 0, 0, 255],
          [0, 200, 0, 255],
          [0, 0, 255, 255],
          [255, 220, 0, 255],
          [255, 255, 255, 255],
          [20, 20, 20, 255],
          [255, 0, 200, 255],
          [0, 200, 200, 255],
        ];
        setPixel(stripes, x, y, colors[x] ?? colors[0]!);
      }
    }
    const result = detectGrid(upscaleImage(stripes, 8));
    expect(result.size).toBe(8);
    expect(result.detected).toBe(true);
  });

  it('detects heavily noisy (anti-aliased) block art', () => {
    const art = makePixelArt(12, 12, 4242, 0);
    const scaled = addJitter(upscaleImage(art, 8), 10, 99);
    const result = detectGrid(scaled);
    expect(result.size).toBe(8);
    expect(result.detected).toBe(true);
  });

  it('detects blurred upscales via the boundary band', () => {
    const art8 = makePixelArt(12, 12, 808, 0.05);
    const blurred8 = boxBlur(upscaleImage(art8, 8), 2);
    expect(detectGrid(blurred8).size).toBe(8);

    const art16 = makePixelArt(12, 12, 1616, 0.05);
    const blurred16 = boxBlur(upscaleImage(art16, 16), 2);
    expect(detectGrid(blurred16).size).toBe(16);
  });

  it('handles transparent artwork and transparent-only blocks', () => {
    const art = makePixelArt(8, 8, 555, 0.5);
    const scaled = upscaleImage(art, 8);
    expect(detectGrid(scaled).size).toBe(8);
  });

  it('falls back to 1 on native 1x artwork and flat or gradient images', () => {
    const cases: Array<[string, ReturnType<typeof makeImage>]> = [
      ['empty', makeImage(32, 32)],
      ['solid', makeImage(32, 32, [10, 20, 30, 255])],
      ['1x1', makeImage(1, 1, [255, 255, 255, 255])],
      ['random noise', randomNoise(32, 32, 1234)],
      ['checkerboard', checkerboard(32, 32)],
      ['gradient', gradient(64, 64)],
      ['native rectangles', nativeRectArt(32, 32, 8, 7)],
    ];

    for (const [label, image] of cases) {
      const result = detectGrid(image);
      expect(result, label).toEqual({ size: 1, confidence: 0, detected: false });
      expect(detectGridSize(image), label).toBe(1);
    }
  });

  it('respects minSize and maxSize and validates options', () => {
    const scaled = upscaleImage(makePixelArt(10, 8, 77, 0), 16);
    expect(detectGrid(scaled).size).toBe(16);
    expect(detectGrid(scaled, { minSize: 12, maxSize: 32 }).size).toBe(16);
    expect(detectGrid(scaled, { maxSize: 8 }).size).toBe(8);
    expect(detectGrid(scaled, { minSize: 20, maxSize: 32 }).size).toBe(1);

    expect(() => detectGrid(scaled, { minSize: 1 })).toThrow(RangeError);
    expect(() => detectGrid(scaled, { maxSize: 1 })).toThrow(RangeError);
    expect(() => detectGrid(scaled, { minSize: 12, maxSize: 8 })).toThrow(RangeError);
  });

  it('exposes detectGridSize as a size-only wrapper', () => {
    const scaled = upscaleImage(makePixelArt(6, 6, 314, 0), 4);
    const detection = detectGrid(scaled);
    expect(detectGridSize(scaled)).toBe(detection.size);
    expect(detectGridSize(scaled)).toBe(4);
  });

  it('handles tiny images and unusual dimensions without throwing', () => {
    expect(detectGridSize(makeImage(2, 2, [255, 0, 0, 255]))).toBe(1);
    expect(detectGridSize(makeImage(3, 2, [255, 0, 0, 255]))).toBe(1);
    const wide = upscaleImage(makePixelArt(20, 2, 21, 0), 4);
    expect(detectGridSize(wide)).toBe(4);
  });
});
