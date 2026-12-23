# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| 1.x | Yes |
| < 1.0 | No |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report them privately by contacting [PIXLORA](https://pixlora.io.vn), or through GitHub's private vulnerability reporting if it is enabled for the repository.

When reporting, please include as much of the following as possible:

- A description of the vulnerability and its potential impact
- Steps to reproduce, including a minimal PNG, palette file, or command invocation if applicable
- Affected version of `pixel-snap`, operating system, and Node.js version
- Any suggested mitigation or fix

We aim to acknowledge reports promptly, investigate and confirm the issue, and coordinate a fix and disclosure timeline with the reporter. Please allow reasonable time for a fix before publicly disclosing the issue.

## Scope

`pixel-snap` is an offline command-line tool and library. It makes no network requests, calls no external AI services, and writes only to the output paths you specify. Security-relevant areas include:

- Crashes, hangs, or excessive resource consumption caused by malicious or malformed input files
- Path handling in CLI inputs, globs, and output paths (for example, unintended file overwrites or path traversal)
- Supply-chain issues in the bundled output or dependencies

Vulnerabilities in upstream dependencies such as `pngjs` or `commander` should be reported to those projects first; we will update dependencies when fixes are available.

As with any image-processing tool, only run `pixel-snap` on untrusted files inside an appropriately isolated environment.
