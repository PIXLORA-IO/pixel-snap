import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_PALETTES,
  BUILTIN_PALETTE_NAMES,
  PALETTES,
  colorDistance,
  countColors,
  getBuiltinPalette,
  loadPalette,
  mapToPalette,
  medianCut,
  parseGplPalette,
  parseHexPalette,
  parseJascPalette,
  parsePalette,
  parsePaletteFile,
  quantizeImage,
} from '../src/index';
import type { Palette } from '../src/index';
import {
  getPixel,
  makeImage,
  makeTempDir,
  removeTempDir,
  setPixel,
  type RGBA,
} from './helpers';

const RED: RGBA = [255, 0, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const CLEAR: RGBA = [0, 0, 0, 0];

describe('medianCut', () => {
  it('splits two clusters into frequency-weighted representatives', () => {
    const image = makeImage(4, 1);
    setPixel(image, 0, 0, [10, 0, 0, 255]);
    setPixel(image, 1, 0, [20, 0, 0, 255]);
    setPixel(image, 2, 0, [0, 0, 250, 255]);
    setPixel(image, 3, 0, [0, 0, 255, 255]);

    const palette = medianCut(image, 2);
    expect(palette.name).toBe('median-cut');
    expect(palette.colors).toEqual([
      { r: 15, g: 0, b: 0 },
      { r: 0, g: 0, b: 253 },
    ]);
  });

  it('returns exact unique colors when the image already fits', () => {
    const image = makeImage(2, 1);
    setPixel(image, 0, 0, [5, 6, 7, 255]);
    setPixel(image, 1, 0, [8, 9, 10, 128]);

    const palette = medianCut(image, 4);
    expect(palette.colors).toEqual([
      { r: 5, g: 6, b: 7 },
      { r: 8, g: 9, b: 10 },
    ]);
  });

  it('weights representatives by pixel frequency', () => {
    const image = makeImage(3, 1);
    setPixel(image, 0, 0, RED);
    setPixel(image, 1, 0, RED);
    setPixel(image, 2, 0, BLUE);

    const palette = medianCut(image, 1);
    expect(palette.colors).toEqual([{ r: 170, g: 0, b: 85 }]);
  });

  it('handles empty, transparent, and single-color images', () => {
    expect(medianCut(makeImage(2, 2), 4).colors).toEqual([]);
    expect(medianCut(makeImage(2, 2, [10, 20, 30, 0]), 4).colors).toEqual([]);
    expect(medianCut(makeImage(2, 2, [10, 20, 30, 255]), 4).colors).toEqual([
      { r: 10, g: 20, b: 30 },
    ]);
  });

  it('validates input and color counts', () => {
    const image = makeImage(2, 2, RED);
    expect(() => medianCut(image, 0)).toThrow(RangeError);
    expect(() => medianCut(image, 1.5)).toThrow(RangeError);
    expect(() => medianCut(image, 65537)).toThrow(RangeError);
    expect(() => medianCut({ width: 1 } as never, 2)).toThrow(RangeError);
    expect(() => medianCut({ width: 1, height: 1, data: [] } as never, 2)).toThrow(TypeError);
  });
});

describe('quantizeImage', () => {
  it('quantizes to at most N colors while preserving alpha structure', () => {
    const image = makeImage(4, 4);
    for (let i = 0; i < 16; i += 1) {
      const x = i % 4;
      const y = Math.floor(i / 4);
      if (i === 0) {
        setPixel(image, x, y, [12, 34, 56, 0]);
      } else if (i === 15) {
        setPixel(image, x, y, [255, 128, 64, 200]);
      } else {
        setPixel(image, x, y, [i * 13, 255 - i * 9, i * 7, 255]);
      }
    }

    const result = quantizeImage(image, { colors: 4 });
    expect(countColors(result)).toBeLessThanOrEqual(4);
    expect(getPixel(result, 0, 0)).toEqual(CLEAR);
    expect(getPixel(result, 3, 3)[3]).toBe(200);
    expect(getPixel(image, 0, 0)).toEqual([12, 34, 56, 0]);
    expect(result).not.toBe(image);
    expect(result.data).not.toBe(image.data);
  });

  it('quantizes to a single color with colors: 1', () => {
    const image = makeImage(2, 1);
    setPixel(image, 0, 0, [100, 0, 0, 255]);
    setPixel(image, 1, 0, [200, 50, 0, 128]);

    const result = quantizeImage(image, { colors: 1 });
    expect(countColors(result)).toBe(1);
    expect(getPixel(result, 0, 0)[3]).toBe(255);
    expect(getPixel(result, 1, 0)[3]).toBe(128);
    expect(getPixel(result, 0, 0).slice(0, 3)).toEqual(getPixel(result, 1, 0).slice(0, 3));
  });

  it('returns an independent copy when no quantization option is given', () => {
    const image = makeImage(2, 2, [1, 2, 3, 255]);
    const result = quantizeImage(image);
    expect(result).toEqual(image);
    expect(result).not.toBe(image);
    expect(result.data).not.toBe(image.data);
  });

  it('rejects conflicting or invalid options', () => {
    const image = makeImage(2, 2, RED);
    expect(() => quantizeImage(image, { colors: 2, palette: 'pico8' })).toThrow(/not both/);
    expect(() => quantizeImage(image, { colors: 0 })).toThrow(RangeError);
    expect(() => quantizeImage(image, { colors: 1.5 })).toThrow(RangeError);
    expect(() => quantizeImage(image, { metric: 'lab' as never })).toThrow(RangeError);
    expect(() => quantizeImage(image, { palette: 'pico8', metric: 'cmyk' as never })).toThrow(
      RangeError,
    );
  });

  it('maps exact and near colors onto a built-in palette', () => {
    const image = makeImage(2, 2);
    setPixel(image, 0, 0, [255, 0, 77, 255]);
    setPixel(image, 1, 0, [250, 5, 80, 255]);
    setPixel(image, 0, 1, [0, 0, 0, 255]);
    setPixel(image, 1, 1, [255, 241, 232, 255]);

    const result = quantizeImage(image, { palette: 'pico8' });
    expect(getPixel(result, 0, 0)).toEqual([255, 0, 77, 255]);
    expect(getPixel(result, 1, 0)).toEqual([255, 0, 77, 255]);
    expect(getPixel(result, 0, 1)).toEqual([0, 0, 0, 255]);
    expect(getPixel(result, 1, 1)).toEqual([255, 241, 232, 255]);
  });

  it('clears transparent pixels and preserves alpha of visible pixels when mapping', () => {
    const image = makeImage(2, 1);
    setPixel(image, 0, 0, [99, 99, 99, 0]);
    setPixel(image, 1, 0, [250, 5, 80, 77]);

    const result = quantizeImage(image, { palette: 'pico8' });
    expect(getPixel(result, 0, 0)).toEqual(CLEAR);
    expect(getPixel(result, 1, 0)).toEqual([255, 0, 77, 77]);
  });

  it('distinguishes euclidean and perceptual distance metrics', () => {
    const image = makeImage(1, 1, [200, 100, 100, 255]);
    const palette: Palette = {
      name: 'metrics',
      colors: [
        { r: 200, g: 100, b: 0 },
        { r: 200, g: 180, b: 100 },
      ],
    };

    expect(getPixel(quantizeImage(image, { palette }), 0, 0)).toEqual([200, 180, 100, 255]);
    expect(getPixel(quantizeImage(image, { palette, metric: 'euclidean' }), 0, 0)).toEqual([
      200, 180, 100, 255,
    ]);
    expect(getPixel(quantizeImage(image, { palette, metric: 'perceptual' }), 0, 0)).toEqual([
      200, 100, 0, 255,
    ]);
  });

  it('keeps the first palette entry when distances tie', () => {
    const image = makeImage(1, 1, [10, 10, 10, 255]);
    const palette: Palette = {
      name: 'ties',
      colors: [
        { r: 0, g: 10, b: 10 },
        { r: 20, g: 10, b: 10 },
      ],
    };
    expect(getPixel(quantizeImage(image, { palette }), 0, 0)).toEqual([0, 10, 10, 255]);
  });
});

describe('colorDistance', () => {
  it('computes euclidean RGB distance', () => {
    const a = { r: 0, g: 0, b: 0 };
    const b = { r: 3, g: 4, b: 0 };
    expect(colorDistance(a, b, 'euclidean')).toBeCloseTo(5, 10);
    expect(colorDistance(a, a, 'euclidean')).toBe(0);
    expect(colorDistance(a, b, 'euclidean')).toBe(colorDistance(b, a, 'euclidean'));
    expect(colorDistance(a, b)).toBeCloseTo(5, 10);
  });

  it('computes perceptual distance asymmetrically weighted toward green', () => {
    const a = { r: 200, g: 100, b: 100 };
    const warm = { r: 200, g: 100, b: 0 };
    const green = { r: 200, g: 180, b: 100 };

    expect(colorDistance(a, warm, 'perceptual')).toBeLessThan(
      colorDistance(a, green, 'perceptual'),
    );
    expect(colorDistance(a, warm, 'euclidean')).toBeGreaterThan(
      colorDistance(a, green, 'euclidean'),
    );
    expect(colorDistance(a, warm, 'perceptual')).toBe(
      colorDistance(warm, a, 'perceptual'),
    );
    expect(colorDistance(a, a, 'perceptual')).toBe(0);
  });

  it('rejects unknown metrics', () => {
    const a = { r: 0, g: 0, b: 0 };
    expect(() => colorDistance(a, a, 'manhattan' as never)).toThrow(RangeError);
  });
});

describe('mapToPalette and countColors', () => {
  it('maps every visible pixel to the nearest palette color', () => {
    const image = makeImage(2, 1);
    setPixel(image, 0, 0, [0, 0, 0, 255]);
    setPixel(image, 1, 0, [255, 255, 255, 128]);

    const mapped = mapToPalette(image, 'gameboy');
    expect(getPixel(mapped, 0, 0)).toEqual([15, 56, 15, 255]);
    expect(getPixel(mapped, 1, 0)).toEqual([155, 188, 15, 128]);
  });

  it('counts unique visible colors regardless of alpha', () => {
    const image = makeImage(2, 2);
    setPixel(image, 0, 0, [255, 0, 0, 255]);
    setPixel(image, 1, 0, [255, 0, 0, 128]);
    setPixel(image, 0, 1, [0, 255, 0, 0]);
    setPixel(image, 1, 1, [0, 0, 255, 1]);

    expect(countColors(image)).toBe(2);
    expect(countColors(makeImage(2, 2))).toBe(0);
  });
});

describe('built-in palettes', () => {
  it('exposes the expected palettes and sizes', () => {
    expect(BUILTIN_PALETTE_NAMES).toEqual([
      'pico8',
      'gameboy',
      'endesga32',
      'sweetie16',
      'cga',
      'c64',
      'zxspectrum',
      'slso8',
      'nyx8',
      'steam-lords',
    ]);
    expect(PALETTES).toBe(BUILTIN_PALETTES);
    expect(getBuiltinPalette('pico8').colors).toHaveLength(16);
    expect(getBuiltinPalette('gameboy').colors).toHaveLength(4);
    expect(getBuiltinPalette('endesga32').colors).toHaveLength(32);
    expect(getBuiltinPalette('sweetie16').colors).toHaveLength(16);
    expect(getBuiltinPalette('cga').colors).toHaveLength(4);
    expect(getBuiltinPalette('c64').colors).toHaveLength(16);
    expect(getBuiltinPalette('zxspectrum').colors).toHaveLength(15);
    expect(getBuiltinPalette('slso8').colors).toHaveLength(8);
    expect(getBuiltinPalette('nyx8').colors).toHaveLength(8);
    expect(getBuiltinPalette('steam-lords').colors).toHaveLength(16);
  });

  it('contains the canonical palette colors', () => {
    expect(getBuiltinPalette('gameboy').colors).toEqual([
      { r: 15, g: 56, b: 15 },
      { r: 48, g: 98, b: 48 },
      { r: 139, g: 172, b: 15 },
      { r: 155, g: 188, b: 15 },
    ]);
    const pico8 = getBuiltinPalette('pico8').colors;
    expect(pico8[0]).toEqual({ r: 0, g: 0, b: 0 });
    expect(pico8[8]).toEqual({ r: 255, g: 0, b: 77 });
    expect(pico8[15]).toEqual({ r: 255, g: 204, b: 170 });
    expect(getBuiltinPalette('endesga32').colors[0]).toEqual({ r: 190, g: 74, b: 47 });
    expect(getBuiltinPalette('sweetie16').colors[0]).toEqual({ r: 26, g: 28, b: 44 });
    expect(getBuiltinPalette('cga').colors).toEqual([
      { r: 0, g: 0, b: 0 },
      { r: 85, g: 255, b: 255 },
      { r: 255, g: 85, b: 255 },
      { r: 255, g: 255, b: 255 },
    ]);
    expect(getBuiltinPalette('c64').colors[4]).toEqual({ r: 255, g: 255, b: 255 });
    expect(getBuiltinPalette('c64').colors[15]).toEqual({ r: 160, g: 87, b: 163 });
    expect(getBuiltinPalette('zxspectrum').colors[1]).toEqual({ r: 0, g: 0, b: 216 });
    expect(getBuiltinPalette('zxspectrum').colors[14]).toEqual({ r: 255, g: 255, b: 255 });
    expect(getBuiltinPalette('slso8').colors[0]).toEqual({ r: 13, g: 43, b: 69 });
    expect(getBuiltinPalette('slso8').colors[7]).toEqual({ r: 255, g: 236, b: 214 });
    expect(getBuiltinPalette('nyx8').colors[0]).toEqual({ r: 8, g: 20, b: 30 });
    expect(getBuiltinPalette('nyx8').colors[3]).toEqual({ r: 246, g: 214, b: 189 });
    expect(getBuiltinPalette('steam-lords').colors[0]).toEqual({ r: 33, g: 59, b: 37 });
    expect(getBuiltinPalette('steam-lords').colors[15]).toEqual({ r: 192, g: 209, b: 204 });
  });

  it('resolves aliases case-insensitively', () => {
    expect(getBuiltinPalette('PICO-8').name).toBe('pico8');
    expect(getBuiltinPalette(' Pico8 ').name).toBe('pico8');
    expect(getBuiltinPalette('GB').name).toBe('gameboy');
    expect(getBuiltinPalette('dmg').name).toBe('gameboy');
    expect(getBuiltinPalette('  Game Boy ').name).toBe('gameboy');
    expect(getBuiltinPalette('endesga-32').name).toBe('endesga32');
    expect(getBuiltinPalette('edg32').name).toBe('endesga32');
    expect(getBuiltinPalette('sweetie_16').name).toBe('sweetie16');
    expect(getBuiltinPalette('CGA').name).toBe('cga');
    expect(getBuiltinPalette('Commodore 64').name).toBe('c64');
    expect(getBuiltinPalette('C64').name).toBe('c64');
    expect(getBuiltinPalette('ZX Spectrum').name).toBe('zxspectrum');
    expect(getBuiltinPalette('spectrum').name).toBe('zxspectrum');
    expect(getBuiltinPalette('SLSO-8').name).toBe('slso8');
    expect(getBuiltinPalette('Nyx 8').name).toBe('nyx8');
    expect(getBuiltinPalette('Steam Lords').name).toBe('steam-lords');
  });

  it('returns fresh copies so callers cannot mutate the presets', () => {
    const first = getBuiltinPalette('gameboy');
    first.colors[0]!.r = 999;
    first.colors.pop();
    const second = getBuiltinPalette('gameboy');
    expect(second.colors).toHaveLength(4);
    expect(second.colors[0]).toEqual({ r: 15, g: 56, b: 15 });
    expect(first.colors).not.toBe(second.colors);
    expect(first.colors[0]).not.toBe(second.colors[0]);
  });

  it('rejects unknown built-in names', () => {
    expect(() => getBuiltinPalette('nes')).toThrow(/Unknown built-in palette "nes"/);
  });
});

describe('palette parsers and loaders', () => {
  let dir: string;

  beforeEach(() => {
    dir = makeTempDir('pixel-snap-palette-');
  });

  afterEach(() => {
    removeTempDir(dir);
  });

  it('parses Lospec-style .hex palettes with comments, BOM, and varied digit counts', () => {
    const text = [
      '\uFEFF; Lospec palette',
      '# My Palette',
      '// another comment',
      '',
      'ff004d ; hot pink',
      '#1D2B53',
      'abc',
      '#f00f',
      '#11223344 80%',
      '',
    ].join('\r\n');

    const palette = parseHexPalette(text, 'mine');
    expect(palette.name).toBe('mine');
    expect(palette.colors).toEqual([
      { r: 255, g: 0, b: 77 },
      { r: 29, g: 43, b: 83 },
      { r: 170, g: 187, b: 204 },
      { r: 255, g: 0, b: 0 },
      { r: 17, g: 34, b: 51 },
    ]);
    expect(parseHexPalette('ff004d').name).toBe('custom');
  });

  it('rejects invalid .hex lines with the line number', () => {
    expect(() => parseHexPalette('ff004d\nnot-a-color\n')).toThrow(
      /Invalid \.hex palette entry on line 2/,
    );
    expect(() => parseHexPalette('; only a comment\n\n')).toThrow(/does not contain any colors/);
    expect(() => parseHexPalette('')).toThrow(/does not contain any colors/);
    expect(() => parseHexPalette(42 as never)).toThrow(TypeError);
  });

  it('parses GIMP .gpl palettes with names and metadata', () => {
    const gpl = [
      'GIMP Palette',
      'Name: Test Palette',
      'Columns: 4',
      'Channels: RGB',
      '# a comment',
      '255   0  77 Hot Pink',
      '  0 255 128',
      '17\t34\t51 Deep Blue',
      '',
    ].join('\n');

    const palette = parseGplPalette(gpl, 'fallback');
    expect(palette.name).toBe('Test Palette');
    expect(palette.colors).toEqual([
      { r: 255, g: 0, b: 77, name: 'Hot Pink' },
      { r: 0, g: 255, b: 128 },
      { r: 17, g: 34, b: 51, name: 'Deep Blue' },
    ]);
  });

  it('handles .gpl name fallbacks, BOM, and case-insensitive headers', () => {
    expect(parseGplPalette('GIMP Palette\n1 2 3\n', 'fallback').name).toBe('fallback');
    expect(parseGplPalette('GIMP Palette\nName:   \n1 2 3\n', 'fallback').name).toBe('fallback');
    const palette = parseGplPalette('\uFEFFgimp palette\n0 0 0', 'x');
    expect(palette.name).toBe('x');
    expect(palette.colors).toEqual([{ r: 0, g: 0, b: 0 }]);
  });

  it('rejects malformed .gpl palettes', () => {
    expect(() => parseGplPalette('255 0 0 Red')).toThrow(/line 1 must be the "GIMP Palette" header/);
    expect(() => parseGplPalette('GIMP Palette\nName: Empty\n')).toThrow(
      /does not contain any colors/,
    );
    expect(() => parseGplPalette('GIMP Palette\n256 0 0 Too Red\n')).toThrow(
      /channels must be 0-255/,
    );
    expect(() => parseGplPalette('GIMP Palette\n12 34\n')).toThrow(
      /Invalid \.gpl palette entry on line 2/,
    );
    expect(() => parseGplPalette(42 as never)).toThrow(TypeError);
  });

  it('parses JASC-PAL .pal palettes', () => {
    const text = [
      'JASC-PAL',
      '0100',
      '3',
      '255 0 77',
      '0 255 128',
      '17\t34\t51',
      '',
    ].join('\r\n');

    const palette = parseJascPalette(text, 'fallback');
    expect(palette.name).toBe('fallback');
    expect(palette.colors).toEqual([
      { r: 255, g: 0, b: 77 },
      { r: 0, g: 255, b: 128 },
      { r: 17, g: 34, b: 51 },
    ]);

    const withBom = parseJascPalette('\uFEFFjasc-pal\n0100\n1\n0 0 0\n', 'x');
    expect(withBom.name).toBe('x');
    expect(withBom.colors).toEqual([{ r: 0, g: 0, b: 0 }]);
  });

  it('rejects malformed .pal palettes', () => {
    expect(() => parseJascPalette('')).toThrow(/line 1 must be the "JASC-PAL" header/);
    expect(() => parseJascPalette('0100\n1\n0 0 0')).toThrow(
      /line 1 must be the "JASC-PAL" header/,
    );
    expect(() => parseJascPalette('JASC-PAL\nversion\n1\n0 0 0')).toThrow(
      /line 2 must be the version number/,
    );
    expect(() => parseJascPalette('JASC-PAL\n0100\nmany\n0 0 0')).toThrow(
      /line 3 must be the color count/,
    );
    expect(() => parseJascPalette('JASC-PAL\n0100\n0\n')).toThrow(/does not contain any colors/);
    expect(() => parseJascPalette('JASC-PAL\n0100\n2\n0 0 0\n')).toThrow(
      /expected 2 colors but found 1/,
    );
    expect(() => parseJascPalette('JASC-PAL\n0100\n1\n0 0 0\n1 1 1')).toThrow(
      /unexpected content after 1 colors/,
    );
    expect(() => parseJascPalette('JASC-PAL\n0100\n1\n0 0')).toThrow(/Expected "R G B"/);
    expect(() => parseJascPalette('JASC-PAL\n0100\n1\n256 0 0')).toThrow(
      /channels must be 0-255/,
    );
    expect(() => parseJascPalette(42 as never)).toThrow(TypeError);
  });

  it('auto-detects palette format in parsePalette', () => {
    const gpl = parsePalette('\n  GIMP Palette\nName: Auto\n10 20 30\n', undefined, 'ignored');
    expect(gpl.name).toBe('Auto');
    expect(gpl.colors).toEqual([{ r: 10, g: 20, b: 30 }]);

    const hex = parsePalette('ff0000\n00ff00\n', undefined, 'two');
    expect(hex.name).toBe('two');
    expect(hex.colors).toEqual([
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 255, b: 0 },
    ]);

    expect(parsePalette('ff0000', 'hex').colors).toEqual([{ r: 255, g: 0, b: 0 }]);
    expect(() => parsePalette('ff0000', 'gpl')).toThrow(/GIMP Palette/);

    const jasc = parsePalette('\nJASC-PAL\n0100\n1\n1 2 3\n', undefined, 'auto');
    expect(jasc.name).toBe('auto');
    expect(jasc.colors).toEqual([{ r: 1, g: 2, b: 3 }]);
    expect(parsePalette('JASC-PAL\n0100\n1\n9 8 7\n', 'pal').colors).toEqual([
      { r: 9, g: 8, b: 7 },
    ]);
    expect(() => parsePalette('ff0000', 'pal')).toThrow(/JASC-PAL/);
    expect(() => parsePalette('ff0000', 'xyz' as never)).toThrow(/Unsupported palette format/);
  });

  it('reads palette files by extension and auto-detects unknown extensions', () => {
    const hexPath = path.join(dir, 'lospec.hex');
    writeFileSync(hexPath, 'ff0000\n00ff00\n', 'utf8');
    const hexPalette = parsePaletteFile(hexPath);
    expect(hexPalette.name).toBe('lospec');
    expect(hexPalette.colors).toEqual([
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 255, b: 0 },
    ]);

    const gplPath = path.join(dir, 'gimp.gpl');
    writeFileSync(gplPath, 'GIMP Palette\nName: GimpTest\n10 20 30\n', 'utf8');
    const gplPalette = parsePaletteFile(gplPath);
    expect(gplPalette.name).toBe('GimpTest');
    expect(gplPalette.colors).toEqual([{ r: 10, g: 20, b: 30 }]);

    const unknownPath = path.join(dir, 'unknown.pal');
    writeFileSync(unknownPath, '#010203\n', 'utf8');
    expect(parsePaletteFile(unknownPath)).toEqual({
      name: 'unknown',
      colors: [{ r: 1, g: 2, b: 3 }],
    });

    const jascPath = path.join(dir, 'jasc.pal');
    writeFileSync(jascPath, 'JASC-PAL\n0100\n2\n9 8 7\n6 5 4\n', 'utf8');
    expect(parsePaletteFile(jascPath)).toEqual({
      name: 'jasc',
      colors: [
        { r: 9, g: 8, b: 7 },
        { r: 6, g: 5, b: 4 },
      ],
    });

    expect(() => parsePaletteFile(path.join(dir, 'missing.hex'))).toThrow(
      /Failed to read palette file/,
    );
  });

  it('loadPalette resolves built-ins, files, and inline palettes', () => {
    expect(loadPalette('pico8').colors).toHaveLength(16);
    expect(loadPalette('GB').name).toBe('gameboy');

    const hexPath = path.join(dir, 'custom.hex');
    writeFileSync(hexPath, '102030\n', 'utf8');
    expect(loadPalette(hexPath)).toEqual({
      name: 'custom',
      colors: [{ r: 16, g: 32, b: 48 }],
    });

    const gplPath = path.join(dir, 'named.gpl');
    writeFileSync(gplPath, 'GIMP Palette\nName: Named File\n1 2 3 First\n', 'utf8');
    expect(loadPalette(gplPath)).toEqual({
      name: 'Named File',
      colors: [{ r: 1, g: 2, b: 3, name: 'First' }],
    });

    const inline: Palette = {
      name: 'inline',
      colors: [
        { r: 10.4, g: 20.6, b: 30, name: 'rounded' },
        { r: 0, g: 0, b: 0 },
      ],
    };
    expect(loadPalette(inline)).toEqual({
      name: 'inline',
      colors: [
        { r: 10, g: 21, b: 30, name: 'rounded' },
        { r: 0, g: 0, b: 0 },
      ],
    });
  });

  it('loadPalette returns fresh copies and validates bad sources', () => {
    const pico = loadPalette('pico8');
    pico.colors.pop();
    expect(loadPalette('pico8').colors).toHaveLength(16);

    expect(() => loadPalette('')).toThrow(/must not be empty/);
    expect(() => loadPalette('   ')).toThrow(/must not be empty/);
    expect(() => loadPalette('not-a-real-palette-or-file')).toThrow(/Unknown palette/);
    expect(() => loadPalette('definitely-missing.hex')).toThrow(/Unknown palette/);
    expect(() => loadPalette({ name: 'bad', colors: [] })).toThrow(/at least one color/);
    expect(() => loadPalette({ name: 'bad', colors: [{ r: 300, g: 0, b: 0 }] })).toThrow(
      RangeError,
    );
    expect(() => loadPalette(null as never)).toThrow(TypeError);
    expect(() => loadPalette({ name: 5, colors: [] } as never)).toThrow(TypeError);
  });
});
