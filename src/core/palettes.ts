import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Palette, PaletteColor } from '../types';
import { isHexColorToken, normalizeColor, parseHexColor } from './utils';

export type BuiltinPaletteName = 'pico8' | 'gameboy' | 'endesga32' | 'sweetie16';

export type PaletteFormat = 'hex' | 'gpl';

const BUILTIN_HEX: Record<BuiltinPaletteName, readonly string[]> = {
  pico8: [
    '000000', '1d2b53', '7e2553', '008751',
    'ab5236', '5f574f', 'c2c3c7', 'fff1e8',
    'ff004d', 'ffa300', 'ffec27', '00e436',
    '29adff', '83769c', 'ff77a8', 'ffccaa',
  ],
  gameboy: ['0f380f', '306230', '8bac0f', '9bbc0f'],
  endesga32: [
    'be4a2f', 'd77643', 'ead4aa', 'e4a672', 'b86f50', '733e39', '3e2731', 'a22633',
    'e43b44', 'f77622', 'feae34', 'fee761', '63c74d', '3e8948', '265c42', '193c3e',
    '124e89', '0099db', '2ce8f5', 'ffffff', 'c0cbdc', '8b9bb4', '5a6988', '3a4466',
    '262b44', '181425', 'ff0044', '68386c', 'b55088', 'f6757a', 'e8b796', 'c28569',
  ],
  sweetie16: [
    '1a1c2c', '5d275d', 'b13e53', 'ef7d57',
    'ffcd75', 'a7f070', '38b764', '257179',
    '29366f', '3b5dc9', '41a6f6', '73eff7',
    'f4f4f4', '94b0c2', '566c86', '333c57',
  ],
};

const PALETTE_ALIASES: Record<string, BuiltinPaletteName> = {
  pico8: 'pico8',
  'pico-8': 'pico8',
  gameboy: 'gameboy',
  'game-boy': 'gameboy',
  'gameboy-dmg': 'gameboy',
  gb: 'gameboy',
  dmg: 'gameboy',
  endesga32: 'endesga32',
  'endesga-32': 'endesga32',
  edg32: 'endesga32',
  sweetie16: 'sweetie16',
  'sweetie-16': 'sweetie16',
};

function defineBuiltin(name: BuiltinPaletteName, hexes: readonly string[]): Palette {
  return {
    name,
    colors: hexes.map((hex) => {
      const rgb = parseHexColor(hex);
      return { r: rgb.r, g: rgb.g, b: rgb.b };
    }),
  };
}

/** Built-in palettes keyed by their canonical lowercase name. */
export const BUILTIN_PALETTES: Readonly<Record<BuiltinPaletteName, Palette>> = Object.freeze({
  pico8: defineBuiltin('pico8', BUILTIN_HEX.pico8),
  gameboy: defineBuiltin('gameboy', BUILTIN_HEX.gameboy),
  endesga32: defineBuiltin('endesga32', BUILTIN_HEX.endesga32),
  sweetie16: defineBuiltin('sweetie16', BUILTIN_HEX.sweetie16),
});

/** Alias for BUILTIN_PALETTES. */
export const PALETTES = BUILTIN_PALETTES;

export const BUILTIN_PALETTE_NAMES: readonly BuiltinPaletteName[] = Object.freeze([
  'pico8',
  'gameboy',
  'endesga32',
  'sweetie16',
]);

function clonePalette(palette: Palette): Palette {
  return {
    name: palette.name,
    colors: palette.colors.map((color) => ({ ...color })),
  };
}

function resolveBuiltinName(name: string): BuiltinPaletteName | null {
  const key = name.trim().toLowerCase().replace(/[\s_]+/g, '-');
  return PALETTE_ALIASES[key] ?? null;
}

/** Returns a fresh copy of a built-in palette. */
export function getBuiltinPalette(name: string): Palette {
  const canonical = resolveBuiltinName(name);
  if (!canonical) {
    throw new Error(
      `Unknown built-in palette "${name}". Available palettes: ${BUILTIN_PALETTE_NAMES.join(', ')}.`,
    );
  }
  return clonePalette(BUILTIN_PALETTES[canonical]);
}

function validateInlinePalette(palette: Palette): Palette {
  if (!palette || typeof palette !== 'object') {
    throw new TypeError('palette must be a Palette object, a built-in name, or a palette file path.');
  }
  if (typeof palette.name !== 'string') {
    throw new TypeError('palette.name must be a string.');
  }
  if (!Array.isArray(palette.colors) || palette.colors.length === 0) {
    throw new Error('Palette must contain at least one color.');
  }
  const colors: PaletteColor[] = palette.colors.map((color, index) => {
    const normalized = normalizeColor(color, `palette.colors[${index}]`);
    const output: PaletteColor = { r: normalized.r, g: normalized.g, b: normalized.b };
    if (color.name !== undefined) {
      if (typeof color.name !== 'string') {
        throw new TypeError(`palette.colors[${index}].name must be a string when provided.`);
      }
      output.name = color.name;
    }
    return output;
  });
  return { name: palette.name, colors };
}

function stripInlineComment(line: string): string {
  let cut = line.length;
  const semicolon = line.indexOf(';');
  if (semicolon !== -1) cut = Math.min(cut, semicolon);
  const slashes = line.indexOf('//');
  if (slashes !== -1) cut = Math.min(cut, slashes);
  return line.slice(0, cut).trim();
}

