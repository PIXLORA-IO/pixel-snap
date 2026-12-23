# Contributing to pixel-snap

Thanks for your interest in improving **pixel-snap**! Bug reports, documentation fixes, palette additions, and focused pull requests are all welcome.

## Development setup

**Requirements:** Node.js 18 or newer and npm.

```bash
git clone <your-fork-url>
cd pixel-snap
npm install
npm run typecheck
npm test
npm run build
```

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Strict TypeScript check (`tsc --noEmit`). |
| `npm test` | Run the Vitest suite once. |
| `npm run test:watch` | Run tests in watch mode. |
| `npm run build` | Build ESM, CJS, `.d.ts`, and the CLI bundle with tsup. |
| `npm run dev` | Rebuild in watch mode. |

## Project layout

```text
src/
├── index.ts              Public library API
├── cli.ts                CLI entry point (built to dist/cli.js)
├── types.ts              Shared options, grid, palette, and metadata types
├── core/
│   ├── alpha.ts          Alpha threshold cleanup and outlines
│   ├── grid-detect.ts    Automatic pixel-block detection
│   ├── palettes.ts       Built-in palettes and .hex / .gpl parsers
│   ├── quantize.ts       Median-Cut quantization and palette mapping
│   ├── snap.ts           Grid-aligned snapping and integer upscaling
│   ├── spritesheet.ts    Slicing, packing, and metadata export
│   └── utils.ts          Shared validation and color helpers
└── io/png.ts             PNG reading and writing via pngjs
test/                     Vitest suites with synthetic PNG fixtures
assets/                   README logo and demo images
```

## Coding guidelines

- **Strict TypeScript.** Avoid `any`; prefer explicit types and existing type guards.
- **Minimal dependencies.** Runtime dependencies are intentionally limited to `pngjs` and `commander`. Open an issue before proposing a new dependency.
- **Pure JavaScript only.** PNG processing must stay portable across Windows, macOS, and Linux without native modules or `node-gyp`.
- **Deterministic, offline core.** Functions in `src/core/` and `src/io/` must not make network calls, use AI services, read environment-specific state, or mutate their inputs.
- **No I/O in the core.** Core functions operate on in-memory values; logging, file discovery, and console output belong in `src/cli.ts`.
- **Keep interfaces consistent.** When adding or changing options, update `src/types.ts`, the pipeline implementation, the CLI, tests, and `README.md` together.
- **Match the existing style.** Keep code and comments concise and focused on intent.

## Tests

- Tests use **Vitest** and generate synthetic PNG fixtures in code.
- Do not add binary fixtures, network access, or tests that depend on wall-clock timing.
- Cover normal behavior, edge cases, and invalid input. Most validation errors are `RangeError` or `TypeError`.
- Run `npm test` and `npm run typecheck` before opening a pull request.

## Submitting changes

1. Fork the repository and create a topic branch from `main` (for example `feat/custom-dither` or `fix/alpha-outline-edge`).
2. Keep each pull request focused on one change.
3. Add tests for new behavior and update documentation for CLI/API changes.
4. Make sure `npm run typecheck`, `npm test`, and `npm run build` all pass.
5. Describe **what** changed and **why** in the pull request, and link any related issue.

By contributing, you agree that your contributions are licensed under the project's [MIT License](LICENSE).

## Releasing (maintainers)

1. Update the version in both `package.json` and `src/version.ts` (they must stay in sync).
2. Run `npm run typecheck`, `npm test`, and `npm run build`.
3. Smoke-test the bundled CLI: `node dist/cli.js --version` and a sample conversion.
4. Publish with `npm publish` (`prepublishOnly` re-runs typecheck, tests, and build).
5. Tag the release on GitHub.
