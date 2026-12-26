<p align="center">
  <img src="assets/logo.svg" alt="pixel-snap" width="560" />
</p>

<h3 align="center">Turn messy, blurry, or AI-generated pixel art into crisp, game-ready sprites.</h3>

<p align="center">
  An open-source CLI and TypeScript library from <a href="https://pixlora.io.vn">PIXLORA</a>.<br />
  Fix mixels, anti-aliased edges, stray pixels, and dirty alpha in one offline pass — then trim, slice, pack, and export engine-ready metadata.<br />
  Pure JavaScript. Zero native dependencies. No external AI APIs.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat&labelColor=30363d" alt="License: MIT" /></a>
  <a href="https://www.npmjs.com/package/pixel-snap"><img src="https://img.shields.io/badge/npm-not%20published%20yet-cb3837?style=flat&labelColor=30363d" alt="npm: not published yet" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%3E%3D18-3fb950?style=flat&labelColor=30363d" alt="Node.js >= 18" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/dependencies-2-8b5cf6?style=flat&labelColor=30363d" alt="Dependencies: 2" /></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#cli-reference">CLI reference</a> ·
  <a href="#library-usage">Library API</a> ·
  <a href="#supported-palettes">Palettes</a> ·
  <a href="#contributing">Contributing</a>
</p>

---

## Install

Requires **Node.js 18 or newer**.

> **Not on npm yet.** Until the npm release goes live, install straight from GitHub — npm clones the repository and builds it locally through its `prepare` script.

```bash
# Run the CLI without installing
npx github:PIXLORA-IO/pixel-snap --help

# Or install it globally
npm install -g github:PIXLORA-IO/pixel-snap

# Use it as a library in your project
npm install github:PIXLORA-IO/pixel-snap
```

Once published, the shorter `npx pixel-snap`, `npm install -g pixel-snap`, and `npm install pixel-snap` commands will work as usual.

## Quick start

> Until the npm release is live, run the examples below with `npx github:PIXLORA-IO/pixel-snap` instead of `npx pixel-snap` (or install it globally from GitHub as shown above).

Convert one sprite — auto-detect the grid, clean alpha, reduce to 32 colors, and add a 1px outline:

```bash
npx pixel-snap input.png -o output.png --grid auto --colors 32 --alpha-threshold 128 --outline "#141013"
```

> Quote hex colors (for example `"#141013"`): in Bash, PowerShell, and many shells an unquoted `#` starts a comment.

More examples:

```bash
# Snap to a Game Boy palette and upscale 3x
npx pixel-snap hero.png -o hero-gb.png --grid auto --palette gameboy --scale 3

# Batch convert a folder into another folder
npx pixel-snap ./raw -o ./clean --colors 32 --outline "#141013"

# Batch convert with a glob (expanded internally on every OS, including Windows)
npx pixel-snap "./raw/*.png" -o ./clean/ --palette pico8 --scale 2 --json

# Slice a 4x4 sprite sheet into frames plus Godot metadata
npx pixel-snap sheet.png --slice 4x4 -o ./frames/ --format godot

# Slice by fixed tile size instead of a grid
npx pixel-snap tileset.png --tile 16x16 -o ./tiles/ --format phaser

# Remove stray pixels, trim empty borders, and map to the NYX 8 palette
npx pixel-snap hero.png -o hero-clean.png --grid auto --despeckle --trim --palette nyx8

# Slice a padded sheet (1px margin, 2px spacing) with 20 FPS frame durations
npx pixel-snap sheet.png --slice 2x2 --margin 1 --spacing 2 --fps 20 -o ./frames/ --format aseprite

# Pack frames into a sheet with 1px padding between cells, Aseprite metadata at 10 FPS
npx pixel-snap "./frames/*.png" --pack -o sheet.png --columns 4 --padding 1 --fps 10 --format aseprite
```

## Demo

A synthetic 64×64 test sprite with 202 noise colors, anti-aliased edges, and a semi-transparent halo, converted with `--grid auto --alpha-threshold 128 --scale 6`:

| Messy input · 202 colors · dirty alpha | `--colors 32 --outline "#141013"` | `--palette pico8` |
| :---: | :---: | :---: |
| <img src="assets/demo-input.png" alt="Messy input sprite" width="150" /> | <img src="assets/demo-output.png" alt="Clean 32-color sprite with outline" width="150" /> | <img src="assets/demo-pico8.png" alt="Sprite mapped to the PICO-8 palette" width="150" /> |

