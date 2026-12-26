import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runCli } from '../src/cli';
import { VERSION, readPngFile, writePngFile } from '../src/index';
import type { PixelGrid } from '../src/index';
import {
  ensureDir,
  fillRect,
  getPixel,
  makeImage,
  makePixelArt,
  makeTempDir,
  removeTempDir,
  setPixel,
  upscaleImage,
  type RGBA,
} from './helpers';

const RED: RGBA = [255, 0, 0, 255];
const GREEN: RGBA = [0, 255, 0, 255];
const BLUE: RGBA = [0, 0, 255, 255];
const WHITE: RGBA = [255, 255, 255, 255];
const YELLOW: RGBA = [255, 255, 0, 255];

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function run(args: string[], cwd: string): Promise<CliResult> {
  let stdout = '';
  let stderr = '';
  const code = await runCli(args, {
    cwd,
    writeStdout: (chunk) => {
      stdout += chunk;
    },
    writeStderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { code, stdout, stderr };
}

/** 2x2 grid of solid blocks with the requested block size. */
function makeQuadrantImage(blockSize: number): PixelGrid {
  const image = makeImage(blockSize * 2, blockSize * 2);
  fillRect(image, 0, 0, blockSize, blockSize, RED);
  fillRect(image, blockSize, 0, blockSize, blockSize, GREEN);
  fillRect(image, 0, blockSize, blockSize, blockSize, BLUE);
  fillRect(image, blockSize, blockSize, blockSize, blockSize, WHITE);
  return image;
}

/** 4x4 sheet laid out as a 2x2 grid of 2x2 frames with a marker pixel. */
function makeCliSheet(): PixelGrid {
  const sheet = makeImage(4, 4);
  fillRect(sheet, 0, 0, 2, 2, RED);
  fillRect(sheet, 2, 0, 2, 2, GREEN);
  fillRect(sheet, 0, 2, 2, 2, BLUE);
  fillRect(sheet, 2, 2, 2, 2, WHITE);
  setPixel(sheet, 1, 0, YELLOW);
  return sheet;
}

function writeScaledArt(
  filePath: string,
  columns: number,
  rows: number,
  factor: number,
  seed: number,
): void {
  const art = makePixelArt(columns, rows, seed, 0);
  writePngFile(filePath, upscaleImage(art, factor));
}

describe('pixel-snap CLI', () => {
  let dir: string;

  beforeEach(() => {
    dir = makeTempDir('pixel-snap-cli-');
  });

  afterEach(() => {
    removeTempDir(dir);
  });

  it('prints the version and help text', async () => {
    const version = await run(['--version'], dir);
    expect(version.code).toBe(0);
    expect(version.stdout.trim()).toBe(VERSION);
    expect(version.stderr).toBe('');
    expect((await run(['-V'], dir)).stdout.trim()).toBe(VERSION);

    const help = await run(['--help'], dir);
    expect(help.code).toBe(0);
    expect(help.stderr).toBe('');
    for (const snippet of [
      'Usage: pixel-snap',
      '--grid <size>',
      '--colors <n>',
      '--palette <name|path>',
      '--alpha-threshold <0-255>',
      '--outline <hex>',
      '--despeckle',
      '--trim',
      '--trim-padding <n>',
      '--slice <cols>x<rows>',
      '--tile <w>x<h>',
      '--margin <n>',
      '--spacing <n>',
      '--pack',
      '--columns <n>',
      '--padding <n>',
      '--format <format>',
      '--json',
      'Examples:',
      'Built-in palettes: pico8, gameboy, endesga32, sweetie16, cga, c64, zxspectrum, slso8, nyx8, steam-lords',
      'Palette files:     .hex (Lospec), .gpl (GIMP), .pal (JASC-PAL)',
      'Metadata formats:  phaser (default), godot, aseprite, unity',
    ]) {
      expect(help.stdout, snippet).toContain(snippet);
    }
  });

  it('converts a single sprite to a snapped PNG with an explicit grid', async () => {
    writePngFile(path.join(dir, 'input.png'), makeQuadrantImage(4));
    const result = await run(['input.png', '-o', 'output.png', '--grid', '4'], dir);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('input.png -> output.png');
    expect(result.stdout).toContain('8x8 -> 2x2');
    expect(result.stdout).toContain('grid 4');
    expect(result.stdout).toContain('4 colors');

    const output = readPngFile(path.join(dir, 'output.png'));
    expect(output.width).toBe(2);
    expect(output.height).toBe(2);
    expect(getPixel(output, 0, 0)).toEqual(RED);
    expect(getPixel(output, 1, 0)).toEqual(GREEN);
    expect(getPixel(output, 0, 1)).toEqual(BLUE);
    expect(getPixel(output, 1, 1)).toEqual(WHITE);
  });

  it('writes <name>.snapped.png next to the input when -o is omitted', async () => {
    writePngFile(path.join(dir, 'sprite.png'), makeQuadrantImage(4));
    const result = await run(['sprite.png', '--grid', '4'], dir);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('sprite.png -> sprite.snapped.png');
    const outPath = path.join(dir, 'sprite.snapped.png');
    expect(existsSync(outPath)).toBe(true);
    expect(readPngFile(outPath).width).toBe(2);
  });

  it('treats an existing directory as the output folder for a single input', async () => {
    writePngFile(path.join(dir, 'sprite.png'), makeQuadrantImage(4));
    const outDir = ensureDir(path.join(dir, 'clean'));
    const result = await run(['sprite.png', '-o', 'clean', '--grid', '4'], dir);
    expect(result.code).toBe(0);
    expect(existsSync(path.join(outDir, 'sprite.png'))).toBe(true);
  });

  it('prints a pure JSON summary with --json', async () => {
    writePngFile(path.join(dir, 'input.png'), makeQuadrantImage(4));
    const result = await run(
      ['input.png', '-o', 'output.png', '--grid', '4', '--colors', '2', '--json'],
      dir,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const summary = JSON.parse(result.stdout) as {
      ok: boolean;
      command: string;
      outputs: Array<Record<string, unknown>>;
    };
    expect(summary.ok).toBe(true);
    expect(summary.command).toBe('convert');
    expect(summary.outputs).toHaveLength(1);
    const entry = summary.outputs[0]!;
    expect(entry.input).toBe(path.join(dir, 'input.png'));
    expect(entry.output).toBe(path.join(dir, 'output.png'));
    expect(entry.inputWidth).toBe(8);
    expect(entry.inputHeight).toBe(8);
    expect(entry.outputWidth).toBe(2);
    expect(entry.outputHeight).toBe(2);
    expect(entry.snappedWidth).toBe(2);
    expect(entry.snappedHeight).toBe(2);
    expect(entry.grid).toBe(4);
    expect(entry.gridRequested).toBe(4);
    expect(entry.gridDetected).toBe(false);
    expect(entry.mode).toBe('majority');
    expect(entry.scale).toBe(1);
    expect(entry.colors).toBe(2);
    expect(entry.palette).toBeNull();
    expect(entry.outline).toBeNull();

    const output = readPngFile(path.join(dir, 'output.png'));
    expect(output.width).toBe(2);
    const colors = new Set<string>();
    for (let i = 0; i < output.data.length; i += 4) {
      if ((output.data[i + 3] ?? 0) === 0) continue;
      colors.add(`${output.data[i]},${output.data[i + 1]},${output.data[i + 2]}`);
    }
    expect(colors.size).toBe(2);
  });

  it('auto-detects the pixel grid by default', async () => {
    writeScaledArt(path.join(dir, 'art.png'), 8, 8, 4, 321);
    const result = await run(['art.png', '-o', 'out.png', '--json'], dir);
    expect(result.code).toBe(0);
    const summary = JSON.parse(result.stdout) as { outputs: Array<Record<string, unknown>> };
    const entry = summary.outputs[0]!;
    expect(entry.gridRequested).toBe('auto');
    expect(entry.grid).toBe(4);
    expect(entry.gridDetected).toBe(true);
    expect(entry.snappedWidth).toBe(8);
    expect(entry.snappedHeight).toBe(8);
    expect(entry.outputWidth).toBe(8);
    expect(entry.outputHeight).toBe(8);

    const output = readPngFile(path.join(dir, 'out.png'));
    expect(output.width).toBe(8);
    expect(output.height).toBe(8);

    const human = await run(['art.png', '-o', 'out2.png'], dir);
    expect(human.code).toBe(0);
    expect(human.stdout).toContain('grid 4 auto');
  });

  it('supports --scale and --mode center', async () => {
    writePngFile(path.join(dir, 'input.png'), makeQuadrantImage(4));
    const scaled = await run(
      ['input.png', '-o', 'scaled.png', '--grid', '4', '--scale', '3', '--json'],
      dir,
    );
    expect(scaled.code).toBe(0);
    const summary = JSON.parse(scaled.stdout) as { outputs: Array<Record<string, unknown>> };
    expect(summary.outputs[0]!.snappedWidth).toBe(2);
    expect(summary.outputs[0]!.outputWidth).toBe(6);
    expect(summary.outputs[0]!.outputHeight).toBe(6);
    expect(summary.outputs[0]!.scale).toBe(3);

    const scaledImage = readPngFile(path.join(dir, 'scaled.png'));
    expect(scaledImage.width).toBe(6);
    expect(scaledImage.height).toBe(6);
    expect(getPixel(scaledImage, 0, 0)).toEqual(RED);
    expect(getPixel(scaledImage, 2, 2)).toEqual(RED);
    expect(getPixel(scaledImage, 3, 0)).toEqual(GREEN);
    expect(getPixel(scaledImage, 5, 5)).toEqual(WHITE);

    const centerImage = makeImage(4, 4, RED);
    setPixel(centerImage, 2, 2, BLUE);
    writePngFile(path.join(dir, 'center.png'), centerImage);

    const majority = await run(
      ['center.png', '-o', 'majority.png', '--grid', '4', '--mode', 'majority'],
      dir,
    );
    expect(majority.code).toBe(0);
    expect(getPixel(readPngFile(path.join(dir, 'majority.png')), 0, 0)).toEqual(RED);

    const center = await run(
      ['center.png', '-o', 'center-out.png', '--grid', '4', '--mode', 'center', '--json'],
      dir,
    );
    expect(center.code).toBe(0);
    expect(JSON.parse(center.stdout).outputs[0].mode).toBe('center');
    expect(getPixel(readPngFile(path.join(dir, 'center-out.png')), 0, 0)).toEqual(BLUE);
  });

  it('maps colors to built-in palettes and custom .hex/.gpl files', async () => {
    const input = makeImage(2, 2);
    setPixel(input, 0, 0, [250, 5, 80, 255]);
    setPixel(input, 1, 0, [0, 0, 0, 255]);
    setPixel(input, 0, 1, [255, 0, 0, 0]);
    setPixel(input, 1, 1, [255, 255, 255, 255]);
    writePngFile(path.join(dir, 'input.png'), input);

    const builtin = await run(
      ['input.png', '-o', 'pico.png', '--grid', '1', '--palette', 'pico8', '--json'],
      dir,
    );
    expect(builtin.code).toBe(0);
    const summary = JSON.parse(builtin.stdout) as { outputs: Array<Record<string, unknown>> };
    expect(summary.outputs[0]!.palette).toBe('pico8');
    const pico = readPngFile(path.join(dir, 'pico.png'));
    expect(getPixel(pico, 0, 0)).toEqual([255, 0, 77, 255]);
    expect(getPixel(pico, 1, 0)).toEqual([0, 0, 0, 255]);
    expect(getPixel(pico, 0, 1)).toEqual([0, 0, 0, 0]);
    expect(getPixel(pico, 1, 1)).toEqual([255, 241, 232, 255]);

    writeFileSync(path.join(dir, 'palette.hex'), '; custom\nff0000\n00ff00\n', 'utf8');
    const near = makeImage(2, 1);
    setPixel(near, 0, 0, [250, 10, 10, 255]);
    setPixel(near, 1, 0, [10, 240, 20, 255]);
    writePngFile(path.join(dir, 'near.png'), near);
    const hexRun = await run(
      ['near.png', '-o', 'hex.png', '--grid', '1', '--palette', 'palette.hex'],
      dir,
    );
    expect(hexRun.code).toBe(0);
    const hexOut = readPngFile(path.join(dir, 'hex.png'));
    expect(getPixel(hexOut, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(getPixel(hexOut, 1, 0)).toEqual([0, 255, 0, 255]);

    writeFileSync(
      path.join(dir, 'gimp.gpl'),
      'GIMP Palette\nName: CLI Test\nColumns: 2\n# comment\n0 0 255 Blue\n',
      'utf8',
    );
    writePngFile(path.join(dir, 'blueish.png'), makeImage(1, 1, [10, 10, 250, 255]));
    const gplRun = await run(
      ['blueish.png', '-o', 'gpl.png', '--grid', '1', '--palette', 'gimp.gpl', '--json'],
      dir,
    );
    expect(gplRun.code).toBe(0);
    expect(JSON.parse(gplRun.stdout).outputs[0].palette).toBe('gimp.gpl');
    expect(getPixel(readPngFile(path.join(dir, 'gpl.png')), 0, 0)).toEqual([0, 0, 255, 255]);
  });

  it('supports JASC .pal palettes and the new built-in palettes', async () => {
    writeFileSync(path.join(dir, 'paint.pal'), 'JASC-PAL\n0100\n2\n255 0 0\n0 0 255\n', 'utf8');
    writePngFile(path.join(dir, 'warm.png'), makeImage(1, 1, [250, 10, 10, 255]));
    const palRun = await run(
      ['warm.png', '-o', 'pal-out.png', '--grid', '1', '--palette', 'paint.pal', '--json'],
      dir,
    );
    expect(palRun.code).toBe(0);
    expect(palRun.stderr).toBe('');
    expect(JSON.parse(palRun.stdout).outputs[0].palette).toBe('paint.pal');
    expect(getPixel(readPngFile(path.join(dir, 'pal-out.png')), 0, 0)).toEqual([255, 0, 0, 255]);

    writePngFile(path.join(dir, 'dark.png'), makeImage(1, 1, [0, 0, 0, 255]));
    const nyxRun = await run(
      ['dark.png', '-o', 'nyx-out.png', '--grid', '1', '--palette', 'Nyx 8', '--json'],
      dir,
    );
    expect(nyxRun.code).toBe(0);
    expect(JSON.parse(nyxRun.stdout).outputs[0].palette).toBe('Nyx 8');
    expect(getPixel(readPngFile(path.join(dir, 'nyx-out.png')), 0, 0)).toEqual([8, 20, 30, 255]);

    const c64Run = await run(
      ['warm.png', '-o', 'c64-out.png', '--grid', '1', '--palette', 'commodore64', '--json'],
      dir,
    );
    expect(c64Run.code).toBe(0);
    expect(getPixel(readPngFile(path.join(dir, 'c64-out.png')), 0, 0)).toEqual([159, 78, 68, 255]);
  });

  it('supports --metric euclidean and perceptual', async () => {
    writeFileSync(path.join(dir, 'metric.hex'), 'c86400\nc8b464\n', 'utf8');
    writePngFile(path.join(dir, 'pixel.png'), makeImage(1, 1, [200, 100, 100, 255]));

    const euclidean = await run(
      ['pixel.png', '-o', 'euclid.png', '--grid', '1', '--palette', 'metric.hex'],
      dir,
    );
    expect(euclidean.code).toBe(0);
    expect(getPixel(readPngFile(path.join(dir, 'euclid.png')), 0, 0)).toEqual([200, 180, 100, 255]);

    const perceptual = await run(
      [
        'pixel.png',
        '-o',
        'percept.png',
        '--grid',
        '1',
        '--palette',
        'metric.hex',
        '--metric',
        'perceptual',
        '--json',
      ],
      dir,
    );
    expect(perceptual.code).toBe(0);
    expect(JSON.parse(perceptual.stdout).outputs[0].palette).toBe('metric.hex');
    expect(getPixel(readPngFile(path.join(dir, 'percept.png')), 0, 0)).toEqual([200, 100, 0, 255]);
  });

  it('cleans alpha with --alpha-threshold and adds outlines', async () => {
    const image = makeImage(3, 3);
    setPixel(image, 1, 1, RED);
    for (let x = 0; x < 3; x += 1) {
      for (let y = 0; y < 3; y += 1) {
        if (x === 1 && y === 1) continue;
        setPixel(image, x, y, [0, 255, 0, 100]);
      }
    }
    writePngFile(path.join(dir, 'input.png'), image);

    const outlined = await run(
      ['input.png', '-o', 'outlined.png', '--grid', '1', '--outline', '#141013', '--json'],
      dir,
    );
    expect(outlined.code).toBe(0);
    const summary = JSON.parse(outlined.stdout) as { outputs: Array<Record<string, unknown>> };
    expect(summary.outputs[0]!.outline).toBe('#141013');
    expect(summary.outputs[0]!.colors).toBe(2);
    const out = readPngFile(path.join(dir, 'outlined.png'));
    expect(out.width).toBe(3);
    expect(out.height).toBe(3);
    expect(getPixel(out, 1, 1)).toEqual(RED);
    expect(getPixel(out, 1, 0)).toEqual([20, 16, 19, 255]);
    expect(getPixel(out, 0, 1)).toEqual([20, 16, 19, 255]);
    expect(getPixel(out, 2, 1)).toEqual([20, 16, 19, 255]);
    expect(getPixel(out, 1, 2)).toEqual([20, 16, 19, 255]);
    expect(getPixel(out, 0, 0)).toEqual([0, 0, 0, 0]);

    const diagonal = await run(
      [
        'input.png',
        '-o',
        'diagonal.png',
        '--grid',
        '1',
        '--outline',
        '#000000',
        '--outline-mode',
        '8',
      ],
      dir,
    );
    expect(diagonal.code).toBe(0);
    expect(getPixel(readPngFile(path.join(dir, 'diagonal.png')), 0, 0)).toEqual([0, 0, 0, 255]);

    writePngFile(path.join(dir, 'single.png'), makeImage(1, 1, RED));
    const expanded = await run(
      [
        'single.png',
        '-o',
        'expanded.png',
        '--grid',
        '1',
        '--outline',
        '#000000',
        '--outline-expand',
        '--json',
      ],
      dir,
    );
    expect(expanded.code).toBe(0);
    expect(JSON.parse(expanded.stdout).outputs[0].outputWidth).toBe(3);
    const expandedImage = readPngFile(path.join(dir, 'expanded.png'));
    expect(expandedImage.width).toBe(3);
    expect(expandedImage.height).toBe(3);
    expect(getPixel(expandedImage, 1, 1)).toEqual(RED);
    expect(getPixel(expandedImage, 1, 0)).toEqual([0, 0, 0, 255]);
    expect(getPixel(expandedImage, 0, 0)).toEqual([0, 0, 0, 0]);

    const kept = await run(
      ['input.png', '-o', 'kept.png', '--grid', '1', '--alpha-threshold', '100'],
      dir,
    );
    expect(kept.code).toBe(0);
    const keptImage = readPngFile(path.join(dir, 'kept.png'));
    expect(getPixel(keptImage, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(getPixel(keptImage, 1, 1)).toEqual(RED);

    const expandError = await run(['single.png', '-o', 'x.png', '--outline-expand'], dir);
    expect(expandError.code).toBe(1);
    expect(expandError.stderr).toContain('--outline-expand requires --outline');

    const badOutline = await run(['single.png', '-o', 'x.png', '--outline', '#12'], dir);
    expect(badOutline.code).toBe(1);
    expect(badOutline.stderr).toContain('Invalid hex color');
  });

  it('supports --despeckle and --trim with diagnostics', async () => {
    const input = makeImage(4, 4);
    fillRect(input, 0, 0, 2, 2, GREEN);
    setPixel(input, 3, 3, RED);
    writePngFile(path.join(dir, 'dirty.png'), input);

    const cleaned = await run(
      ['dirty.png', '-o', 'clean.png', '--grid', '1', '--despeckle', '--trim', '--json'],
      dir,
    );
    expect(cleaned.code).toBe(0);
    expect(cleaned.stderr).toBe('');
    const summary = JSON.parse(cleaned.stdout) as { outputs: Array<Record<string, unknown>> };
    const entry = summary.outputs[0]!;
    expect(entry.despeckled).toBe(1);
    expect(entry.trimmed).toBe(true);
    expect(entry.snappedWidth).toBe(4);
    expect(entry.snappedHeight).toBe(4);
    expect(entry.outputWidth).toBe(2);
    expect(entry.outputHeight).toBe(2);
    expect(entry.colors).toBe(1);

    const output = readPngFile(path.join(dir, 'clean.png'));
    expect(output.width).toBe(2);
    expect(output.height).toBe(2);
    expect(getPixel(output, 0, 0)).toEqual(GREEN);
    expect(getPixel(output, 1, 1)).toEqual(GREEN);

    const human = await run(
      ['dirty.png', '-o', 'human.png', '--grid', '1', '--despeckle', '--trim'],
      dir,
    );
    expect(human.code).toBe(0);
    expect(human.stdout).toContain('1 despeckled, trimmed');

    const padded = await run(
      [
        'dirty.png',
        '-o',
        'padded.png',
        '--grid',
        '1',
        '--despeckle',
        '--trim',
        '--trim-padding',
        '1',
        '--json',
      ],
      dir,
    );
    expect(padded.code).toBe(0);
    const paddedEntry = (JSON.parse(padded.stdout) as {
      outputs: Array<Record<string, unknown>>;
    }).outputs[0]!;
    expect(paddedEntry.despeckled).toBe(1);
    expect(paddedEntry.trimmed).toBe(true);
    expect(paddedEntry.outputWidth).toBe(3);
    expect(paddedEntry.outputHeight).toBe(3);

    const plain = await run(['dirty.png', '-o', 'plain.png', '--grid', '1', '--json'], dir);
    expect(plain.code).toBe(0);
    const plainEntry = (JSON.parse(plain.stdout) as {
      outputs: Array<Record<string, unknown>>;
    }).outputs[0]!;
    expect(plainEntry.despeckled).toBe(0);
    expect(plainEntry.trimmed).toBe(false);

    const missingTrim = await run(['dirty.png', '--trim-padding', '1'], dir);
    expect(missingTrim.code).toBe(1);
    expect(missingTrim.stderr).toContain('--trim-padding requires --trim');

    const badPadding = await run(
      ['dirty.png', '-o', 'x.png', '--trim', '--trim-padding', 'abc'],
      dir,
    );
    expect(badPadding.code).toBe(1);
    expect(badPadding.stderr).toContain('Invalid --trim-padding');

    const sliceConflict = await run(['dirty.png', '--slice', '2x2', '--despeckle'], dir);
    expect(sliceConflict.code).toBe(1);
    expect(sliceConflict.stderr).toContain('does not apply image conversion options');
    expect(sliceConflict.stderr).toContain('--despeckle');

    const trimConflict = await run(['dirty.png', '--pack', '--trim'], dir);
    expect(trimConflict.code).toBe(1);
    expect(trimConflict.stderr).toContain('--trim');
  });

  it('batch converts a directory and protects against overwrites', async () => {
    const rawDir = ensureDir(path.join(dir, 'raw'));
    writePngFile(path.join(rawDir, 'a.png'), makeQuadrantImage(4));
    writePngFile(path.join(rawDir, 'b.png'), makeQuadrantImage(4));
    writePngFile(path.join(rawDir, 'c.png'), makeQuadrantImage(4));
    writeFileSync(path.join(rawDir, 'notes.txt'), 'ignore me', 'utf8');

    const result = await run(['raw', '-o', 'clean', '--grid', '4', '--json'], dir);
    expect(result.code).toBe(0);
    const summary = JSON.parse(result.stdout) as {
      ok: boolean;
      command: string;
      outputs: Array<{ output: string; grid: number }>;
    };
    expect(summary.ok).toBe(true);
    expect(summary.command).toBe('convert');
    expect(summary.outputs).toHaveLength(3);
    expect(summary.outputs.map((entry) => path.basename(entry.output))).toEqual([
      'a.png',
      'b.png',
      'c.png',
    ]);
    for (const name of ['a.png', 'b.png', 'c.png']) {
      const filePath = path.join(dir, 'clean', name);
      expect(existsSync(filePath), name).toBe(true);
      const image = readPngFile(filePath);
      expect(image.width).toBe(2);
      expect(image.height).toBe(2);
    }
    expect(existsSync(path.join(dir, 'clean', 'notes.txt'))).toBe(false);

    const noOutput = await run(['raw', '--grid', '4'], dir);
    expect(noOutput.code).toBe(1);
    expect(noOutput.stderr).toContain('output directory is required in batch mode');

    const overwriteDir = await run(['raw', '-o', 'raw', '--grid', '4'], dir);
    expect(overwriteDir.code).toBe(1);
    expect(overwriteDir.stderr).toContain('Refusing to overwrite');

    const overwriteFile = await run(['raw/a.png', '-o', 'raw/a.png', '--grid', '4'], dir);
    expect(overwriteFile.code).toBe(1);
    expect(overwriteFile.stderr).toContain('Refusing to overwrite the input file');
  });

  it('expands glob patterns internally on every platform', async () => {
    const rawDir = ensureDir(path.join(dir, 'raw'));
    writePngFile(path.join(rawDir, 'first.png'), makeQuadrantImage(4));
    writePngFile(path.join(rawDir, 'second.png'), makeQuadrantImage(4));
    writeFileSync(path.join(rawDir, 'ignore.txt'), 'nope', 'utf8');
    const nestedDir = ensureDir(path.join(rawDir, 'nested'));
    writePngFile(path.join(nestedDir, 'deep.png'), makeQuadrantImage(4));

    const result = await run(['./raw/*.png', '-o', './clean/', '--grid', '4', '--json'], dir);
    expect(result.code).toBe(0);
    const summary = JSON.parse(result.stdout) as { outputs: Array<{ output: string }> };
    expect(summary.outputs.map((entry) => path.basename(entry.output))).toEqual([
      'first.png',
      'second.png',
    ]);
    expect(existsSync(path.join(dir, 'clean', 'first.png'))).toBe(true);
    expect(existsSync(path.join(dir, 'clean', 'second.png'))).toBe(true);
    expect(existsSync(path.join(dir, 'clean', 'deep.png'))).toBe(false);

    const recursive = await run(['raw/**/*.png', '-o', 'deep-out', '--grid', '4', '--json'], dir);
    expect(recursive.code).toBe(0);
    const recursiveSummary = JSON.parse(recursive.stdout) as {
      outputs: Array<{ output: string }>;
    };
    expect(recursiveSummary.outputs.map((entry) => path.basename(entry.output))).toEqual([
      'first.png',
      'deep.png',
      'second.png',
    ]);
  });

  it('rejects batch inputs that map to the same output filename', async () => {
    const dirA = ensureDir(path.join(dir, 'dirA'));
    const dirB = ensureDir(path.join(dir, 'dirB'));
    writePngFile(path.join(dirA, 'sprite.png'), makeQuadrantImage(4));
    writePngFile(path.join(dirB, 'sprite.png'), makeQuadrantImage(4));

    const result = await run(['dirA', 'dirB', '-o', 'clean', '--grid', '4'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('Multiple inputs map to the same output file');
  });

  it('reports conversion option validation errors', async () => {
    writePngFile(path.join(dir, 'input.png'), makeImage(1, 1, RED));

    const missing = await run(['input.png', '-o', 'out.png', '--palette', 'missing.hex'], dir);
    expect(missing.code).toBe(1);
    expect(missing.stdout).toBe('');
    expect(missing.stderr).toContain('Unknown palette');

    const conflict = await run(
      ['input.png', '-o', 'out.png', '--colors', '8', '--palette', 'pico8'],
      dir,
    );
    expect(conflict.code).toBe(1);
    expect(conflict.stderr).toContain('Use either --colors or --palette');

    const cases: Array<[string[], string]> = [
      [['--colors', '0'], 'Invalid --colors'],
      [['--mode', 'bogus'], 'Invalid --mode'],
      [['--grid', 'zero'], 'Invalid --grid'],
      [['--alpha-threshold', '300'], 'Invalid --alpha-threshold'],
      [['--metric', 'lab'], 'Invalid --metric'],
      [['--scale', '0'], 'Invalid --scale'],
      [['--outline-mode', '6'], 'Invalid --outline-mode'],
      [['--format', 'xml'], '--format is only valid with'],
    ];
    for (const [extra, expected] of cases) {
      const outcome = await run(['input.png', '-o', 'out.png', ...extra], dir);
      expect(outcome.code, extra.join(' ')).toBe(1);
      expect(outcome.stderr, extra.join(' ')).toContain(expected);
    }
  });

  it('slices a sprite sheet into frames and engine metadata', async () => {
    writePngFile(path.join(dir, 'sheet.png'), makeCliSheet());

    const result = await run(
      ['sheet.png', '--slice', '2x2', '-o', 'frames', '--format', 'godot', '--json'],
      dir,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const summary = JSON.parse(result.stdout) as {
      ok: boolean;
      command: string;
      outputs: Array<Record<string, unknown>>;
    };
    expect(summary.ok).toBe(true);
    expect(summary.command).toBe('slice');
    const entry = summary.outputs[0] as {
      input: string;
      outputDir: string;
      metadata: string;
      format: string;
      width: number;
      height: number;
      columns: number;
      rows: number;
      frameWidth: number;
      frameHeight: number;
      frameCount: number;
      frames: Array<{
        name: string;
        file: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }>;
    };
    expect(entry.input).toBe(path.join(dir, 'sheet.png'));
    expect(entry.outputDir).toBe(path.join(dir, 'frames'));
    expect(entry.metadata).toBe(path.join(dir, 'frames', 'sheet.json'));
    expect(entry.format).toBe('godot');
    expect(entry.width).toBe(4);
    expect(entry.height).toBe(4);
    expect(entry.columns).toBe(2);
    expect(entry.rows).toBe(2);
    expect(entry.frameWidth).toBe(2);
    expect(entry.frameHeight).toBe(2);
    expect(entry.frameCount).toBe(4);
    expect(entry.frames.map((frame) => frame.name)).toEqual([
      'sheet_0',
      'sheet_1',
      'sheet_2',
      'sheet_3',
    ]);
    expect(entry.frames[0]).toEqual({
      name: 'sheet_0',
      file: path.join(dir, 'frames', 'sheet_0.png'),
      x: 0,
      y: 0,
      width: 2,
      height: 2,
    });

    for (const name of ['sheet_0.png', 'sheet_1.png', 'sheet_2.png', 'sheet_3.png']) {
      expect(existsSync(path.join(dir, 'frames', name)), name).toBe(true);
    }
    const frame0 = readPngFile(path.join(dir, 'frames', 'sheet_0.png'));
    expect(frame0.width).toBe(2);
    expect(frame0.height).toBe(2);
    expect(getPixel(frame0, 0, 0)).toEqual(RED);
    expect(getPixel(frame0, 1, 0)).toEqual(YELLOW);
    expect(getPixel(readPngFile(path.join(dir, 'frames', 'sheet_3.png')), 1, 1)).toEqual(WHITE);

    const metadata = JSON.parse(readFileSync(entry.metadata, 'utf8')) as {
      texture: string;
      format: string;
      size: { width: number; height: number };
      frames: Array<{
        index: number;
        name: string;
        region: { x: number; y: number; width: number; height: number };
        duration: number;
      }>;
      animations: Array<{ name: string; frames: number[]; loop: boolean }>;
    };
    expect(metadata.texture).toBe('sheet.png');
    expect(metadata.format).toBe('RGBA8888');
    expect(metadata.size).toEqual({ width: 4, height: 4 });
    expect(metadata.frames).toHaveLength(4);
    expect(metadata.frames[0]).toEqual({
      index: 0,
      name: 'sheet_0',
      region: { x: 0, y: 0, width: 2, height: 2 },
      duration: 0.1,
    });
    expect(metadata.frames[3]!.region).toEqual({ x: 2, y: 2, width: 2, height: 2 });
    expect(metadata.animations).toEqual([{ name: 'default', frames: [0, 1, 2, 3], loop: true }]);
  });

  it('uses sensible defaults for slicing and supports --tile', async () => {
    writePngFile(path.join(dir, 'sheet.png'), makeCliSheet());

    const defaultOut = await run(['sheet.png', '--slice', '2x2'], dir);
    expect(defaultOut.code).toBe(0);
    expect(defaultOut.stdout).toContain('sheet.png -> 4 frames');
    const defaultDir = path.join(dir, 'sheet-frames');
    expect(existsSync(path.join(defaultDir, 'sheet_0.png'))).toBe(true);
    expect(existsSync(path.join(defaultDir, 'sheet_3.png'))).toBe(true);
    const phaser = JSON.parse(readFileSync(path.join(defaultDir, 'sheet.json'), 'utf8')) as {
      frames: Record<string, unknown>;
      meta: { image: string; size: { w: number; h: number }; scale: number };
    };
    expect(Object.keys(phaser.frames)).toEqual(['sheet_0', 'sheet_1', 'sheet_2', 'sheet_3']);
    expect(phaser.meta.image).toBe('sheet.png');
    expect(phaser.meta.size).toEqual({ w: 4, h: 4 });
    expect(phaser.meta.scale).toBe(1);

    const tiles = await run(['sheet.png', '--tile', '2x4', '-o', 'tiles', '--json'], dir);
    expect(tiles.code).toBe(0);
    const tileSummary = JSON.parse(tiles.stdout) as {
      outputs: Array<{
        columns: number;
        rows: number;
        frameWidth: number;
        frameHeight: number;
        frameCount: number;
      }>;
    };
    expect(tileSummary.outputs[0]).toMatchObject({
      columns: 2,
      rows: 1,
      frameWidth: 2,
      frameHeight: 4,
      frameCount: 2,
    });
    expect(existsSync(path.join(dir, 'tiles', 'sheet_0.png'))).toBe(true);
    expect(existsSync(path.join(dir, 'tiles', 'sheet_1.png'))).toBe(true);
    expect(existsSync(path.join(dir, 'tiles', 'sheet_2.png'))).toBe(false);
  });

  it('reports slicing errors cleanly', async () => {
    writePngFile(path.join(dir, 'sheet.png'), makeCliSheet());
    writePngFile(path.join(dir, 'other.png'), makeCliSheet());

    const both = await run(['sheet.png', '--slice', '2x2', '--tile', '2x2'], dir);
    expect(both.code).toBe(1);
    expect(both.stderr).toContain('Use either --slice or --tile');

    const uneven = await run(['sheet.png', '--slice', '3x3'], dir);
    expect(uneven.code).toBe(1);
    expect(uneven.stderr).toContain('not evenly divisible');

    const fileOutput = await run(['sheet.png', '--slice', '2x2', '-o', 'frames.png'], dir);
    expect(fileOutput.code).toBe(1);
    expect(fileOutput.stderr).toContain('Output for slicing must be a directory');

    const convertOption = await run(['sheet.png', '--slice', '2x2', '--colors', '8'], dir);
    expect(convertOption.code).toBe(1);
    expect(convertOption.stderr).toContain('does not apply image conversion options');

    const multi = await run(['sheet.png', 'other.png', '--slice', '2x2'], dir);
    expect(multi.code).toBe(1);
    expect(multi.stderr).toContain('Slicing requires exactly one input');

    const badSpec = await run(['sheet.png', '--slice', '2by2'], dir);
    expect(badSpec.code).toBe(1);
    expect(badSpec.stderr).toContain('Invalid --slice');

    const badFormat = await run(['sheet.png', '--slice', '2x2', '--format', 'xml'], dir);
    expect(badFormat.code).toBe(1);
    expect(badFormat.stderr).toContain('Unsupported metadata format');
  });

  it('slices padded sheets with --margin, --spacing, and --fps', async () => {
    const sheet = makeImage(8, 8);
    fillRect(sheet, 1, 1, 2, 2, RED);
    fillRect(sheet, 5, 1, 2, 2, GREEN);
    fillRect(sheet, 1, 5, 2, 2, BLUE);
    fillRect(sheet, 5, 5, 2, 2, WHITE);
    writePngFile(path.join(dir, 'padded-sheet.png'), sheet);

    const result = await run(
      [
        'padded-sheet.png',
        '--slice',
        '2x2',
        '--margin',
        '1',
        '--spacing',
        '2',
        '--fps',
        '20',
        '-o',
        'frames',
        '--format',
        'aseprite',
        '--json',
      ],
      dir,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const summary = JSON.parse(result.stdout) as {
      command: string;
      outputs: Array<{
        width: number;
        height: number;
        columns: number;
        rows: number;
        frameWidth: number;
        frameHeight: number;
        frameCount: number;
        frames: Array<{ name: string; x: number; y: number; width: number; height: number }>;
      }>;
    };
    expect(summary.command).toBe('slice');
    const entry = summary.outputs[0]!;
    expect(entry.width).toBe(8);
    expect(entry.height).toBe(8);
    expect(entry.columns).toBe(2);
    expect(entry.rows).toBe(2);
    expect(entry.frameWidth).toBe(2);
    expect(entry.frameHeight).toBe(2);
    expect(entry.frameCount).toBe(4);
    expect(entry.frames.map((frame) => [frame.x, frame.y])).toEqual([
      [1, 1],
      [5, 1],
      [1, 5],
      [5, 5],
    ]);

    const frame0 = readPngFile(path.join(dir, 'frames', 'padded-sheet_0.png'));
    expect(frame0.width).toBe(2);
    expect(frame0.height).toBe(2);
    expect(getPixel(frame0, 0, 0)).toEqual(RED);
    expect(getPixel(readPngFile(path.join(dir, 'frames', 'padded-sheet_3.png')), 1, 1)).toEqual(
      WHITE,
    );

    const metadata = JSON.parse(
      readFileSync(path.join(dir, 'frames', 'padded-sheet.json'), 'utf8'),
    ) as {
      frames: Record<
        string,
        { frame: { x: number; y: number; w: number; h: number }; duration: number }
      >;
    };
    expect(metadata.frames['padded-sheet_0']!.frame).toEqual({ x: 1, y: 1, w: 2, h: 2 });
    expect(metadata.frames['padded-sheet_3']!.frame).toEqual({ x: 5, y: 5, w: 2, h: 2 });
    expect(metadata.frames['padded-sheet_0']!.duration).toBe(50);

    const tiles = await run(
      [
        'padded-sheet.png',
        '--tile',
        '2x2',
        '--margin',
        '1',
        '--spacing',
        '2',
        '-o',
        'tiles',
        '--json',
      ],
      dir,
    );
    expect(tiles.code).toBe(0);
    const tileEntry = (JSON.parse(tiles.stdout) as {
      outputs: Array<{ columns: number; rows: number; frames: Array<{ x: number; y: number }> }>;
    }).outputs[0]!;
    expect(tileEntry.columns).toBe(2);
    expect(tileEntry.rows).toBe(2);
    expect(tileEntry.frames.map((frame) => [frame.x, frame.y])).toEqual([
      [1, 1],
      [5, 1],
      [1, 5],
      [5, 5],
    ]);

    const badMargin = await run(['padded-sheet.png', '--slice', '2x2', '--margin', '1.5'], dir);
    expect(badMargin.code).toBe(1);
    expect(badMargin.stderr).toContain('Invalid --margin');

    const badSpacing = await run(['padded-sheet.png', '--slice', '2x2', '--spacing', 'x'], dir);
    expect(badSpacing.code).toBe(1);
    expect(badSpacing.stderr).toContain('Invalid --spacing');

    const badFps = await run(['padded-sheet.png', '--slice', '2x2', '--fps', '0'], dir);
    expect(badFps.code).toBe(1);
    expect(badFps.stderr).toContain('Invalid --fps');

    const padConflict = await run(['padded-sheet.png', '--slice', '2x2', '--padding', '1'], dir);
    expect(padConflict.code).toBe(1);
    expect(padConflict.stderr).toContain('--padding is only valid with --pack');

    const tooTight = await run(['padded-sheet.png', '--slice', '2x2', '--margin', '4'], dir);
    expect(tooTight.code).toBe(1);
    expect(tooTight.stderr).toContain('leaves no content area');
  });

  it('packs frames into a sprite sheet with metadata and durations', async () => {
    const framesDir = ensureDir(path.join(dir, 'frames'));
    writePngFile(path.join(framesDir, 'hero_0.png'), makeImage(2, 2, RED));
    writePngFile(path.join(framesDir, 'hero_1.png'), makeImage(2, 2, GREEN));
    writePngFile(path.join(framesDir, 'hero_2.png'), makeImage(2, 2, BLUE));

    const result = await run(
      [
        'frames',
        '--pack',
        '-o',
        'hero-sheet.png',
        '--columns',
        '2',
        '--fps',
        '10',
        '--format',
        'aseprite',
        '--json',
      ],
      dir,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const summary = JSON.parse(result.stdout) as {
      ok: boolean;
      command: string;
      outputs: Array<Record<string, unknown>>;
    };
    expect(summary.ok).toBe(true);
    expect(summary.command).toBe('pack');
    const entry = summary.outputs[0] as {
      input: string[];
      output: string;
      metadata: string;
      format: string;
      width: number;
      height: number;
      columns: number;
      rows: number;
      cellWidth: number;
      cellHeight: number;
      frameCount: number;
      frames: Array<Record<string, unknown>>;
    };
    expect(entry.input).toEqual([
      path.join(framesDir, 'hero_0.png'),
      path.join(framesDir, 'hero_1.png'),
      path.join(framesDir, 'hero_2.png'),
    ]);
    expect(entry.output).toBe(path.join(dir, 'hero-sheet.png'));
    expect(entry.metadata).toBe(path.join(dir, 'hero-sheet.json'));
    expect(entry.format).toBe('aseprite');
    expect(entry.width).toBe(4);
    expect(entry.height).toBe(4);
    expect(entry.columns).toBe(2);
    expect(entry.rows).toBe(2);
    expect(entry.cellWidth).toBe(2);
    expect(entry.cellHeight).toBe(2);
    expect(entry.frameCount).toBe(3);
    expect(entry.frames).toEqual([
      { name: 'hero_0', x: 0, y: 0, width: 2, height: 2, duration: 100 },
      { name: 'hero_1', x: 2, y: 0, width: 2, height: 2, duration: 100 },
      { name: 'hero_2', x: 0, y: 2, width: 2, height: 2, duration: 100 },
    ]);

    const sheet = readPngFile(path.join(dir, 'hero-sheet.png'));
    expect(sheet.width).toBe(4);
    expect(sheet.height).toBe(4);
    expect(getPixel(sheet, 0, 0)).toEqual(RED);
    expect(getPixel(sheet, 2, 0)).toEqual(GREEN);
    expect(getPixel(sheet, 0, 2)).toEqual(BLUE);
    expect(getPixel(sheet, 2, 2)).toEqual([0, 0, 0, 0]);

    const metadata = JSON.parse(readFileSync(path.join(dir, 'hero-sheet.json'), 'utf8')) as {
      frames: Record<
        string,
        { frame: { x: number; y: number; w: number; h: number }; duration: number }
      >;
      meta: {
        image: string;
        frameTags: Array<{ name: string; from: number; to: number; direction: string }>;
      };
    };
    expect(Object.keys(metadata.frames)).toEqual(['hero_0', 'hero_1', 'hero_2']);
    expect(metadata.frames.hero_0!.frame).toEqual({ x: 0, y: 0, w: 2, h: 2 });
    expect(metadata.frames.hero_0!.duration).toBe(100);
    expect(metadata.meta.image).toBe('hero-sheet.png');
    expect(metadata.meta.frameTags).toEqual([
      { name: 'animation', from: 0, to: 2, direction: 'forward' },
    ]);
  });

  it('packs with default naming and directory outputs', async () => {
    const framesDir = ensureDir(path.join(dir, 'frames'));
    writePngFile(path.join(framesDir, 'a.png'), makeImage(1, 1, RED));
    writePngFile(path.join(framesDir, 'b.png'), makeImage(1, 1, GREEN));
    writePngFile(path.join(framesDir, 'c.png'), makeImage(1, 1, BLUE));

    const dirOut = await run(['frames', '--pack', '-o', 'out/'], dir);
    expect(dirOut.code).toBe(0);
    expect(dirOut.stdout).toContain('Packed 3 frames ->');
    expect(existsSync(path.join(dir, 'out', 'sheet.png'))).toBe(true);
    const metaPath = path.join(dir, 'out', 'sheet.json');
    expect(existsSync(metaPath)).toBe(true);
    const phaser = JSON.parse(readFileSync(metaPath, 'utf8')) as {
      frames: Record<string, unknown>;
      meta: { image: string; size: { w: number; h: number } };
    };
    expect(Object.keys(phaser.frames)).toEqual(['a', 'b', 'c']);
    expect(phaser.meta.image).toBe('sheet.png');
    expect(phaser.meta.size).toEqual({ w: 2, h: 2 });

    const sheet = readPngFile(path.join(dir, 'out', 'sheet.png'));
    expect(sheet.width).toBe(2);
    expect(sheet.height).toBe(2);
    expect(getPixel(sheet, 0, 0)).toEqual(RED);
    expect(getPixel(sheet, 1, 0)).toEqual(GREEN);
    expect(getPixel(sheet, 0, 1)).toEqual(BLUE);
    expect(getPixel(sheet, 1, 1)).toEqual([0, 0, 0, 0]);

    const defaultOut = await run(['frames/*.png', '--pack'], dir);
    expect(defaultOut.code).toBe(0);
    // First input is a.png, so the default sheet is a-sheet.png next to it.
    expect(existsSync(path.join(dir, 'a-sheet.png'))).toBe(true);
    expect(existsSync(path.join(dir, 'a-sheet.json'))).toBe(true);
  });

  it('reports packing errors cleanly', async () => {
    const framesDir = ensureDir(path.join(dir, 'frames'));
    writePngFile(path.join(framesDir, 'a.png'), makeImage(1, 1, RED));
    writePngFile(path.join(framesDir, 'b.png'), makeImage(1, 1, GREEN));

    const combined = await run(['frames', '--pack', '--slice', '2x2'], dir);
    expect(combined.code).toBe(1);
    expect(combined.stderr).toContain('--pack cannot be combined with --slice or --tile');

    const convertOption = await run(['frames', '--pack', '--colors', '4'], dir);
    expect(convertOption.code).toBe(1);
    expect(convertOption.stderr).toContain('does not apply image conversion options');

    const tooManyColumns = await run(['frames', '--pack', '--columns', '5', '-o', 'sheet.png'], dir);
    expect(tooManyColumns.code).toBe(1);
    expect(tooManyColumns.stderr).toContain('cannot exceed the number of frames');

    const badColumns = await run(['frames', '--pack', '--columns', '0', '-o', 'sheet.png'], dir);
    expect(badColumns.code).toBe(1);
    expect(badColumns.stderr).toContain('Invalid --columns');

    const badFps = await run(['frames', '--pack', '--fps', '0', '-o', 'sheet.png'], dir);
    expect(badFps.code).toBe(1);
    expect(badFps.stderr).toContain('Invalid --fps');

    const overwrite = await run(['frames/a.png', '--pack', '-o', 'frames/a.png'], dir);
    expect(overwrite.code).toBe(1);
    expect(overwrite.stderr).toContain('Refusing to overwrite input file');

    const badFormat = await run(['frames', '--pack', '--format', 'xml', '-o', 'sheet.png'], dir);
    expect(badFormat.code).toBe(1);
    expect(badFormat.stderr).toContain('Unsupported metadata format');
  });

  it('packs with --padding and validates sheet-only flags', async () => {
    const framesDir = ensureDir(path.join(dir, 'padframes'));
    writePngFile(path.join(framesDir, 'a.png'), makeImage(2, 2, RED));
    writePngFile(path.join(framesDir, 'b.png'), makeImage(2, 2, GREEN));

    const result = await run(
      ['padframes', '--pack', '-o', 'padded.png', '--columns', '2', '--padding', '1', '--json'],
      dir,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const summary = JSON.parse(result.stdout) as {
      outputs: Array<{
        width: number;
        height: number;
        frames: Array<{ name: string; x: number; y: number; width: number; height: number }>;
      }>;
    };
    const entry = summary.outputs[0]!;
    expect(entry.width).toBe(5);
    expect(entry.height).toBe(2);
    expect(entry.frames.map((frame) => [frame.name, frame.x, frame.y])).toEqual([
      ['a', 0, 0],
      ['b', 3, 0],
    ]);
    const sheet = readPngFile(path.join(dir, 'padded.png'));
    expect(sheet.width).toBe(5);
    expect(sheet.height).toBe(2);
    expect(getPixel(sheet, 0, 0)).toEqual(RED);
    expect(getPixel(sheet, 2, 0)).toEqual([0, 0, 0, 0]);
    expect(getPixel(sheet, 3, 0)).toEqual(GREEN);

    const badPadding = await run(
      ['padframes', '--pack', '-o', 'sheet.png', '--padding', 'abc'],
      dir,
    );
    expect(badPadding.code).toBe(1);
    expect(badPadding.stderr).toContain('Invalid --padding');

    const packConflict = await run(['padframes', '--pack', '--margin', '1'], dir);
    expect(packConflict.code).toBe(1);
    expect(packConflict.stderr).toContain(
      '--margin and --spacing are only valid with --slice or --tile',
    );

    const convertMargin = await run(['padframes/a.png', '-o', 'x.png', '--margin', '1'], dir);
    expect(convertMargin.code).toBe(1);
    expect(convertMargin.stderr).toContain(
      '--margin and --spacing are only valid with --slice or --tile',
    );

    const convertPadding = await run(['padframes/a.png', '-o', 'x.png', '--padding', '1'], dir);
    expect(convertPadding.code).toBe(1);
    expect(convertPadding.stderr).toContain('--padding is only valid with --pack');
  });

  it('reports errors on stderr or as JSON with --json', async () => {
    const human = await run(['missing.png'], dir);
    expect(human.code).toBe(1);
    expect(human.stdout).toBe('');
    expect(human.stderr).toContain('pixel-snap: error:');
    expect(human.stderr).toContain('Input file or directory not found');

    const json = await run(['missing.png', '--json'], dir);
    expect(json.code).toBe(1);
    expect(json.stderr).toBe('');
    const payload = JSON.parse(json.stdout) as { ok: boolean; error: string };
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain('Input file or directory not found');

    writeFileSync(path.join(dir, 'notes.txt'), 'text', 'utf8');
    const badExt = await run(['notes.txt'], dir);
    expect(badExt.code).toBe(1);
    expect(badExt.stderr).toContain('accepts PNG files only');

    const emptyDir = ensureDir(path.join(dir, 'empty'));
    const noPngs = await run([emptyDir], dir);
    expect(noPngs.code).toBe(1);
    expect(noPngs.stderr).toContain('No PNG files found in directory');

    const noMatch = await run(['missing/*.png'], dir);
    expect(noMatch.code).toBe(1);
    expect(noMatch.stderr).toContain('No PNG files matched pattern');

    const missingArg = await run([], dir);
    expect(missingArg.code).toBe(1);
    expect(missingArg.stderr).toContain('missing required argument');

    const unknownOption = await run(['--bogus'], dir);
    expect(unknownOption.code).toBe(1);
    expect(unknownOption.stderr).toContain('unknown option');
  });
});
