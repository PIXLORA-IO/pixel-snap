# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-26

### Added

- **Despeckle cleanup** — `despeckle(image, options?)` and `despeckleWithInfo(image, options?)` remove stray isolated pixels while keeping solid shapes, blobs, and lines intact. Options: `minNeighbors` (default 1), `connectivity` (`4` or `8`, default `8`), `passes` (default 1), and `alphaThreshold` (default 128).
- **Pipeline despeckle** — `pixelSnap` / `pixelSnapWithInfo` accept `despeckle: true | DespeckleOptions`, run after alpha cleanup and before quantization, and report the number of changed pixels in `PixelSnapInfo.despeckled`. CLI: `--despeckle`.
- **Transparent border trim** — `trim(image, options?)` crops fully transparent borders and reports the crop rectangle. Pipeline options `trim` and `trimPadding` run after outlining and before upscaling and report `PixelSnapInfo.trimmed`. CLI: `--trim`, `--trim-padding <n>`.
- **Padded sprite sheets** — `sliceSheet` accepts `margin`, `spacing`, and a per-frame `duration` in milliseconds, for both grid (`columns`/`rows`) and fixed-tile (`tileWidth`/`tileHeight`) slicing.
- **Sheet CLI options** — `--margin <n>` and `--spacing <n>` for `--slice` and `--tile`; `--fps <n>` now also sets frame durations for `--slice` and `--tile`; `--padding <n>` for `--pack`.
- **JASC-PAL `.pal` palettes** — `parseJascPalette(text, name?)`, auto-detection in `parsePalette` / `loadPalette`, and `.pal` support in `--palette`.
- **New built-in palettes** — `cga` (4 colors), `c64` (16), `zxspectrum` (15), `slso8` (8), `nyx8` (8), and `steam-lords` (16), with common aliases such as `commodore64`, `spectrum`, `slso-8`, and `nyx-8`.

### Changed

- `PixelSnapInfo` and CLI `--json` conversion summaries now include `despeckled` and `trimmed`.
- `BUILTIN_PALETTE_NAMES` now lists all ten built-in palettes.
- CLI help lists built-in palettes, palette file formats, and metadata formats, and documents the new options.

## [1.0.0] - 2026-12-23

### Added

- Initial public release: grid detection, snapping, alpha cleanup, Median-Cut quantization, palette mapping (`.hex` / `.gpl`), outlines, integer upscaling, sprite sheet slicing and packing, engine metadata (Phaser, Godot, Aseprite, Unity), batch and glob inputs, and JSON summaries.

[Unreleased]: https://github.com/PIXLORA-IO/pixel-snap/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/PIXLORA-IO/pixel-snap/releases/tag/v1.1.0
[1.0.0]: https://github.com/PIXLORA-IO/pixel-snap/releases/tag/v1.0.0