/**
 * Parses a Lospec-style .hex palette. Accepts one color per line with or
 * without a leading "#", blank lines, and comments starting with ";" or "//".
 * Lines beginning with "#" followed by non-hex text are treated as comments.
 */
export function parseHexPalette(text: string, name = 'custom'): Palette {
  if (typeof text !== 'string') {
    throw new TypeError('.hex palette content must be a string.');
  }
  const colors: PaletteColor[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index] ?? '';
    const lineNo = index + 1;
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('//')) continue;

    const hashless = line.startsWith('#') ? line.slice(1).trim() : line;
    if (!hashless) continue;

    const withoutComment = stripInlineComment(hashless);
    if (!withoutComment) continue;

    const token = withoutComment.split(/[\s,]+/)[0] ?? '';
    if (!isHexColorToken(token)) {
      if (line.startsWith('#')) {
        // "# palette title" or "# a comment line" — not a color.
        continue;
      }
      throw new Error(
        `Invalid .hex palette entry on line ${lineNo}: "${line}". Expected a 3, 4, 6, or 8 digit hex color.`,
      );
    }

    const rgb = parseHexColor(token);
    colors.push({ r: rgb.r, g: rgb.g, b: rgb.b });
  }

  if (colors.length === 0) {
    throw new Error(`.hex palette "${name}" does not contain any colors.`);
  }
  return { name, colors };
}

/**
 * Parses a GIMP .gpl palette, preserving optional color names.
 */
export function parseGplPalette(text: string, name = 'custom'): Palette {
  if (typeof text !== 'string') {
    throw new TypeError('.gpl palette content must be a string.');
  }
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const colors: PaletteColor[] = [];
  let sawHeader = false;
  let paletteName: string | undefined;

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index] ?? '';
    const lineNo = index + 1;
    const line = rawLine.trim();
    if (!line) continue;

    if (!sawHeader) {
      if (!/^GIMP Palette$/i.test(line)) {
        throw new Error(
          `Invalid .gpl palette: line ${lineNo} must be the "GIMP Palette" header (found "${line}").`,
        );
      }
      sawHeader = true;
      continue;
    }

    if (line.startsWith('#')) continue;

    if (/^Name\s*:/i.test(line)) {
      const value = line.slice(line.indexOf(':') + 1).trim();
      if (value) paletteName = value;
      continue;
    }
    if (/^(Columns|Channels)\s*:/i.test(line)) continue;

    const match = /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/.exec(line);
    if (!match) {
      throw new Error(
        `Invalid .gpl palette entry on line ${lineNo}: "${line}". Expected "R G B [name]" with values from 0 to 255.`,
      );
    }
    const r = Number.parseInt(match[1] ?? '', 10);
    const g = Number.parseInt(match[2] ?? '', 10);
    const b = Number.parseInt(match[3] ?? '', 10);
    if (r > 255 || g > 255 || b > 255) {
      throw new Error(`Invalid .gpl palette entry on line ${lineNo}: RGB channels must be 0-255.`);
    }
    const color: PaletteColor = { r, g, b };
    const colorName = match[4]?.trim();
    if (colorName) color.name = colorName;
    colors.push(color);
  }

  if (!sawHeader) {
    throw new Error('Invalid .gpl palette: missing "GIMP Palette" header.');
  }
  if (colors.length === 0) {
    throw new Error(`.gpl palette "${name}" does not contain any colors.`);
  }
  return { name: paletteName ?? name, colors };
}

function isGplContent(text: string): boolean {
  const firstLine = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return firstLine !== undefined && /^GIMP Palette$/i.test(firstLine);
}

/**
 * Parses palette text. When format is omitted it auto-detects .gpl content
 * via the "GIMP Palette" header and otherwise treats the text as .hex.
 */
export function parsePalette(text: string, format?: PaletteFormat, name = 'custom'): Palette {
  const resolvedFormat = format ?? (isGplContent(text) ? 'gpl' : 'hex');
  return resolvedFormat === 'gpl' ? parseGplPalette(text, name) : parseHexPalette(text, name);
}

/** Reads and parses a .hex or .gpl palette file. */
export function parsePaletteFile(filePath: string): Palette {
  let content: string;
  try {
    content = readFileSync(filePath, 'utf8');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read palette file "${filePath}": ${detail}`);
  }
  const extension = path.extname(filePath).toLowerCase();
  const format: PaletteFormat | undefined =
    extension === '.gpl' ? 'gpl' : extension === '.hex' ? 'hex' : undefined;
  const fallbackName = path.basename(filePath, extension) || 'custom';
  return parsePalette(content, format, fallbackName);
}

/**
 * Resolves a palette source: a built-in palette name (case-insensitive), a
 * path to a .hex/.gpl file, or an inline Palette object.
 */
export function loadPalette(source: string | Palette): Palette {
  if (typeof source !== 'string') {
    return validateInlinePalette(source);
  }
  const trimmed = source.trim();
  if (!trimmed) {
    throw new Error('Palette source must not be empty.');
  }

  const builtin = resolveBuiltinName(trimmed);
  if (builtin) {
    return clonePalette(BUILTIN_PALETTES[builtin]);
  }

  const filePath = path.resolve(trimmed);
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    throw new Error(
      `Unknown palette "${source}". Use a built-in palette (${BUILTIN_PALETTE_NAMES.join(', ')}) or a path to an existing .hex or .gpl file.`,
    );
  }
  return parsePaletteFile(filePath);
}
