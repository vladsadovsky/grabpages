# GrabPages

GrabPages is an Electron/Vue desktop application and command-line tool that
crawls same-domain HTML pages, orders them by a selected traversal strategy,
and renders them into one PDF.

The requirements and architecture are documented in [DESIGN.md](./DESIGN.md).

## Development

```bash
npm install
npm run electron:dev
```

## Validation

```bash
npm run typecheck
npm test
npm run build
```

## Command line

Run the current development build with:

```bash
npx electron . \
  --url https://example.com/docs \
  --depth 2 \
  --order breadth-first \
  --path-scope start-directory \
  --exclude-home \
  --output ./example.pdf \
  --silent
```

Use `npx electron . --help` for the complete option list.

## M0-M4 scope

- Isolated Chromium crawl browser
- Exact-host and registrable-domain scope
- Breadth-first, depth-first, and DOM-order traversal
- JavaScript-rendered link discovery
- robots.txt policy
- Deterministic manifest
- Per-page PDF generation and ordered PDF merge
- GUI progress/cancellation
- Silent CLI mode
- Start-directory and exclude-home controls
- Independent scrolling and crawl activity reporting
- Large-crawl confirmation and page-limit warnings
- Single-navigation page capture
- Optional conservative main-content extraction

## Content extraction

Full-page rendering is the default. **Content extraction** settings provide:

- Full page, automatic clean content, or clean-only modes
- Semantic HTML first or Mozilla Readability extraction
- Print or screen CSS emulation
- Repeated site-boilerplate detection
- Table, image, and code preservation policies
- Minimum content and confidence thresholds
- Explicit full-page fallback

Link discovery always uses the original full DOM.

## Packaging

```bash
npm run electron:build:mac
npm run electron:build:win
npm run electron:build:linux
```

Cross-platform artifacts generally need to be built and signed on their target
operating system. The repository provides macOS DMG/ZIP, Windows NSIS/portable,
and Linux AppImage/DEB targets.

GUI and application architecture use local Vue state and focused composables.
Pinia is intentionally deferred; the adoption conditions are listed in the
design document.