## Features

- **Auto grid detection** — recovers the true pixel-block size (4×4, 8×8, 16×16, …) from edge periodicity, with a clean 1×1 fallback.
- **Snapping modes** — majority vote (mode color per block, 5-bit RGB buckets, transparency aware) or center sampling.
- **Integer upscaling** — nearest-neighbor `--scale <n>` applied after all pixel-level edits.
- **Alpha cleanup** — `--alpha-threshold` snaps semi-transparent fringes to hard 0/255 transparency.
- **Despeckle cleanup** — remove stray isolated pixels while keeping solid shapes, blobs, and lines (`--despeckle`).
- **Crisp outlines** — optional 1px outer outline (`--outline <hex>`), 4-way or 8-way, with optional 1px canvas expansion.
- **Trim** — crop fully transparent borders after outlining, with optional padding (`--trim`, `--trim-padding <n>`).
- **Median-Cut quantization** — reduce to any palette size (`--colors <n>`) on opaque pixels.
- **Palette mapping** — 10 built-in presets, Lospec-style `.hex` files, GIMP `.gpl` files, JASC-PAL `.pal` files, or inline palettes.
- **Color metrics** — Euclidean or redmean perceptual RGB distance (`--metric`).
- **Sprite sheet slicing** — uniform grids (`--slice <cols>x<rows>`) or fixed tiles (`--tile <w>x<h>`), with optional margin and spacing for padded sheets.
- **Sprite sheet packing** — uniform grid packing with padding, custom columns, and frame durations (`--pack`).
- **Engine metadata** — Phaser, Godot, Aseprite, and Unity JSON formats.
- **Batch & glob inputs** — directories and built-in glob expansion (`*`, `?`, `**`) that behaves identically on Windows, macOS, and Linux.
- **Scriptable** — stable exit codes and `--json` summaries for CI pipelines.
- **Portable** — strict TypeScript, ESM + CommonJS + `.d.ts`, deterministic output, and only two runtime dependencies (`pngjs` and `commander`).

## How it works

```text
input.png ─▶ detect grid ─▶ snap blocks ─▶ clean alpha ─▶ despeckle ─▶ quantize / palette ─▶ outline ─▶ trim ─▶ integer upscale ─▶ output.png
```

### Pipeline order

`pixelSnap` / `pixelSnapWithInfo` run these stages in order:

1. **Resolve grid** — `detectGrid` when `grid` is `"auto"`, otherwise the explicit integer.
2. **Snap** — `snapToGrid` collapses each block to one pixel and emits hard alpha using `alphaThreshold`.
3. **Alpha cleanup** — `cleanAlpha` enforces crisp 1-bit transparency.
4. **Despeckle** — `despeckleWithInfo` removes stray isolated pixels when `despeckle` is `true` or an options object.
5. **Quantize** — `quantizeImage` runs Median-Cut (`colors`) or palette mapping (`palette`).
6. **Outline** — `addOutline` adds a 1px outer outline around solid pixels (alpha >= 128) if requested.
7. **Trim** — `trim` crops fully transparent borders when `trim` is enabled (`trimPadding` keeps extra transparent pixels).
8. **Upscale** — `upscaleNearest` applies the integer `scale` after all pixel-level edits.

The input `PixelGrid` is never mutated.

### Auto grid detection

`detectGrid(image, { minSize?, maxSize? })` averages color-transition strength into horizontal and vertical edge profiles and tests candidate block sizes from 2 to 64 (bounded by half the smaller image dimension). A candidate must show:

- a dominant edge phase at block boundaries with low interior activity (crisp grids), or
- a strong boundary band within 1–2 px (tolerating blurred/anti-aliased upscales),

and at least two active boundary lines. When no periodic structure is found (native 1×1 art, flat fills, arbitrary gradients, random noise), it cleanly falls back to `{ size: 1, confidence: 0, detected: false }`.

You can narrow or widen the search with `minSize` and `maxSize`.

### Snap modes

- **`majority`** (default): counts opaque pixels per 5-bit RGB bucket inside each block, ignores transparent pixels unless at least half of the block is non-opaque (transparent pixels then win), picks the most common bucket (ties resolved closest to the block's mean color), and writes its averaged color with alpha 255.
- **`center`**: copies the center pixel of each block, classifying alpha with `alphaThreshold` (at or above becomes 255, below becomes transparent).

Blocks that extend past the right or bottom edge (when the image is not a multiple of the grid size) are processed using the pixels that exist.

### Alpha cleanup and outlines

- `cleanAlpha(image, { threshold = 128 })` (or `cleanAlpha(image, 128)`) snaps alpha: pixels with alpha `>= threshold` become fully opaque with RGB preserved; all others are zeroed to `(0, 0, 0, 0)`. Even at threshold `0`, fully transparent pixels stay transparent (effective cutoff is at least 1).
- `addOutline(image, color, mode = 4, expand = false)` outlines pixels with alpha `>= 128` in 4-way or 8-way mode. Existing solid pixels are untouched, outline pixels never chain outward, and outlines are clipped at the canvas edge unless `expand` is `true`, which pads the canvas by 1px on every side.

### Despeckling and trimming

- `despeckle(image, { minNeighbors = 1, connectivity = 8, passes = 1, alphaThreshold = 128 })` (diagnostics variant: `despeckleWithInfo`) removes orphan pixels. A visible pixel with fewer than `minNeighbors` same-color neighbors (compared in 5-bit RGB buckets across the 4-way or 8-way neighborhood) is recolored to the average of its stable neighbors, or cleared to transparent when transparency wins the vote. Solid fills, blobs, and lines survive untouched, each pass works from a snapshot, and `info.changed` counts the pixels that were rewritten.
- `trim(image, { alphaThreshold = 1, padding = 0 })` crops fully transparent borders and returns `{ image, x, y, width, height, trimmed }`, where `x`/`y` is the crop offset in the source. `padding` keeps transparent pixels around the content (clamped to the source bounds), and fully transparent images come back as an unchanged copy with `trimmed: false`.

### Quantization and metrics

- `medianCut(image, maxColors)` builds a histogram of visible pixels and repeatedly splits the highest-priority color box (`maxRange * pixelCount`) along its widest channel at the frequency-weighted median. Representatives are frequency-weighted averages; duplicate representatives are dropped.
- `quantizeImage(image, { colors })` quantizes with Median-Cut, `{ palette }` maps to the nearest palette color, and `{ metric }` selects the distance:
  - `euclidean`: plain RGB Euclidean distance.
  - `perceptual`: redmean-weighted RGB distance (`(2 + rMean/256) * dr² + 4 * dg² + (2 + (255 - rMean)/256) * db²`), which tracks perceived color difference better.
- Transparent pixels stay transparent, alpha values of visible pixels are preserved (run `cleanAlpha` first for 1-bit alpha), and ties keep the first matching palette entry so results are stable.

## CLI reference

```text
Usage: pixel-snap [options] <inputs...>
```

Inputs may be PNG files, directories (all top-level `*.png` files inside are processed), or glob patterns (`*`, `?`, `**`). Directories are scanned non-recursively.

### Options

| Option | Default | Description |
| --- | --- | --- |
| `-o, --output <path>` | see below | Output PNG file, or output directory for batch, `--slice`, `--tile`, and `--pack`. |
| `-g, --grid <size>` | `auto` | Pixel block size (`>= 1`), or `auto` to detect it. |
| `--mode <mode>` | `majority` | Snap sampling: `majority` (modal color per block) or `center` (center pixel of each block). |
| `-c, --colors <n>` | — | Quantize to `n` colors (1–65536) using Median-Cut. Mutually exclusive with `--palette`. |
| `-p, --palette <name\|path>` | — | Built-in palette name or path to a `.hex` / `.gpl` / `.pal` palette file. Mutually exclusive with `--colors`. |
| `--metric <metric>` | `euclidean` | Palette distance metric: `euclidean` or `perceptual` (redmean-weighted RGB). |
| `--alpha-threshold <0-255>` | `128` | Pixels with alpha at or above the threshold become fully opaque; the rest become fully transparent. |
| `--outline <hex>` | — | Add a crisp 1px outer outline around solid pixels in this color (e.g. `"#141013"`). |
| `--outline-mode <4\|8>` | `4` | Outline connectivity: 4-way (N/S/E/W) or 8-way (includes diagonals). |
| `--outline-expand` | off | Expand the canvas by 1px on every side so the outline is never clipped. Requires `--outline`. |
| `--despeckle` | off | Remove stray isolated pixels after snapping and alpha cleanup, before quantization. |
| `--trim` | off | Crop fully transparent borders after outlining (and before `--scale`). |
| `--trim-padding <n>` | `0` | Keep `n` transparent pixels around trimmed content. Requires `--trim`. |
| `-s, --scale <n>` | `1` | Integer nearest-neighbor upscale applied after snapping, cleanup, quantization, outlining, and trimming. |
| `--slice <cols>x<rows>` | — | Slice one sprite sheet into equal grid cells and write individual frame PNGs plus metadata. |
| `--tile <w>x<h>` | — | Slice one sprite sheet into fixed-size tiles. Cannot be combined with `--slice`. |
| `--margin <n>` | `0` | Margin in pixels ignored around the sheet content for `--slice` and `--tile`. |
| `--spacing <n>` | `0` | Gap in pixels between frames for `--slice` and `--tile`. |
| `--pack` | off | Pack all inputs into a uniform grid sprite sheet plus metadata. |
| `--columns <n>` | `ceil(sqrt(n))` | Number of columns for `--pack`. |
| `--padding <n>` | `0` | Transparent padding in pixels between packed cells for `--pack`. |
| `--format <format>` | `phaser` | Metadata format for `--slice`, `--tile`, and `--pack`: `phaser`, `godot`, `aseprite`, or `unity`. |
| `--fps <n>` | — | Frame rate used to compute frame durations (`1000 / fps` ms per frame) for `--slice`, `--tile`, and `--pack`. |
| `--json` | off | Print a machine-readable JSON summary to stdout instead of human-readable log lines. |
| `-V, --version` | — | Print the version number. |
| `-h, --help` | — | Print help. |

`--slice`, `--tile`, `--pack`, and plain image conversion are separate operations: they cannot be combined with each other or with image conversion flags in a single invocation.

### Output behavior

**Single-file conversion**

- Without `-o`: writes `<input-dir>/<name>.snapped.png`.
- With `-o <existing-directory>` or `-o <dir>/`: writes `<dir>/<name>.png`.
- Otherwise `-o` is treated as the output PNG path.
- `pixel-snap` refuses to overwrite the input file.

**Batch conversion** (directory input, glob, or multiple inputs)

- Requires `-o <dir>` and writes `<dir>/<input-basename>.png` for each input.
- Fails fast if multiple inputs would write the same output filename, or if an output would overwrite an input.
- Directory and glob inputs are sorted deterministically (natural, case-insensitive path sort).

**Slicing** (`--slice` / `--tile`)

- Requires exactly one input sheet.
- Output directory defaults to `<input-dir>/<name>-frames/`; override with `-o <dir>`.
- Frame files are named `<prefix>_0.png`, `<prefix>_1.png`, ... (zero-padded when there are 10+ frames). The prefix is the sanitized input basename (non-alphanumeric characters become `_`).
- Metadata is written to `<output-dir>/<name>.json`; its `image` / `texture` field is the input sheet's basename.
- `--margin` and `--spacing` handle padded sheets: the margin is ignored on every side and each frame is inset from the next by the spacing. `--fps` attaches `1000 / fps` ms durations to the frames.

**Packing** (`--pack`)

- Output PNG defaults to `<cwd>/<sanitized-first-input-basename>-sheet.png`; `-o <dir>/` or an existing directory writes `<dir>/sheet.png`; `-o <file>.png` writes that file.
- Metadata is written next to the PNG with a `.json` extension (for example `sheet.png` -> `sheet.json`).
- Frames are named from sanitized input basenames, with `_2`, `_3`, ... suffixes added for duplicates. Without `--fps`, no per-frame durations are recorded.
- `--padding <n>` adds `n` transparent pixels between packed cells.

**Exit codes and errors**

- Exit code `0` on success, `1` on failure.
- Human-readable errors go to stderr as `pixel-snap: error: <message>`.
- With `--json`, runtime errors are printed to stdout as `{ "ok": false, "error": "<message>" }` (option-parser syntax errors from Commander still go to stderr).

### JSON summaries

With `--json`, stdout contains only JSON. For conversion:

```json
{
  "ok": true,
  "command": "convert",
  "outputs": [
    {
      "input": "/path/to/input.png",
      "output": "/path/to/output.png",
      "inputWidth": 512,
      "inputHeight": 512,
      "outputWidth": 32,
      "outputHeight": 32,
      "snappedWidth": 32,
      "snappedHeight": 32,
      "grid": 16,
      "gridRequested": "auto",
      "gridDetected": true,
      "mode": "majority",
      "scale": 1,
      "colors": 32,
      "despeckled": 0,
      "trimmed": false,
      "palette": null,
      "outline": "#141013"
    }
  ]
}
```

- `grid` is the resolved block size; `gridRequested` is `"auto"` or the explicit number.
- `snappedWidth` / `snappedHeight` are the dimensions after snapping blocks (before outline expansion and `--scale`).
- `outputWidth` / `outputHeight` are the final PNG dimensions.
- `colors` is the number of unique visible colors in the written image, not the requested count.
- `despeckled` is the number of pixels rewritten by `--despeckle`; `trimmed` reports whether `--trim` cropped anything.
- `slice` and `pack` use the same envelope with `"command": "slice"` or `"command": "pack"`; each output entry includes `metadata`, `format`, sheet geometry, and frame rects (plus output frame files for slicing).

## Library usage

`pixel-snap` ships ESM, CommonJS, and TypeScript declarations.

### TypeScript / ESM: full pipeline

```ts
import { pixelSnapWithInfo, readPngFile, writePngFile } from 'pixel-snap';

const input = readPngFile('hero.png');

const { image, info } = pixelSnapWithInfo(input, {
  grid: 'auto',          // or an explicit integer such as 8
  mode: 'majority',      // or 'center'
  scale: 1,              // integer nearest-neighbor upscale
  alphaThreshold: 128,   // 0-255
  colors: 32,            // Median-Cut quantization (mutually exclusive with palette)
  outline: '#141013',    // optional 1px outer outline
  outlineMode: 4,        // 4 or 8
  outlineExpand: false,  // pad canvas by 1px so outline is not clipped
  despeckle: true,       // or { minNeighbors: 1, connectivity: 8, passes: 1 }
  trim: true,            // crop transparent borders after outlining
  trimPadding: 0,        // keep n transparent pixels around trimmed content
});

writePngFile('hero-clean.png', image);
console.log(info);
// {
//   inputWidth, inputHeight, outputWidth, outputHeight,
//   snappedWidth, snappedHeight, gridSize, gridRequested,
//   gridDetected, mode, scale, colors, despeckled, trimmed
// }
```

`pixelSnap(input, options?)` returns the `PixelGrid` directly when you do not need diagnostics.

### CommonJS

```js
const { pixelSnap, readPngFile, writePngFile } = require('pixel-snap');

const input = readPngFile('hero.png');
const output = pixelSnap(input, { colors: 24, outline: '#141013' });
writePngFile('hero-clean.png', output);
```

### Step-by-step with individual functions

Every stage is exported, so you can build your own pipeline:

```ts
import {
  addOutline,
  cleanAlpha,
  despeckle,
  detectGrid,
  quantizeImage,
  readPngFile,
  snapToGrid,
  trim,
  writePngFile,
} from 'pixel-snap';

const input = readPngFile('raw.png');

const detection = detectGrid(input);
if (!detection.detected) {
  console.warn('No periodic grid found; using 1x1 blocks.');
}

let image = snapToGrid(input, {
  gridSize: detection.size,
  mode: 'majority',
  alphaThreshold: 128,
});
image = cleanAlpha(image, { threshold: 128 });
image = despeckle(image);
image = quantizeImage(image, { palette: 'endesga32', metric: 'perceptual' });
image = addOutline(image, '#141013', 8, true);
image = trim(image).image;

writePngFile('clean.png', image);
```

### Working with palettes

```ts
import { loadPalette, mapToPalette, parseJascPalette, quantizeImage } from 'pixel-snap';

// Built-in palette (case-insensitive, aliases supported)
const pico8 = loadPalette('pico8');

// Custom palette file (.hex, .gpl, or JASC .pal)
const custom = loadPalette('./palettes/my-palette.gpl');

// JASC-PAL text parsed directly
const jasc = parseJascPalette('JASC-PAL\n0100\n1\n255 0 77\n', 'hot');

// Inline palette
const inline = {
  name: 'ember',
  colors: [
    { r: 26, g: 28, b: 44, name: 'ink' },
    { r: 239, g: 125, b: 87, name: 'ember' },
    { r: 255, g: 205, b: 117, name: 'gold' },
  ],
};

const mapped = quantizeImage(image, { palette: inline, metric: 'perceptual' });
const alsoMapped = mapToPalette(image, 'sweetie16');
```

### Slicing, packing, and metadata

```ts
import {
  buildMetadataJson,
  packSheet,
  readPngFile,
  sliceSheet,
  writePngFile,
} from 'pixel-snap';

const sheet = readPngFile('hero-sheet.png');

// Slice a 4x2 grid (or pass '4x2' as shorthand, or { tileWidth, tileHeight })
const sliced = sliceSheet(sheet, { columns: 4, rows: 2, namePrefix: 'hero' });
// sliced.frames[i].image is an independent PixelGrid

// Padded sheet: 1px margin, 2px spacing, 50 ms frame durations
const padded = sliceSheet(sheet, { columns: 4, rows: 2, margin: 1, spacing: 2, duration: 50 });

// Re-pack with padding, custom names, and 100 ms frame durations
const packed = packSheet(
  sliced.frames.map((frame) => ({
    image: frame.image,
    name: frame.name,
    duration: 100,
  })),
  { columns: 4, padding: 1, imageName: 'hero-packed.png' },
);

writePngFile('hero-packed.png', packed.image);

const json = buildMetadataJson('aseprite', {
  width: packed.width,
  height: packed.height,
  frames: packed.frames,
  imageName: 'hero-packed.png',
});
// write json wherever your engine expects it
```

## Supported palettes

| Name | Aliases | Colors | Credit |
| --- | --- | --- | --- |
| `pico8` | `pico-8` | 16 | PICO-8 palette by Lexaloffle Games |
| `gameboy` | `game-boy`, `gameboy-dmg`, `gb`, `dmg` | 4 | Classic Game Boy (DMG) green palette |
| `endesga32` | `endesga-32`, `edg32` | 32 | Endesga 32 by Endesga |
| `sweetie16` | `sweetie-16` | 16 | Sweetie 16 by GrafxKid |
| `cga` | — | 4 | IBM CGA mode 4 hardware palette |
| `c64` | `commodore64`, `commodore-64` | 16 | Commodore 64 hardware palette |
| `zxspectrum` | `zx-spectrum`, `spectrum`, `zx` | 15 | ZX Spectrum by Polyducks |
| `slso8` | `slso-8` | 8 | SLSO8 by Luis Miguel Maldonado |
| `nyx8` | `nyx-8` | 8 | NYX8 by Javier Guerrero |
| `steam-lords` | `steamlords` | 16 | Steam Lords by Slynyrd |

Palette names are matched case-insensitively (spaces and underscores are treated as hyphens). Palette color values are included for convenience; check each palette's license/terms for your use case.

### Custom `.hex` palettes (Lospec-style)

One color per line, with or without a leading `#`:

```text
# My palette title (lines starting with # and non-hex text are comments)
; comments with ; or // are also ignored
ff004d
#1D2B53
abc          ; 3, 4, 6, or 8 hex digits (alpha ignored), inline comments allowed
```

### Custom `.gpl` palettes (GIMP)

```text
GIMP Palette
Name: My GIMP Palette
Columns: 4
Channels: RGB
# R G B [optional name]
255   0  77 Hot Pink
 29  43  83 Midnight
  0 228  54 Green
```

The `GIMP Palette` header is required; `Name:` sets the palette name, and per-color names are preserved. `.gpl` content is auto-detected even when read from a file with a different extension.

### Custom `.pal` palettes (JASC-PAL)

```text
JASC-PAL
0100
3
255 0 77
29 43 83
0 228 54
```

The `JASC-PAL` header and `0100` version line are required, followed by the color count and one `R G B` line per color (each channel 0–255). This is the palette format written by Paint Shop Pro, Aseprite, and Lospec; `.pal` content is auto-detected even when read from a file with a different extension.

## Sprite sheets and metadata formats

`sliceSheet` rejects uneven geometry rather than silently cropping:

- `{ columns, rows }` (or a string such as `'4x4'`): sheet width/height must be divisible by columns/rows.
- `{ tileWidth, tileHeight }`: tiles must fit and divide the sheet evenly.

Both modes accept `margin` (border ignored on every side of the sheet), `spacing` (gap between adjacent frames), and `duration` (milliseconds attached to each frame, e.g. from `--fps`).

`packSheet` uses uniform cells sized to the largest frame, top-left aligns each frame, sorts frames left-to-right then top-to-bottom, and supports transparent `padding` between cells. Duplicate frame names are disambiguated with `_2`, `_3`, ... suffixes.

### Metadata formats (`--format`)

| Format | Shape | Notes |
| --- | --- | --- |
| `phaser` | Phaser 3 JSON Hash atlas | `frames[name] = { frame: { x, y, w, h }, rotated, trimmed, spriteSourceSize, sourceSize }`, plus `meta` with image name, RGBA8888 format, sheet size, and scale `1`. |
| `aseprite` | Aseprite JSON Hash | Same frame rects as Phaser, plus per-frame `duration` in milliseconds (rounded, minimum 1), `meta.scale: "1"`, and a `frameTags` entry named `animation` spanning all frames. |
| `unity` | TexturePacker-style JSON Hash | Adds `filename` (frame name) and `pivot: { x: 0.5, y: 0.5 }` to each frame entry. |
| `godot` | Godot-oriented JSON atlas | `texture`, `format`, `size: { width, height }`, `frames[]` with `index`, `name`, `region: { x, y, width, height }`, and `duration` in seconds, plus an `animations` entry named `default` with all frame indices and `loop: true`. |

Default frame duration is 100 ms when none is supplied (for example `--pack` without `--fps`). The Godot output is a JSON atlas description rather than a native `.tres`/`.tscn` resource: use `texture` and each frame's `region` to build `AtlasTexture` regions, and `animations[].frames` for playback order. Phaser, Aseprite, and Unity outputs follow their respective JSON Hash atlas layouts.

Example Godot metadata produced by `pixel-snap sheet.png --slice 2x2 --format godot`:

```json
{
  "texture": "sheet.png",
  "format": "RGBA8888",
  "size": { "width": 32, "height": 32 },
  "frames": [
    {
      "index": 0,
      "name": "sheet_0",
      "region": { "x": 0, "y": 0, "width": 16, "height": 16 },
      "duration": 0.1
    }
  ],
  "animations": [{ "name": "default", "frames": [0, 1, 2, 3], "loop": true }],
  "meta": { "app": "pixel-snap", "version": "1.1.0" }
}
```

## API reference

### Pipeline

| Export | Description |
| --- | --- |
| `pixelSnap(input, options?)` | Full conversion pipeline; returns a `PixelGrid`. |
| `pixelSnapWithInfo(input, options?)` | Same pipeline; returns `{ image, info }` with grid, dimension, and color diagnostics. |

### Grid detection and snapping

| Export | Description |
| --- | --- |
| `detectGrid(image, options?)` | Returns `{ size, confidence, detected }`. Options: `minSize` (default 2), `maxSize` (default 64). |
| `detectGridSize(image, options?)` | Size-only wrapper around `detectGrid`. |
| `snapToGrid(image, options?)` | Collapses blocks by `majority` or `center`; options: `gridSize`, `mode`, `alphaThreshold`, `scale`. |
| `upscaleNearest(image, scale?)` | Integer nearest-neighbor upscale (default scale `1` returns a copy). |

### Color quantization and palettes

| Export | Description |
| --- | --- |
| `medianCut(image, maxColors)` | Builds a Median-Cut `Palette` from visible pixels (1–65536 colors). |
| `quantizeImage(image, options?)` | Quantizes with `colors` (Median-Cut) or maps to `palette` using `metric`. |
| `mapToPalette(image, palette, metric?)` | Maps visible pixels to the nearest palette color. |
| `colorDistance(a, b, metric?)` | RGB distance (`euclidean` or `perceptual`). |
| `countColors(image)` | Counts unique RGB colors among pixels with alpha > 0. |
| `BUILTIN_PALETTES` / `PALETTES` | Frozen record of built-in palettes. |
| `BUILTIN_PALETTE_NAMES` | `['pico8', 'gameboy', 'endesga32', 'sweetie16', 'cga', 'c64', 'zxspectrum', 'slso8', 'nyx8', 'steam-lords']`. |
| `getBuiltinPalette(name)` | Fresh copy of a built-in palette (accepts aliases). |
| `loadPalette(source)` | Resolves a built-in name, `.hex` / `.gpl` / `.pal` file path, or inline `Palette` object. |
| `parseHexPalette(text, name?)` | Parses `.hex` text. |
| `parseGplPalette(text, name?)` | Parses `.gpl` text. |
| `parseJascPalette(text, name?)` | Parses `.pal` (JASC-PAL) text. |
| `parsePalette(text, format?, name?)` | Parses palette text, auto-detecting `.pal` via the `JASC-PAL` header, `.gpl` via its header, and otherwise `.hex`. |
| `parsePaletteFile(filePath)` | Reads and parses a `.hex` / `.gpl` / `.pal` file. |

### Alpha, outlines, and PNG I/O

| Export | Description |
| --- | --- |
| `cleanAlpha(image, thresholdOrOptions?)` | Snaps alpha to opaque or fully transparent (default threshold 128). |
| `addOutline(image, color, mode?, expand?)` | Adds a 1px outer outline (`#rgb`, `#rrggbb`, `#rrggbbaa` alpha ignored, or `{ r, g, b }`). |
| `readPngFile(filePath)` / `writePngFile(filePath, image)` | PNG file helpers (parent directories are created on write). |
| `decodePng(bytes)` / `encodePng(image)` | PNG buffer helpers (8-bit RGBA). |
| `parseHexColor(value)` / `formatHexColor(color)` | Color string helpers. |
| `VERSION` | Library version string. |

### Cleanup and trimming

| Export | Description |
| --- | --- |
| `despeckle(image, options?)` | Removes stray isolated pixels. Options: `minNeighbors` (default 1, 0–8), `connectivity` (`4` or `8`, default `8`), `passes` (default 1), `alphaThreshold` (default 128). |
| `despeckleWithInfo(image, options?)` | Same cleanup; returns `{ image, info: { changed } }`. |
| `trim(image, options?)` | Crops fully transparent borders; returns `{ image, x, y, width, height, trimmed }`. Options: `alphaThreshold` (default 1), `padding` (default 0). |

### Sprite sheets and metadata

| Export | Description |
| --- | --- |
| `sliceSheet(image, options \| 'CxR')` | Slices a sheet into `SlicedSheet` with independent frame images. Options include `columns`/`rows` or `tileWidth`/`tileHeight`, plus `margin`, `spacing`, and `duration`. |
| `packSheet(frames, options?)` | Packs frames into a `PackedSheet` (`PixelGrid` or `{ image, name?, duration? }` inputs). |
| `buildMetadata(format, layout)` | Returns metadata as an object for `phaser`, `godot`, `aseprite`, or `unity`. |
| `buildMetadataJson(format, layout, pretty?)` | Serializes metadata to JSON with a trailing newline (pretty by default). |
| `METADATA_FORMATS`, `isMetadataFormat(value)` | Supported format list and type guard. |

All option and result shapes are exported as TypeScript types: `PixelGrid`, `PixelSnapOptions`, `PixelSnapInfo`, `PixelSnapResult`, `SnapOptions`, `DetectGridOptions`, `GridDetection`, `QuantizeOptions`, `AlphaCleanupOptions`, `DespeckleOptions`, `DespeckleInfo`, `DespeckleResult`, `TrimOptions`, `TrimResult`, `SliceOptions`, `SlicedSheet`, `PackOptions`, `PackFrameInput`, `PackedSheet`, `SpriteSheetLayout`, `SpriteFrameRect`, `SpriteMetadata`, `Palette`, `PaletteColor`, and more.

## Development

```bash
npm install        # install dependencies
npm run typecheck  # tsc --noEmit (strict)
npm test           # vitest run
npm run build      # tsup -> dist/ (ESM, CJS, .d.ts, CLI binary)
npm run dev        # tsup --watch
```

GitHub Actions CI runs `typecheck`, `test`, `build`, and a CLI smoke check on **Node 18, 20, and 22** across **Ubuntu, Windows, and macOS**.

Tests use synthetic PNG fixtures generated in code — there are no binary fixtures or network calls.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening an issue or pull request, follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © PIXLORA

Built for the indie gamedev community by PIXLORA (https://pixlora.io.vn)
